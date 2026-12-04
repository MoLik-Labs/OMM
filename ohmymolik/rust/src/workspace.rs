//! Read-only best-effort workspace inspection, plus an opt-in, hash-preconditioned
//! exact-text file edit. Not an OS sandbox.
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::sha256;

const MAX_FILE: u64 = 64 * 1024;
const MAX_ENTRIES: usize = 200;
const MAX_SCAN: u64 = 4 * 1024 * 1024;
// JSON escaping may expand each byte up to sixfold. Keep within Session's 64 KiB result limit.
const MAX_PAGE_BYTES: usize = 8 * 1024;
const MAX_PAGE_LINES: u64 = 200;
// Editing rewrites the whole file, so its bound stays tighter than the read scan.
const MAX_EDIT_FILE: u64 = 1024 * 1024;
const MAX_EDIT_TEXT: usize = 256 * 1024;
// The approval preview renders a bounded hunk, never the whole replacement.
const MAX_PREVIEW_CONTEXT: usize = 2;
const MAX_PREVIEW_REGION: usize = 8;
const MAX_PREVIEW_LINE: usize = 200;
// Execution is opt-in, shell-free, and bounded on every axis it exposes.
const MAX_EXEC_ARGV: usize = 8;
const MAX_EXEC_ARG_BYTES: usize = 4096;
// 5 KiB per stream: JSON escaping can grow each byte sixfold and the whole
// result must stay inside the session's 64 KiB tool-result budget.
#[cfg(unix)]
const MAX_EXEC_OUTPUT: usize = 5 * 1024;
// Resource caps are policy constants of the tool, not per-call arguments:
// 1 GiB of address space (Linux only — XNU rejects lowering RLIMIT_AS
// with EINVAL, so macOS cannot enforce it and runs without that cap),
// 120 s of CPU time (matching the wall-clock ceiling), 128 MiB per
// written file and 512 open file descriptors. They run inside the child
// between fork and exec, so the CLI and every unrelated process keep
// their own limits.
#[cfg(target_os = "linux")]
const MAX_EXEC_MEMORY_BYTES: u64 = 1024 * 1024 * 1024;
#[cfg(unix)]
const MAX_EXEC_CPU_SECONDS: u64 = 120;
#[cfg(unix)]
const MAX_EXEC_FILE_BYTES: u64 = 128 * 1024 * 1024;
#[cfg(unix)]
const MAX_EXEC_OPEN_FILES: u64 = 512;
// A search walks a bounded tree and returns a bounded number of numbered lines.
const MAX_SEARCH_FILES: usize = 400;
const MAX_SEARCH_FILE: u64 = 1024 * 1024;
const MAX_SEARCH_MATCHES: usize = 40;
const MAX_SEARCH_QUERY: usize = 256;
const MAX_SEARCH_LINE: usize = 200;
const MAX_SEARCH_DEPTH: usize = 8;

/// A single source of truth for the Chat and MCP tool schemas.
pub fn tool_specs() -> Vec<Value> {
    vec![
        json!({"name":"list_files", "description":"List entries in a workspace-relative directory", "parameters":{"type":"object","properties":{"path":{"type":"string"}},"required":["path"],"additionalProperties":false}}),
        json!({"name":"read_file", "description":"Read a UTF-8 file up to 64 KiB in the selected workspace", "parameters":{"type":"object","properties":{"path":{"type":"string"}},"required":["path"],"additionalProperties":false}}),
        json!({"name":"read_file_range", "description":"Read a numbered page of UTF-8 lines. Use next_line to continue; scanning is capped at the first 4 MiB.", "parameters":{"type":"object","properties":{"path":{"type":"string"},"start_line":{"type":"integer","minimum":1},"line_count":{"type":"integer","minimum":1,"maximum":200}},"required":["path","start_line","line_count"],"additionalProperties":false}}),
        json!({"name":"read_file_chunk", "description":"Read up to 8 KiB of UTF-8 text at a byte offset. Start at zero and use next_offset to continue, even beyond 4 MiB. The offset must be a UTF-8 character boundary.", "parameters":{"type":"object","properties":{"path":{"type":"string"},"byte_offset":{"type":"integer","minimum":0}},"required":["path","byte_offset"],"additionalProperties":false}}),
        json!({"name":"search_files", "description":"Search UTF-8 files for an exact query string and return numbered matching lines. The walk skips .git metadata, symlinks and binary files; results are capped.", "parameters":{"type":"object","properties":{"path":{"type":"string"},"query":{"type":"string","minLength":1,"maxLength":256}},"required":["path","query"],"additionalProperties":false}}),
    ]
}

pub(crate) fn is_sha256_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn same_digest(actual: &str, expected: &str) -> bool {
    is_sha256_digest(expected) && actual == expected
}

/// Cut at `limit` bytes without splitting a UTF-8 character.
fn truncate_bytes(text: &str, limit: usize) -> String {
    if text.len() <= limit {
        return text.to_owned();
    }
    let mut end = limit;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_owned()
}

struct SearchState<'q> {
    query: &'q str,
    matches: Vec<Value>,
    scanned: usize,
    truncated: bool,
}

/// The schema for the opt-in execution tool; never part of the read-only
/// `tool_specs` and never advertised by the MCP server.
pub fn run_command_spec() -> Value {
    json!({"name":"run_command","description":"Start one program with no shell, an empty environment, a workspace-relative cwd, captured output capped per stream and a hard timeout that kills the process group. Refused where execution support is unavailable.","parameters":{"type":"object","properties":{"argv":{"type":"array","items":{"type":"string","minLength":1},"minItems":1,"maxItems":8},"cwd":{"type":"string"},"timeout_ms":{"type":"integer","minimum":100,"maximum":120000}},"required":["argv","cwd","timeout_ms"],"additionalProperties":false}})
}

