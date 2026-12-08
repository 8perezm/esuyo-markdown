use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};
use walkdir::WalkDir;

mod access;
mod grants;
mod images;
mod search;
mod snap;
mod watcher;
pub use watcher::{start_watching, stop_watching};
use watcher::{
    forget_path, remember_content, remember_file, remember_removed, SelfWrites, Watchers,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct MarkdownFile {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    /// Last change, in milliseconds since the Unix epoch; 0 when unknown.
    pub modified: u64,
}

/// The set of tabs last open in one root folder. Paths are absolute and
/// normalized to forward slashes. Stored per folder so reopening a project
/// restores its working tabs (and which one was active).
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
pub struct FolderTabs {
    #[serde(default)]
    pub tabs: Vec<String>,
    #[serde(default)]
    pub active: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct AppSettings {
    /// Last opened folders, newest first. Capped to 10.
    #[serde(default)]
    pub recent_folders: Vec<String>,
    /// Tabs last open in each root folder, keyed by normalized folder path.
    #[serde(default)]
    pub folder_tabs: HashMap<String, FolderTabs>,
    /// "system" (follow Windows) | "light" | "dark". Legacy values still load.
    #[serde(default = "default_theme")]
    pub theme: String,
    /// Google Font name for body text
    pub default_font: Option<String>,
    /// Google Font name for headings
    pub header_font: Option<String>,
    /// Google Font name for code
    pub code_font: Option<String>,
    /// Body font size in px
    pub default_font_size: Option<u32>,
    /// Heading font size in px (base, h1 scales from this)
    pub header_font_size: Option<u32>,
    /// Code font size in px
    pub code_font_size: Option<u32>,
    /// UI zoom level as a percentage (100 = normal). Applied on top of the
    /// configured font sizes by Ctrl+wheel / Ctrl++ / Ctrl+- / Ctrl+0.
    #[serde(default = "default_zoom_level")]
    pub zoom_level: u32,
    /// When true, `scan_md_files` honors `.gitignore` and the built-in
    /// ignore list. When false, every `.md`/`.markdown` file in the tree
    /// is returned (so the user can peek at docs in `node_modules/`, etc.).
    /// Defaults to `true` for backward compatibility with existing
    /// `settings.json` files that predate this field.
    #[serde(default = "default_true")]
    pub use_gitignore: bool,
    /// "list" (flat file list) or "tree" (file-explorer style).
    #[serde(default = "default_file_view")]
    pub file_view: String,
    /// Order of the files in the sidebar: "name" or "modified" (newest first).
    #[serde(default = "default_file_sort")]
    pub file_sort: String,
    /// Sidebar width in CSS pixels.
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: u32,
    /// In tree view, include directories that contain no markdown files.
    #[serde(default)]
    pub tree_show_all_dirs: bool,
    /// Automatically save files with unsaved changes in edit mode, once a
    /// minute. Defaults to `true` for backward compatibility with settings
    /// files that predate this field.
    #[serde(default = "default_true")]
    pub auto_save: bool,
    /// UI locale (e.g. "en", "es"). `None` / missing means "follow the OS";
    /// the frontend resolves it via navigator.language. `#[serde(default)]`
    /// keeps existing settings.json files valid.
    #[serde(default)]
    pub locale: Option<String>,
    /// When unsaved edits are written: "after_delay" or "interval".
    #[serde(default = "default_auto_save_mode")]
    pub auto_save_mode: String,
    /// Mode used when a file is opened: "read" or "edit".
    #[serde(default = "default_open_in_mode")]
    pub open_in_mode: String,
    /// Browser spellchecking in the editor.
    #[serde(default)]
    pub spellcheck: bool,
    /// Show the formatting toolbar while editing.
    #[serde(default = "default_true")]
    pub show_formatting_bar: bool,
    /// Rendered page width: "narrow" | "medium" | "wide" | "full".
    #[serde(default = "default_page_width")]
    pub page_width: String,
    /// Initial UI zoom in percent (100 = normal).
    #[serde(default = "default_zoom")]
    pub default_zoom: u32,
    /// Restore each folder's tabs and active tab when it is reopened.
    #[serde(default = "default_true")]
    pub restore_tabs: bool,
    /// Set by "Close folder", so the next start does not reopen it.
    #[serde(default)]
    pub folder_closed: bool,
    /// Marker used for new markdown list items.
    #[serde(default = "default_markdown_bullet")]
    pub markdown_bullet: String,
    /// Marker used for emphasis / italic text.
    #[serde(default = "default_markdown_emphasis")]
    pub markdown_emphasis: String,
    /// Heading style: "atx" (#) or "setext" (underlined).
    #[serde(default = "default_markdown_heading_style")]
    pub markdown_heading_style: String,
}

fn default_true() -> bool {
    true
}

fn default_theme() -> String {
    "system".to_string()
}

fn default_file_view() -> String {
    "list".to_string()
}

fn default_file_sort() -> String {
    "name".to_string()
}

fn default_sidebar_width() -> u32 {
    264
}

fn default_zoom_level() -> u32 {
    100
}

fn default_auto_save_mode() -> String {
    "after_delay".to_string()
}

fn default_open_in_mode() -> String {
    "read".to_string()
}

fn default_page_width() -> String {
    "medium".to_string()
}

fn default_zoom() -> u32 {
    100
}

fn default_markdown_bullet() -> String {
    "-".to_string()
}

fn default_markdown_emphasis() -> String {
    "*".to_string()
}

fn default_markdown_heading_style() -> String {
    "atx".to_string()
}

/// Forward slashes are used for all paths handed to the frontend so they can
/// be compared with markdown link targets regardless of the host OS.
pub(crate) fn normalize_forward_slashes(path: &str) -> String {
    path.replace('\\', "/")
}

// ── Built-in ignore list ────────────────────────────────────────────────────

pub(crate) const BUILTIN_IGNORE_DIRS: &[&str] = &[
    "node_modules", ".git", ".svn", ".hg", "dist", "build", "out", "target",
    ".next", ".nuxt", ".svelte-kit", ".cache", ".parcel-cache", ".turbo",
    ".vercel", ".netlify", "coverage", ".vscode", ".idea", "__pycache__",
    ".pytest_cache", ".mypy_cache", "venv", ".venv", "env", "vendor",
    "Pods", ".gradle", ".terraform", ".expo",
];

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {}", e))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {}", e))?;
    Ok(dir.join("settings.json"))
}

