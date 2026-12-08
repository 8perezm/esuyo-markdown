//! Which folders and files the web page may touch.
//!
//! Anything running in the page can call the commands, so they only act on what
//! the user chose outside the page:
//!   * inside a folder chosen in a native dialog, Markdown files only
//!   * a file chosen in the save dialog, whatever its name
//!   * a Markdown file the operating system asked the app to open, and the
//!     Markdown files in its folder or below, to read and write
//!
//! Pictures can also be read from beside a Markdown file chosen on its own.
//!
//! The choices are kept in `access.json` in the app data folder. Only those
//! three add to it; it is not a Markdown file, so `write_file` cannot.

use crate::grants::{is_markdown_name, remember, Grants};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const FILE_NAME: &str = "access.json";
const MAX_FOLDERS: usize = 50;
const MAX_FILES: usize = 200;
/// Each of these brings its folder's Markdown files, so keep fewer.
const MAX_OPENED: usize = 50;

fn grants_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {}", e))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {}", e))?;
    Ok(dir.join(FILE_NAME))
}

/// Read each time, so a dialog choice applies at once.
fn load(app: &AppHandle) -> Grants {
    grants_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn store(app: &AppHandle, grants: &Grants) -> Result<(), String> {
    let json = serde_json::to_string_pretty(grants).map_err(|e| format!("Serialize: {}", e))?;
    fs::write(grants_path(app)?, json).map_err(|e| format!("Write access list: {}", e))
}

/// First start with this list: carry over what earlier versions had open, so
/// recent folders keep working. Runs once, before the page can ask for anything.
pub(crate) fn init(app: &AppHandle, folders: Vec<String>, files: Vec<String>) {
    let Ok(path) = grants_path(app) else {
        return;
    };
    if path.exists() {
        return;
    }
    let mut grants = Grants::default();
    for folder in folders.iter().rev() {
        remember(&mut grants.folders, folder, MAX_FOLDERS);
    }
    for file in files.iter().filter(|f| is_markdown_name(Path::new(f))) {
        remember(&mut grants.files, file, MAX_FILES);
    }
    if let Err(error) = store(app, &grants) {
        eprintln!("{error}");
    }
}

pub(crate) fn grant_folder(app: &AppHandle, folder: &str) -> Result<(), String> {
    let mut grants = load(app);
    remember(&mut grants.folders, folder, MAX_FOLDERS);
    store(app, &grants)
}

pub(crate) fn grant_file(app: &AppHandle, file: &str) -> Result<(), String> {
    let mut grants = load(app);
    remember(&mut grants.files, file, MAX_FILES);
    store(app, &grants)
}

/// For a file the operating system asked to open, and only that.
pub(crate) fn grant_opened(app: &AppHandle, file: &str) -> Result<(), String> {
    let mut grants = load(app);
    remember(&mut grants.files, file, MAX_FILES);
    remember(&mut grants.opened, file, MAX_OPENED);
    store(app, &grants)
}

fn refuse(path: &str) -> String {
    format!("Not in a folder you have opened: {}", path)
}

/// For scanning and watching.
pub(crate) fn check_folder(app: &AppHandle, folder: &str) -> Result<(), String> {
    if load(app).covers(Path::new(folder)) {
        Ok(())
    } else {
        Err(refuse(folder))
    }
}

/// For reading and writing.
pub(crate) fn check_file(app: &AppHandle, file: &str) -> Result<(), String> {
    if load(app).allows_file(Path::new(file)) {
        Ok(())
    } else {
        Err(refuse(file))
    }
}

/// For renaming, duplicating, deleting and restoring.
pub(crate) fn check_change(app: &AppHandle, file: &str) -> Result<(), String> {
    if load(app).allows_changing(Path::new(file)) {
        Ok(())
    } else {
        Err(refuse(file))
    }
}

/// For showing a picture in a document.
pub(crate) fn check_image(app: &AppHandle, path: &str) -> Result<(), String> {
    if load(app).allows_image(Path::new(path)) {
        Ok(())
    } else {
        Err(refuse(path))
    }
}

/// For showing something in the file manager: a folder or a file.
pub(crate) fn check_visible(app: &AppHandle, path: &str) -> Result<(), String> {
    let grants = load(app);
    if grants.covers(Path::new(path)) || grants.allows_file(Path::new(path)) {
        Ok(())
    } else {
        Err(refuse(path))
    }
}