/// The schema for the opt-in edit tool; never part of the read-only `tool_specs`.
pub fn edit_tool_spec() -> Value {
    json!({"name":"edit_file","description":"Replace one exact occurrence of old_text in a UTF-8 workspace file. Requires expected_sha256, the lowercase SHA-256 of the current file content, so read the file first. Fails when the content changed or old_text does not appear exactly once.","parameters":{"type":"object","properties":{"path":{"type":"string"},"old_text":{"type":"string","minLength":1},"new_text":{"type":"string"},"expected_sha256":{"type":"string","pattern":"^[0-9a-f]{64}$"}},"required":["path","old_text","new_text","expected_sha256"],"additionalProperties":false}})
}

pub(crate) fn valid_tool_arguments(name: &str, value: &Value) -> bool {
    let Some(args) = value.as_object() else {
        return false;
    };
    if name == "run_command" {
        return args.len() == 3
            && args
                .get("argv")
                .and_then(Value::as_array)
                .is_some_and(|argv| {
                    !argv.is_empty()
                        && argv.len() <= MAX_EXEC_ARGV
                        && argv.iter().all(|item| {
                            item.as_str().is_some_and(|word| {
                                !word.is_empty()
                                    && word.len() <= MAX_EXEC_ARG_BYTES
                                    && !word.contains('\0')
                            })
                        })
                })
            && args.get("cwd").and_then(Value::as_str).is_some()
            && args
                .get("timeout_ms")
                .and_then(Value::as_u64)
                .is_some_and(|ms| (100..=120000).contains(&ms));
    }
    if args.get("path").and_then(Value::as_str).is_none() {
        return false;
    }
    match name {
        "read_file" | "list_files" => args.len() == 1,
        "search_files" => {
            args.len() == 2
                && args
                    .get("query")
                    .and_then(Value::as_str)
                    .is_some_and(|query| !query.is_empty() && query.len() <= MAX_SEARCH_QUERY)
        }
        "read_file_chunk" => {
            args.len() == 2 && args.get("byte_offset").and_then(Value::as_u64).is_some()
        }
        "read_file_range" => {
            args.len() == 3
                && args
                    .get("start_line")
                    .and_then(Value::as_u64)
                    .is_some_and(|n| n > 0)
                && args
                    .get("line_count")
                    .and_then(Value::as_u64)
                    .is_some_and(|n| (1..=MAX_PAGE_LINES).contains(&n))
        }
        "edit_file" => {
            args.len() == 4
                && args.get("old_text").and_then(Value::as_str).is_some()
                && args.get("new_text").and_then(Value::as_str).is_some()
                && args
                    .get("expected_sha256")
                    .and_then(Value::as_str)
                    .is_some_and(is_sha256_digest)
        }
        _ => false,
    }
}

fn is_git_metadata(name: &std::ffi::OsStr) -> bool {
    let name = name.to_string_lossy();
    let name = name
        .split(':')
        .next()
        .unwrap_or("")
        .trim_end_matches([' ', '.']);
    name.eq_ignore_ascii_case(".git")
}

pub struct Workspace {
    root: PathBuf,
    editing: bool,
    executing: bool,
}