/// Opens a native folder dialog and returns the selected folder path. The
/// choice is what lets the file commands work inside it.
#[tauri::command]
async fn pick_folder(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    title: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::{DialogExt, FilePath};

    let (tx, rx) = std::sync::mpsc::channel();

    let mut dialog = app.dialog().file().set_parent(&window);
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }
    dialog.pick_folder(move |path| {
        let _ = tx.send(path);
    });

    match rx.recv().map_err(|e| format!("Dialog error: {}", e))? {
        Some(FilePath::Path(path)) => {
            let folder = path.to_string_lossy().to_string();
            access::grant_folder(&app, &folder)?;
            Ok(Some(folder))
        }
        Some(_) => Ok(None),
        None => Ok(None),
    }
}

/// Returns the app's settings (creates defaults if missing).
#[tauri::command]
fn get_settings(app: tauri::AppHandle) -> Result<AppSettings, String> {
    let path = settings_path(&app)?;
    if !path.exists() {
        // Deserializing "{}" applies every #[serde(default)] / default_fn, so a
        // fresh install gets the same defaults as an old file that is missing
        // the new fields. Derived Default would yield "", 0 and false.
        return serde_json::from_str("{}").map_err(|e| format!("Default settings: {}", e));
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Read settings: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Parse settings: {}", e))
}

/// Persists the app's settings to disk.
#[tauri::command]
fn save_settings(app: tauri::AppHandle, settings: AppSettings) -> Result<(), String> {
    let path = settings_path(&app)?;
    let mut settings = settings;
    // Normalize path separators and dedupe, cap to 10
    let mut seen = HashSet::new();
    for p in &mut settings.recent_folders {
        *p = p.replace('\\', "/");
    }
    settings.recent_folders.retain(|p| seen.insert(p.clone()));
    settings.recent_folders.truncate(10);

    // Normalize per-folder tab paths, cap each list, and drop entries for
    // folders that are no longer in the recent list so this map cannot grow
    // without bound.
    let mut normalized_tabs = HashMap::new();
    for (folder, mut entry) in std::mem::take(&mut settings.folder_tabs) {
        let key = folder.replace('\\', "/");
        for p in &mut entry.tabs {
            *p = p.replace('\\', "/");
        }
        entry.tabs.truncate(30);
        if let Some(active) = &mut entry.active {
            *active = active.replace('\\', "/");
        }
        normalized_tabs.insert(key, entry);
    }
    let allowed: HashSet<String> = settings.recent_folders.iter().cloned().collect();
    normalized_tabs.retain(|folder, _| allowed.contains(folder));
    settings.folder_tabs = normalized_tabs;

    let json =
        serde_json::to_string_pretty(&settings).map_err(|e| format!("Serialize: {}", e))?;
    fs::write(&path, json).map_err(|e| format!("Write settings: {}", e))?;
    Ok(())
}

/// Loads .gitignore patterns from the folder root, if present.
pub(crate) fn load_gitignore(root: &Path) -> Vec<String> {
    let gi = root.join(".gitignore");
    if !gi.exists() {
        return Vec::new();
    }
    fs::read_to_string(&gi)
        .map(|s| {
            s.lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty() && !l.starts_with('#'))
                .map(String::from)
                .collect()
        })
        .unwrap_or_default()
}

