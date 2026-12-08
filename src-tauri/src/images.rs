//! Saving a picture beside a document. Nothing here depends on Tauri, so
//! `tests/images.rs` can run it on its own.

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::Path;

/// Kinds that can be added to a document. SVG is left out: it can carry code.
const SAVABLE: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp"];

/// True for a bare file name of a picture, safe on every system.
pub fn is_savable_name(name: &str) -> bool {
    let forbidden = |c: char| c.is_control() || "<>:\"/\\|?*".contains(c);
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    let device = stem.split('.').next().unwrap_or("").to_ascii_uppercase();
    let numbered = device.len() == 4
        && (device.starts_with("COM") || device.starts_with("LPT"))
        && device.ends_with(|c: char| c.is_ascii_digit());
    !stem.is_empty()
        && name.len() <= 200
        && !name.contains(forbidden)
        && !name.starts_with('.')
        && !stem.ends_with([' ', '.'])
        && !numbered
        && !["CON", "PRN", "AUX", "NUL"].contains(&device.as_str())
        && SAVABLE.iter().any(|e| extension.eq_ignore_ascii_case(e))
}

/// Writes a new file in `folder`, under `name` or "name-2", "name-3" and so on.
/// An existing file is never replaced. Returns the name used.
pub fn write_new(folder: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    if !is_savable_name(name) {
        return Err(format!("Not a picture file name: {name}"));
    }
    let (stem, extension) = name.rsplit_once('.').ok_or("No extension")?;
    for n in 1..1000 {
        let candidate = if n == 1 {
            name.to_string()
        } else {
            format!("{stem}-{n}.{extension}")
        };
        let path = folder.join(&candidate);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(bytes) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(format!("Failed to write picture: {error}"));
                }
                return Ok(candidate);
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Failed to write picture: {error}")),
        }
    }
    Err(format!("Too many files named like {name}"))
}

/// Undoes `encodeURIComponent`, which carries text in a request header.
pub fn percent_decode(text: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let hex = [bytes.next()?, bytes.next()?];
            let hex = std::str::from_utf8(&hex).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
        } else {
            out.push(byte);
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_picture_names() {
        for good in ["a.png", "My photo (2).JPG", "café.webp", "a.b.gif", "console.png"] {
            assert!(is_savable_name(good), "{good}");
        }
        let long = format!("{}.png", "a".repeat(300));
        for bad in [
            "", "png", ".png", "a.exe", "a.svg", "a.md", "../a.png", "sub/a.png", "sub\\a.png",
            "C:a.png", "a.png ", "a .png", "a..png", "con.png", "LPT1.png", "a?.png", "a\n.png",
            long.as_str(),
        ] {
            assert!(!is_savable_name(bad), "{bad:?}");
        }
    }

    #[test]
    fn an_existing_file_is_never_replaced() {
        let dir = std::env::temp_dir().join(format!("esuyo-images-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("shot.png"), "original").unwrap();
        assert_eq!(write_new(&dir, "shot.png", b"two").unwrap(), "shot-2.png");
        assert_eq!(write_new(&dir, "shot.png", b"three").unwrap(), "shot-3.png");
        assert_eq!(fs::read(dir.join("shot.png")).unwrap(), b"original");
        assert_eq!(fs::read(dir.join("shot-3.png")).unwrap(), b"three");
        assert!(write_new(&dir, "../shot.png", b"x").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn headers_decode() {
        assert_eq!(percent_decode("C%3A%2Fa%20b%2Fcaf%C3%A9.md").unwrap(), "C:/a b/café.md");
        assert_eq!(percent_decode("%zz"), None);
        assert_eq!(percent_decode("%2"), None);
    }
}
