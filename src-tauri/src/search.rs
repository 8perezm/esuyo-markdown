//! Text search within one file. Nothing here depends on Tauri, so
//! `tests/search.rs` can run it on its own.

use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
pub struct Hit {
    /// 1-based.
    pub line: usize,
    /// The line, shortened around its first match.
    pub text: String,
    /// How many matches come before this line, so the page can jump to this one.
    pub ordinal: usize,
}

const BEFORE: usize = 40;
const WIDTH: usize = 160;

/// Up to `limit` lines containing `needle`, which must already be lower case,
/// and whether there were more.
pub fn find_lines(text: &str, needle: &str, limit: usize) -> (Vec<Hit>, bool) {
    let mut hits = Vec::new();
    let mut matches_before = 0;
    if needle.is_empty() {
        return (hits, false);
    }
    for (index, line) in text.lines().enumerate() {
        let lower = line.to_lowercase();
        let Some(at) = lower.find(needle) else {
            continue;
        };
        if hits.len() == limit {
            return (hits, true);
        }
        hits.push(Hit {
            line: index + 1,
            text: shorten(line, lower[..at].chars().count()),
            ordinal: matches_before,
        });
        matches_before += lower.matches(needle).count();
    }
    (hits, false)
}

/// Keeps the match visible in a long line.
fn shorten(line: &str, at: usize) -> String {
    let start = at.saturating_sub(BEFORE);
    let mut out: String = line.chars().skip(start).take(WIDTH).collect();
    if line.chars().count() > start + WIDTH {
        out.push('…');
    }
    if start > 0 {
        out.insert(0, '…');
    }
    out.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_lines_whatever_the_case() {
        let (hits, more) = find_lines("# Title\r\n\r\nA Cat, a cat.\nnothing\nCATS", "cat", 10);
        assert!(!more);
        assert_eq!(
            hits,
            vec![
                Hit { line: 3, text: "A Cat, a cat.".into(), ordinal: 0 },
                Hit { line: 5, text: "CATS".into(), ordinal: 2 },
            ]
        );
    }

    #[test]
    fn other_alphabets() {
        let (hits, _) = find_lines("Привет МИР\n欢迎使用", "мир", 10);
        assert_eq!(hits[0].line, 1);
        assert_eq!(find_lines("Привет МИР\n欢迎使用", "迎使", 10).0[0].line, 2);
    }

    #[test]
    fn stops_at_the_limit_and_says_so() {
        let (hits, more) = find_lines("a\na\na", "a", 2);
        assert_eq!(hits.len(), 2);
        assert!(more);
        assert!(!find_lines("a\na", "a", 2).1);
    }

    #[test]
    fn long_lines_are_shortened_around_the_match() {
        let line = format!("{}needle{}", "é".repeat(500), "x".repeat(500));
        let text = &find_lines(&line, "needle", 1).0[0].text;
        assert!(text.contains("needle"));
        assert!(text.starts_with('…') && text.ends_with('…'));
        assert!(text.chars().count() <= WIDTH + 2);
    }

    #[test]
    fn an_empty_search_finds_nothing() {
        assert!(find_lines("abc", "", 10).0.is_empty());
    }
}