/// Naïve .gitignore-style matcher (supports `name`, `name/`, `**/name`, leading `/`).
fn is_ignored(rel: &str, name: &str, patterns: &[String]) -> bool {
    if BUILTIN_IGNORE_DIRS
        .iter()
        .any(|d| d.eq_ignore_ascii_case(name))
    {
        return true;
    }
    let rel_posix = rel.replace('\\', "/");
    for raw in patterns {
        let pat = raw.trim_end_matches('/');
        if pat.is_empty() {
            continue;
        }
        let mut p = pat;
        let anchored = p.starts_with('/');
        if anchored {
            p = &p[1..];
        }
        let p = p.trim_end_matches('/');
        if p == name {
            return true;
        }
        if let Some(rest) = p.strip_prefix("**/") {
            if rest == name || p == rest {
                return true;
            }
        }
        if !anchored && rel_posix.split('/').any(|seg| seg == p) {
            return true;
        }
        if !p.contains('/') && p == name {
            return true;
        }
    }
    false
}

/// Returns true when a directory path is excluded by the built-in ignore
/// list or the loaded `.gitignore` patterns. Shared by the scanner and the
/// file watcher so both agree on what exists.
pub(crate) fn is_ignored_dir(
    path: &Path,
    root: &Path,
    use_gitignore: bool,
    ignore_patterns: &[String],
) -> bool {
    if !use_gitignore {
        return false;
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy();
    is_ignored(&rel, &name, ignore_patterns)
}

/// Shared entry filter. Both the file scan and the directory scan use this
/// so the flat list and the tree view always agree on what exists.
fn should_visit(
    entry: &walkdir::DirEntry,
    root: &Path,
    use_gitignore: bool,
    ignore_patterns: &[String],
) -> bool {
    if !use_gitignore || entry.depth() == 0 {
        return true;
    }
    if !entry.file_type().is_dir() {
        return true;
    }
    !is_ignored_dir(entry.path(), root, use_gitignore, ignore_patterns)
}

/// Recursively scans a directory for markdown (.md) files.
/// When `use_gitignore` is true, honors `.gitignore` patterns and a
/// built-in ignore list. When false, returns every markdown file
/// regardless of ignore rules.
#[tauri::command]
fn scan_md_files(
    app: tauri::AppHandle,
    folder_path: &str,
    use_gitignore: bool,
) -> Result<Vec<MarkdownFile>, String> {
    access::check_folder(&app, folder_path)?;
    list_markdown(folder_path, use_gitignore)
}

/// The files of a folder, as both the sidebar and the search see them.
fn list_markdown(folder_path: &str, use_gitignore: bool) -> Result<Vec<MarkdownFile>, String> {
    let root = Path::new(folder_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Directory not found: {}", folder_path));
    }

    // Only read .gitignore from disk when the user wants ignore rules
    // applied. Avoids needless IO when the toggle is off.
    let ignore_patterns = if use_gitignore {
        load_gitignore(root)
    } else {
        Vec::new()
    };
    let mut files: Vec<MarkdownFile> = Vec::new();

    for entry in WalkDir::new(folder_path)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| should_visit(e, root, use_gitignore, &ignore_patterns))
        .filter_map(|e| e.ok())
    {
        let entry_path = entry.path();
        if !entry_path.is_file() {
            continue;
        }
        if let Some(ext) = entry_path.extension() {
            if ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown") {
                let abs_path = entry_path.to_string_lossy().to_string();
                // Emit forward slashes so the relative path is stable across
                // platforms and can be compared with markdown link targets.
                let relative = entry_path
                    .strip_prefix(folder_path)
                    .unwrap_or(entry_path)
                    .to_string_lossy()
                    .replace('\\', "/");
                let name = entry_path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();

                let modified = entry
                    .metadata()
                    .ok()
                    .and_then(|meta| meta.modified().ok())
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |age| age.as_millis() as u64);

                files.push(MarkdownFile {
                    name,
                    path: abs_path,
                    relative_path: relative,
                    modified,
                });
            }
        }
    }

    files.sort_by(|a, b| a.relative_path.to_lowercase().cmp(&b.relative_path.to_lowercase()));

    Ok(files)
}