impl Workspace {
    pub fn new(root: &Path) -> Result<Self, &'static str> {
        let root = fs::canonicalize(root).map_err(|_| "cannot resolve workspace")?;
        if root
            .components()
            .any(|part| matches!(part, Component::Normal(name) if is_git_metadata(name)))
        {
            return Err("workspace cannot be inside git metadata");
        }
        if !root.is_dir() {
            return Err("workspace must be an existing directory");
        }
        Ok(Self {
            root,
            editing: false,
            executing: false,
        })
    }

    /// Opt in to `edit_file`. The MCP server never calls this; editing stays
    /// read-only there. Consent comes from the human via `--allow-edit`, and
    /// every edit still requires the file's current SHA-256 to match.
    pub fn allow_editing(self) -> Self {
        self.allow_editing_if(true)
    }

    pub fn allow_editing_if(mut self, enabled: bool) -> Self {
        self.editing = self.editing || enabled;
        self
    }

    /// Opt in to `run_command`. The MCP server never calls this; execution
    /// stays off there. Consent comes from the human via
    /// `--allow-unsafe-execution`, and the tool stays refused on platforms
    /// without process-tree support.
    pub fn allow_executing(self) -> Self {
        self.allow_executing_if(true)
    }

    pub fn allow_executing_if(mut self, enabled: bool) -> Self {
        self.executing = self.executing || enabled;
        self
    }

    fn resolve(&self, path: &str) -> Result<PathBuf, &'static str> {
        if path.is_empty() || path.len() > 4096 || path.contains('\0') {
            return Err("invalid workspace path");
        }
        let mut result = self.root.clone();
        for part in Path::new(path).components() {
            match part {
                Component::CurDir => {}
                Component::Normal(name) => {
                    if is_git_metadata(name) {
                        return Err("git metadata is not available");
                    }
                    result.push(name);
                    let metadata =
                        fs::symlink_metadata(&result).map_err(|_| "path is unavailable")?;
                    if metadata.file_type().is_symlink() {
                        return Err("symlinks are not supported");
                    }
                }
                _ => return Err("path must be relative and cannot traverse parents"),
            }
        }
        Ok(result)
    }

    /// Model-visible failures are intentionally generic; file names and content
    /// returned by successful calls will be sent to the selected model endpoint.
    pub fn call(&self, name: &str, arguments: &str) -> String {
        self.try_call(name, arguments)
            .unwrap_or_else(|error| format!("error: {error}"))
    }

    /// Structured result for protocol adapters; unlike `call`, file content
    /// beginning with `error:` cannot be mistaken for an execution failure.
    pub fn try_call(&self, name: &str, arguments: &str) -> Result<String, &'static str> {
        let args: Value = serde_json::from_str(arguments).map_err(|_| "invalid tool arguments")?;
        if !valid_tool_arguments(name, &args) {
            return Err("invalid tool arguments");
        }
        if name == "run_command" {
            return self.run_command(&args);
        }
        let path = args["path"].as_str().ok_or("invalid tool arguments")?;
        if name == "read_file_chunk" {
            return self.read_chunk(path, args["byte_offset"].as_u64().unwrap());
        }
        if name == "read_file_range" {
            return self.read_range(
                path,
                args["start_line"].as_u64().unwrap(),
                args["line_count"].as_u64().unwrap(),
            );
        }
        if name == "edit_file" {
            return self.edit_file(
                path,
                args["old_text"].as_str().unwrap_or(""),
                args["new_text"].as_str().unwrap_or(""),
                args["expected_sha256"].as_str().unwrap_or(""),
            );
        }
        if name == "search_files" {
            return self.search_files(path, args["query"].as_str().unwrap_or(""));
        }
        self.call_path(name, path)
    }

    fn read_chunk(&self, path: &str, offset: u64) -> Result<String, &'static str> {
        let resolved = self.resolve(path)?;
        let info = fs::symlink_metadata(&resolved).map_err(|_| "path is unavailable")?;
        if !info.file_type().is_file() {
            return Err("path is not a regular file");
        }
        let mut file = File::open(resolved).map_err(|_| "cannot open file")?;
        if offset > file.metadata().map_err(|_| "cannot inspect file")?.len() {
            return Err("byte offset exceeds file size");
        }
        file.seek(SeekFrom::Start(offset))
            .map_err(|_| "cannot seek file")?;
        // Four lookahead bytes let us distinguish a split character from a malformed one.
        let mut bytes = Vec::new();
        file.take((MAX_PAGE_BYTES + 4) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| "cannot read file")?;
        let candidate = bytes.len().min(MAX_PAGE_BYTES);
        let end = match std::str::from_utf8(&bytes[..candidate]) {
            Ok(_) => candidate,
            Err(e) if e.error_len().is_none() && candidate == MAX_PAGE_BYTES => {
                let valid = e.valid_up_to();
                // The incomplete final codepoint must be complete and valid in the lookahead.
                let suffix = &bytes[valid..];
                if !(1..=suffix.len().min(4)).any(|n| std::str::from_utf8(&suffix[..n]).is_ok()) {
                    return Err("file is not UTF-8 text");
                }
                valid
            }
            Err(_) => return Err("file is not UTF-8 text"),
        };
        if bytes[..end].contains(&0) {
            return Err("file is not UTF-8 text");
        }
        let text = std::str::from_utf8(&bytes[..end]).map_err(|_| "file is not UTF-8 text")?;
        let next = if bytes.len() > end {
            Some(
                offset
                    .checked_add(end as u64)
                    .ok_or("byte offset overflow")?,
            )
        } else {
            None
        };
        Ok(json!({"byte_offset":offset,"text":text,"next_offset":next}).to_string())
    }

    fn read_range(&self, path: &str, start: u64, count: u64) -> Result<String, &'static str> {
        let resolved = self.resolve(path)?;
        let info = fs::symlink_metadata(&resolved).map_err(|_| "path is unavailable")?;
        if !info.file_type().is_file() {
            return Err("path is not a regular file");
        }
        let file = File::open(resolved).map_err(|_| "cannot open file")?;
        let mut reader = BufReader::new(file.take(MAX_SCAN + 1));
        let mut bytes = Vec::new();
        let mut scanned = 0u64;
        let mut current = 1u64;
        let mut page_bytes = 0usize;
        let mut lines = Vec::new();
        let mut next = None;
        loop {
            bytes.clear();
            let size = reader
                .read_until(b'\n', &mut bytes)
                .map_err(|_| "cannot read file")?;
            if size == 0 {
                break;
            }
            scanned += size as u64;
            if scanned > MAX_SCAN {
                return Err("file range exceeds scan limit");
            }
            if current >= start {
                if bytes.last() == Some(&b'\n') {
                    bytes.pop();
                    if bytes.last() == Some(&b'\r') {
                        bytes.pop();
                    }
                }
                if bytes.len() > MAX_PAGE_BYTES {
                    return Err("line exceeds page size limit");
                }
                if bytes.contains(&0) {
                    return Err("file is not UTF-8 text");
                }
                let text = std::str::from_utf8(&bytes).map_err(|_| "file is not UTF-8 text")?;
                if page_bytes + bytes.len() > MAX_PAGE_BYTES {
                    next = Some(current);
                    break;
                }
                page_bytes += bytes.len();
                lines.push(json!({"line":current,"text":text}));
                if lines.len() as u64 == count {
                    if !reader
                        .fill_buf()
                        .map_err(|_| "cannot read file")?
                        .is_empty()
                    {
                        next = Some(current + 1);
                    }
                    break;
                }
            }
            current += 1;
        }
        Ok(json!({"lines":lines,"next_line":next}).to_string())
    }

    /// Apply one exact-text replacement. Fails closed: editing must be enabled,
    /// the file's current SHA-256 must equal `expected_sha256` (binding the edit
    /// to the content the caller actually read), and `old_text` must occur
    /// exactly once. The replacement is written to a temporary file in the same
    /// directory and renamed over the target, so a failed write leaves the
    /// original untouched. The rename step is atomic on POSIX; on Windows it is
    /// a best-effort replace. Durability against power loss is not guaranteed.
    fn edit_file(
        &self,
        path: &str,
        old_text: &str,
        new_text: &str,
        expected_sha256: &str,
    ) -> Result<String, &'static str> {
        if !self.editing {
            return Err("editing is not enabled for this workspace");
        }
        if old_text.is_empty() || old_text.len() > MAX_EDIT_TEXT || new_text.len() > MAX_EDIT_TEXT {
            return Err("edit text exceeds size limits");
        }
        let (resolved, text) = self.load_editable(path)?;
        let actual = sha256::hex_lowercase(&sha256::digest(text.as_bytes()));
        if !same_digest(&actual, expected_sha256) {
            return Err("file changed since it was read; read it again first");
        }
        let at = single_match_offset(&text, old_text)?;
        let mut updated = String::with_capacity(text.len() - old_text.len() + new_text.len());
        updated.push_str(&text[..at]);
        updated.push_str(new_text);
        updated.push_str(&text[at + old_text.len()..]);
        let permissions = fs::metadata(&resolved)
            .map_err(|_| "cannot inspect file")?
            .permissions();
        let directory = resolved.parent().ok_or("path is unavailable")?;
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let temporary = directory.join(format!(".fcc-edit-{}-{nanos}", std::process::id()));
        let outcome =
            self.write_replacement(&temporary, &resolved, updated.as_bytes(), &permissions);
        if outcome.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        outcome?;
        Ok(json!({
            "applied": true,
            "path": path,
            "old_bytes": old_text.len(),
            "new_bytes": new_text.len(),
            "new_sha256": sha256::hex_lowercase(&sha256::digest(updated.as_bytes())),
        })
        .to_string())
    }

    /// Renders, for the approval prompt, the exact replacement a proposed
    /// `edit_file` call would make if it executed now. Every check the edit
    /// performs runs here first, so a preview either shows the change or
    /// reports the same failure the edit would return. Read-only: no file is
    /// touched and the rendered hunk is bounded in lines and bytes.
    pub fn preview_edit(&self, arguments: &str) -> Result<String, &'static str> {
        let args: Value = serde_json::from_str(arguments).map_err(|_| "invalid tool arguments")?;
        if !valid_tool_arguments("edit_file", &args) {
            return Err("invalid tool arguments");
        }
        if !self.editing {
            return Err("editing is not enabled for this workspace");
        }
        let path = args["path"].as_str().ok_or("invalid tool arguments")?;
        let old_text = args["old_text"].as_str().unwrap_or("");
        let new_text = args["new_text"].as_str().unwrap_or("");
        let expected_sha256 = args["expected_sha256"].as_str().unwrap_or("");
        if old_text.is_empty() || old_text.len() > MAX_EDIT_TEXT || new_text.len() > MAX_EDIT_TEXT {
            return Err("edit text exceeds size limits");
        }
        let (_resolved, text) = self.load_editable(path)?;
        let actual = sha256::hex_lowercase(&sha256::digest(text.as_bytes()));
        if !same_digest(&actual, expected_sha256) {
            return Err("file changed since it was read; read it again first");
        }
        let at = single_match_offset(&text, old_text)?;
        Ok(render_edit_preview(path, &text, at, old_text, new_text))
    }

    /// Starts exactly one program, without a shell, with an empty
    /// environment, inside a workspace directory. Output is captured with a
    /// per-stream cap and the process group ends at the timeout. The child
    /// has no network access (fresh namespaces on Linux, a Seatbelt profile
    /// on macOS) and hard resource caps; the tool is refused before doing
    /// anything on platforms without support.
    fn run_command(&self, args: &Value) -> Result<String, &'static str> {
        if !self.executing {
            return Err("execution is not enabled for this workspace");
        }
        #[cfg(unix)]
        {
            self.run_command_unix(args)
        }
        #[cfg(not(unix))]
        {
            let _ = args;
            Err("execution is not available on this platform")
        }
    }

    #[cfg(unix)]
    fn run_command_unix(&self, args: &Value) -> Result<String, &'static str> {
        use std::os::unix::process::{CommandExt, ExitStatusExt};
        use std::process::{Command, Stdio};
        use std::time::{Duration, Instant};

        let argv: Vec<&str> = args["argv"]
            .as_array()
            .expect("validated argv")
            .iter()
            .map(|item| item.as_str().unwrap_or(""))
            .collect();
        let cwd = self.resolve(args["cwd"].as_str().unwrap_or(""))?;
        if !cwd.is_dir() {
            return Err("path is not a directory");
        }
        let timeout = Duration::from_millis(args["timeout_ms"].as_u64().unwrap_or(0));
        let mut command = Command::new(argv[0]);
        command.args(&argv[1..]);
        command.current_dir(&cwd);
        // The environment starts empty: nothing leaks from the CLI process,
        // and the child inherits no credentials or locale surprises.
        command.env_clear();
        command.stdin(Stdio::null());
        command.stdout(Stdio::piped());
        command.stderr(Stdio::piped());
        // The child leads its own group so the timeout ends the whole tree.
        command.process_group(0);
        // Caps go on inside the freshly forked child before the program
        // starts; a platform that rejects one fails the spawn rather than
        // running without its limits.
        exec_caps::apply(&mut command);
        // A refused cap or a missing program stays fail-closed but returns
        // JSON evidence the model can quote, including the OS error that
        // explains why nothing ran.
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                return Ok(json!({
                    "error": "cannot start program",
                    "os_error": error.to_string(),
                })
                .to_string())
            }
        };
        let stdout = drain(child.stdout.take().expect("piped stdout"), MAX_EXEC_OUTPUT);
        let stderr = drain(child.stderr.take().expect("piped stderr"), MAX_EXEC_OUTPUT);
        let started = Instant::now();
        let deadline = started + timeout;
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => {
                    if Instant::now() >= deadline {
                        timed_out = true;
                        if !exec_caps::kill_group(child.id()) {
                            let _ = child.kill();
                        }
                        break child.wait().map_err(|_| "cannot collect exit status")?;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(_) => return Err("cannot collect exit status"),
            }
        };
        let duration = started.elapsed();
        let (stdout_bytes, stdout_truncated) =
            stdout.join().map_err(|_| "cannot capture output")?;
        let (stderr_bytes, stderr_truncated) =
            stderr.join().map_err(|_| "cannot capture output")?;
        let signal = status.signal().map(|code| match signal_name(code) {
            Some(name) => name.to_string(),
            None => format!("SIG{code}"),
        });
        Ok(json!({
            "exit": status.code(),
            "signal": signal,
            "timed_out": timed_out,
            "duration_ms": duration.as_millis() as u64,
            "network_isolated": true,
            "stdout": String::from_utf8_lossy(&stdout_bytes),
            "stdout_truncated": stdout_truncated,
            "stderr": String::from_utf8_lossy(&stderr_bytes),
            "stderr_truncated": stderr_truncated,
        })
        .to_string())
    }

    /// Loads the file an edit would rewrite under every read-side rule the
    /// edit enforces, so previews and edits observe the same failures.
    fn load_editable(&self, path: &str) -> Result<(PathBuf, String), &'static str> {
        let resolved = self.resolve(path)?;
        let info = fs::symlink_metadata(&resolved).map_err(|_| "path is unavailable")?;
        if !info.file_type().is_file() {
            return Err("path is not a regular file");
        }
        // Windows cannot atomically replace a read-only target, so refuse
        // before writing anything instead of failing at the rename step.
        #[cfg(windows)]
        if info.permissions().readonly() {
            return Err("file is read-only");
        }
        let mut bytes = Vec::new();
        File::open(&resolved)
            .and_then(|file| file.take(MAX_EDIT_FILE + 1).read_to_end(&mut bytes))
            .map_err(|_| "cannot read file")?;
        if bytes.len() as u64 > MAX_EDIT_FILE {
            return Err("file exceeds edit size limit");
        }
        if bytes.contains(&0) {
            return Err("file is not UTF-8 text");
        }
        let text = String::from_utf8(bytes).map_err(|_| "file is not UTF-8 text")?;
        Ok((resolved, text))
    }

    fn write_replacement(
        &self,
        temporary: &Path,
        target: &Path,
        content: &[u8],
        permissions: &fs::Permissions,
    ) -> Result<(), &'static str> {
        let mut file = File::create(temporary).map_err(|_| "cannot write edited file")?;
        file.write_all(content)
            .map_err(|_| "cannot write edited file")?;
        file.sync_all().map_err(|_| "cannot flush edited file")?;
        drop(file);
        // A fresh file would otherwise carry default permissions, turning a
        // 0600 secret into a 0644 one; copy the originals before the rename.
        fs::set_permissions(temporary, permissions.clone())
            .map_err(|_| "cannot preserve file permissions")?;
        fs::rename(temporary, target).map_err(|_| "cannot replace file")
    }

    /// Exact-string search across a bounded file tree. Deterministic sorted
    /// depth-first order, numbered lines, and no content from skipped files
    /// (.git, symlinks, non-UTF-8 or NUL-containing files, files above 1 MiB).
    /// Matches are capped at 40 lines of at most 200 bytes each; `truncated`
    /// reports when the file or match budget ran out first.
    fn search_files(&self, path: &str, query: &str) -> Result<String, &'static str> {
        let resolved = self.resolve(path)?;
        let mut state = SearchState {
            query,
            matches: Vec::new(),
            scanned: 0,
            truncated: false,
        };
        if resolved.is_dir() {
            self.search_directory(&resolved, 0, &mut state)?;
        } else {
            self.search_one(&resolved, &mut state)?;
        }
        Ok(json!({
            "matches": state.matches,
            "scanned": state.scanned,
            "truncated": state.truncated,
        })
        .to_string())
    }

    fn search_directory(
        &self,
        directory: &Path,
        depth: usize,
        state: &mut SearchState<'_>,
    ) -> Result<(), &'static str> {
        let mut entries: Vec<PathBuf> = Vec::new();
        for entry in fs::read_dir(directory).map_err(|_| "cannot read directory")? {
            let entry = entry.map_err(|_| "cannot read directory")?;
            let name = entry.file_name();
            if is_git_metadata(name.as_os_str()) {
                continue;
            }
            let kind = entry.file_type().map_err(|_| "cannot inspect entry")?;
            if kind.is_symlink() {
                continue;
            }
            entries.push(entry.path());
        }
        entries.sort();
        for entry in entries {
            if state.truncated {
                return Ok(());
            }
            let kind = fs::symlink_metadata(&entry)
                .map_err(|_| "cannot inspect entry")?
                .file_type();
            if kind.is_dir() {
                if depth < MAX_SEARCH_DEPTH {
                    self.search_directory(&entry, depth + 1, state)?;
                }
                continue;
            }
            self.search_one(&entry, state)?;
        }
        Ok(())
    }

    fn search_one(&self, file: &Path, state: &mut SearchState<'_>) -> Result<(), &'static str> {
        if state.scanned >= MAX_SEARCH_FILES {
            state.truncated = true;
            return Ok(());
        }
        let info = fs::symlink_metadata(file).map_err(|_| "cannot inspect entry")?;
        if !info.file_type().is_file() || info.len() > MAX_SEARCH_FILE {
            return Ok(());
        }
        let bytes = fs::read(file).map_err(|_| "cannot read file")?;
        if bytes.contains(&0) {
            return Ok(());
        }
        let Ok(text) = String::from_utf8(bytes) else {
            return Ok(());
        };
        state.scanned += 1;
        let relative = file
            .strip_prefix(&self.root)
            .unwrap_or(file)
            .to_string_lossy()
            .replace('\\', "/");
        for (index, line) in text.lines().enumerate() {
            if !line.contains(state.query) {
                continue;
            }
            state.matches.push(json!({
                "file": relative,
                "line": index + 1,
                "text": truncate_bytes(line, MAX_SEARCH_LINE),
            }));
            if state.matches.len() >= MAX_SEARCH_MATCHES {
                state.truncated = true;
                return Ok(());
            }
        }
        Ok(())
    }

    pub(crate) fn call_path(&self, name: &str, path: &str) -> Result<String, &'static str> {
        let resolved = self.resolve(path)?;
        match name {
            "read_file" => {
                let info = fs::symlink_metadata(&resolved).map_err(|_| "path is unavailable")?;
                if !info.file_type().is_file() {
                    return Err("path is not a regular file");
                }
                let file = File::open(resolved).map_err(|_| "cannot open file")?;
                let mut bytes = Vec::new();
                file.take(MAX_FILE + 1)
                    .read_to_end(&mut bytes)
                    .map_err(|_| "cannot read file")?;
                if bytes.len() as u64 > MAX_FILE {
                    return Err("file exceeds size limit");
                }
                if bytes.contains(&0) {
                    return Err("file is not UTF-8 text");
                }
                String::from_utf8(bytes).map_err(|_| "file is not UTF-8 text")
            }
            "list_files" => {
                let dir = fs::read_dir(resolved).map_err(|_| "cannot read directory")?;
                let mut entries = Vec::new();
                let mut truncated = false;
                for entry in dir {
                    let entry = entry.map_err(|_| "cannot read directory")?;
                    if entries.len() >= MAX_ENTRIES {
                        truncated = true;
                        break;
                    }
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    if is_git_metadata(entry.file_name().as_os_str()) {
                        continue;
                    }
                    let kind = entry.file_type().map_err(|_| "cannot inspect entry")?;
                    let kind = if kind.is_symlink() {
                        "symlink"
                    } else if kind.is_dir() {
                        "directory"
                    } else if kind.is_file() {
                        "file"
                    } else {
                        "other"
                    };
                    entries.push(json!({"name":name,"type":kind}));
                }
                entries.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
                Ok(json!({"entries":entries,"truncated":truncated}).to_string())
            }
            _ => Err("unknown tool"),
        }
    }
}

