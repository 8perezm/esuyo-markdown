//! Filesystem watching for the currently open folder.
//!
//! A single debounced watcher forwards a small set of events to the frontend:
//!   * `folder-changed` — the folder's structure changed, rescan it
//!   * `file-changed`   — a markdown file's contents changed on disk
//!   * `file-removed`   — a markdown file disappeared from disk
//!
//! Writes made through the app itself are recorded in `SelfWrites` so the
//! resulting filesystem events do not echo back as "changed on disk" notices.

use crate::{is_ignored_dir, load_gitignore, normalize_forward_slashes};
use notify::{
    event::{CreateKind, EventKind, ModifyKind, RemoveKind},
    RecommendedWatcher, RecursiveMode,
};
use notify_debouncer_full::{
    new_debouncer, DebounceEventResult, DebouncedEvent, Debouncer, RecommendedCache,
};
use serde::Serialize;
use std::{
    collections::{hash_map::DefaultHasher, HashMap},
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

/// The one watcher for the open folder. `None` means nothing is being watched.
#[derive(Default)]
pub struct Watchers(pub Mutex<Option<Debouncer<RecommendedWatcher, RecommendedCache>>>);

/// A single write performed by the app, used to silence its own filesystem
/// events. `hash == SELF_WRITE_REMOVED` marks a path the app deliberately
/// removed or renamed away (there is no file left to hash).
pub struct SelfWrite {
    pub at: Instant,
    pub hash: u64,
}

/// Tauri-injected state shared by the file commands and the watcher callback.
pub type SelfWrites = Arc<Mutex<HashMap<PathBuf, SelfWrite>>>;

const SELF_WRITE_TTL: Duration = Duration::from_secs(5);
const SELF_WRITE_PRUNE_AFTER: Duration = Duration::from_secs(10);
const SELF_WRITE_REMOVED: u64 = u64::MAX;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderChangedPayload {
    pub folder: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEventPayload {
    pub folder: String,
    pub path: String,
    pub relative_path: String,
}

// ── Self-write bookkeeping ──────────────────────────────────────────────────

/// Keys are normalized to forward slashes (and lowercased on case-insensitive
/// platforms) so a path from a notify event matches the one a command stored.
fn state_key(path: &Path) -> PathBuf {
    let normalized = normalize_forward_slashes(&path.to_string_lossy());
    if cfg!(target_os = "windows") || cfg!(target_os = "macos") {
        PathBuf::from(normalized.to_lowercase())
    } else {
        PathBuf::from(normalized)
    }
}

pub(crate) fn hash_bytes(bytes: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    hasher.finish()
}

fn hash_file(path: &Path) -> Option<u64> {
    fs::read(path).ok().map(|bytes| hash_bytes(&bytes))
}

fn remember_write(path: &Path, hash: u64, writes: &SelfWrites) {
    let mut map = writes.lock().unwrap_or_else(|e| e.into_inner());
    map.insert(
        state_key(path),
        SelfWrite {
            at: Instant::now(),
            hash,
        },
    );
}

/// Remembers the exact bytes the app just wrote.
pub(crate) fn remember_content(path: &Path, content: &str, writes: &SelfWrites) {
    remember_write(path, hash_bytes(content.as_bytes()), writes);
}

/// Remembers a path the app created, copied or restored (hash read from disk).
pub(crate) fn remember_file(path: &Path, writes: &SelfWrites) {
    match hash_file(path) {
        Some(hash) => remember_write(path, hash, writes),
        None => forget_path(path, writes),
    }
}

/// Remembers that the app deleted or renamed away a path.
pub(crate) fn remember_removed(path: &Path, writes: &SelfWrites) {
    remember_write(path, SELF_WRITE_REMOVED, writes);
}

pub(crate) fn forget_path(path: &Path, writes: &SelfWrites) {
    let mut map = writes.lock().unwrap_or_else(|e| e.into_inner());
    map.remove(&state_key(path));
}

/// True when the event path was just touched by the app itself. Entries older
/// than 10 seconds are pruned on every check; a hash only suppresses for 5
/// seconds and only while the file on disk still has the recorded content.
pub(crate) fn is_self_write(path: &Path, writes: &SelfWrites) -> bool {
    let now = Instant::now();
    let mut map = writes.lock().unwrap_or_else(|e| e.into_inner());
    map.retain(|_, entry| now.duration_since(entry.at) < SELF_WRITE_PRUNE_AFTER);

    let key = state_key(path);
    let entry = match map.get(&key) {
        Some(entry) => SelfWrite {
            at: entry.at,
            hash: entry.hash,
        },
        None => return false,
    };
    if now.duration_since(entry.at) > SELF_WRITE_TTL {
        map.remove(&key);
        return false;
    }
    if entry.hash == SELF_WRITE_REMOVED {
        // A removal marker only applies while the path is still gone.
        return !path.exists();
    }
    match hash_file(path) {
        Some(hash) if hash == entry.hash => true,
        _ => {
            map.remove(&key);
            false
        }
    }
}

// ── Event helpers ───────────────────────────────────────────────────────────

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .map(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
        .unwrap_or(false)
}

fn is_gitignore(path: &Path) -> bool {
    path.file_name().and_then(|n| n.to_str()) == Some(".gitignore")
}

/// True when the path is, or lies in, a directory excluded by the ignore rules
/// the scanner uses. Like the scanner, the rules only filter directories.
fn is_ignored_path(
    path: &Path,
    root: &Path,
    use_gitignore: bool,
    patterns: &[String],
    hide_hidden_folders: bool,
) -> bool {
    for ancestor in path.ancestors() {
        if ancestor == root {
            break;
        }
        // A file is never filtered by its own name. A removed one can only be
        // told apart from a folder by its extension.
        if ancestor == path && (is_markdown(path) || path.is_file()) {
            continue;
        }
        if ancestor.starts_with(root)
            && is_ignored_dir(ancestor, root, use_gitignore, patterns, hide_hidden_folders)
        {
            return true;
        }
    }
    false
}

fn relative_path(path: &Path, root: &Path) -> String {
    normalize_forward_slashes(&path.strip_prefix(root).unwrap_or(path).to_string_lossy())
}

fn emit_folder_changed(app: &AppHandle, root: &Path) {
    let _ = app.emit(
        "folder-changed",
        FolderChangedPayload {
            folder: normalize_forward_slashes(&root.to_string_lossy()),
        },
    );
}

fn emit_file_event(app: &AppHandle, root: &Path, path: &Path, name: &str) {
    let payload = FileEventPayload {
        folder: normalize_forward_slashes(&root.to_string_lossy()),
        path: normalize_forward_slashes(&path.to_string_lossy()),
        relative_path: relative_path(path, root),
    };
    let _ = app.emit(name, payload);
}

/// Classifies one debounced event and emits the corresponding frontend events.
fn handle_event(
    app: &AppHandle,
    root: &Path,
    use_gitignore: bool,
    patterns: &[String],
    hide_hidden_folders: bool,
    writes: &SelfWrites,
    event: DebouncedEvent,
) {
    if event.need_rescan() {
        emit_folder_changed(app, root);
        return;
    }

    let mut folder_changed = false;
    let mut gitignore_changed = false;
    let mut changed: Vec<PathBuf> = Vec::new();
    let mut removed: Vec<PathBuf> = Vec::new();

    for path in &event.paths {
        if path == root || !path.starts_with(root) {
            continue;
        }
        if is_self_write(path, writes) {
            continue;
        }
        if is_ignored_path(path, root, use_gitignore, patterns, hide_hidden_folders) {
            continue;
        }
        if is_gitignore(path) {
            // Ignore rules may have changed: rescan, but don't emit file events.
            gitignore_changed = true;
            continue;
        }

        match event.kind {
            // Reads and unknown/meta events carry no useful information.
            EventKind::Access(_) | EventKind::Any | EventKind::Other => {}

            EventKind::Create(CreateKind::Folder) => folder_changed = true,
            EventKind::Create(_) => {
                if is_markdown(path) {
                    folder_changed = true;
                }
            }

            EventKind::Remove(RemoveKind::Folder) => folder_changed = true,
            EventKind::Remove(_) => {
                if is_markdown(path) {
                    folder_changed = true;
                    if !removed.contains(path) {
                        removed.push(path.clone());
                    }
                }
            }

            EventKind::Modify(ModifyKind::Name(_)) => {
                folder_changed = true;
                // A rename can arrive as one event with the old and new paths.
                // Existence tells them apart without relying on their order.
                if is_markdown(path) {
                    if path.exists() {
                        if !changed.contains(path) {
                            changed.push(path.clone());
                        }
                    } else if !removed.contains(path) {
                        removed.push(path.clone());
                    }
                }
            }

            EventKind::Modify(_) => {
                if is_markdown(path) && !changed.contains(path) {
                    changed.push(path.clone());
                }
            }
        }
    }

    if gitignore_changed {
        folder_changed = true;
        changed.clear();
        removed.clear();
    }
    if folder_changed {
        emit_folder_changed(app, root);
    }
    for path in removed {
        emit_file_event(app, root, &path, "file-removed");
    }
    for path in changed {
        emit_file_event(app, root, &path, "file-changed");
    }
}

// ── Commands ────────────────────────────────────────────────────────────────

/// Takes the current watcher out of state, releases the lock, then stops it.
/// `Debouncer::stop` can wait for the event thread, so no lock is held while
/// it runs.
fn stop_existing(watchers: &Watchers) {
    let previous = {
        let mut guard = watchers.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.take()
    };
    if let Some(watcher) = previous {
        watcher.stop();
    }
}

/// Starts (or replaces) the watcher for `folder_path`.
///
/// The blocking setup (stopping the old watcher and walking the tree) runs on
/// a blocking thread so opening a large folder cannot stall the UI.
#[tauri::command]
pub async fn start_watching(
    app: AppHandle,
    folder_path: String,
    use_gitignore: bool,
    hide_hidden_folders: Option<bool>,
) -> Result<(), String> {
    crate::access::check_folder(&app, &folder_path)?;
    let hide_hidden_folders = hide_hidden_folders.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        let watchers = app.state::<Watchers>();
        let writes = app.state::<SelfWrites>();
        start_watching_sync(
            &app,
            &folder_path,
            use_gitignore,
            hide_hidden_folders,
            &watchers,
            &writes,
        )
    })
    .await
    .map_err(|e| format!("Watcher task failed: {}", e))?
}

