//! Optional for source builds. Only official releases opt into this repository.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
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
            // One check at a time. Offline or unwritable installs retry next launch.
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
                if let Err(error) = check(env!("CARGO_PKG_VERSION")) {
                    eprintln!("Update skipped: {error}");
                }
            }
        });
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

fn newer(release: &Value, installed: &str) -> Option<Update> {
    let tag = release["tag_name"].as_str()?;
    if release["draft"].as_bool()?
        || release["prerelease"].as_bool()?
        || version(tag.strip_prefix('v')?)? <= version(installed)?
    {
        return None;
    }
    let asset = release["assets"]
        .as_array()?
        .iter()
        .find(|a| a["name"] == ASSET)?;
    let url = format!("https://github.com/{REPO}/releases/download/{tag}/{ASSET}");
    let size = asset["size"].as_u64()?;
    let digest = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    if asset["state"] != "uploaded"
        || asset["browser_download_url"] != url
        || !(1..=LIMIT).contains(&size)
        || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    Some(Update {
        url,
        size,
        digest: digest.to_ascii_lowercase(),
    })
}

fn check(installed: &str) -> Result<()> {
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
    let response = agent
        .get(&format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .timeout(Duration::from_secs(15))
        .call()?;
    let release = serde_json::from_reader(response.into_reader().take(1024 * 1024))?;
    let Some(update) = newer(&release, installed) else {
        return Ok(());
    };
    let response = agent
        .get(&update.url)
        .timeout(Duration::from_secs(180))
        .call()?;
    if response.status() != 200 {
        return Err("incomplete update response".into());
    }
    // Keep incomplete downloads away from the running app.
    let mut download = tempfile::NamedTempFile::new()?;
    verify(response.into_reader(), &mut download, &update)?;
    download.as_file().sync_all()?;
    let current = fs::metadata(&exe)?;
    if original.len() != current.len() || original.modified()? != current.modified()? {
        return Err("executable changed during download".into());
    }
    install(&exe, download.path())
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
    fn only_newer_stable_releases() {
        let mut r = release();
        assert!(newer(&r, "0.1.9").is_some());
        for installed in ["0.1.10", "0.2.0", "1.0.0"] {
            assert!(newer(&r, installed).is_none());
        }
        for field in ["draft", "prerelease"] {
            r[field] = json!(true);
            assert!(newer(&r, "0.1.1").is_none());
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
            assert!(newer(&r, "0.1.0").is_none());
        }
        let update = newer(&release(), "0.1.0").unwrap();
        verify(&b"abc"[..], &mut io::sink(), &update).unwrap();
        for bad in ["ab", "abd", "abcd"] {
            assert!(verify(bad.as_bytes(), &mut io::sink(), &update).is_err());
        }
    }
}