#[derive(Debug, Serialize)]
pub struct FileHits {
    pub path: String,
    pub relative_path: String,
    pub hits: Vec<search::Hit>,
}

#[derive(Debug, Serialize)]
pub struct SearchResults {
    pub files: Vec<FileHits>,
    /// Some matches were left out.
    pub truncated: bool,
}

const SEARCH_HITS_PER_FILE: usize = 20;
const SEARCH_HITS_TOTAL: usize = 500;
const SEARCH_MAX_BYTES: u64 = 5_000_000;

/// Searches the text of every file the sidebar would list, ignoring case.
#[tauri::command]
async fn search_files(
    app: tauri::AppHandle,
    folder_path: String,
    query: String,
    use_gitignore: bool,
) -> Result<SearchResults, String> {
    access::check_folder(&app, &folder_path)?;
    // Reading a large folder must not hold up the window.
    tauri::async_runtime::spawn_blocking(move || {
        search_folder(&folder_path, &query.to_lowercase(), use_gitignore)
    })
    .await
    .map_err(|e| format!("Search failed: {}", e))?
}

fn search_folder(folder: &str, needle: &str, use_gitignore: bool) -> Result<SearchResults, String> {
    let mut results = SearchResults { files: Vec::new(), truncated: false };
    let mut total = 0;
    for file in list_markdown(folder, use_gitignore)? {
        if total == SEARCH_HITS_TOTAL {
            results.truncated = true;
            break;
        }
        let small = fs::metadata(&file.path).is_ok_and(|m| m.len() <= SEARCH_MAX_BYTES);
        // Unreadable and non-UTF-8 files cannot be opened here either.
        let Some(text) = small.then(|| fs::read_to_string(&file.path).ok()).flatten() else {
            continue;
        };
        let limit = SEARCH_HITS_PER_FILE.min(SEARCH_HITS_TOTAL - total);
        let (hits, more) = search::find_lines(&text, needle, limit);
        results.truncated |= more;
        if !hits.is_empty() {
            total += hits.len();
            results.files.push(FileHits {
                path: file.path,
                relative_path: file.relative_path,
                hits,
            });
        }
    }
    Ok(results)
}

/// Files the operating system asked the app to open, until the page takes them.
#[derive(Default)]
struct LaunchFiles(Mutex<Vec<String>>);

impl LaunchFiles {
    fn add(&self, files: Vec<String>) {
        if let Ok(mut waiting) = self.0.lock() {
            waiting.extend(files);
        }
    }
}