/// The one deliberate unsafe site in the library: POSIX resource limits
/// have no safe std equivalent and must be applied inside the child
/// between fork and exec. The closure calls `setrlimit` only; a platform
/// that refuses a cap makes the spawn fail so nothing runs without its
/// limits.
#[cfg(unix)]
mod exec_caps {
    use super::{MAX_EXEC_CPU_SECONDS, MAX_EXEC_FILE_BYTES, MAX_EXEC_OPEN_FILES};
    // XNU refuses lowering RLIMIT_AS with EINVAL, so the address-space cap
    // (and its constant) only exist on Linux.
    #[cfg(target_os = "linux")]
    use super::MAX_EXEC_MEMORY_BYTES;
    use std::io;
    use std::os::unix::process::CommandExt;
    use std::process::Command;

    /// SAFETY: `pre_exec` runs the closure once in the freshly forked child
    /// before exec. The closure touches no state the parent owns and calls
    /// only async-signal-safe functions (`setrlimit`); returning the OS
    /// error aborts the spawn instead of exceeding the policy.
    #[allow(unsafe_code)]
    pub(super) fn apply(command: &mut Command) {
        // `RLIMIT_*` and the resource parameter of `setrlimit` are typed per
        // platform (u32 on Linux GNU, c_int on macOS), so the caps go
        // through a local macro that keeps each platform's types intact
        // instead of casting everything through one fixed type.
        macro_rules! cap {
            ($name:literal, $resource:expr, $value:expr) => {{
                let limit = libc::rlimit {
                    rlim_cur: $value as libc::rlim_t,
                    rlim_max: $value as libc::rlim_t,
                };
                if libc::setrlimit($resource, &limit) != 0 {
                    // The exec-status pipe carries only a raw errno, so the
                    // parent would lose any formatted message; name the
                    // cap on the child's stderr and keep the real errno.
                    let label = concat!("oh-my-molik: resource cap refused: ", $name, "\n");
                    let _ = libc::write(2, label.as_ptr().cast(), label.len());
                    return Err(io::Error::last_os_error());
                }
            }};
        }
        unsafe {
            command.pre_exec(|| -> io::Result<()> {
                #[cfg(target_os = "linux")]
                cap!("RLIMIT_AS", libc::RLIMIT_AS, MAX_EXEC_MEMORY_BYTES);
                cap!("RLIMIT_CPU", libc::RLIMIT_CPU, MAX_EXEC_CPU_SECONDS);
                cap!("RLIMIT_FSIZE", libc::RLIMIT_FSIZE, MAX_EXEC_FILE_BYTES);
                cap!("RLIMIT_NOFILE", libc::RLIMIT_NOFILE, MAX_EXEC_OPEN_FILES);
                // Ignored dispositions survive exec, so an ancestor that set
                // `SIGXFSZ` to `SIG_IGN` (cargo does) would let a capped
                // writer limp past the cap on EFBIG errors instead of dying;
                // the file cap is the signal, so restore the default first.
                let mut default: libc::sigaction = std::mem::zeroed();
                default.sa_sigaction = libc::SIG_DFL;
                if libc::sigaction(libc::SIGXFSZ, &default, std::ptr::null_mut()) != 0 {
                    let label = concat!("oh-my-molik: resource cap refused: ", "SIGXFSZ\n");
                    let _ = libc::write(2, label.as_ptr().cast(), label.len());
                    return Err(io::Error::last_os_error());
                }
                isolate()?;
                Ok(())
            });
        }
    }

