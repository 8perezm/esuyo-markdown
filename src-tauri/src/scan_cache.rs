//! On-disk cache of folder scans.
//!
//! Opening a large project used to walk the whole tree before anything was
//! shown. The last scan of each folder (files and directories, per
//! ignore-rules setting) is kept as one JSON file in the app data folder,
//! so a later open can show the list immediately and revalidate it in the
//! background. The cache is only ever a starting point: the frontend asks
//! for a fresh scan right after opening, and the watcher covers changes
//! from then on.
//!
//! Everything here is best-effort. A missing, corrupt or mismatched cache
//! file is a miss, and a failed write never fails the scan that produced it.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Bumped when the cache file shape changes; older files are misses.
const CACHE_VERSION: u32 = 2;
/// Folders kept in the cache folder; older entries are pruned on write.
const MAX_CACHE_FILES: usize = 20;

#[derive(Debug, Serialize, Deserialize)]
pub struct CachedScan<F> {
    pub version: u32,
    /// Normalized folder path the scan belongs to (see `cache_key`).
    pub folder_path: String,
    pub use_gitignore: bool,
    pub hide_hidden_folders: bool,
    /// When the scan was taken, milliseconds since the Unix epoch.
    pub scanned_at: u64,
    pub files: Vec<F>,
    pub dirs: Vec<String>,
}

/// The identity a cache entry is stored under: the folder with forward
/// slashes and no trailing slash, lowercased where casing carries no
/// meaning, plus the ignore-rules setting that produced the listing.
pub fn cache_key(folder_path: &str, use_gitignore: bool, hide_hidden_folders: bool) -> String {
    let mut key = folder_path.replace('\\', "/");
    while key.len() > 1 && key.ends_with('/') {
        key.pop();
    }
    if cfg!(target_os = "windows") || cfg!(target_os = "macos") {
        key = key.to_lowercase();
    }
    format!(
        "{}|{}|{}",
        key,
        u8::from(use_gitignore),
        u8::from(hide_hidden_folders)
    )
}

/// Stable file name for a cache entry. FNV-1a rather than `DefaultHasher`,
/// whose output is not guaranteed to be the same between processes.
fn cache_filename(key: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in key.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}.json", hash)
}

fn cache_file(
    dir: &Path,
    folder_path: &str,
    use_gitignore: bool,
    hide_hidden_folders: bool,
) -> PathBuf {
    dir.join(cache_filename(&cache_key(
        folder_path,
        use_gitignore,
        hide_hidden_folders,
    )))
}

/// Loads the cached scan for a folder, when one exists and still describes
/// exactly this folder and ignore-rules settings.
pub fn load<F>(
    dir: &Path,
    folder_path: &str,
    use_gitignore: bool,
    hide_hidden_folders: bool,
) -> Option<CachedScan<F>>
where
    F: for<'de> Deserialize<'de>,
{
    let raw = fs::read_to_string(cache_file(
        dir,
        folder_path,
        use_gitignore,
        hide_hidden_folders,
    ))
    .ok()?;
    let cached: CachedScan<F> = serde_json::from_str(&raw).ok()?;
    if cached.version != CACHE_VERSION
        || cached.use_gitignore != use_gitignore
        || cached.hide_hidden_folders != hide_hidden_folders
        || cached.folder_path != cache_key(folder_path, use_gitignore, hide_hidden_folders)
    {
        return None;
    }
    Some(cached)
}

