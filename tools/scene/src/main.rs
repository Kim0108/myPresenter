//! Builds the drawing engine for the Web app: `ui/web/scene/`, which Flutter copies into its build.
//!
//!     cargo run --release --locked --manifest-path tools/scene/Cargo.toml [folder]
//!
//! Without this folder the Web app still works. It then shows the pictures that the booth sends.
use std::{env, fs, path::{Path, PathBuf}, process::{Command, Stdio, exit}};

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).expect("a folder for the files");
    for file in fs::read_dir(from).expect("the files of the backgrounds").flatten() {
        if file.path().is_file() { fs::copy(file.path(), to.join(file.file_name())).expect("a file of the backgrounds"); }
    }
}

fn main() {
    // Asked when it runs: cargo can keep this program from a checkout in another place.
    let repo = Path::new(&env::var_os("CARGO_MANIFEST_DIR").expect("cargo run")).join("../..").canonicalize().expect("the repository");
    let out = env::args().nth(1).map_or(repo.join("ui/web/scene"), PathBuf::from);
    let target = env::var_os("CARGO_TARGET_DIR").map_or(repo.join("target"), PathBuf::from);
    // Rust for the browser. Without rustup, cargo says what is missing.
    let _ = Command::new("rustup").args(["target", "add", "wasm32-unknown-unknown"]).current_dir(&repo).stderr(Stdio::null()).status();
    let done = Command::new(env::var("CARGO").unwrap_or("cargo".into())).args(["build", "--release", "--locked", "--target", "wasm32-unknown-unknown", "--manifest-path"])
        .arg(repo.join("web/Cargo.toml")).arg("--target-dir").arg(&target).status().expect("cargo");
    if !done.success() { exit(1); }
    if out.exists() { fs::remove_dir_all(&out).expect("the old files away"); }
    fs::create_dir_all(&out).expect("the folder");
    wasm_bindgen_cli_support::Bindgen::new().input_path(target.join("wasm32-unknown-unknown/release/web.wasm")).web(true).expect("a page")
        .typescript(false).generate(&out).expect("the JavaScript around the engine");
    fs::copy(repo.join("web/worker.js"), out.join("worker.js")).expect("worker.js");
    for part in ["objects", "art"] { copy(&repo.join("assets/backgrounds").join(part), &out.join(part)); }
    println!("{}", out.display());
}