    /// Kills the child's whole process group directly instead of spawning
    /// the `kill` utility: the group was recorded at spawn, `kill(2)` needs
    /// no PATH lookup or extra process, and an ignored `SIGCHLD` inherited
    /// by this process cannot neuter an external helper.
    #[allow(unsafe_code)]
    pub(super) fn kill_group(pgid: u32) -> bool {
        // SAFETY: `kill` is a plain syscall wrapper; it touches no memory
        // this process owns and its errno is what the caller checks.
        unsafe { libc::kill(-(pgid as i32), libc::SIGKILL) == 0 }
    }

    // Stable kernel constants that libc 0.2.191 leaves undeclared on
    // desktop Linux: the two prctl options that install a seccomp filter
    // and the audit architecture token the filter pins itself to.
    #[cfg(target_os = "linux")]
    const PR_SET_NO_NEW_PRIVS: libc::c_int = 38;
    #[cfg(target_os = "linux")]
    const PR_SET_SECCOMP: libc::c_int = 22;
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    const AUDIT_ARCH: libc::__u32 = 0xC000_003E;
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    const AUDIT_ARCH: libc::__u32 = 0xC000_00B7;

    // The kernel ABI for handing `PR_SET_SECCOMP` its instruction list;
    // libc 0.2.191 declares `sock_filter` for Linux but not this wrapper.
    #[cfg(target_os = "linux")]
    #[repr(C)]
    struct SockFprog {
        len: libc::c_ushort,
        filter: *mut libc::sock_filter,
    }

