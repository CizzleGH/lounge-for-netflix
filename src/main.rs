#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{borrow::Cow, collections::BTreeMap, fs, io::Write, path::PathBuf};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Fullscreen, Icon, WindowBuilder},
};
use wry::{
    http::Response, NewWindowResponse, PageLoadEvent, WebContext, WebViewBuilder,
    WebViewBuilderExtWindows, WebViewExtWindows,
};

mod framing;
#[cfg(feature = "github-updates")]
mod updates;

const BROWSE: &str = "https://www.netflix.com/browse";
const STARTUP: &str = "https://netflix-lounge.localhost/startup";
const RECOVERY: &str = "https://netflix-lounge.localhost/recovery";

fn netflix(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|u| {
        u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
            && matches!(
                u.host_str(),
                Some("www.netflix.com" | "netflix.com" | "help.netflix.com")
            )
    })
}

static COVERS: include_dir::Dir = include_dir::include_dir!("$CARGO_MANIFEST_DIR/dist/Artwork");

enum Artwork {
    Bundled(&'static include_dir::File<'static>),
    Local(PathBuf),
}

impl Artwork {
    fn image(&self) -> std::io::Result<Cow<'static, [u8]>> {
        match self {
            Self::Bundled(file) => Ok(Cow::Borrowed(file.contents())),
            Self::Local(path) => fs::read(path).map(Cow::Owned),
        }
    }

    fn sources(&self) -> std::io::Result<String> {
        match self {
            Self::Local(path) => fs::read_to_string(path.with_extension("sources")),
            Self::Bundled(file) => {
                let path = file.path().with_extension("sources");
                let data = COVERS.get_file(path).ok_or(std::io::ErrorKind::NotFound)?;
                data.contents_utf8().map(str::to_owned).ok_or_else(|| std::io::ErrorKind::InvalidData.into())
            }
        }
    }
}

fn valid_artwork(name: &str) -> bool {
    let Some((id, role)) = name.split_once('-') else { return false };
    (1..=12).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
        && matches!(role, "poster.webp" | "wide.webp" | "boxshot.webp" | "scene.webp" | "logo.webp" | "search.webp" | "poster-plain.webp" | "search-plain.webp")
}

// Optional user artwork takes precedence, including its own edition metadata.
fn local_artwork(dir: &std::path::Path) -> BTreeMap<String, Artwork> {
    let mut files = BTreeMap::new();
    for file in COVERS.files() {
        if let Some(name) = file.path().to_str().filter(|name| valid_artwork(name)) {
            files.insert(name.to_owned(), Artwork::Bundled(file));
        }
    }
    let Ok(entries) = fs::read_dir(dir) else { return files };
    for entry in entries.flatten() {
        if !entry.file_type().is_ok_and(|kind| kind.is_file()) { continue }
        let name = entry.file_name().to_string_lossy().into_owned();
        if valid_artwork(&name) {
            files.insert(name, Artwork::Local(entry.path()));
        }
    }
    files
}

#[test]
fn artwork_works_without_sidecars_and_accepts_overrides() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("Artwork");
    let bundled = local_artwork(&dir);
    assert!(!bundled.is_empty());
    for file in COVERS.files() {
        let path = file.path().with_extension("webp");
        let cover = &bundled[path.to_str().unwrap()];
        if file.path() == path {
            assert_eq!(cover.image().unwrap().as_ref(), file.contents());
        } else if file.path().extension().is_some_and(|ext| ext == "sources") {
            assert_eq!(cover.sources().unwrap().as_bytes(), file.contents());
        }
    }
    let name = bundled.keys().next().unwrap();
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join(name), b"custom").unwrap();
    fs::write(dir.join("unknown.webp"), b"ignore").unwrap();
    let updated = local_artwork(&dir);
    assert_eq!(bundled.len(), updated.len());
    assert_eq!(updated[name].image().unwrap().as_ref(), b"custom");
}

enum Action {
    Fullscreen,
    HardwareAcceleration(Option<bool>),
    Browse,
    Browser,
    Close,
    Opening,
    Loaded,
    CatalogueIdle(bool),
    Recover,
    Framed(String,Option<framing::Point>),
}

fn acceleration_enabled(preference: &std::path::Path) -> bool {
    !matches!(fs::read_to_string(preference).as_deref(), Ok("off"))
}