fn start_watching_sync(
    app: &AppHandle,
    folder_path: &str,
    use_gitignore: bool,
    hide_hidden_folders: bool,
    watchers: &Watchers,
    writes: &SelfWrites,
) -> Result<(), String> {
    let root = PathBuf::from(folder_path);
    if !root.is_dir() {
        return Err(format!("Directory not found: {}", folder_path));
    }

    stop_existing(watchers);
    // The previous folder is unwatched from here on; if registering the new
    // watch fails, its fresh mark must not survive either.
    crate::note_watching_stopped(app);
    writes
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();

    let initial_patterns = if use_gitignore {
        load_gitignore(&root)
    } else {
        Vec::new()
    };
    let patterns = Arc::new(Mutex::new(initial_patterns));

    let callback_app = app.clone();
    let callback_root = root.clone();
    let callback_writes = writes.clone();
    let callback_patterns = patterns.clone();

    let mut debouncer = new_debouncer(
        Duration::from_millis(400),
        Some(Duration::from_millis(100)),
        move |result: DebounceEventResult| match result {
            Ok(events) => {
                // A `.gitignore` edit changes which paths are ignored. Reload
                // the once before classifying the batch that contains it.
                let gitignore_touched = events.iter().any(|event| {
                    event.paths.iter().any(|path| is_gitignore(path))
                });
                let current_patterns = if gitignore_touched {
                    let fresh = if use_gitignore {
                        load_gitignore(&callback_root)
                    } else {
                        Vec::new()
                    };
                    *callback_patterns
                        .lock()
                        .unwrap_or_else(|e| e.into_inner()) = fresh.clone();
                    fresh
                } else {
                    callback_patterns
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .clone()
                };

                for event in events {
                    handle_event(
                        &callback_app,
                        &callback_root,
                        use_gitignore,
                        &current_patterns,
                        hide_hidden_folders,
                        &callback_writes,
                        event,
                    );
                }
            }
            Err(_) => emit_folder_changed(&callback_app, &callback_root),
        },
    )
    .map_err(|e| format!("Failed to start file watcher: {}", e))?;

    debouncer
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| format!("Failed to watch folder: {}", e))?;

    crate::note_watching_started(app, folder_path, use_gitignore, hide_hidden_folders);

    let mut guard = watchers.0.lock().unwrap_or_else(|e| e.into_inner());
    *guard = Some(debouncer);
    Ok(())
}

/// Stops the current watcher and forgets any pending self-write markers.
#[tauri::command]
pub async fn stop_watching(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let watchers = app.state::<Watchers>();
        let writes = app.state::<SelfWrites>();
        stop_existing(&watchers);
        crate::note_watching_stopped(&app);
        writes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    })
    .await
    .map_err(|e| format!("Watcher task failed: {}", e))
}