    /// Denies every socket family except Unix at the syscall layer. This
    /// is the fallback for hosts that refuse unprivileged user namespaces
    /// (recent Ubuntu ships with `apparmor_restrict_unprivileged_userns=1`),
    /// so the child still cannot reach any network: `socket` and
    /// `socketpair` beyond `AF_UNIX` return `EAFNOSUPPORT`, everything else
    /// passes untouched, and exec cannot undo the filter. Failure fails the
    /// spawn, matching the namespaces rule: nothing runs without isolation.
    #[cfg(all(
        target_os = "linux",
        any(target_arch = "x86_64", target_arch = "aarch64")
    ))]
    #[allow(unsafe_code)]
    fn socket_filter() -> io::Result<()> {
        extern "C" {
            fn prctl(option: libc::c_int, ...) -> libc::c_int;
        }
        // SAFETY: the helpers only build static instruction entries. The
        // program loads the syscall architecture and number, lets every
        // syscall through except the two socket creators, and pins itself
        // to the build architecture so a foreign caller cannot misparse
        // the arguments.
        let program: [libc::sock_filter; 11] = unsafe {
            [
                libc::BPF_STMT(
                    (libc::BPF_LD | libc::BPF_W | libc::BPF_ABS) as libc::__u16,
                    4,
                ),
                libc::BPF_JUMP(
                    (libc::BPF_JEQ | libc::BPF_K) as libc::__u16,
                    AUDIT_ARCH,
                    0,
                    8,
                ),
                libc::BPF_STMT(
                    (libc::BPF_LD | libc::BPF_W | libc::BPF_ABS) as libc::__u16,
                    0,
                ),
                libc::BPF_JUMP(
                    (libc::BPF_JEQ | libc::BPF_K) as libc::__u16,
                    libc::SYS_socket as libc::__u32,
                    2,
                    0,
                ),
                libc::BPF_JUMP(
                    (libc::BPF_JEQ | libc::BPF_K) as libc::__u16,
                    libc::SYS_socketpair as libc::__u32,
                    1,
                    0,
                ),
                libc::BPF_STMT(
                    (libc::BPF_RET | libc::BPF_K) as libc::__u16,
                    libc::SECCOMP_RET_ALLOW,
                ),
                libc::BPF_STMT(
                    (libc::BPF_LD | libc::BPF_W | libc::BPF_ABS) as libc::__u16,
                    16,
                ),
                libc::BPF_JUMP(
                    (libc::BPF_JEQ | libc::BPF_K) as libc::__u16,
                    libc::AF_UNIX as libc::__u32,
                    0,
                    1,
                ),
                libc::BPF_STMT(
                    (libc::BPF_RET | libc::BPF_K) as libc::__u16,
                    libc::SECCOMP_RET_ALLOW,
                ),
                libc::BPF_STMT(
                    (libc::BPF_RET | libc::BPF_K) as libc::__u16,
                    libc::SECCOMP_RET_ERRNO | libc::EAFNOSUPPORT as libc::c_uint,
                ),
                libc::BPF_STMT(
                    (libc::BPF_RET | libc::BPF_K) as libc::__u16,
                    libc::SECCOMP_RET_KILL_PROCESS,
                ),
            ]
        };
        let mut program = program;
        let prog = SockFprog {
            len: program.len() as libc::c_ushort,
            filter: program.as_mut_ptr(),
        };
        // SAFETY: `prctl` reads only its arguments. `NO_NEW_PRIVS` must be
        // set before the filter and `SECCOMP_MODE_FILTER` installs it so
        // neither this child nor any exec'd program can undo the denial.
        if unsafe {
            prctl(PR_SET_NO_NEW_PRIVS, 1usize, 0usize, 0usize, 0usize) != 0
                || prctl(PR_SET_SECCOMP, libc::SECCOMP_MODE_FILTER as usize, &prog) != 0
        } {
            let label = concat!("oh-my-molik: network isolation refused: ", "seccomp\n");
            let _ = unsafe { libc::write(2, label.as_ptr().cast(), label.len()) };
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// Where the build architecture has no audit token the fallback cannot
    /// pin the filter, so refusing it keeps the spawn fail-closed.
    #[cfg(all(
        target_os = "linux",
        not(any(target_arch = "x86_64", target_arch = "aarch64"))
    ))]
    fn socket_filter() -> io::Result<()> {
        Err(io::Error::other("socket filter unsupported here"))
    }

    /// Denies every network access the child could attempt: on Linux the
    /// child moves into fresh user, mount and network namespaces (loopback
    /// only, down, and no host interfaces), falling back to the seccomp
    /// socket filter where the host refuses user namespaces; on macOS the
    /// child compiles a Seatbelt profile that rejects `network*`. Failure
    /// fails the spawn, matching the caps rule: nothing runs without its
    /// isolation.
    #[allow(unsafe_code)]
    fn isolate() -> io::Result<()> {
        #[cfg(target_os = "linux")]
        {
            // The ids must be read before the namespace switch: afterwards
            // they are unmapped and `getuid` reports the overflow uid, which
            // no longer matches the caller's identity in the parent and
            // makes the one-line map an unprivileged write may establish.
            let uid = unsafe { libc::getuid() };
            let gid = unsafe { libc::getgid() };
            // SAFETY: `unshare` detaches this fresh child into its own
            // namespaces before exec; it touches no parent-owned state and
            // returns an errno on refusal.
            let flags = libc::CLONE_NEWUSER | libc::CLONE_NEWNS | libc::CLONE_NEWNET;
            if unsafe { libc::unshare(flags) } != 0 {
                // Hardened hosts refuse unprivileged user namespaces; the
                // socket filter denies the families directly instead. The
                // switch is silent so the child keeps a clean stderr, and a
                // refusal to install the filter still fails the spawn.
                socket_filter()?;
                return Ok(());
            }
            // Map the original ids 1:1 so the workspace stays accessible;
            // without the map the child runs as nobody and loses its files.
            std::fs::write("/proc/self/setgroups", "deny")?;
            std::fs::write("/proc/self/uid_map", format!("0 {uid} 1\n"))?;
            std::fs::write("/proc/self/gid_map", format!("0 {gid} 1\n"))?;
            Ok(())
        }
        #[cfg(target_os = "macos")]
        {
            // SAFETY: `sandbox_init` compiles the profile into the calling
            // (freshly forked) process before exec and returns an error
            // buffer on failure, which this caller frees; it touches no
            // parent-owned state.
            extern "C" {
                fn sandbox_init(
                    profile: *const libc::c_char,
                    flags: u64,
                    errorbuf: *mut *mut libc::c_char,
                ) -> libc::c_int;
                fn sandbox_free_error(errorbuf: *mut libc::c_char);
            }
            let profile = concat!("(version 1)(allow default)(deny network*)\0");
            let mut error: *mut libc::c_char = std::ptr::null_mut();
            let status = unsafe { sandbox_init(profile.as_ptr().cast(), 0, &mut error) };
            if status != 0 {
                let label = "oh-my-molik: network isolation refused: seatbelt\n";
                let _ = unsafe { libc::write(2, label.as_ptr().cast(), label.len()) };
                if !error.is_null() {
                    unsafe { sandbox_free_error(error) };
                }
                return Err(io::Error::last_os_error());
            }
            Ok(())
        }
    }
}

