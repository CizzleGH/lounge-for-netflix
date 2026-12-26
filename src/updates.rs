//! Optional for source builds. Only official releases opt into this repository.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const REPO: &str = "CizzleGH/lounge-for-netflix";
const ASSET: &str = "Lounge-for-Netflix-Windows-x64.exe";
const LIMIT: u64 = 128 * 1024 * 1024;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub fn start(data: PathBuf) {
    if env::var_os("LOUNGE_DISABLE_UPDATES").is_some() {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("release-check".into())
        .spawn(move || {
            // Hold one lock across retries so a second instance can't race replacement.
            if fs::create_dir_all(&data).is_err() {
                return;
            }
            let Ok(lock) = File::options()
                .create(true)
                .write(true)
                .truncate(false)
                .read(true)
                .open(data.join("update.lock"))
            else {
                return;
            };
            if lock.try_lock().is_ok() {
                // Keep the last two checks, including the one before a restart.
                // Never write URLs, response bodies, local paths or account data.
                let path = data.join("update.log");
                let _ = fs::rename(&path, data.join("update.previous.log"));
                let mut log = File::create(path).ok();
                let installed = env!("CARGO_PKG_VERSION");
                let mut report = |event: &str| {
                    if let Some(file) = &mut log {
                        let _ = writeln!(file, "{} v{installed} {event}", now());
                    }
                };
                report("checking");
                if let Err(error) = check(installed, &mut report) {
                    report(&format!("stopped: {}", reason(error.as_ref())));
                }
            }
        });
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

type Failure = dyn std::error::Error + 'static;

fn reason(err: &Failure) -> String {
    if let Some(e) = err.downcast_ref::<ureq::Error>() {
        return match e {
            ureq::Error::Status(code, _) => format!("HTTP {code}"),
            ureq::Error::Transport(t) => format!("{:?}", t.kind()),
        };
    }
    if let Some(e) = err.downcast_ref::<io::Error>() {
        return format!("I/O {:?}", e.kind());
    }
    if err.is::<serde_json::Error>() {
        return "invalid release JSON".into();
    }
    "release validation or installation failed".into()
}

fn retry_delay(err: &Failure, base: u64) -> Option<u64> {
    if let Some(e) = err.downcast_ref::<ureq::Error>() {
        match e {
            ureq::Error::Status(code, response) => {
                if !matches!(code, 403 | 404 | 408 | 429 | 500..=599) {
                    return None;
                }
                let mut delay = base;
                if let Some(after) = response.header("Retry-After") {
                    delay = delay.max(after.parse().ok()?);
                }
                if response.header("X-RateLimit-Remaining") == Some("0") {
                    let reset = response.header("X-RateLimit-Reset")?.parse::<u64>().ok()?;
                    delay = delay.max(reset.saturating_sub(now()).saturating_add(1));
                } else if response.header("Retry-After").is_none() {
                    match code {
                        403 => return None,
                        429 => delay = 60,
                        _ => (),
                    }
                }
                return (delay <= 3600).then_some(delay);
            }
            ureq::Error::Transport(t) => {
                use ureq::ErrorKind::*;
                return matches!(t.kind(), Dns | ConnectionFailed | Io | ProxyConnect)
                    .then_some(base);
            }
        }
    }
    if let Some(e) = err.downcast_ref::<serde_json::Error>() {
        return (e.is_io() || e.is_eof()).then_some(base);
    }
    use io::ErrorKind::*;
    matches!(
        err.downcast_ref::<io::Error>()?.kind(),
        UnexpectedEof | TimedOut | ConnectionReset | Interrupted | ConnectionAborted | WouldBlock
    )
    .then_some(base)
}

// Retry only the fetch phase. Never run self-replacement twice or retry a bad digest.
fn retry<T>(
    mut fetch: impl FnMut() -> Result<T>,
    mut wait: impl FnMut(&Failure, Duration),
) -> Result<T> {
    for delay in [4, 15] {
        match fetch() {
            Ok(value) => return Ok(value),
            Err(error) => {
                let Some(seconds) = retry_delay(error.as_ref(), delay) else {
                    return Err(error);
                };
                wait(error.as_ref(), Duration::from_secs(seconds));
            }
        }
    }
    fetch()
}

fn version(text: &str) -> Option<[u32; 3]> {
    let mut numbers = text.split('.').map(|n| {
        if n.len() > 1 && n.starts_with('0') || !n.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        n.parse().ok()
    });
    let parts = [numbers.next()??, numbers.next()??, numbers.next()??];
    numbers.next().is_none().then_some(parts)
}

struct Update {
    url: String,
    size: u64,
    digest: String,
}

fn newer(release: &Value, installed: &str) -> Result<Option<Update>> {
    let tag = release["tag_name"].as_str().ok_or("missing tag")?;
    let latest = tag
        .strip_prefix('v')
        .and_then(version)
        .ok_or("invalid version")?;
    if release["draft"] != false || release["prerelease"] != false {
        return Err("not a stable release".into());
    }
    if latest <= version(installed).ok_or("invalid installed version")? {
        return Ok(None);
    }
    // GitHub may still be processing an asset when its release first appears.
    let asset = release["assets"]
        .as_array()
        .ok_or("missing asset list")?
        .iter()
        .find(|a| a["name"] == ASSET && a["state"] == "uploaded" && !a["digest"].is_null())
        .ok_or_else(|| io::Error::new(io::ErrorKind::WouldBlock, "asset pending"))?;
    let url = format!("https://github.com/{REPO}/releases/download/{tag}/{ASSET}");
    let size = asset["size"].as_u64().ok_or("invalid size")?;
    let digest = asset["digest"]
        .as_str()
        .and_then(|s| s.strip_prefix("sha256:"))
        .ok_or("invalid digest")?;
    if asset["browser_download_url"] != url
        || !(1..=LIMIT).contains(&size)
        || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("invalid asset".into());
    }
    Ok(Some(Update {
        url,
        size,
        digest: digest.to_ascii_lowercase(),
    }))
}

fn check(installed: &str, report: &mut impl FnMut(&str)) -> Result<()> {
    let exe = env::current_exe()?.canonicalize()?;
    let original = fs::metadata(&exe)?;
    let agent = ureq::AgentBuilder::new()
        .https_only(true)
        .redirects(4)
        .timeout_connect(Duration::from_secs(8))
        .user_agent(concat!(
            env!("CARGO_PKG_NAME"),
            "/",
            env!("CARGO_PKG_VERSION")
        ))
        .build();
    let Some(update) = retry(|| latest(&agent, installed), |e, d| pause(e, d, report))? else {
        report("already current");
        return Ok(());
    };
    report("downloading");
    let download = retry(|| download(&agent, &update), |e, d| pause(e, d, report))?;
    report("verified, installing");
    let current = fs::metadata(&exe)?;
    if original.len() != current.len() || original.modified()? != current.modified()? {
        return Err("executable changed during download".into());
    }
    install(&exe, download.path())?;
    report("installed, restart to use update");
    Ok(())
}

fn pause(error: &Failure, delay: Duration, report: &mut impl FnMut(&str)) {
    report(&format!("{}, retry in {}s", reason(error), delay.as_secs()));
    std::thread::sleep(delay);
}

fn latest(agent: &ureq::Agent, installed: &str) -> Result<Option<Update>> {
    let response = agent
        .get(&format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .set("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(15))
        .call()?;
    let release: Value = serde_json::from_reader(response.into_reader().take(1024 * 1024))?;
    newer(&release, installed)
}

fn download(agent: &ureq::Agent, update: &Update) -> Result<tempfile::NamedTempFile> {
    let response = agent
        .get(&update.url)
        .timeout(Duration::from_secs(180))
        .call()?;
    if response.status() != 200 {
        return Err("incomplete update response".into());
    }
    // Keep incomplete downloads away from the running app.
    let mut download = tempfile::NamedTempFile::new()?;
    verify(response.into_reader(), &mut download, update)?;
    download.as_file().sync_all()?;
    Ok(download)
}

fn verify(input: impl Read, out: &mut impl Write, update: &Update) -> Result<()> {
    let mut reader = input.take(update.size + 1);
    let mut hash = Sha256::new();
    let mut buf = [0; 64 * 1024];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        out.write_all(&buf[..n])?;
    }
    if reader.limit() > 1 {
        return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
    }
    if reader.limit() != 1 || format!("{:x}", hash.finalize()) != update.digest {
        return Err("release size or SHA-256 mismatch".into());
    }
    Ok(())
}

fn install(exe: &Path, download: &Path) -> Result<()> {
    // On Windows the running file must be moved before its path can be reused.
    // Keep a hard link until the replacement succeeds, even if the disk fills up.
    let parent = exe.parent().ok_or("missing executable directory")?;
    let backup = tempfile::Builder::new()
        .prefix(".lounge-")
        .suffix(".backup")
        .make_in(parent, |p| fs::hard_link(exe, p))?;
    if let Err(error) = self_replace::self_replace(download) {
        if !exe.try_exists()? {
            let (_, path) = backup.into_parts();
            let saved = path.keep()?;
            fs::rename(saved, exe)?;
        }
        return Err(error.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io;

    fn release() -> Value {
        json!({
            "draft": false, "prerelease": false, "tag_name": "v0.1.10",
            "assets": [{
                "state": "uploaded", "name": ASSET, "size": 3,
                "digest": format!("sha256:{:x}", Sha256::digest(b"abc")),
                "browser_download_url": format!("https://github.com/{REPO}/releases/download/v0.1.10/{ASSET}")
            }]
        })
    }

    #[test]
    fn recovers_on_same_launch() {
        let mut pending = release();
        pending["assets"][0]["digest"] = Value::Null;
        let mut replies = [pending, release()].into_iter();
        let mut waits = vec![];
        let update = retry(
            || newer(&replies.next().unwrap(), "0.1.0"),
            |_, d| waits.push(d.as_secs()),
        )
        .unwrap()
        .unwrap();
        assert_eq!(waits, [4]);
        let mut chunks = ["a", "abc"].into_iter();
        retry(
            || verify(chunks.next().unwrap().as_bytes(), &mut io::sink(), &update),
            |_, _| (),
        )
        .unwrap();
        for bytes in ["abd", "abcd"] {
            assert!(retry(
                || verify(bytes.as_bytes(), &mut io::sink(), &update),
                |_, _| panic!("invalid file retried")
            )
            .is_err());
        }
    }

    #[test]
    fn bounded_retries_and_server_delays() {
        let mut waits = vec![];
        let result: Result<()> = retry(
            || Err(io::Error::from(io::ErrorKind::TimedOut).into()),
            |_, d| waits.push(d.as_secs()),
        );
        assert!(result.is_err());
        assert_eq!(waits, [4, 15]);
        for (status, headers, expected) in [
            (503, "", Some(4)),
            (404, "", Some(4)),
            (401, "", None),
            (403, "", None),
            (429, "Retry-After: 30\r\n", Some(30)),
            (429, "", Some(60)),
            (
                403,
                "X-RateLimit-Remaining: 0\r\nX-RateLimit-Reset: 9999999999\r\n",
                None,
            ),
        ] {
            let response = format!("HTTP/1.1 {status} Test\r\n{headers}\r\n")
                .parse()
                .unwrap();
            assert_eq!(
                retry_delay(&ureq::Error::Status(status, response), 4),
                expected
            );
        }
    }

    #[test]
    fn only_newer_stable_releases() {
        let mut r = release();
        assert!(newer(&r, "0.1.9").unwrap().is_some());
        for installed in ["0.1.10", "0.2.0", "1.0.0"] {
            assert!(newer(&r, installed).unwrap().is_none());
        }
        for field in ["draft", "prerelease"] {
            r[field] = json!(true);
            assert!(newer(&r, "0.1.1").is_err());
            r[field] = json!(false);
        }
        for bad in ["0.2.0-rc1", "0.2", "1.0.0.1", "0.2.00", "0.+2.0"] {
            assert!(version(bad).is_none());
        }
    }

    #[test]
    fn rejects_unexpected_assets_and_unverified_bytes() {
        for (key, value) in [
            ("name", json!("another-app.exe")),
            (
                "browser_download_url",
                json!("https://example.com/file.exe"),
            ),
            ("size", json!(LIMIT + 1)),
            ("digest", Value::Null),
        ] {
            let mut r = release();
            r["assets"][0][key] = value;
            assert!(newer(&r, "0.1.0").is_err());
        }
        let update = newer(&release(), "0.1.0").unwrap().unwrap();
        verify(&b"abc"[..], &mut io::sink(), &update).unwrap();
        for bad in ["ab", "abd", "abcd"] {
            assert!(verify(bad.as_bytes(), &mut io::sink(), &update).is_err());
        }
    }
}
