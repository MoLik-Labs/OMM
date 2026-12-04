use oh_my_molik::workspace::Workspace;
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};
static COUNT: AtomicU64 = AtomicU64::new(0);
fn temp() -> PathBuf {
    let path = std::env::temp_dir().join(format!(
        "molik-workspace-{}-{}",
        std::process::id(),
        COUNT.fetch_add(1, Ordering::Relaxed)
    ));
    fs::create_dir(&path).unwrap();
    path
}

#[test]
fn reads_bounded_files_and_rejects_escape_and_git() {
    let root = temp();
    fs::write(root.join("hello.txt"), "safe text").unwrap();
    fs::write(root.join("large"), vec![b'x'; 65537]).unwrap();
    fs::write(root.join("binary"), b"\0").unwrap();
    fs::create_dir(root.join(".git")).unwrap();
    assert!(Workspace::new(&root.join(".git")).is_err());
    let w = Workspace::new(&root).unwrap();
    assert_eq!(w.call("read_file", r#"{"path":"hello.txt"}"#), "safe text");
    for path in [
        "../outside",
        "/etc/passwd",
        ".git/config",
        ".GIT/config",
        ".git./config",
        ".git::$DATA",
        "large",
        "binary",
    ] {
        let args = serde_json::json!({"path":path}).to_string();
        assert!(w.call("read_file", &args).starts_with("error:"), "{path}");
    }
    assert!(w
        .call("read_file", r#"{"path":"hello.txt","extra":true}"#)
        .starts_with("error:"));
    let listing = w.call("list_files", r#"{"path":"."}"#);
    assert!(listing.contains("hello.txt"));
    assert!(!listing.contains(".git"));
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn refuses_symlink_paths() {
    use std::os::unix::fs::symlink;
    let root = temp();
    symlink("/etc/passwd", root.join("link")).unwrap();
    let w = Workspace::new(&root).unwrap();
    assert!(w
        .call("read_file", r#"{"path":"link"}"#)
        .starts_with("error:"));
    assert!(w
        .try_call(
            "read_file_range",
            r#"{"path":"link","start_line":1,"line_count":1}"#
        )
        .is_err());
    assert!(w
        .try_call("read_file_chunk", r#"{"path":"link","byte_offset":0}"#)
        .is_err());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn paginated_read_supports_large_files_and_preserves_line_numbers() {
    let root = temp();
    let content = (1..=7000)
        .map(|n| format!("line {n:04} 🦊\r\n"))
        .collect::<String>();
    assert!(content.len() > 65536);
    fs::write(root.join("large.txt"), content).unwrap();
    let w = Workspace::new(&root).unwrap();
    let page: serde_json::Value = serde_json::from_str(
        &w.try_call(
            "read_file_range",
            r#"{"path":"large.txt","start_line":4500,"line_count":2}"#,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(
        page["lines"],
        serde_json::json!([
            {"line":4500,"text":"line 4500 🦊"},
            {"line":4501,"text":"line 4501 🦊"}
        ])
    );
    assert_eq!(page["next_line"], 4502);
    let last: serde_json::Value = serde_json::from_str(
        &w.try_call(
            "read_file_range",
            r#"{"path":"large.txt","start_line":7000,"line_count":2}"#,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(last["lines"][0]["line"], 7000);
    assert!(last["next_line"].is_null());
    let past: serde_json::Value = serde_json::from_str(
        &w.try_call(
            "read_file_range",
            r#"{"path":"large.txt","start_line":7001,"line_count":2}"#,
        )
        .unwrap(),
    )
    .unwrap();
    assert!(past["lines"].as_array().unwrap().is_empty());
    assert!(past["next_line"].is_null());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn paginated_read_enforces_bounds_and_safety() {
    let root = temp();
    fs::write(root.join("sample"), "a\nb\nc").unwrap();
    fs::write(root.join("wide"), "x".repeat(8193)).unwrap();
    fs::write(root.join("binary"), b"bad\0data").unwrap();
    fs::write(root.join("invalid"), b"\xff\n").unwrap();
    fs::write(
        root.join("huge"),
        format!("{}\ntarget", "a".repeat(4 * 1024 * 1024)),
    )
    .unwrap();
    let w = Workspace::new(&root).unwrap();
    for args in [
        r#"{"path":"sample","start_line":0,"line_count":1}"#,
        r#"{"path":"sample","start_line":1,"line_count":0}"#,
        r#"{"path":"sample","start_line":1,"line_count":201}"#,
        r#"{"path":"sample","start_line":1.1,"line_count":1}"#,
        r#"{"path":"sample","start_line":1,"line_count":1,"extra":true}"#,
        r#"{"path":"../outside","start_line":1,"line_count":1}"#,
        r#"{"path":"wide","start_line":1,"line_count":1}"#,
        r#"{"path":"binary","start_line":1,"line_count":1}"#,
        r#"{"path":"invalid","start_line":1,"line_count":1}"#,
        r#"{"path":"huge","start_line":2,"line_count":1}"#,
    ] {
        assert!(w.try_call("read_file_range", args).is_err(), "{args}");
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn range_pages_limit_encoded_result_and_never_lose_a_line() {
    let root = temp();
    // JSON will expand each control character by a factor of six.
    let a = "\u{1}".repeat(6000);
    let b = "b".repeat(3000);
    fs::write(root.join("escaped"), format!("{a}\n{b}\nend")).unwrap();
    let w = Workspace::new(&root).unwrap();
    let first = w
        .try_call(
            "read_file_range",
            r#"{"path":"escaped","start_line":1,"line_count":3}"#,
        )
        .unwrap();
    assert!(first.len() <= 64 * 1024);
    let first: serde_json::Value = serde_json::from_str(&first).unwrap();
    assert_eq!(first["lines"].as_array().unwrap().len(), 1);
    assert_eq!(first["next_line"], 2);
    let next: serde_json::Value = serde_json::from_str(
        &w.try_call(
            "read_file_range",
            r#"{"path":"escaped","start_line":2,"line_count":3}"#,
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(next["lines"][0]["text"], b);
    assert_eq!(next["lines"][1]["text"], "end");
    assert!(next["next_line"].is_null());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn chunk_read_continues_beyond_four_megabytes_without_splitting_unicode() {
    let root = temp();
    let mut content = "a".repeat(4 * 1024 * 1024 + 8191);
    content.push('🦊');
    content.push_str("done");
    fs::write(root.join("big"), &content).unwrap();
    let w = Workspace::new(&root).unwrap();
    let args = serde_json::json!({"path":"big","byte_offset":4 * 1024 * 1024});
    let first = w.try_call("read_file_chunk", &args.to_string()).unwrap();
    let first: serde_json::Value = serde_json::from_str(&first).unwrap();
    assert_eq!(first["byte_offset"], 4 * 1024 * 1024);
    assert_eq!(first["text"].as_str().unwrap().len(), 8191);
    let next = first["next_offset"].as_u64().unwrap();
    assert_eq!(next, 4 * 1024 * 1024 + 8191);
    let last: serde_json::Value = serde_json::from_str(
        &w.try_call(
            "read_file_chunk",
            &serde_json::json!({"path":"big","byte_offset":next}).to_string(),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(last["text"], "🦊done");
    assert!(last["next_offset"].is_null());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn chunk_read_checks_offsets_utf8_binary_and_arguments() {
    let root = temp();
    fs::write(root.join("unicode"), "a🦊b").unwrap();
    fs::write(root.join("invalid"), b"bad\xff").unwrap();
    fs::write(root.join("binary"), b"hi\0").unwrap();
    let w = Workspace::new(&root).unwrap();
    for args in [
        r#"{"path":"unicode","byte_offset":2}"#,
        r#"{"path":"unicode","byte_offset":7}"#,
        r#"{"path":"invalid","byte_offset":0}"#,
        r#"{"path":"binary","byte_offset":0}"#,
        r#"{"path":"../secret","byte_offset":0}"#,
        r#"{"path":"unicode","byte_offset":-1}"#,
        r#"{"path":"unicode","byte_offset":0,"extra":true}"#,
        r#"{"path":"unicode"}"#,
    ] {
        assert!(w.try_call("read_file_chunk", args).is_err(), "{args}");
    }
    let eof: serde_json::Value = serde_json::from_str(
        &w.try_call("read_file_chunk", r#"{"path":"unicode","byte_offset":6}"#)
            .unwrap(),
    )
    .unwrap();
    assert_eq!(eof["text"], "");
    assert!(eof["next_offset"].is_null());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn chunk_pages_roundtrip_unicode_and_keep_encoded_response_bounded() {
    let root = temp();
    for symbol in ["é", "文", "🦊"] {
        for split in 0..4 {
            let content = format!(
                "{}{}{}",
                "\u{1}".repeat(8192 - split),
                symbol,
                "z".repeat(8195)
            );
            fs::write(root.join("case"), &content).unwrap();
            let w = Workspace::new(&root).unwrap();
            let mut offset = 0u64;
            let mut observed = String::new();
            for _ in 0..4 {
                let result = w
                    .try_call(
                        "read_file_chunk",
                        &serde_json::json!({"path":"case","byte_offset":offset}).to_string(),
                    )
                    .unwrap();
                assert!(result.len() <= 64 * 1024);
                let result: serde_json::Value = serde_json::from_str(&result).unwrap();
                let text = result["text"].as_str().unwrap();
                observed.push_str(text);
                if let Some(next) = result["next_offset"].as_u64() {
                    assert!(next > offset);
                    assert_eq!(next - offset, text.len() as u64);
                    offset = next;
                } else {
                    break;
                }
            }
            assert_eq!(observed, content, "symbol {symbol} split {split}");
        }
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn chunk_rejects_truncated_utf8_at_page_boundary() {
    let root = temp();
    let mut bytes = vec![b'a'; 8191];
    bytes.push(0xf0);
    fs::write(root.join("incomplete"), bytes).unwrap();
    let w = Workspace::new(&root).unwrap();
    assert!(w
        .try_call(
            "read_file_chunk",
            r#"{"path":"incomplete","byte_offset":0}"#
        )
        .is_err());
    fs::remove_dir_all(root).unwrap();
}

mod edit {
    use super::temp;
    use oh_my_molik::sha256;
    use oh_my_molik::workspace::Workspace;
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    fn digest_hex(bytes: &[u8]) -> String {
        sha256::hex_lowercase(&sha256::digest(bytes))
    }

    fn edit_args(path: &str, old: &str, new: &str, hash: &str) -> String {
        serde_json::json!({
            "path": path,
            "old_text": old,
            "new_text": new,
            "expected_sha256": hash,
        })
        .to_string()
    }

    #[test]
    fn edit_requires_the_explicit_opt_in() {
        let root = temp();
        fs::write(root.join("note.txt"), "alpha beta").unwrap();
        let workspace = Workspace::new(&root).unwrap();
        let hash = digest_hex(b"alpha beta");
        let reply = workspace.call("edit_file", &edit_args("note.txt", "alpha", "gamma", &hash));
        assert!(
            reply.starts_with("error: editing is not enabled"),
            "{reply}"
        );
        assert_eq!(fs::read(root.join("note.txt")).unwrap(), b"alpha beta");
        let readonly = Workspace::new(&root).unwrap().allow_editing_if(false);
        let reply = readonly.call("edit_file", &edit_args("note.txt", "alpha", "gamma", &hash));
        assert!(
            reply.starts_with("error: editing is not enabled"),
            "{reply}"
        );
    }

    #[test]
    fn edit_applies_one_exact_replacement_with_evidence() {
        let root = temp();
        let content = "line one\nline two with cáo 🦊\nline three\n";
        fs::write(root.join("story.txt"), content).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let reply = workspace
            .call(
                "edit_file",
                &edit_args(
                    "story.txt",
                    "line two with cáo 🦊",
                    "the fox escaped",
                    &digest_hex(content.as_bytes()),
                ),
            )
            .to_string();
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["applied"], serde_json::json!(true));
        assert_eq!(evidence["path"], serde_json::json!("story.txt"));
        let updated = fs::read(root.join("story.txt")).unwrap();
        assert_eq!(
            evidence["new_sha256"],
            serde_json::json!(digest_hex(&updated))
        );
        assert_eq!(
            String::from_utf8(updated).unwrap(),
            "line one\nthe fox escaped\nline three\n"
        );
        // The next edit with the old hash must fail closed.
        let reply = workspace.call(
            "edit_file",
            &edit_args(
                "story.txt",
                "fox escaped",
                "fox returned",
                &digest_hex(content.as_bytes()),
            ),
        );
        assert!(
            reply.starts_with("error: file changed since it was read"),
            "{reply}"
        );
    }

    #[test]
    fn edit_rejects_missing_duplicate_and_empty_old_text() {
        let root = temp();
        fs::write(root.join("doc.txt"), "once once twice once").unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let hash = digest_hex(b"once once twice once");
        for (old, reason) in [
            ("never present", "old text not found"),
            ("once", "old text appears more than once"),
        ] {
            let reply = workspace.call("edit_file", &edit_args("doc.txt", old, "x", &hash));
            assert!(reply.starts_with(&format!("error: {reason}")), "{reply}");
        }
        let reply = workspace.call("edit_file", &edit_args("doc.txt", "", "x", &hash));
        assert!(
            reply.starts_with("error: edit text exceeds size limits"),
            "{reply}"
        );
        assert_eq!(
            fs::read(root.join("doc.txt")).unwrap(),
            b"once once twice once"
        );
    }

    #[test]
    fn edit_rejects_bad_digests_oversize_binary_and_symlinks() {
        let root = temp();
        fs::write(root.join("doc.txt"), "content").unwrap();
        fs::write(root.join("binary.bin"), b"a\0b").unwrap();
        fs::write(root.join("latin.bin"), b"caf\xe9").unwrap();
        fs::write(root.join("big.txt"), vec![b'x'; 1024 * 1024 + 1]).unwrap();
        fs::write(root.join("real.txt"), "pointed").unwrap();
        #[cfg(unix)]
        symlink("real.txt", root.join("link.txt")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let cases = [
            (
                "doc.txt",
                ("content", "new", "not-a-digest"),
                "invalid tool arguments",
            ),
            (
                "doc.txt",
                ("content", "new", &"a".repeat(64)),
                "file changed since it was read",
            ),
            (
                "binary.bin",
                ("a", "b", &digest_hex(b"a\0b")),
                "file is not UTF-8 text",
            ),
            (
                "latin.bin",
                ("caf", "x", &digest_hex(b"caf\xe9")),
                "file is not UTF-8 text",
            ),
            (
                "big.txt",
                ("x", "y", &digest_hex(&vec![b'x'; 1024 * 1024 + 1])),
                "file exceeds edit size limit",
            ),
            (
                "missing.txt",
                ("x", "y", &digest_hex(b"x")),
                "path is unavailable",
            ),
        ];
        for (path, (old, new, hash), reason) in cases {
            let reply = workspace.call("edit_file", &edit_args(path, old, new, hash));
            assert!(reply.starts_with(&format!("error: {reason}")), "{reply}");
        }
        #[cfg(unix)]
        {
            let reply = workspace.call(
                "edit_file",
                &edit_args("link.txt", "pointed", "moved", &digest_hex(b"pointed")),
            );
            assert!(reply.starts_with("error: symlinks"), "{reply}");
            assert_eq!(fs::read(root.join("real.txt")).unwrap(), b"pointed");
        }
        assert_eq!(fs::read(root.join("doc.txt")).unwrap(), b"content");
        // Oversized edit text is rejected before any read.
        let reply = workspace.call(
            "edit_file",
            &edit_args(
                "doc.txt",
                &"y".repeat(256 * 1024 + 1),
                "x",
                &digest_hex(b"content"),
            ),
        );
        assert!(
            reply.starts_with("error: edit text exceeds size limits"),
            "{reply}"
        );
        assert_eq!(
            workspace.call("edit_file", r#"{"path":"doc.txt","old_text":"content"}"#),
            "error: invalid tool arguments"
        );
    }

    #[test]
    fn preview_renders_the_exact_replacement_without_touching_the_file() {
        let root = temp();
        let content = "line one\nline two\nline three\nline four\nline five\n";
        fs::write(root.join("note.txt"), content).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let old = "line three";
        let new = "replaced α\nβ line";
        let arguments = edit_args("note.txt", old, new, &digest_hex(content.as_bytes()));
        let preview = workspace.preview_edit(&arguments).unwrap();
        assert!(preview.starts_with("edit preview note.txt: "), "{preview}");
        assert!(
            preview.contains(&format!(
                "replace {} bytes with {} bytes",
                old.len(),
                new.len()
            )),
            "{preview}"
        );
        assert!(preview.contains("@@ -1,5 +1,6 @@"), "{preview}");
        assert!(preview.contains(" line one\n"), "{preview}");
        assert!(preview.contains(" line two\n"), "{preview}");
        assert!(preview.contains("-line three\n"), "{preview}");
        assert!(preview.contains("+replaced α\n"), "{preview}");
        assert!(preview.contains("+β line\n"), "{preview}");
        assert!(preview.contains(" line four\n"), "{preview}");
        assert!(preview.contains(" line five\n"), "{preview}");
        assert_eq!(fs::read(root.join("note.txt")).unwrap(), content.as_bytes());
    }

    #[test]
    fn preview_fails_exactly_like_the_edit_would() {
        let root = temp();
        let content = "alpha beta\ngamma\n";
        fs::write(root.join("note.txt"), content).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let hash = digest_hex(content.as_bytes());
        let missing = workspace.preview_edit(&edit_args("nope.txt", "alpha", "ok", &hash));
        assert_eq!(missing, Err("path is unavailable"));
        let stale = workspace.preview_edit(&edit_args("note.txt", "alpha", "ok", &"0".repeat(64)));
        assert_eq!(
            stale,
            Err("file changed since it was read; read it again first")
        );
        let twice = workspace.preview_edit(&edit_args("note.txt", "a", "ok", &hash));
        assert_eq!(
            twice,
            Err("old text appears more than once; include more surrounding text")
        );
        let gone = workspace.preview_edit(&edit_args("note.txt", "missing text", "ok", &hash));
        assert_eq!(gone, Err("old text not found; read the file again"));
        let disabled = Workspace::new(&root)
            .unwrap()
            .preview_edit(&edit_args("note.txt", "alpha", "ok", &hash));
        assert_eq!(disabled, Err("editing is not enabled for this workspace"));
        let empty = workspace.preview_edit(&edit_args("note.txt", "", "ok", &hash));
        assert_eq!(empty, Err("edit text exceeds size limits"));
        let malformed = workspace.preview_edit("{\"path\":\"note.txt\"}");
        assert_eq!(malformed, Err("invalid tool arguments"));
        fs::write(root.join("raw.bin"), [0u8, 1, 2]).unwrap();
        let binary = workspace.preview_edit(&edit_args("raw.bin", "\u{0}", "ok", &hash));
        assert_eq!(binary, Err("file is not UTF-8 text"));
        assert_eq!(fs::read(root.join("note.txt")).unwrap(), content.as_bytes());
    }

    #[test]
    fn preview_bounds_large_replacements_with_markers() {
        let root = temp();
        let old: String = (0..60).map(|i| format!("row-{i:02}\n")).collect();
        let new: String = (0..40).map(|i| format!("new-{i:02}\n")).collect();
        fs::write(root.join("big.txt"), &old).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let arguments = edit_args("big.txt", &old, &new, &digest_hex(old.as_bytes()));
        let preview = workspace.preview_edit(&arguments).unwrap();
        assert!(preview.contains("@@ -1,60 +1,40 @@"), "{preview}");
        assert!(preview.contains("more removed lines"), "{preview}");
        assert!(preview.contains("more added lines"), "{preview}");
        assert!(preview.lines().count() <= 24, "{preview}");
        assert!(preview.lines().any(|line| line == "-row-00"), "{preview}");
        assert!(preview.lines().any(|line| line == "+new-00"), "{preview}");
    }

    #[test]
    fn preview_truncates_long_lines_on_char_boundaries() {
        let root = temp();
        let body = format!("{}NEEDLE{}", "あ".repeat(80), "β".repeat(120));
        fs::write(root.join("wide.txt"), &body).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let arguments = edit_args("wide.txt", "NEEDLE", "x", &digest_hex(body.as_bytes()));
        let preview = workspace.preview_edit(&arguments).unwrap();
        assert!(preview.contains(" [truncated]"), "{preview}");
        for line in preview.lines() {
            assert!(line.len() <= 212, "{}", line.len());
        }
    }

    #[cfg(unix)]
    #[test]
    fn edit_preserves_the_original_file_mode() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp();
        let content = "keep me secret\n";
        fs::write(root.join("secret.txt"), content).unwrap();
        let path = root.join("secret.txt");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let arguments = edit_args(
            "secret.txt",
            "secret",
            "shared",
            &digest_hex(content.as_bytes()),
        );
        let reply = workspace.call("edit_file", &arguments);
        assert!(reply.contains("\"applied\":true"), "{reply}");
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let wide = root.join("wide.txt");
        fs::write(&wide, content).unwrap();
        fs::set_permissions(&wide, fs::Permissions::from_mode(0o644)).unwrap();
        let arguments = edit_args(
            "wide.txt",
            "secret",
            "shared",
            &digest_hex(content.as_bytes()),
        );
        let reply = workspace.call("edit_file", &arguments);
        assert!(reply.contains("\"applied\":true"), "{reply}");
        let mode = fs::metadata(&wide).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o644);
    }

    #[cfg(windows)]
    #[test]
    fn edit_reports_readonly_files_before_writing() {
        let root = temp();
        let content = "locked\n";
        fs::write(root.join("locked.txt"), content).unwrap();
        let path = root.join("locked.txt");
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_editing();
        let arguments = edit_args(
            "locked.txt",
            "locked",
            "open",
            &digest_hex(content.as_bytes()),
        );
        assert_eq!(workspace.preview_edit(&arguments), Err("file is read-only"));
        assert_eq!(
            workspace.call("edit_file", &arguments),
            "error: file is read-only"
        );
        assert_eq!(fs::read(&path).unwrap(), content.as_bytes());
    }
}

mod search {
    use super::temp;
    use oh_my_molik::workspace::Workspace;
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    fn call(workspace: &Workspace, path: &str, query: &str) -> serde_json::Value {
        let arguments = serde_json::json!({"path": path, "query": query}).to_string();
        serde_json::from_str(&workspace.call("search_files", &arguments)).unwrap()
    }

    #[test]
    fn search_reports_numbered_matches_across_a_bounded_tree() {
        let root = temp();
        fs::create_dir_all(root.join("nested/deep")).unwrap();
        fs::write(
            root.join("note.txt"),
            "alpha bar\nbeta bar\nmiddle\ngamma\n",
        )
        .unwrap();
        fs::write(root.join("nested/other.txt"), "bar in nested\n").unwrap();
        fs::write(root.join("nested/deep/inner.txt"), "deep bar\n").unwrap();
        let workspace = Workspace::new(&root).unwrap();
        let result = call(&workspace, ".", "bar");
        let matches = result["matches"].as_array().unwrap();
        assert_eq!(matches.len(), 4);
        assert_eq!(
            matches[0]["file"],
            serde_json::json!("nested/deep/inner.txt")
        );
        assert_eq!(matches[0]["line"], serde_json::json!(1));
        assert_eq!(matches[0]["text"], serde_json::json!("deep bar"));
        assert_eq!(result["scanned"], serde_json::json!(3));
        assert_eq!(result["truncated"], serde_json::json!(false));
        let single = call(&workspace, "note.txt", "bar");
        assert_eq!(single["matches"].as_array().unwrap().len(), 2);
        assert_eq!(single["scanned"], serde_json::json!(1));
        let none = call(&workspace, ".", "absent-query");
        assert!(none["matches"].as_array().unwrap().is_empty());
    }

    #[test]
    fn search_skips_binary_symlinks_and_git_and_truncates_output() {
        let root = temp();
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::write(root.join(".git/objects/hit.txt"), "bar in git\n").unwrap();
        fs::create_dir_all(root.join("bin")).unwrap();
        fs::write(root.join("bin/data"), b"bar \0 binary\n").unwrap();
        fs::write(root.join("real.txt"), "bar here\n").unwrap();
        fs::write(root.join("target.txt"), "pointed bar\n").unwrap();
        fs::create_dir_all(root.join("linkdir")).unwrap();
        #[cfg(unix)]
        symlink(root.join("bin/data"), root.join("linkdir/link")).unwrap();
        fs::write(root.join("long.txt"), format!("bar {}\n", "x".repeat(400))).unwrap();
        let workspace = Workspace::new(&root).unwrap();
        let result = call(&workspace, ".", "bar");
        let matches = result["matches"].as_array().unwrap();
        let files: Vec<&str> = matches
            .iter()
            .map(|m| m["file"].as_str().unwrap())
            .collect();
        assert!(files.contains(&"real.txt"));
        assert!(files.contains(&"target.txt"));
        assert!(files.contains(&"long.txt"));
        assert!(files
            .iter()
            .all(|f| !f.contains(".git") && !f.contains("link")));
        let long_match = matches.iter().find(|m| m["file"] == "long.txt").unwrap();
        let text = long_match["text"].as_str().unwrap();
        assert!(text.len() <= 201, "truncated line: {}", text.len());
        assert!(text.ends_with('x'));
        // A huge count of matches is capped with the truncated flag.
        fs::write(root.join("dense.txt"), format!("{}\n", "bar\n".repeat(120))).unwrap();
        let result = call(&workspace, ".", "bar");
        assert_eq!(result["matches"].as_array().unwrap().len(), 40);
        assert_eq!(result["truncated"], serde_json::json!(true));
    }

    #[test]
    fn search_validates_arguments_and_paths() {
        let root = temp();
        fs::write(root.join("doc.txt"), "content bar\n").unwrap();
        let workspace = Workspace::new(&root).unwrap();
        assert_eq!(
            workspace.call("search_files", r#"{"path":"."}"#),
            "error: invalid tool arguments"
        );
        assert_eq!(
            workspace.call("search_files", r#"{"path":".","query":"","extra":1}"#),
            "error: invalid tool arguments"
        );
        assert_eq!(
            workspace.call("search_files", r#"{"path":".","query":""}"#),
            "error: invalid tool arguments"
        );
        assert_eq!(
            workspace.call("search_files", r#"{"path":"../outside","query":"bar"}"#),
            "error: path must be relative and cannot traverse parents"
        );
        assert_eq!(
            workspace.call("search_files", r#"{"path":"missing/","query":"bar"}"#),
            "error: path is unavailable"
        );
        assert!(workspace
            .call("search_files", r#"{"path":"doc.txt","query":"missing"}"#)
            .starts_with("{\"matches\":[]"));
    }
}

mod exec {
    use super::temp;
    use oh_my_molik::workspace::Workspace;
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;
    #[cfg(target_os = "linux")]
    use std::process::Command;

    fn exec_args(argv: &[&str], cwd: &str, timeout: u64) -> String {
        serde_json::json!({"argv": argv, "cwd": cwd, "timeout_ms": timeout}).to_string()
    }

    #[test]
    fn exec_requires_the_explicit_opt_in() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap();
        let reply = workspace.call("run_command", &exec_args(&["echo", "hi"], "sub", 1000));
        assert!(
            reply.starts_with("error: execution is not enabled"),
            "{reply}"
        );
    }

    #[cfg(windows)]
    #[test]
    fn exec_is_refused_where_unsupported() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call("run_command", &exec_args(&["echo", "hi"], "sub", 1000));
        assert_eq!(reply, "error: execution is not available on this platform");
    }

    #[cfg(unix)]
    #[test]
    fn exec_reports_network_isolation_in_evidence() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call("run_command", &exec_args(&["echo", "harness"], "sub", 1000));
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(
            evidence["network_isolated"],
            serde_json::json!(true),
            "{reply}"
        );
    }

    // Hosts hardened with apparmor_restrict_unprivileged_userns refuse the
    // namespaces, so assertions about the interface list apply only where
    // namespaces actually work; the denial itself is asserted separately
    // for both mechanisms.
    #[cfg(target_os = "linux")]
    fn namespaces_available() -> bool {
        use std::os::unix::process::CommandExt;
        let mut probe = Command::new("/bin/sh");
        probe.arg("-c").arg("exit 0");
        #[allow(unsafe_code)]
        unsafe {
            probe.pre_exec(|| {
                // Test-only probe: a refusal is fine and just skips the
                // namespace-specific assertion below.
                if libc::unshare(libc::CLONE_NEWUSER) != 0 {
                    std::process::exit(1);
                }
                Ok(())
            });
        }
        probe
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    }

    // In the fresh network namespace /proc/net/dev lists only the down
    // loopback: two header lines plus one interface line.
    #[cfg(target_os = "linux")]
    #[test]
    fn exec_children_see_only_the_loopback_interface() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        if !namespaces_available() {
            return;
        }
        let reply = workspace.call(
            "run_command",
            &exec_args(&["sh", "-c", "wc -l < /proc/net/dev"], "sub", 1000),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0), "{reply}");
        assert_eq!(evidence["stdout"], serde_json::json!("3\n"), "{reply}");
    }

    // Whatever mechanism the host allows (fresh namespaces or the socket
    // filter), the child cannot open a TCP connection through the loopback.
    #[cfg(target_os = "linux")]
    #[test]
    fn exec_children_cannot_open_tcp_connections() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(&["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/9"], "sub", 3000),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(
            evidence["network_isolated"],
            serde_json::json!(true),
            "{reply}"
        );
        assert_ne!(evidence["exit"], serde_json::json!(0), "{reply}");
    }

    // The Seatbelt profile rejects socket creation, so the probe program
    // must fail instead of reaching the network.
    #[cfg(target_os = "macos")]
    #[test]
    fn exec_children_cannot_open_sockets() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(
                &[
                    "/bin/sh",
                    "-c",
                    "curl -sS --max-time 3 -o /dev/null https://example.com; echo exit=$?",
                ],
                "sub",
                10000,
            ),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0), "{reply}");
        let stdout = evidence["stdout"].as_str().unwrap();
        assert_ne!(stdout.trim_end(), "exit=0", "{reply}");
    }

    #[cfg(unix)]
    #[test]
    fn exec_reports_program_evidence_without_inheriting_the_environment() {
        let root = temp();
        fs::create_dir(root.join("sub")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call("run_command", &exec_args(&["echo", "harness"], "sub", 1000));
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0));
        assert_eq!(evidence["timed_out"], serde_json::json!(false));
        assert_eq!(evidence["stdout"], serde_json::json!("harness\n"));
        assert_eq!(evidence["stderr"], serde_json::json!(""));
        let reply = workspace.call("run_command", &exec_args(&["env"], ".", 1000));
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0));
        assert_eq!(evidence["stdout"], serde_json::json!(""));
        let reply = workspace.call("run_command", &exec_args(&["false"], ".", 1000));
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(1));
        let reply = workspace.call(
            "run_command",
            &exec_args(&["sh", "-c", "echo out; echo err 1>&2; exit 3"], ".", 1000),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(3));
        assert_eq!(evidence["stdout"], serde_json::json!("out\n"));
        assert_eq!(evidence["stderr"], serde_json::json!("err\n"));
    }

    #[cfg(unix)]
    #[test]
    fn exec_kills_the_process_group_at_the_timeout() {
        let root = temp();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(&["sh", "-c", "sleep 30"], ".", 200),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["timed_out"], serde_json::json!(true));
        assert_eq!(evidence["signal"], serde_json::json!("SIGKILL"));
        let duration = evidence["duration_ms"].as_u64().unwrap();
        assert!(duration >= 200, "{duration}");
        assert!(duration < 10000, "{duration}");
    }

    #[cfg(unix)]
    #[test]
    fn exec_truncates_oversized_output_with_explicit_flags() {
        let root = temp();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(&["sh", "-c", "seq 1 100000"], ".", 2000),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0));
        assert_eq!(evidence["stdout_truncated"], serde_json::json!(true));
        assert_eq!(evidence["stderr_truncated"], serde_json::json!(false));
        let stdout = evidence["stdout"].as_str().unwrap();
        assert_eq!(stdout.len(), 5 * 1024);
    }

    #[cfg(unix)]
    #[test]
    fn exec_validates_the_cwd_like_every_other_path() {
        let root = temp();
        fs::write(root.join("file.txt"), "text").unwrap();
        fs::create_dir(root.join("real")).unwrap();
        symlink(root.join("real"), root.join("link")).unwrap();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        assert_eq!(
            workspace.call("run_command", &exec_args(&["echo", "x"], "../out", 1000)),
            "error: path must be relative and cannot traverse parents"
        );
        assert_eq!(
            workspace.call("run_command", &exec_args(&["echo", "x"], "missing", 1000)),
            "error: path is unavailable"
        );
        assert_eq!(
            workspace.call("run_command", &exec_args(&["echo", "x"], "file.txt", 1000)),
            "error: path is not a directory"
        );
        assert_eq!(
            workspace.call("run_command", &exec_args(&["echo", "x"], "link", 1000)),
            "error: symlinks are not supported"
        );
        let too_many: Vec<&str> = std::iter::repeat_n("x", 9).collect();
        assert_eq!(
            workspace.call("run_command", &exec_args(&too_many, ".", 1000)),
            "error: invalid tool arguments"
        );
        assert_eq!(
            workspace.call("run_command", &exec_args(&["echo", "x"], ".", 50)),
            "error: invalid tool arguments"
        );
    }

    #[cfg(unix)]
    #[test]
    fn exec_caps_are_policy_not_arguments() {
        let root = temp();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(
                &[
                    "sh",
                    "-c",
                    "echo as=$(ulimit -v) cpu=$(ulimit -t) files=$(ulimit -n)",
                ],
                ".",
                1000,
            ),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(evidence["exit"], serde_json::json!(0), "{reply}");
        let stdout = evidence["stdout"].as_str().unwrap();
        // Address space is reported in KiB (Linux only — XNU refuses the
        // RLIMIT_AS change), CPU time in seconds and the descriptor limit
        // as a plain count, on both dash and bash.
        #[cfg(target_os = "linux")]
        assert!(stdout.contains("as=1048576"), "{stdout}");
        assert!(stdout.contains("cpu=120"), "{stdout}");
        assert!(stdout.contains("files=512"), "{stdout}");
    }

    #[cfg(unix)]
    #[test]
    fn exec_file_size_cap_ends_the_writer() {
        let root = temp();
        let workspace = Workspace::new(&root).unwrap().allow_executing();
        let reply = workspace.call(
            "run_command",
            &exec_args(
                &[
                    "dd",
                    "if=/dev/zero",
                    "of=big.bin",
                    "bs=1048576",
                    "count=200",
                ],
                ".",
                30000,
            ),
        );
        let evidence: serde_json::Value = serde_json::from_str(&reply).unwrap();
        // 200 MiB of writes against the 128 MiB per-file cap: the writer
        // dies on SIGXFSZ instead of finishing the file.
        assert_eq!(evidence["exit"], serde_json::Value::Null, "{reply}");
        assert_eq!(evidence["signal"], serde_json::json!("SIGXFSZ"));
        assert_eq!(evidence["timed_out"], serde_json::json!(false));
        let _ = fs::remove_dir_all(&root);
    }
}
