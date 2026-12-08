//! The rules for which paths the page may touch (see `access.rs`). Nothing
//! here depends on Tauri, so `tests/grants.rs` can run it on its own.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Grants {
    #[serde(default)]
    pub folders: Vec<String>,
    #[serde(default)]
    pub files: Vec<String>,
    /// Files the operating system asked to open. Also listed in `files`.
    #[serde(default)]
    pub opened: Vec<String>,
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

pub fn is_image_name(path: &Path) -> bool {
    path.extension().is_some_and(|e| {
        ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif", "ico"]
            .iter()
            .any(|kind| e.eq_ignore_ascii_case(kind))
    })
}

/// The full path of an existing Markdown file, or `None`.
pub fn markdown_file(path: &Path) -> Option<String> {
    // The rules above refuse "..". Windows resolves it from the text, as it
    // would when opening the file; elsewhere it takes the file system.
    let full: PathBuf = if cfg!(target_os = "windows") {
        std::path::absolute(path).ok()?
    } else {
        fs::canonicalize(path).ok()?
    };
    (is_markdown_name(&full) && full.is_file()).then(|| full.to_string_lossy().into_owned())
}

/// The Markdown files named on the command line, which is how the operating
/// system says what was double-clicked.
pub fn markdown_arguments(args: impl IntoIterator<Item = OsString>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .filter_map(|arg| markdown_file(&cwd.join(arg)))
        .collect()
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

    /// For renaming and deleting: files in a chosen folder, or chosen
    /// themselves.
    pub fn allows_changing(&self, path: &Path) -> bool {
        (is_markdown_name(path) && self.covers(path)) || self.chosen_file(path)
    }

    /// For reading and writing. A file opened from the file manager also
    /// brings the Markdown files in its folder and below, so its links work.
    pub fn allows_file(&self, path: &Path) -> bool {
        self.allows_changing(path) || (is_markdown_name(path) && beside(&self.opened, path))
    }

    /// Pictures a document may show: any in a chosen folder, and for a file
    /// chosen on its own, those in its folder or below.
    pub fn allows_image(&self, path: &Path) -> bool {
        is_image_name(path) && (self.covers(path) || beside(&self.files, path))
    }
}

/// True when `path` is in the folder of one of the Markdown files, or below it.
fn beside(files: &[String], path: &Path) -> bool {
    let Some(target) = pieces(path) else {
        return false;
    };
    files
        .iter()
        .map(Path::new)
        .filter(|file| is_markdown_name(file))
        // Not for a file at the top of a drive: that would be all of it.
        .filter_map(|file| file.parent().filter(|folder| folder.parent().is_some()))
        .filter_map(pieces)
        .any(|folder| target.starts_with(&folder))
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

    /// An absolute path in the host's form.
    fn abs(tail: &str) -> PathBuf {
        let root = if cfg!(target_os = "windows") { "C:\\" } else { "/" };
        PathBuf::from(format!("{root}{tail}"))
    }

    fn grants() -> Grants {
        Grants {
            folders: vec![abs("work/notes").to_string_lossy().into_owned()],
            files: vec![abs("elsewhere/draft.txt").to_string_lossy().into_owned()],
            opened: Vec::new(),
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

    #[test]
    fn pictures_in_a_chosen_folder_or_beside_a_chosen_document() {
        let mut g = grants();
        assert!(g.allows_image(&abs("work/notes/img/a.PNG")));
        assert!(!g.allows_image(&abs("work/other/a.png")));
        assert!(!g.allows_image(&abs("work/notes/a.txt")));
        assert!(!g.allows_image(&abs("work/notes/../other/a.png")));
        // The chosen file above is not Markdown, so nothing beside it.
        assert!(!g.allows_image(&abs("elsewhere/a.png")));

        g.files.push(abs("loose/doc.md").to_string_lossy().into_owned());
        assert!(g.allows_image(&abs("loose/a.png")));
        assert!(g.allows_image(&abs("loose/img/a.jpg")));
        assert!(!g.allows_image(&abs("a.png")));
        assert!(!g.allows_image(&abs("loose-other/a.png")));
        // Beside a document, still only pictures.
        assert!(!g.allows_file(&abs("loose/other.md")));

        g.files = vec![abs("top.md").to_string_lossy().into_owned()];
        assert!(!g.allows_image(&abs("anywhere/a.png")));
    }

    #[test]
    fn a_file_opened_from_the_file_manager_brings_its_neighbours() {
        let mut g = grants();
        let doc = abs("loose/doc.md").to_string_lossy().into_owned();
        g.files.push(doc.clone());
        // Chosen in the save dialog, it brings nothing but itself.
        assert!(!g.allows_file(&abs("loose/other.md")));

        g.opened.push(doc);
        assert!(g.allows_file(&abs("loose/other.md")));
        assert!(g.allows_file(&abs("loose/sub/deep.markdown")));
        assert!(!g.allows_file(&abs("above.md")));
        assert!(!g.allows_file(&abs("loose-other/a.md")));
        assert!(!g.allows_file(&abs("loose/run.bat")));
        assert!(!g.allows_file(&abs("loose/../work/secret.md")));
        // Neighbours can be read and written, not renamed or deleted.
        assert!(!g.allows_changing(&abs("loose/other.md")));
        assert!(g.allows_changing(&abs("loose/doc.md")));
        // Nor does it open the folder to scanning and searching.
        assert!(!g.covers(&abs("loose")));

        g.opened = vec![abs("top.md").to_string_lossy().into_owned()];
        assert!(!g.allows_file(&abs("anywhere/a.md")));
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
    fn only_existing_markdown_files_are_taken_from_the_command_line() {
        let dir = std::env::temp_dir().join(format!("esuyo-args-{}", std::process::id()));
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join("folder.md")).unwrap();
        for name in ["a.md", "b.txt"] {
            fs::write(dir.join(name), "x").unwrap();
        }
        let args = ["a.md", "b.txt", "missing.md", "folder.md", "--flag", "sub/../a.md"];
        let found = markdown_arguments(args.map(OsString::from), &dir);
        assert_eq!(found.len(), 2, "{found:?}");
        for file in &found {
            assert!(file.ends_with("a.md") && !file.contains(".."), "{file}");
            // What is handed out must be usable once granted.
            let grants = Grants { files: vec![file.clone()], ..Grants::default() };
            assert!(grants.allows_file(Path::new(file)));
        }
        fs::remove_dir_all(&dir).unwrap();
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