/// Hands over those files and lets the page read and write them and the
/// Markdown files beside them. Only the operating system can fill this list.
#[tauri::command]
fn take_launch_files(app: tauri::AppHandle, waiting: State<'_, LaunchFiles>) -> Vec<String> {
    let files = waiting
        .0
        .lock()
        .map(|mut files| std::mem::take(&mut *files))
        .unwrap_or_default();
    files
        .into_iter()
        .filter(|file| access::grant_opened(&app, file).is_ok())
        .collect()
}

/// Lists every directory under a folder as a relative path, using the same
/// ignore rules as `scan_md_files`. Needed by the tree view's "all folders"
/// mode; directories with no markdown files are included here.
#[tauri::command]
fn scan_dirs(
    app: tauri::AppHandle,
    folder_path: &str,
    use_gitignore: bool,
) -> Result<Vec<String>, String> {
    access::check_folder(&app, folder_path)?;
    let root = Path::new(folder_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Directory not found: {}", folder_path));
    }

    let ignore_patterns = if use_gitignore {
        load_gitignore(root)
    } else {
        Vec::new()
    };
    let mut dirs: Vec<String> = Vec::new();

    for entry in WalkDir::new(folder_path)
        .follow_links(true)
        .into_iter()
        .filter_entry(|e| should_visit(e, root, use_gitignore, &ignore_patterns))
        .filter_map(|e| e.ok())
    {
        if entry.depth() == 0 || !entry.file_type().is_dir() {
            continue;
        }
        let relative = entry
            .path()
            .strip_prefix(folder_path)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        dirs.push(relative);
    }

    dirs.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    Ok(dirs)
}

/// Reads the content of a file at the given absolute path.
#[tauri::command]
fn read_file(app: tauri::AppHandle, file_path: &str) -> Result<String, String> {
    access::check_file(&app, file_path)?;
    let path = Path::new(file_path);
    if !path.exists() || !path.is_file() {
        return Err(format!("File not found: {}", file_path));
    }

    fs::read_to_string(path).map_err(|e| format!("Failed to read file: {}", e))
}

/// Larger pictures are not loaded or saved.
const MAX_IMAGE_BYTES: u64 = 50_000_000;

/// The bytes of a picture shown in a document.
#[tauri::command]
async fn read_image(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    access::check_image(&app, &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let size = fs::metadata(&path)
            .map_err(|e| format!("Failed to read picture: {}", e))?
            .len();
        if size > MAX_IMAGE_BYTES {
            return Err(format!("Picture is too large: {}", path));
        }
        fs::read(&path)
            .map(tauri::ipc::Response::new)
            .map_err(|e| format!("Failed to read picture: {}", e))
    })
    .await
    .map_err(|e| format!("Failed to read picture: {}", e))?
}

/// Saves a pasted or dropped picture beside a document and returns the name
/// used. The body is the picture; the headers name the document and the file.
#[tauri::command]
fn save_image(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .and_then(images::percent_decode)
            .ok_or_else(|| format!("Missing header: {}", name))
    };
    let document = header("x-document")?;
    access::check_file(&app, &document)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("The picture must be sent as bytes".into());
    };
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("Picture is too large".into());
    }
    let folder = Path::new(&document)
        .parent()
        .ok_or_else(|| "The document has no folder".to_string())?;
    images::write_new(folder, &header("x-name")?, bytes)
}

/// After Save As to another folder: copies the pictures the document shows to
/// the same places beside the new file. Returns those that could not be.
#[tauri::command]
fn copy_images(
    app: tauri::AppHandle,
    from: String,
    to: String,
    pictures: Vec<String>,
) -> Result<Vec<String>, String> {
    access::check_file(&app, &from)?;
    access::check_file(&app, &to)?;
    let (Some(source), Some(target)) = (Path::new(&from).parent(), Path::new(&to).parent()) else {
        return Err("The document has no folder".into());
    };
    Ok(pictures
        .into_iter()
        .filter(|picture| {
            if !images::is_inner_path(picture) {
                return true;
            }
            let file = source.join(picture);
            // A link that was already broken is not a failure to copy.
            if !file.is_file() {
                return false;
            }
            let allowed = file
                .to_str()
                .is_some_and(|path| access::check_image(&app, path).is_ok())
                && fs::metadata(&file).is_ok_and(|m| m.len() <= MAX_IMAGE_BYTES);
            !allowed || !images::copy_new(&file, &target.join(picture))
        })
        .collect())
}

