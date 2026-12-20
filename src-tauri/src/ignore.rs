//! Directory ignore rules shared by the scanner and the file watcher, so
//! both agree on what exists: the built-in list, the root `.gitignore`, and
//! (when the setting is on) hidden folders — dot-prefixed names, plus
//! folders marked hidden by the operating system (the Windows attributes).
//! Ignored directories are pruned during the walk, never descended into.

use std::fs;
use std::path::Path;

/// Directories the scan never enters when `.gitignore` hiding is on,
/// whatever the project's own rules say.
pub(crate) const BUILTIN_IGNORE_DIRS: &[&str] = &[
    "node_modules", ".git", ".svn", ".hg", "dist", "build", "out", "target",
    ".next", ".nuxt", ".svelte-kit", ".cache", ".parcel-cache", ".turbo",
    ".vercel", ".netlify", "coverage", ".vscode", ".idea", "__pycache__",
    ".pytest_cache", ".mypy_cache", "venv", ".venv", "env", "vendor",
    "Pods", ".gradle", ".terraform", ".expo",
];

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

/// True for a folder name like `.github` or `.cache`. The root folder the
/// user opened is exempt (callers only ask about entries below it), and a
/// lone `.` is never a real entry name.
pub(crate) fn is_hidden_dir_name(name: &str) -> bool {
    name.len() > 1 && name.starts_with('.')
}

