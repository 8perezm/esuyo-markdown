//! The rules for which paths the page may touch (see `access.rs`). Nothing
//! here depends on Tauri, so `tests/grants.rs` can run it on its own.

use serde::{Deserialize, Serialize};
use std::path::{Component, Path};

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Grants {
    #[serde(default)]
    pub folders: Vec<String>,
    #[serde(default)]
    pub files: Vec<String>,
}

/// The path split into comparable pieces. `None` for anything that could end up
/// somewhere other than where it reads: relative paths, "..", and on Windows
/// alternate data streams and names ending in a dot or space (both get dropped).
fn pieces(path: &Path) -> Option<Vec<String>> {
    if !path.is_absolute() {
        return None;
    }
    let ignore_case = cfg!(any(target_os = "windows", target_os = "macos"));
    let mut out = Vec::new();
    for component in path.components() {
        let piece = match component {
            Component::Prefix(prefix) => prefix.as_os_str().to_str()?,
            Component::RootDir | Component::CurDir => continue,
            Component::ParentDir => return None,
            Component::Normal(name) => {
                let name = name.to_str()?;
                if cfg!(target_os = "windows")
                    && (name.contains([':', '"']) || name.ends_with(['.', ' ']))
                {
                    return None;
                }
                name
            }
        };
        out.push(if ignore_case { piece.to_lowercase() } else { piece.to_string() });
    }
    Some(out)
}

pub fn is_markdown_name(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

impl Grants {
    /// True for a chosen folder and anything under it.
    pub fn covers(&self, path: &Path) -> bool {
        let Some(target) = pieces(path) else {
            return false;
        };
        self.folders
            .iter()
            .filter_map(|folder| pieces(Path::new(folder)))
            .any(|folder| target.starts_with(&folder))
    }

    pub fn chosen_file(&self, path: &Path) -> bool {
        let Some(target) = pieces(path) else {
            return false;
        };
        self.files
            .iter()
            .any(|file| pieces(Path::new(file)).as_ref() == Some(&target))
    }

    pub fn allows_file(&self, path: &Path) -> bool {
        (is_markdown_name(path) && self.covers(path)) || self.chosen_file(path)
    }
}

/// Puts `path` first in the list, without duplicates.
pub fn remember(list: &mut Vec<String>, path: &str, limit: usize) {
    let target = pieces(Path::new(path));
    list.retain(|entry| pieces(Path::new(entry)) != target);
    list.insert(0, path.to_string());
    list.truncate(limit);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// An absolute path in the host's form.
    fn abs(tail: &str) -> PathBuf {
        let root = if cfg!(target_os = "windows") { "C:\\" } else { "/" };
        PathBuf::from(format!("{root}{tail}"))
    }

    fn grants() -> Grants {
        Grants {
            folders: vec![abs("work/notes").to_string_lossy().into_owned()],
            files: vec![abs("elsewhere/draft.txt").to_string_lossy().into_owned()],
        }
    }

    #[test]
    fn markdown_inside_a_chosen_folder_is_allowed() {
        let g = grants();
        assert!(g.allows_file(&abs("work/notes/a.md")));
        assert!(g.allows_file(&abs("work/notes/deep/down/b.MARKDOWN")));
        assert!(g.covers(&abs("work/notes")));
        assert!(g.covers(&abs("work/notes/deep")));
    }

    #[test]
    fn other_places_are_refused() {
        let g = grants();
        assert!(!g.allows_file(&abs("work/other/a.md")));
        assert!(!g.allows_file(&abs("work/notes-private/a.md")));
        assert!(!g.covers(&abs("work")));
        assert!(!g.allows_file(&abs("work/notes/../other/a.md")));
        assert!(!g.allows_file(Path::new("work/notes/a.md")));
    }

    #[test]
    fn only_markdown_inside_a_folder() {
        let g = grants();
        assert!(!g.allows_file(&abs("work/notes/run.bat")));
        assert!(!g.allows_file(&abs("work/notes/access.json")));
        assert!(!g.allows_file(&abs("work/notes/noextension")));
    }

    #[test]
    fn a_file_from_the_save_dialog_is_allowed_by_itself() {
        let g = grants();
        assert!(g.allows_file(&abs("elsewhere/draft.txt")));
        assert!(!g.allows_file(&abs("elsewhere/other.md")));
        assert!(!g.covers(&abs("elsewhere")));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_spellings() {
        let g = grants();
        assert!(g.allows_file(Path::new("c:/WORK/Notes/a.md")));
        assert!(!g.allows_file(Path::new("C:\\work\\notes\\run.bat:x.md")));
        assert!(!g.allows_file(Path::new("C:\\work\\notes\\.. \\a.md")));
        assert!(!g.allows_file(Path::new("C:work\\notes\\a.md")));
    }

    #[test]
    fn choosing_again_moves_to_the_front_once() {
        let mut list = Vec::new();
        for name in ["a", "b", "a"] {
            remember(&mut list, &abs(name).to_string_lossy(), 2);
        }
        assert_eq!(list.len(), 2);
        assert_eq!(list[0], abs("a").to_string_lossy());
    }
}