/// Writes content to a file at the given absolute path.
#[tauri::command]
fn write_file(
    app: tauri::AppHandle,
    file_path: &str,
    content: &str,
    writes: State<'_, SelfWrites>,
) -> Result<(), String> {
    access::check_file(&app, file_path)?;
    let path = Path::new(file_path);
    fs::write(path, content).map_err(|e| format!("Failed to write file: {}", e))?;
    // The watcher will see this write; remember the exact bytes so it stays
    // silent instead of reporting the file as changed on disk.
    remember_content(path, content, &writes);
    Ok(())
}

/// Moves a file to the OS Recycle Bin / Trash.
#[tauri::command]
fn delete_file(
    app: tauri::AppHandle,
    file_path: &str,
    writes: State<'_, SelfWrites>,
) -> Result<(), String> {
    access::check_change(&app, file_path)?;
    let path = Path::new(file_path);
    if !path.exists() || !path.is_file() {
        return Err(format!("File not found: {}", file_path));
    }
    trash::delete(path).map_err(|e| format!("Failed to move file to trash: {}", e))?;
    remember_removed(path, &writes);
    Ok(())
}

/// Renames (or moves) a file from one absolute path to another.
#[tauri::command]
fn rename_file(
    app: tauri::AppHandle,
    from: &str,
    to: &str,
    writes: State<'_, SelfWrites>,
) -> Result<(), String> {
    let from = from.trim();
    let to = to.trim();
    if from.is_empty() || to.is_empty() {
        return Err("Both the source and destination paths are required".into());
    }
    access::check_change(&app, from)?;
    access::check_change(&app, to)?;
    let from_normalized = normalize_forward_slashes(from);
    let to_normalized = normalize_forward_slashes(to);
    if from_normalized == to_normalized {
        return Err("Source and destination are the same file".into());
    }
    let source = Path::new(from);
    if !source.exists() {
        return Err(format!("File not found: {}", from));
    }
    let destination = Path::new(to);
    let name = destination
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "The destination file name is not valid UTF-8".to_string())?;
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension != "md" && extension != "markdown" {
        return Err("A markdown file must keep a .md extension".into());
    }
    let stem = name.split('.').next().unwrap_or(name).trim_end_matches([' ', '.']);
    if cfg!(target_os = "windows") {
        let upper = stem.to_ascii_uppercase();
        let device = upper.split('.').next().unwrap_or(&upper);
        let numeric = device.len() == 4
            && (device.starts_with("COM") || device.starts_with("LPT"))
            && device.as_bytes()[3].is_ascii_digit()
            && device.as_bytes()[3] != b'0';
        if ["CON", "PRN", "AUX", "NUL"].contains(&device) || numeric {
            return Err("That file name is reserved on Windows".into());
        }
    }
    // A case-only rename is legitimate. On case-insensitive filesystems the
    // destination "exists" (it is the source), so go through a temporary name.
    let case_only = from_normalized.eq_ignore_ascii_case(&to_normalized);
    if destination.exists() && !case_only {
        return Err(format!("A file or folder already exists at: {}", to));
    }
    if case_only {
        let parent = destination.parent().unwrap_or_else(|| Path::new(""));
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp = parent.join(format!(".esuyo-rename-{}-{}", std::process::id(), stamp));
        fs::rename(source, &temp).map_err(|e| format!("Failed to rename file: {}", e))?;
        if let Err(e) = fs::rename(&temp, destination) {
            let _ = fs::rename(&temp, source);
            return Err(format!("Failed to rename file: {}", e));
        }
    } else {
        fs::rename(source, destination).map_err(|e| format!("Failed to rename file: {}", e))?;
    }
    // Silence both the removal of the old path and the creation of the new one.
    forget_path(source, &writes);
    remember_removed(source, &writes);
    remember_file(destination, &writes);
    Ok(())
}

