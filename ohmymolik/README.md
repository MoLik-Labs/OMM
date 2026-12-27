# Oh My Molik

<img src="brand/molik-mark.svg" alt="" width="80" height="80">

**The native harness component of Oh My Molik, by MoLik Labs.**
Oh My Molik integrates the FCC routing/compatibility layer in the supported
Python runtime and web control plane. This directory contains the experimental
Rust-native harness, not a separate replacement product. Existing `fcc-*`
commands remain compatible. Browser Code sessions currently use Codex; the Rust
harness is not yet an execution adapter for that UI.

## Current status

The Rust CLI can use an explicitly selected local or remote OpenAI-compatible
Chat Completions endpoint to answer a prompt and inspect a trusted workspace
with `read_file`, `read_file_range`, `read_file_chunk` and `list_files`. It uses system `curl`
and is non-streaming.
The endpoint receives the prompt and any file contents the model requests.
With `--allow-edit` the run additionally advertises `edit_file`: one exact
occurrence of `old_text` is replaced only when the supplied `expected_sha256`
matches the file's current SHA-256, the file is UTF-8 and at most 1 MiB, and
the replacement is written to a temporary file in the same directory and
renamed over the target. `--allow-edit` consents once for the whole run;
`--ask-edit` instead asks per call — the preview is printed and one decision
is read from stdin, and anything that is not an explicit `y` or `yes`
(including end of input) denies the call. Without either flag the tools stay
read-only. Every approval is printed to stderr, and `edit_file` approvals are
preceded by a bounded preview of the exact replacement under the same checks
the edit applies — a stale hash, a missing match or a binary file is reported
as it would fail rather than rendered as a diff. `--allow-unsafe-execution`
additionally advertises `run_command` (Unix only): one program per call,
started without a shell, with an empty environment, a workspace-relative
cwd, captured output capped per stream, POSIX resource caps (120 s CPU,
128 MiB per written file, 512 open descriptors, plus a 1 GiB address
space cap on Linux only — macOS cannot enforce one)
and a hard timeout that kills the
process group. Network isolation is enforced natively — fresh Linux
namespaces (or a seccomp socket filter where the host refuses them), a
Seatbelt profile on macOS — and the tool refuses platforms
without a primitive (Windows for now), so the flag is named for what it
is while filesystem isolation does not exist yet anywhere. It still has **no shell, sandbox, rich approval UI, TUI, theme
persistence or session persistence**, and is not yet a complete coding
agent.
The earlier Go
prototype is retained at [`../ohmyfox/`](../ohmyfox/README.md), with its
historical path and `OMF_API_KEY` unchanged for compatibility.

The [long-term development plan](../docs/oh-my-fox/long-term-plan.vi.md) (Vietnamese)
records the phases, safety gates, known CI blockers and next work for Molik and FCC.

## Try the Rust read-only preview

Install Rust 1.88+ and curl (version 7.63+); from `ohmymolik/rust/`:

```sh
cargo test --locked
# If the endpoint requires authentication, set OMM_API_KEY in your shell.
# Do not put a token in the URL or command line.
printf '%s' 'Explain the project structure' | cargo run --locked -- run \
  --endpoint http://127.0.0.1:8082/v1/chat/completions \
  --model 'provider/model-id' --workspace /path/to/project --prompt-stdin
```

Replace the URL, model and workspace with your own. HTTPS remote and tunnel
endpoints are supported, not limited to localhost. HTTP transmits prompts,
files and credentials without transport encryption: prefer HTTPS or a protected
private tunnel. The endpoint is a complete Chat Completions URL; credentials,
query strings and fragments in the URL are rejected. Curl uses normal TLS
certificate and proxy configuration; prompts can also be visible to a proxy.
The experimental implementation requires the system `curl` executable in PATH;
it ignores curlrc and does not follow redirects. Its timeout is 120 seconds per
model request. Ctrl+C handling and process-tree cancellation have not been
verified across platforms. The model endpoint must be trusted.

The workspace checks reject parent paths, symlinks and Git metadata, but are
best effort, not OS isolation: concurrent filesystem changes, hardlinks,
platform-specific filesystem behavior and sensitive files can defeat the
intended boundary. Only use on a trusted, stable workspace and inspect what you
send. No automatic secret filtering is provided. A command-line prompt can appear
in shell history or process listings; `--prompt-stdin` avoids that exposure.

