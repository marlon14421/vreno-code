//! Helpers that turn the different edit formats of the agents into one unified diff
//! with added and removed line counts.

use crate::events::FileChange;
use similar::TextDiff;

const MAX_DIFF_BYTES: usize = 200_000;

pub fn from_texts(path: &str, old: &str, new: &str) -> FileChange {
    let diff = TextDiff::from_lines(old, new).unified_diff().context_radius(3).to_string();
    from_unified(path, &diff)
}

pub fn from_unified(path: &str, diff: &str) -> FileChange {
    let mut added = 0;
    let mut removed = 0;
    let mut in_hunk = false;
    for line in diff.lines() {
        if line.starts_with("@@") {
            in_hunk = true;
        } else if line.starts_with("diff --git") {
            in_hunk = false;
        } else if in_hunk && line.starts_with('+') {
            added += 1;
        } else if in_hunk && line.starts_with('-') {
            removed += 1;
        }
    }
    FileChange { path: path.into(), added, removed, diff: clip(diff, MAX_DIFF_BYTES) }
}

pub fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.into();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n… truncated", &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_changed_lines() {
        let change = from_texts("a.txt", "one\ntwo\nthree\n", "one\n2\nthree\nfour\n");
        assert_eq!((change.added, change.removed), (2, 1));
        assert!(change.diff.contains("-two"));
    }

    #[test]
    fn ignores_file_headers_but_counts_dashes_in_hunks() {
        let change = from_unified("a.sql", "--- a\n+++ b\n@@ -1,2 +1,1 @@\n--- comment\n keep\n");
        assert_eq!((change.added, change.removed), (0, 1));
    }

    #[test]
    fn clips_on_character_boundaries() {
        assert!(clip("ääää", 3).starts_with('ä'));
    }
}
