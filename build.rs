use std::{env, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-changed=src/app.ico");
    println!("cargo:rerun-if-changed=dist/Artwork");
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let rc = find_msvc_tools::find_windows_sdk(&arch)
        .and_then(|sdk| sdk.path().map(|dir| dir.join("rc.exe")).find(|file| file.is_file()))
        .unwrap_or_else(|| PathBuf::from("rc.exe"));
    let resource = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("app.res");
    let status = Command::new(rc)
        .args(["/nologo", "/fo"])
        .arg(&resource)
        .arg("app.rc")
        .status()
        .expect("Run the Windows SDK resource compiler");
    assert!(status.success(), "Failed to compile the application icon");
    println!("cargo:rustc-link-arg={}", resource.display());
}