/// Copies a file next to itself as "name copy.md", "name copy 2.md", etc.,
/// keeping the original extension. Returns the new absolute path.
#[tauri::command]
fn duplicate_file(
    app: tauri::AppHandle,
    path: &str,
    writes: State<'_, SelfWrites>,
) -> Result<String, String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("A file path is required".into());
    }
    access::check_change(&app, path)?;
    let source = PathBuf::from(path);
    if !source.is_file() {
        return Err(format!("File not found: {}", path));
    }
    let absolute = if source.is_absolute() {
        source.clone()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("Failed to resolve current directory: {}", e))?
            .join(&source)
    };
    let parent = absolute.parent().unwrap_or_else(|| Path::new(""));
    let file_name = absolute
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "The file name is not valid UTF-8".to_string())?;
    let stem = absolute
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name);
    let extension = absolute
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let suffix = if extension.is_empty() {
        String::new()
    } else {
        format!(".{}", extension)
    };
    let copy_name = |number: usize| {
        if number == 1 {
            format!("{} copy{}", stem, suffix)
        } else {
            format!("{} copy {}{}", stem, number, suffix)
        }
    };

    let mut candidate = parent.join(copy_name(1));
    let mut number = 2;
    while candidate.exists() {
        candidate = parent.join(copy_name(number));
        number += 1;
    }
    fs::copy(&source, &candidate).map_err(|e| format!("Failed to duplicate file: {}", e))?;
    remember_file(&candidate, &writes);
    Ok(normalize_forward_slashes(&candidate.to_string_lossy()))
}

/// Reveals a file in the OS file manager. Failures to spawn the file manager
/// are reported, but a non-zero exit code is not (explorer.exe in particular
/// returns one even when it handled the request).
#[tauri::command]
fn reveal_in_explorer(app: tauri::AppHandle, path: &str) -> Result<(), String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("A file path is required".into());
    }
    access::check_visible(&app, path)?;
    show_in_file_manager(path)
}

#[cfg(target_os = "windows")]
fn show_in_file_manager(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    // Explorer parses its own command line and expects quotes around the path
    // only. `arg` would quote and escape the whole switch, which makes
    // Explorer open a default folder instead.
    let windows_path = path.replace('/', "\\");
    std::process::Command::new("explorer")
        .raw_arg(format!("/select,\"{}\"", windows_path))
        .spawn()
        .map_err(|e| format!("Failed to open File Explorer: {}", e))?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn show_in_file_manager(path: &str) -> Result<(), String> {
    let status = std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .status()
        .map_err(|e| format!("Failed to reveal file in Finder: {}", e))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "Failed to reveal file in Finder (exit code {:?})",
            status.code()
        ))
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn show_in_file_manager(path: &str) -> Result<(), String> {
    let parent = Path::new(path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let status = std::process::Command::new("xdg-open")
        .arg(parent)
        .status()
        .map_err(|e| format!("Failed to open the file manager: {}", e))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "Failed to open the file manager (exit code {:?})",
            status.code()
        ))
    }
}

/// Whether `restore_from_trash` works here, so the frontend knows if it can
/// offer Undo after a delete or has to ask first.
#[tauri::command]
fn trash_restore_supported() -> bool {
    cfg!(any(target_os = "windows", target_os = "linux"))
}