fn main() -> wry::Result<()> {
    let events = EventLoopBuilder::<Action>::with_user_event().build();
    let frame_jobs=framing::worker(events.create_proxy());
    let ipc = events.create_proxy();
    let loaded = events.create_proxy();
    let recovery = events.create_proxy();
    let data = PathBuf::from(std::env::var_os("LOCALAPPDATA").expect("Windows local app data"))
        .join("LoungeForNetflix");
    fs::create_dir_all(&data).expect("Create Netflix Lounge profile");
    let license = data.join("LICENSE-U2NET.txt");
    let notice = include_bytes!("framing/LICENSE-U2NET");
    if fs::read(&license).ok().as_deref() != Some(notice.as_slice()) {
        let _ = fs::write(license, notice);
    }
    let preference = data.join("fullscreen");
    let graphics_preference = data.join("hardware-acceleration");
    let startup_acceleration = acceleration_enabled(&graphics_preference);
    let full = !matches!(fs::read_to_string(&preference).as_deref(), Ok("windowed"));
    let window = WindowBuilder::new()
        .with_title("Lounge for Netflix")
        .with_window_icon(Icon::from_resource(101, Some((32, 32).into())).ok())
        .with_taskbar_icon(Icon::from_resource(101, Some((64, 64).into())).ok())
        .with_inner_size(LogicalSize::new(1280, 720))
        .with_min_inner_size(LogicalSize::new(750, 480))
        .with_fullscreen(full.then_some(Fullscreen::Borderless(None)))
        .build(&events)
        .expect("Create Netflix Lounge window");
    let mut profile = WebContext::new(Some(data.join("WebView")));
    let artwork = local_artwork(&std::env::current_exe().expect("App path").with_file_name("Artwork"));
    let artwork_names = artwork.iter().map(|(name, cover)| {
        // Promo text on some TV covers is part of the image. Only use those
        // editions while Netflix still serves the corresponding catalogue art.
        let sources = match cover.sources() {
            Ok(text) => {
                let names = text.lines().map(str::trim)
                    .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)))
                    .map(|s| format!("'{s}'")).collect::<Vec<_>>();
                format!("[{}]", names.join(","))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => "null".to_owned(),
            Err(_) => "[]".to_owned(),
        };
        format!("['{name}',{sources}]")
    }).collect::<Vec<_>>().join(",");
    // Favor a smaller V8 heap during catalogue churn without imposing a
    // heap limit. Wry replaces its default arguments when we supply our own.
    let mut args = String::from(concat!(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection ",
        "--autoplay-policy=no-user-gesture-required --js-flags=--optimize-for-size"
    ));
    if !startup_acceleration {
        args.push_str(" --disable-gpu");
    }
    let web = WebViewBuilder::new_with_web_context(&mut profile)
        .with_additional_browser_args(&args)
        .with_background_color((12, 12, 12, 255))
        .with_browser_accelerator_keys(false)
        .with_https_scheme(true)
        .with_custom_protocol("netflix-lounge".into(), move |_, req| {
            if req.uri().host() == Some("localhost") {
                let asset: Option<(&str, &[u8])> = match req.uri().path() {
                    "/startup" => Some(("text/html; charset=utf-8", include_bytes!("startup.html"))),
                    "/startup.mp4" => Some(("video/mp4", include_bytes!("startup.mp4"))),
                    "/wordmark.png" => Some(("image/png", include_bytes!("wordmark.png"))),
                    "/gate-event.webp" => Some(("image/webp", include_bytes!("gate-event.webp"))),
                    "/gate-event-logo.webp" => Some(("image/webp", include_bytes!("gate-event-logo.webp"))),
                    _ => None,
                };
                if let Some((mime, bytes)) = asset {
                    return Response::builder().status(200).header("Content-Type", mime)
                        .header("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
                        .body(Cow::Borrowed(bytes)).unwrap();
                }
            }
            if let Some(cover) = req.uri().path().strip_prefix("/artwork/").and_then(|key| artwork.get(key)) {
                if let Ok(bytes) = cover.image() {
                    return Response::builder().status(200).header("Content-Type", "image/webp")
                        .header("X-Content-Type-Options", "nosniff").body(bytes).unwrap();
                }
            }
            let found = req.uri().host() == Some("localhost") && req.uri().path() == "/recovery";
            Response::builder().status(if found {200} else {404})
                .header("Content-Type","text/html; charset=utf-8")
                .header("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
                .body(Cow::Borrowed(if found {include_bytes!("recovery.html").as_slice()} else {b""})).unwrap()
        })
        .with_initialization_script(format!(
            "(() => {{ const localCardFiles = new Map([{artwork_names}]);\n{}\n{}\n{}\n{}\n}})();",
            include_str!("artwork.js"), include_str!("player.js"), include_str!("television.js"), include_str!("lounge.js")
        ))
        .with_initialization_script(format!("if (self === top && location.hostname === 'www.netflix.com') {{ const s = new CSSStyleSheet(); s.replaceSync({css:?}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }}", css=include_str!("tv.css")))
        .with_navigation_handler(|raw| netflix(&raw) || raw == STARTUP || raw == RECOVERY || raw == "about:blank")
        .with_new_window_req_handler(|raw, _| {
            if netflix(&raw) { let _ = open::that_detached(raw); }
            NewWindowResponse::Deny
        })
        .with_on_page_load_handler(move |event, _| {
            if matches!(event, PageLoadEvent::Finished) { let _ = loaded.send_event(Action::Loaded); }
        })
        .with_ipc_handler(move |req| {
            let origin = req.uri().to_string();
            if !netflix(&origin) && origin != RECOVERY && origin != "https://netflix-lounge.localhost/" { return; }
            if let Some(job)=framing::Request::parse(req.body()) {
                if let Err(error)=frame_jobs.try_send(job){
                    let job=match error {std::sync::mpsc::TrySendError::Full(job) | std::sync::mpsc::TrySendError::Disconnected(job)=>job};
                    let _=ipc.send_event(Action::Framed(job.token,None));
                }
                return;
            }
            let action = match req.body().as_str() {
                "opening:ready" if netflix(&origin) => Action::Opening,
                "memory:idle" => Action::CatalogueIdle(true),
                "memory:active" => Action::CatalogueIdle(false),
                "graphics:get" => Action::HardwareAcceleration(None),
                "graphics:on" => Action::HardwareAcceleration(Some(true)),
                "graphics:off" => Action::HardwareAcceleration(Some(false)),
                "fullscreen" => Action::Fullscreen, "browse" => Action::Browse,
                "browser" => Action::Browser, "close" => Action::Close, _ => return,
            };
            let _ = ipc.send_event(action);
        })
        .with_url(STARTUP).build(&window)?;
    let mut catalogue_idle = false;
    let mut opening_pending = true;
    let mut low_memory = false;
    #[cfg(feature = "github-updates")]
    updates::start(data.clone());
    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        if let Event::UserEvent(Action::CatalogueIdle(idle)) = &event {
            catalogue_idle = *idle;
        }
        if matches!(&event, Event::UserEvent(Action::CatalogueIdle(_)) |
            Event::WindowEvent { event: WindowEvent::Resized(_) | WindowEvent::Focused(_), .. }) {
            let now = window.is_minimized() || catalogue_idle;
            if now != low_memory {
                low_memory = now;
                let level = if now { wry::MemoryUsageLevel::Low } else { wry::MemoryUsageLevel::Normal };
                let _ = web.set_memory_usage_level(level);
            }
        }
        match event {
            Event::UserEvent(Action::Opening) if opening_pending => {
                opening_pending = false;
                let _ = web.evaluate_script("window.dispatchEvent(new Event('lounge-opening'))");
            }
            Event::WindowEvent {event:WindowEvent::CloseRequested,..} | Event::UserEvent(Action::Close) => *flow = ControlFlow::Exit,
            Event::WindowEvent {event:WindowEvent::Resized(size), ..} if size.width>0 && size.height>0 => {
                let _=web.set_bounds(wry::Rect {size:size.into(),..Default::default()});
            }
            Event::UserEvent(Action::Fullscreen) => {
                let enable = window.fullscreen().is_none();
                window.set_fullscreen(enable.then(|| Fullscreen::Borderless(window.current_monitor())));
                if let Ok(mut temp) = tempfile::NamedTempFile::new_in(&data) {
                    if temp.write_all(if enable {b"full"} else {b"windowed"}).is_ok() { let _ = temp.persist(&preference); }
                }
                let _=web.focus();
            }
            Event::UserEvent(Action::Browse) => { let _=web.load_url(BROWSE); }
            Event::UserEvent(Action::HardwareAcceleration(request)) => {
                let saved = request.map_or(Ok(()), |enabled| -> std::io::Result<()> {
                    let mut file = tempfile::NamedTempFile::new_in(&data)?;
                    file.write_all(if enabled { b"on" } else { b"off" })?;
                    file.persist(&graphics_preference)?;
                    Ok(())
                });
                let enabled = acceleration_enabled(&graphics_preference);
                let _ = web.evaluate_script(&format!(
                    "window.dispatchEvent(new CustomEvent('lounge-graphics',{{detail:{{enabled:{enabled},pending:{},saved:{}}}}}))",
                    enabled != startup_acceleration, saved.is_ok()
                ));
            }
            Event::UserEvent(Action::Browser) => {
                let here=web.url().unwrap_or_default();
                // Only pass public title identifiers or the browse page to Edge.
                let destination=url::Url::parse(&here).ok().and_then(|url| {
                    for kind in ["/watch/","/title/"] {
                        if let Some(id)=url.path().strip_prefix(kind).filter(|id| !id.is_empty() && id.bytes().all(|b|b.is_ascii_digit())) {
                            return Some(format!("https://www.netflix.com{kind}{id}"));
                        }
                    }
                    None
                }).unwrap_or_else(||BROWSE.to_owned());
                let _=open::that_detached(format!("microsoft-edge:{destination}")).or_else(|_|open::that_detached(destination));
            }
            Event::UserEvent(Action::Framed(token,point)) => {
                let value=point.map_or_else(||"null".to_owned(),|[x,y]|format!("[{x},{y}]"));
                let _=web.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('lounge-art-framed',{{detail:['{token}',{value}]}}))"));
            }
            Event::UserEvent(Action::Loaded) => {
                if !matches!(web.url().as_deref(), Ok(RECOVERY)) {
                    let proxy=recovery.clone();
                    let _=web.evaluate_script_with_callback("location.protocol === 'chrome-error:' || document.documentURI.startsWith('chrome-error:')", move |failed| {
                        if failed == "true" { let _=proxy.send_event(Action::Recover); }
                    });
                }
            }
            Event::UserEvent(Action::Recover) => { let _=web.load_url(RECOVERY); }
            _=>{}
        }
    })
}