/// Standard signal numbers that Linux and macOS agree on; anything outside
/// this table keeps its numeric name instead of guessing a per-platform
/// spelling.
#[cfg(unix)]
fn signal_name(code: i32) -> Option<&'static str> {
    Some(match code {
        1 => "SIGHUP",
        2 => "SIGINT",
        3 => "SIGQUIT",
        4 => "SIGILL",
        5 => "SIGTRAP",
        6 => "SIGABRT",
        7 => "SIGBUS",
        8 => "SIGFPE",
        9 => "SIGKILL",
        10 => "SIGUSR1",
        11 => "SIGSEGV",
        12 => "SIGUSR2",
        13 => "SIGPIPE",
        14 => "SIGALRM",
        15 => "SIGTERM",
        24 => "SIGXCPU",
        25 => "SIGXFSZ",
        _ => return None,
    })
}

/// Collects one output stream up to `cap` bytes, then keeps draining so the
/// child can finish even when it writes far more than the cap.
#[cfg(unix)]
fn drain(
    stream: impl std::io::Read + Send + 'static,
    cap: usize,
) -> std::thread::JoinHandle<(Vec<u8>, bool)> {
    std::thread::spawn(move || {
        let mut out = Vec::new();
        let mut truncated = false;
        let mut reader = stream;
        let mut chunk = [0u8; 4096];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    let room = cap.saturating_sub(out.len());
                    let take = n.min(room);
                    out.extend_from_slice(&chunk[..take]);
                    truncated = truncated || take < n;
                }
                Err(_) => break,
            }
        }
        (out, truncated)
    })
}

