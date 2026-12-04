# Oh My Molik: Rust core

This is an experimental assistant, read-only unless editing is explicitly
enabled; it is not a complete coding agent.
The CLI supports non-streaming Chat Completions via system curl and bounded
workspace inspection, one hash-preconditioned `edit_file` behind `--allow-edit`,
a limited read-only MCP stdio server, as well as help,
version and theme-token inspection. The
Go prototype remains available during migration. FCC remains Python;
this project does not change its server, streaming, or remote/tunnel support.

## Build and verify

Rust 1.88 or newer, including rustfmt and clippy:

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo run --locked -- --help
cargo run --locked -- theme list
cargo run --locked -- theme show forest
```

The committed lockfile pins `serde_json` and transitive dependencies from
crates.io (MIT / Apache-2.0 and other listed upstream licenses). Fresh builds
need registry access, after which Cargo can work offline with cached crates.
System curl 7.63+ is required at runtime. CI is configured for Linux, macOS and
Windows; a workflow definition is not evidence that remote checks have passed.
See the [CLI guide](../README.md) for setup and the security limitations.

## Read-only MCP stdio

`oh-my-molik mcp serve --workspace DIR` serves a limited MCP 2025-06-18
implementation over newline-delimited stdio. Supported requests are initialize,
ping, tools/list and tools/call with `read_file`, `read_file_range`,
`read_file_chunk`, `search_files` and `list_files`. It does not
connect Molik to third-party MCP servers or offer HTTP transport. It is opt-in,
requires a trusted client/workspace and inherits the best-effort workspace
limitations; it does not authenticate or obtain approval for individual calls.
See the [MCP client configuration and security notes](../README.md#experimental-read-only-mcp-server).

## Themes and stream framing

`theme list` and `theme show NAME` expose the Forest, Catppuccin Mocha,
Ocean, Dusk and Dawn design tokens. They do not configure or render an agent
TUI. Color contrast tests cover text and semantic tokens on both base and
surface colors; these tests do not guarantee accessibility for every UI state.
See the [brand guide](../brand/README.md) for attribution and preview.

The SSE decoder processes UTF-8 bytes incrementally, including split multibyte
characters, BOM, CR/LF/CRLF and multiline `data` fields. It bounds individual
lines and accumulated event fields, rejects malformed UTF-8, and discards
incomplete events on EOF. It deliberately ignores `id` and `retry`; it is not
an HTTP client, JSON parser, reconnect implementation, provider adapter, or
proof of end-to-end streaming. If any frame in a `push` call is invalid, the
call returns the error together with every event that completed before it; the
decoder is poisoned either way, so discard it after the error.
`push_into` instead appends completed events into the caller's vector
when a later line fails; the caller must decide whether that prefix is safe to
publish and must still discard the decoder. Neither method authorizes a partial
tool call. Callers must bound each input chunk and enforce overall response/time
limits.

`stream::Assembler` accepts already-decoded deltas for exactly one provider
choice. It bounds bytes and call indexes, assembles interleaved fragments and
rejects gaps, reused IDs, mixed assistant content/tool calls and incompatible
finish reasons. A failed append poisons the assembler. Only a finished reply
can be submitted to the session; no partial tool call can be dispatched. The
adapter must validate JSON, tool type, one choice and protocol ordering, and
must discard partial output on interruption or retry. It must not replay chunks
or silently treat an unsupported finish reason as success.

## Boundaries

`Session` is an in-memory, synchronous protocol state machine. It accepts a
prompt and registered tool descriptors, validates complete model replies, and
exposes one next action at a time. A full tool batch is validated before any
call can be claimed; unknown tool names and reused call IDs are rejected.
Registered read-only tools may be claimed directly. Each call declared mutating
requires its own explicit decision; denial is recorded as a tool result. The
CLI's `--allow-edit` supplies that decision for the whole run, and
`--ask-edit` reads one decision per call from stdin with default deny. Either
way the approval is printed to stderr, with a bounded preview of the
replacement an `edit_file` call would make under its current checks.
`--allow-unsafe-execution` additionally advertises `run_command`: one
program per call, no shell, empty environment, workspace-relative cwd,
per-stream output caps, POSIX resource caps (120 s CPU, 128 MiB per
written file, 512 open descriptors, plus a 1 GiB address space cap on
Linux only — macOS cannot enforce one) applied between fork and exec, a
hard timeout that ends the process group, and native network isolation —
fresh namespaces on Linux (a seccomp socket filter where the host refuses
them), a Seatbelt profile on macOS, with a refusal
where no primitive exists — so it
never reaches the MCP server on unsupported platforms.
`begin_execution` claims a call once and `record_result` accepts only the
claimed ID. Calls execute sequentially and every call result is returned in
model order. There are per-item, transcript, batch and turn limits; lengths
count UTF-8 bytes, not tokens or serialized protocol overhead. A call batch is
rejected on the last turn so that it cannot execute without a final model turn.
Errors leave the current operation uncommitted; if a denial/result cannot fit
in the budget, the caller must abort the session, not execute it anyway.

The library caller remains responsible for its transport, parsing, tool schemas,
policy classification, approver identity, timeouts and cancellation. The
experimental CLI supplies a non-streaming adapter using a curl subprocess; it
is not a general transport or a user approval implementation. There is no
sandbox or secure filesystem here. In particular, a falsely labelled read-only
tool can write or leak secrets, and a malicious caller can bypass this library.
A claim is an in-memory state transition, not a distributed exactly-once
execution guarantee. Serialized requests, provider response size, credentials,
network redirects and prompt injection also require independent controls.
Never use this library alone as permission to run shell commands or write files.

## Migration gates

1. Replace the curl subprocess with a reviewed native HTTPS transport, add
   streaming, cancellation and protocol replay tests across providers.
2. Replace best-effort workspace checks with reviewed OS-level path safety;
   test parity against the Go prototype and real FCC/provider/tunnel deployments.
3. Design a real user approval surface, capability-scoped write/process tools,
   OS isolation, process-tree cleanup, adversarial testing and secrets policy.
4. Build persistence, interactive CLI, plugins/MCP and provider integrations in
   independently tested increments; do not claim compatibility in advance.
5. Benchmark startup, latency, memory and reproducible coding tasks on equivalent
   models and permissions. Measure before asserting performance or quality.

No third-party source is vendored into this core; see the
[research inventory](../../docs/oh-my-fox/research.md) for inspected projects and
license notes. The root repository license applies.