/// True when the operating system marks this folder hidden: on Windows the
/// FILE_ATTRIBUTE_HIDDEN bit (what Explorer's "Hidden" checkbox and
/// `attrib +h` set, e.g. AppData). Other platforms have no equivalent
/// flag to consult — there the dot prefix above is the whole convention.
#[cfg(windows)]
fn has_hidden_attribute(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_HIDDEN: u32 = 0x02;
    fs::metadata(path)
        .map(|meta| meta.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0)
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn has_hidden_attribute(_path: &Path) -> bool {
    false
}

/// Matches one path segment against a pattern segment, where `*` matches
/// any run of characters and `?` any single character.
fn segment_matches(pattern: &str, text: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let text: Vec<char> = text.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let mut star: Option<usize> = None;
    let mut star_text = 0usize;
    while ti < text.len() {
        if pi < pattern.len() && (pattern[pi] == '?' || pattern[pi] == text[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < pattern.len() && pattern[pi] == '*' {
            star = Some(pi);
            star_text = ti;
            pi += 1;
        } else if let Some(star_at) = star {
            pi = star_at + 1;
            star_text += 1;
            ti = star_text;
        } else {
            return false;
        }
    }
    while pi < pattern.len() && pattern[pi] == '*' {
        pi += 1;
    }
    pi == pattern.len()
}

/// Matches pattern segments against path segments, where `**` spans zero
/// or more segments. Matching a leading prefix of the path is enough:
/// ignoring a directory ignores everything below it.
fn path_matches(pattern: &[&str], path: &[&str]) -> bool {
    if pattern.is_empty() {
        return true;
    }
    if path.is_empty() {
        return pattern.iter().all(|seg| *seg == "**");
    }
    if pattern[0] == "**" {
        return path_matches(&pattern[1..], path) || path_matches(pattern, &path[1..]);
    }
    segment_matches(pattern[0], path[0]) && path_matches(&pattern[1..], &path[1..])
}

/// Naïve .gitignore-style matcher for directories. Supports plain names,
/// `name/`, `*`/`?` globs, root-relative paths containing `/` (`a/b`,
/// `**/name`, `a/**`) and a leading `/`. Patterns apply in order, last
/// match wins, so a negation (`!name`, or `\!name` for a literal leading
/// `!`) can re-include a directory an earlier pattern excluded — though
/// a negation below an already-pruned parent is never reached, and the
/// built-in list above cannot be negated. `rel` is the directory's path
/// relative to the folder root.
fn is_ignored(rel: &str, name: &str, patterns: &[String]) -> bool {
    if BUILTIN_IGNORE_DIRS
        .iter()
        .any(|d| d.eq_ignore_ascii_case(name))
    {
        return true;
    }
    let rel_posix = rel.replace('\\', "/");
    let rel_segs: Vec<&str> = rel_posix.split('/').filter(|s| !s.is_empty()).collect();
    let mut ignored = false;
    for raw in patterns {
        let pat = raw.trim();
        if pat.is_empty() || pat.starts_with('#') {
            continue;
        }
        let (negated, pat) = if let Some(rest) = pat.strip_prefix('!') {
            (true, rest)
        } else if pat.starts_with("\\!") || pat.starts_with("\\#") {
            // Escaped: drop only the backslash, keep the literal `!`/`#`.
            (false, &pat[1..])
        } else {
            (false, pat)
        };
        let mut p = pat.trim_end_matches('/');
        if let Some(stripped) = p.strip_prefix('/') {
            p = stripped;
        }
        if p.is_empty() {
            continue;
        }
        // Patterns containing `/` are root-relative, `a/**` included: the
        // trailing `**` segment matches in `path_matches`, so `a` itself
        // (and only the root-level `a`) is matched. Slash-free patterns
        // match a segment at any depth, globs included.
        let matched = if p.contains('/') {
            let pat_segs: Vec<&str> = p.split('/').filter(|s| !s.is_empty()).collect();
            !pat_segs.is_empty() && path_matches(&pat_segs, &rel_segs)
        } else {
            rel_segs.iter().any(|seg| segment_matches(p, seg))
        };
        if matched {
            ignored = !negated;
        }
    }
    ignored
}

/// Returns true when a directory path is excluded: a hidden folder when
/// that setting is on, or — when `.gitignore` hiding is on — a directory
/// on the built-in list or matched by the loaded `.gitignore` patterns.
pub(crate) fn is_ignored_dir(
    path: &Path,
    root: &Path,
    use_gitignore: bool,
    ignore_patterns: &[String],
    hide_hidden_folders: bool,
) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if hide_hidden_folders
        && (is_hidden_dir_name(&name) || has_hidden_attribute(path))
    {
        return true;
    }
    if !use_gitignore {
        return false;
    }
    let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy();
    is_ignored(&rel, &name, ignore_patterns)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn pats(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn builtin_dirs_are_always_ignored() {
        assert!(is_ignored("node_modules", "node_modules", &[]));
        assert!(is_ignored("a/target", "target", &[]));
        assert!(is_ignored("DIST", "DIST", &[]));
    }

    #[test]
    fn plain_names_match_at_any_depth() {
        let p = pats(&["generated"]);
        assert!(is_ignored("generated", "generated", &p));
        assert!(is_ignored("src/generated", "generated", &p));
        assert!(!is_ignored("src/gen", "gen", &p));
    }

    #[test]
    fn trailing_slash_and_leading_slash() {
        assert!(is_ignored("build", "build", &pats(&["build/"])));
        assert!(is_ignored("build", "build", &pats(&["/build"])));
    }

    #[test]
    fn globs_match_segments() {
        let p = pats(&["gen-*", "temp?"]);
        assert!(is_ignored("gen-42", "gen-42", &p));
        assert!(is_ignored("a/temp1", "temp1", &p));
        assert!(!is_ignored("gen", "gen", &p));
        assert!(!is_ignored("temp12", "temp12", &p));
    }

    #[test]
    fn slash_patterns_are_root_relative() {
        let p = pats(&["docs/gen"]);
        assert!(is_ignored("docs/gen", "gen", &p));
        assert!(!is_ignored("x/docs/gen", "gen", &p));
        assert!(!is_ignored("docs", "docs", &p));
    }

    #[test]
    fn double_star_patterns() {
        let p = pats(&["**/gen"]);
        assert!(is_ignored("gen", "gen", &p));
        assert!(is_ignored("a/b/gen", "gen", &p));
        let p = pats(&["a/gen/**"]);
        assert!(is_ignored("a/gen", "gen", &p));
        assert!(is_ignored("a/gen/sub", "sub", &p));
        assert!(!is_ignored("b/gen", "gen", &p));
    }

    #[test]
    fn negations_and_comments_do_not_match() {
        let p = pats(&["# comment", "!keep", ""]);
        assert!(!is_ignored("keep", "keep", &p));
    }

    #[test]
    fn negations_win_when_they_come_last() {
        let p = pats(&["*", "!keep"]);
        assert!(is_ignored("other", "other", &p));
        assert!(!is_ignored("keep", "keep", &p));
        // Order matters: a later positive pattern re-excludes.
        let p = pats(&["!keep", "keep"]);
        assert!(is_ignored("keep", "keep", &p));
        let p = pats(&["gen", "!gen"]);
        assert!(!is_ignored("a/gen", "gen", &p));
        // The built-in list cannot be negated.
        let p = pats(&["!node_modules"]);
        assert!(is_ignored("node_modules", "node_modules", &p));
        // Escaped bang is a literal name, not a negation.
        let p = pats(&["\\!keep"]);
        assert!(is_ignored("!keep", "!keep", &p));
        assert!(!is_ignored("keep", "keep", &p));
    }

    #[test]
    fn trailing_double_star_is_root_relative() {
        let p = pats(&["a/**"]);
        assert!(is_ignored("a", "a", &p));
        assert!(is_ignored("a/b", "b", &p));
        assert!(!is_ignored("x/a", "a", &p));
        assert!(!is_ignored("x/a/b", "b", &p));
    }

    #[cfg(windows)]
    #[test]
    fn windows_hidden_attribute_counts_as_hidden() {
        let dir = std::env::temp_dir().join(format!(
            "esuyo-ignore-test-{}-attr",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let root = dir.parent().unwrap().to_path_buf();
        // A fresh temp folder has no hidden attribute.
        assert!(!has_hidden_attribute(&dir));
        let status = std::process::Command::new("attrib")
            .arg("+h")
            .arg(&dir)
            .status()
            .expect("attrib");
        assert!(status.success());
        assert!(has_hidden_attribute(&dir));
        assert!(is_ignored_dir(&dir, &root, false, &[], true));
        assert!(!is_ignored_dir(&dir, &root, false, &[], false));
        let _ = std::process::Command::new("attrib").arg("-h").arg(&dir).status();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn hidden_folders_depend_on_the_setting() {
        let root = PathBuf::from("C:/proj");
        let dir = root.join(".github");
        assert!(is_hidden_dir_name(".github"));
        assert!(!is_hidden_dir_name("."));
        assert!(!is_hidden_dir_name("github"));
        // Hidden-folder hiding works even with .gitignore hiding off.
        assert!(is_ignored_dir(&dir, &root, false, &[], true));
        assert!(!is_ignored_dir(&dir, &root, false, &[], false));
        // Only the hidden folder itself is matched; the scanner prunes it
        // so nothing below is visited, and the watcher checks ancestors.
        let inside = root.join(".github").join("workflows");
        assert!(!is_ignored_dir(&inside, &root, false, &[], true));
    }

    #[test]
    fn gitignore_off_ignores_nothing_but_hidden() {
        let root = PathBuf::from("C:/proj");
        let dir = root.join("node_modules");
        let p = pats(&["node_modules"]);
        assert!(!is_ignored_dir(&dir, &root, false, &p, false));
        assert!(is_ignored_dir(&dir, &root, true, &p, false));
    }
}