/// Locates the one occurrence an edit replaces. Previews and edits must agree
/// on this or the approval would show a different change than the one applied.
fn single_match_offset(text: &str, old_text: &str) -> Result<usize, &'static str> {
    let matches: Vec<usize> = text
        .match_indices(old_text)
        .map(|(offset, _)| offset)
        .collect();
    match matches.as_slice() {
        [at] => Ok(*at),
        [] => Err("old text not found; read the file again"),
        _ => Err("old text appears more than once; include more surrounding text"),
    }
}

/// Builds the bounded unified-style hunk shown at approval time. Context lines
/// keep the change locatable; long lines and large regions are cut with
/// explicit markers so the prompt stays readable on any terminal.
fn render_edit_preview(
    path: &str,
    text: &str,
    at: usize,
    old_text: &str,
    new_text: &str,
) -> String {
    let old_end = at + old_text.len();
    let mut spans: Vec<(usize, &str)> = Vec::new();
    let mut cursor = 0usize;
    for piece in text.split_inclusive('\n') {
        spans.push((cursor, piece));
        cursor += piece.len();
    }
    let region_start = spans
        .iter()
        .position(|&(begin, piece)| begin < old_end && begin + piece.len() > at)
        .unwrap_or(spans.len());
    let region_end = spans
        .iter()
        .position(|&(begin, _)| begin >= old_end)
        .unwrap_or(spans.len());
    let before = &spans[region_start.saturating_sub(MAX_PREVIEW_CONTEXT)..region_start];
    let after = &spans[region_end..(region_end + MAX_PREVIEW_CONTEXT).min(spans.len())];
    let removed: Vec<&str> = spans[region_start..region_end]
        .iter()
        .map(|&(_, piece)| piece)
        .collect();
    let added: Vec<&str> = new_text.split_inclusive('\n').collect();
    let unit = |count: usize| if count == 1 { "byte" } else { "bytes" };
    let mut out = format!(
        "edit preview {path}: replace {} {} with {} {}\n",
        old_text.len(),
        unit(old_text.len()),
        new_text.len(),
        unit(new_text.len())
    );
    let first = region_start - before.len() + 1;
    out.push_str(&format!(
        "@@ -{first},{} +{first},{} @@\n",
        before.len() + removed.len() + after.len(),
        before.len() + added.len() + after.len()
    ));
    for &(_, piece) in before {
        push_preview_line(&mut out, ' ', piece);
    }
    for piece in removed.iter().take(MAX_PREVIEW_REGION) {
        push_preview_line(&mut out, '-', piece);
    }
    if removed.len() > MAX_PREVIEW_REGION {
        let extra = removed.len() - MAX_PREVIEW_REGION;
        out.push_str(&format!("[… {extra} more removed lines]\n"));
    }
    for piece in added.iter().take(MAX_PREVIEW_REGION) {
        push_preview_line(&mut out, '+', piece);
    }
    if added.len() > MAX_PREVIEW_REGION {
        let extra = added.len() - MAX_PREVIEW_REGION;
        out.push_str(&format!("[… {extra} more added lines]\n"));
    }
    for &(_, piece) in after {
        push_preview_line(&mut out, ' ', piece);
    }
    out
}

/// Renders one hunk line with its prefix, cutting oversized lines at a UTF-8
/// character boundary with an explicit marker.
fn push_preview_line(out: &mut String, prefix: char, piece: &str) {
    let body = piece.strip_suffix('\n').unwrap_or(piece);
    if body.len() <= MAX_PREVIEW_LINE {
        out.push(prefix);
        out.push_str(body);
        out.push('\n');
        return;
    }
    out.push(prefix);
    out.push_str(&truncate_bytes(body, MAX_PREVIEW_LINE));
    out.push_str(" [truncated]\n");
}