## Theme tokens

```sh
cargo run --locked -- theme list
cargo run --locked -- theme show forest
cargo run --locked -- theme show catppuccin-mocha
```

The five available token sets are `forest`, `catppuccin-mocha`, `ocean`, `dusk`
and `dawn`. These commands inspect tokens only; they do not configure a TUI.
Open the [theme collection](../docs/site/molik.html) through the built
[documentation site](../docs/site/README.md) for visual mockups. The
[brand guide](brand/README.md), [Rust architecture](rust/README.md) and
[research and roadmap](../docs/oh-my-fox/research.md) document provenance,
safety boundaries and remaining work. No top-ranking or performance claim has
been independently established.

## Experimental read-only MCP server

A trusted MCP client can launch the Molik binary over **stdio**. Build first
with `cargo build --locked --release`, then configure the client with the
absolute binary and workspace paths, for example:

```json
{
  "mcpServers": {
    "oh-my-molik": {
      "command": "/absolute/path/to/oh-my-molik",
      "args": ["mcp", "serve", "--workspace", "/absolute/path/to/trusted/project"]
    }
  }
}
```

The client-specific location and format of this configuration can vary; these
paths are examples and must be replaced. This server implements a limited
`2025-06-18` MCP stdio lifecycle, `ping`, `tools/list` and `tools/call` for
`list_files`, `read_file`, `read_file_range`, `read_file_chunk` and
`search_files` only. It does **not** make Molik an MCP client and
does not provide HTTP transport, resources, prompts, editing or shell tools.
An unsupported requested version negotiates down to `2025-06-18`; a client that
does not support it should disconnect.

**Trust boundary:** starting it grants the client read access to files in the
selected workspace, and the client may send results to its model or elsewhere.
There is no separate authentication or per-call approval in stdio mode: rely on
OS process permissions, use a trusted client and workspace, and do not expose
stdio through an unprotected network service. The same best-effort filesystem
checks and race/hardlink limitations described above apply; this is not a
sandbox or secret filter. File content is untrusted input, not instructions.
Individual input frames are capped at 256 KiB, full-file reads at 64 KiB,
listings at 200 entries and tool invocations at 120 per rolling minute per
server process. `read_file_range` accepts a workspace-relative `path`,
1-based `start_line` and `line_count` (1–200); it returns numbered lines and
`next_line` for the next page, or null at EOF. Each page contains at most 8 KiB
of text, an individual line cannot exceed 8 KiB, and only the first 4 MiB are
scanned per call. A range beyond that prefix returns an error, not an empty
result. `read_file_chunk` instead accepts a workspace-relative `path` and a
0-based `byte_offset`; it returns up to 8 KiB of UTF-8 text and `next_offset`
for the next page, or null at EOF. The offset must be a UTF-8 character
boundary, and this byte-based tool can continue beyond the 4 MiB line-scan
prefix. These limits bound memory and output but do not filter secrets. The
rate limit is local to that process and is not a distributed protection.
`search_files` accepts a workspace-relative `path` (a directory or a single
file) and an exact `query` string of 1–256 bytes. It walks at most 400 files
of up to 1 MiB each, eight directory levels deep, skipping `.git` metadata,
symlinks and any file that is not valid UTF-8 or contains NUL bytes, and
returns at most 40 numbered matching lines with at most 200 bytes per line;
`truncated` reports when a budget ran out. Matches are exact substrings —
there is no regular expression, case folding or hidden-file search.
See the [verification notes](../docs/oh-my-fox/verification.md) for the exact
SDK and test coverage, which are not a broad MCP interoperability guarantee.


## Physics-inspired identity study

[OMM / Resonance](resonance/README.md) is a standalone, strict-TypeScript visual
study with an original wave/orbit mark and an interactive wave-superposition
experiment. It does not replace the production icons, rewrite the Python backend,
or claim quantum-computing capabilities. Build/run and scientific limitations are
explained in its README.


## TypeScript control plane (opt-in)

The [TypeScript workspace preview](control-plane/README.md) adds a native Node.js
backend and shared frontend shell without running Python. It implements draft
storage and advisory workflows, not coding-adapter parity. The Rust harness and
the supported legacy edition are unchanged; see the migration gates before
choosing an edition for actual coding.