/// Stores a scan result, replacing any previous entry for the folder.
/// Failures are swallowed: the caller already has the fresh listing.
pub fn store<F>(
    dir: &Path,
    folder_path: &str,
    use_gitignore: bool,
    hide_hidden_folders: bool,
    files: &[F],
    dirs: &[String],
) where
    F: Serialize + Clone,
{
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let entry = CachedScan {
        version: CACHE_VERSION,
        folder_path: cache_key(folder_path, use_gitignore, hide_hidden_folders),
        use_gitignore,
        hide_hidden_folders,
        scanned_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|age| age.as_millis() as u64)
            .unwrap_or(0),
        files: files.to_vec(),
        dirs: dirs.to_vec(),
    };
    let Ok(json) = serde_json::to_string(&entry) else {
        return;
    };
    let target = cache_file(dir, folder_path, use_gitignore, hide_hidden_folders);
    // Write beside the target, then rename over it, so a stop mid-write
    // leaves the previous cache intact rather than a truncated file. The
    // temp name is unique per store (target stem + pid + counter) so two
    // scans finishing at once — a background revalidation for one folder
    // and a fresh scan for another, say — cannot clobber each other's
    // temp file.
    static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);
    let stem = target
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tmp = dir.join(format!(
        ".{}.{}.{}.tmp",
        stem,
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    if fs::write(&tmp, json).is_err() {
        return;
    }
    // Windows refuses to rename over an existing file.
    let _ = fs::remove_file(&target);
    if fs::rename(&tmp, &target).is_ok() {
        prune(dir);
    } else {
        let _ = fs::remove_file(&tmp);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::{Deserialize, Serialize};

    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    struct File {
        path: String,
        modified: u64,
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "esuyo-scan-cache-test-{}-{}",
            std::process::id(),
            tag
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn sample() -> Vec<File> {
        vec![File {
            path: "C:/notes/a.md".to_string(),
            modified: 7,
        }]
    }

    #[test]
    fn round_trip() {
        let dir = temp_dir("round-trip");
        store(&dir, "C:\\notes", true, true, &sample(), &["docs".to_string()]);
        let loaded = load::<File>(&dir, "C:/notes/", true, true).expect("cache entry");
        assert_eq!(loaded.files, sample());
        assert_eq!(loaded.dirs, vec!["docs".to_string()]);
        assert!(loaded.scanned_at > 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ignore_settings_are_part_of_the_entry() {
        let dir = temp_dir("setting");
        store(&dir, "C:/notes", true, true, &sample(), &[]);
        assert!(load::<File>(&dir, "C:/notes", true, true).is_some());
        assert!(load::<File>(&dir, "C:/notes", false, true).is_none());
        assert!(load::<File>(&dir, "C:/notes", true, false).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn other_folder_misses() {
        let dir = temp_dir("folder");
        store(&dir, "C:/notes", true, true, &sample(), &[]);
        assert!(load::<File>(&dir, "C:/other", true, true).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_file_is_a_miss() {
        let dir = temp_dir("corrupt");
        store(&dir, "C:/notes", true, true, &sample(), &[]);
        let file = cache_file(&dir, "C:/notes", true, true);
        fs::write(&file, "not json").unwrap();
        assert!(load::<File>(&dir, "C:/notes", true, true).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_stores_do_not_clobber_each_other() {
        use std::sync::Arc;
        let dir = Arc::new(temp_dir("concurrent"));
        let mut handles = Vec::new();
        for n in 0..8 {
            let dir = Arc::clone(&dir);
            handles.push(std::thread::spawn(move || {
                let folder = format!("C:/proj{n}");
                for _ in 0..20 {
                    store(&dir, &folder, true, true, &sample(), &[]);
                    // Scanning the same folder from two threads at once is
                    // the rename race: every result must stay readable.
                    store(&dir, "C:/shared", true, true, &sample(), &[]);
                }
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        for n in 0..8 {
            assert!(
                load::<File>(&dir, &format!("C:/proj{n}"), true, true).is_some(),
                "proj{n} entry lost"
            );
        }
        assert!(load::<File>(&dir, "C:/shared", true, true).is_some());
        let leftovers: Vec<_> = fs::read_dir(&*dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|name| name.ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "temp files left behind: {leftovers:?}");
        let _ = fs::remove_dir_all(&*dir);
    }

    #[test]
    fn key_normalizes_slashes_and_case_on_windows() {
        if cfg!(target_os = "windows") {
            assert_eq!(
                cache_key("C:\\Notes\\", true, true),
                cache_key("c:/notes", true, true)
            );
        }
        assert_eq!(
            cache_key("C:/notes/", true, true),
            cache_key("C:\\notes", true, true)
        );
        assert_ne!(
            cache_key("C:/notes", true, true),
            cache_key("C:/notes", false, true)
        );
        assert_ne!(
            cache_key("C:/notes", true, true),
            cache_key("C:/notes", true, false)
        );
    }
}

/// Deletes the oldest cache files beyond `MAX_CACHE_FILES`.
fn prune(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(SystemTime, PathBuf)> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .filter_map(|path| fs::metadata(&path).ok().map(|meta| (meta.modified().unwrap_or(SystemTime::UNIX_EPOCH), path)))
        .collect();
    files.sort_by_key(|(modified, _)| *modified);
    let excess = files.len().saturating_sub(MAX_CACHE_FILES);
    for (_, path) in files.into_iter().take(excess) {
        let _ = fs::remove_file(path);
    }
}