/// Finds a file in the OS trash by its original path (falling back to its
/// file name) and restores it to that location.
#[tauri::command]
#[cfg(any(target_os = "windows", target_os = "linux"))]
fn restore_from_trash(
    app: tauri::AppHandle,
    original_path: &str,
    writes: State<'_, SelfWrites>,
) -> Result<(), String> {
    let target = original_path.trim();
    if target.is_empty() {
        return Err("An original file path is required".into());
    }
    access::check_change(&app, target)?;
    let normalized_target = normalize_forward_slashes(target)
        .trim_end_matches('/')
        .to_string();

    let items = trash::os_limited::list()
        .map_err(|e| format!("Failed to list items in the Recycle Bin: {}", e))?;

    let mut matches: Vec<trash::TrashItem> = items
        .iter()
        .filter(|item| {
            let origin = normalize_forward_slashes(&item.original_path().to_string_lossy());
            origin
                .trim_end_matches('/')
                .eq_ignore_ascii_case(&normalized_target)
        })
        .cloned()
        .collect();

    if matches.is_empty() {
        // Only fall back to a name match within the same parent folder. Restoring
        // every item with that name from anywhere would overwrite unrelated files.
        if let Some(file_name) = Path::new(target).file_name().and_then(|n| n.to_str()) {
            let parent = Path::new(target).parent();
            matches = items
                .iter()
                .filter(|item| item.name.eq_ignore_ascii_case(file_name))
                .filter(|item| {
                    parent
                        .map(|p| {
                            normalize_forward_slashes(&item.original_parent.to_string_lossy())
                                .eq_ignore_ascii_case(&normalize_forward_slashes(&p.to_string_lossy()))
                        })
                        .unwrap_or(false)
                })
                .cloned()
                .collect();
        }
    }

    if matches.is_empty() {
        return Err(format!(
            "File not found in the Recycle Bin: {}",
            original_path
        ));
    }

    // Restore exactly one item, the most recently deleted. Restoring several
    // items that share an original path fails with RestoreTwins anyway.
    matches.sort_by_key(|item| item.time_deleted);
    let item = matches.pop().unwrap();
    trash::os_limited::restore_all(vec![item])
        .map_err(|e| format!("Failed to restore file from the Recycle Bin: {}", e))?;
    remember_file(Path::new(&normalized_target), &writes);
    Ok(())
}

#[tauri::command]
#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn restore_from_trash(
    original_path: &str,
    _writes: State<'_, SelfWrites>,
) -> Result<(), String> {
    let _ = original_path;
    Err("Restoring from the Recycle Bin is not supported on this platform".into())
}

/// Opens a save dialog and returns the selected file path, which the file
/// commands may then use.
#[tauri::command]
async fn pick_save_file(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    default_path: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::{DialogExt, FilePath};

    let (tx, rx) = std::sync::mpsc::channel();

    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Markdown", &["md", "markdown"]);
    if let Some(suggested) = default_path {
        // Rebuilt from its parts: the Windows dialog rejects forward slashes.
        let suggested: PathBuf = Path::new(&suggested).components().collect();
        if let Some(name) = suggested.file_name() {
            dialog = dialog.set_file_name(name.to_string_lossy());
        }
        if let Some(folder) = suggested.parent().filter(|p| p.is_dir()) {
            dialog = dialog.set_directory(folder);
        }
    }
    dialog.save_file(move |path| {
        let _ = tx.send(path);
    });

    match rx.recv().map_err(|e| format!("Dialog error: {}", e))? {
        Some(FilePath::Path(path)) => {
            let file = path.to_string_lossy().to_string();
            access::grant_file(&app, &file)?;
            Ok(Some(file))
        }
        Some(_) => Ok(None),
        None => Ok(None),
    }
}

/// Returns the application version baked into the binary at compile time.
#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(Watchers::default())
        .manage(SelfWrites::default())
        .manage(LaunchFiles::default())
        .setup(|app| {
            // Earlier versions kept no access list: start from what was open.
            let previous = get_settings(app.handle().clone()).unwrap_or_else(|_| {
                serde_json::from_str("{}").expect("default settings")
            });
            let open_files = previous
                .folder_tabs
                .values()
                .flat_map(|entry| entry.tabs.iter().cloned())
                .collect();
            access::init(app.handle(), previous.recent_folders, open_files);
            // Windows and Linux name a double-clicked file on the command line.
            let cwd = std::env::current_dir().unwrap_or_default();
            app.state::<LaunchFiles>()
                .add(grants::markdown_arguments(std::env::args_os().skip(1), &cwd));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_folder,
            scan_md_files,
            scan_dirs,
            search_files,
            take_launch_files,
            read_file,
            read_image,
            save_image,
            copy_images,
            write_file,
            delete_file,
            rename_file,
            duplicate_file,
            reveal_in_explorer,
            restore_from_trash,
            trash_restore_supported,
            pick_save_file,
            get_settings,
            save_settings,
            get_app_version,
            start_watching,
            stop_watching,
            snap::set_maximize_button_bounds
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // macOS sends an event instead, also while the app is running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                use tauri::Emitter;
                let files = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter_map(|path| grants::markdown_file(&path))
                    .collect();
                app.state::<LaunchFiles>().add(files);
                let _ = app.emit("open-files", ());
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
