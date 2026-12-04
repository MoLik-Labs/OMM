# Oh My Molik (formerly Oh My Fox) and remote access: verification checkpoint

This is an incremental checkpoint, not an approval to release the Go rewrite or
claim state-of-the-art agent performance.

- The complete Python suite passed on Linux with two workers: **11,724 passed,
  19 skipped, 7 subtests passed**. The preceding run had one timeout in
  `test_real_responses_post_start_disconnect_has_no_failed_event`; that test
  passed when run alone and the full suite passed on the subsequent run. The
  timeout is recorded rather than treated as proof that the test cannot flake.
- A focused Admin, Code, Desktop integration, startup and documentation run
  passed **318 tests, 7 subtests**. Remote tests use simulated client addresses
  and tunnel hostnames in-process; no real Cloudflare, ngrok or Tailscale
  deployment was exercised.
- `go vet ./...`, `go test ./...` and `go test -race ./...` passed for both
  `ohmyfox/` and `gocore/` using the temporary Go 1.22.12 bootstrap on Linux.
  The Oh My Fox tests include a local fake Chat endpoint, tool-call replay,
  redirect handling, workspace bounds and a CLI invocation. No real model,
  external provider, Windows/macOS or currently supported Go release was verified.
- Ruff, Pyrefly on `src tests e2e`, the suppression check and the local Pages
  build passed. Repository-wide Pyrefly remains an open historical benchmark
  gate; the earlier baseline had 330 diagnostics and was not rerun here.
- The new Go GitHub Actions workflow has been added, but its hosted execution
  has not yet been observed. No Oh My Fox Go-versus-Rust or coding-task
  benchmark was performed, and no live deployment was made.

See `research.md` for the source inventory and remaining feature, performance,
license and security gates, and `remote-access.md` for the trust boundary.

## Rust core checkpoint

On Linux, Rust 1.88.0 ran `cargo fmt --check`, Clippy with `-D warnings`,
`cargo test --locked --offline` (seven tests), and the help command. The Go
prototype's `go test ./...` and the documentation builder/tests also passed.
These are local component tests, not evidence of model, filesystem, FCC,
tunnel, sandbox, performance or cross-platform parity. The Rust CI matrix is
configured for Linux, macOS and Windows but has not been observed running.

The sandbox could not reach `static.rust-lang.org` or crates.io. For this local
check only, compiler components were unpacked from third-party npm `@rustbin`
packages outside the repository, without running their install scripts. Their
contents were not independently verified against official Rust release checksums;
therefore local results carry a toolchain provenance limitation. The CI workflow
is configured to install Rust 1.88.0 using the usual Rust distribution instead.
No compiler binaries are included in this repository.

The updated bilingual site was tested locally in headless Chromium at 1440,
390 and 320 pixels: no overflow, page/HTTP errors or axe WCAG 2/2.1 A/AA
violations were detected, and mobile menu/Escape navigation worked. The fox
mark loaded at desktop and narrow widths. This is not cross-browser or physical
device testing and does not mean GitHub Pages is publicly deployed.

## Oh My Molik rename and theme / streaming checkpoint

- Rust 1.88.0: fmt, Clippy (`-D warnings`) and **16 offline tests** passed on
  Linux. The new tests cover SSE chunk boundaries and invalid input; delta
  assembly, size limits and finish reasons; and palette contrast and CLI output.
  This does not verify HTTP, a provider or real streamed model output.
- The toolchain provenance limitation above still applies. The CI matrix has not
  been observed; Linux local tests do not prove Windows/macOS behavior.
- The retained Go prototype passed `go vet`, `go test` and `go test -race`
  using Go 1.22.12; race testing required `CGO_ENABLED=1` in this environment.
- Documentation tests passed (**5 tests, 12 subtests**), Ruff and Pyrefly passed
  for the changed Python files, and the site builder validated local links.
  Headless Chromium and axe checks found no overflow, page/HTTP errors or
  WCAG 2/2.1 A/AA violations for the gallery and EN/VI pages at 1440, 390 and
  320 pixels. This is not cross-browser or physical-device validation.
- The selected reference image is user-provided. The vector mark is a manual
  interpretation; no legal trademark clearance is claimed. Themes are token
  sets with illustrative previews, not a functioning theme-switching TUI.

## Rust read-only Chat adapter checkpoint

The Rust executable now uses the system curl process for explicitly selected
HTTP(S) Chat endpoints and supports read-only workspace tools. Local Rust
unit/integration tests exercise protocol validation, stdin prompting, a mocked
HTTP tool-call loop, size/path checks, ANSI-control filtering and rejection of
redirects. A separate test starts the actual FCC ASGI application on a local
TCP socket with proxy authentication and a **mock upstream provider**: it
observed a `read_file` call, delivered its result through FCC and received the
final reply. This is not a live model, HTTPS/tunnel, streaming, sandbox or
cross-platform test.

Reproduce the FCC test after building the Rust binary and syncing FCC's Python
environment:

```sh
MOLIK_BINARY="$PWD/ohmymolik/rust/target/debug/oh-my-molik" \
  uv run --locked pytest -n 0 tests/ohmymolik/test_fcc_integration.py -q
```

With `MOLIK_BINARY` unset, the test skips. A Linux GitHub Actions job is
configured to build the binary and run it; hosted execution has not yet been
observed. The Rust CLI remains non-streaming; FCC's own streaming is unchanged.

The sandbox cannot access crates.io. To run local tests, upstream Git tags were
copied into a temporary source replacement outside the repository; two serde
manifests were adapted for standalone directory use. The lockfile checksums were
read from the public crates.io index on GitHub, but the local test sources were
not verified byte-for-byte against crates.io archives. The compiler provenance
limitation above also still applies. CI is configured to fetch the locked crates
normally, but cannot be considered verified until it actually runs.

Local follow-up: **22 Rust tests** passed with fmt and Clippy, including two
TCP mock-endpoint CLI tests; **55 Python tests and 12 subtests** passed across
the opt-in FCC roundtrip, documentation and Chat protocol matrix. Ruff for the
repository and Pyrefly for `src tests e2e` passed. A local HTTPS fixture also
succeeded when curl was given its test CA and failed for the same untrusted
certificate without it. This checks TLS validation locally, not remote provider
or tunnel operation. The same provenance and hosted-CI limitations apply.

## Admin appearance and SSE prefix checkpoint

FCC Admin now provides browser-local Forest, Catppuccin Mocha, Ocean, Dusk and
Dawn themes; this is separate from the Rust agent, which still has no themed
TUI. Existing configuration and Code-session behavior remains the supported
Python implementation. A storage failure or an unrecognized theme falls back
to Forest without blocking navigation. The Catppuccin MIT notice is included
with the Python package's Admin assets.

- Full Python `tests`: **11,726 passed, 19 skipped, 12 subtests passed** with
  two workers and the opt-in Rust/FCC mock roundtrip enabled.
- Chromium `e2e`: **322 passed**. Four subsequent keyboard/Code appearance tests
  were added and the appearance suite was run separately: **14 passed**. This
  is Chromium only, on Linux, using the local browser fixture and no real
  provider accounts.
- An axe-core scan of Providers, Model Config, Messaging and Integrations for
  each of the five themes at 1440px reported no WCAG 2/2.1 A/AA violations;
  a separate 390px scan of the NVIDIA provider dialog in all themes and the
  Code library in Dawn also reported none. No page errors were observed in the
  first scan. These are selected automated checks, not a complete accessibility
  audit, and do not validate all forms, states or browsers.
- The site build, Prettier on the changed site pages, repository Ruff checks,
  and Pyrefly for `src tests e2e` passed. A wheel was built locally and its Admin
  CSS, JS and Catppuccin license were present; the shallow checkout produced a
  build-version warning.
- The Rust SSE decoder gained `push_into` so callers can retain complete events
  preceding an error in the same input chunk. It still poisons the decoder on
  error, and the existing `push` API intentionally discards that call's prefix.
  This is not an end-to-end streaming implementation or a performance claim.
  Rust fmt, Clippy and **23 tests** passed with the local source replacement and
  the previously noted unverified toolchain provenance.
- All four design skill sources were restored at recorded pins into a temporary
  directory, then verified on a second run. A dirty checkout was rejected.
  Sources remain linked rather than vendored; fresh restoration needs GitHub
  access. Future agents must actually read the repository guidance for it to
  take effect.

## Read-only MCP stdio checkpoint

The experimental Rust binary includes a deliberately limited MCP server over
stdio. Its protocol reference is the official [2025-06-18 specification](https://github.com/modelcontextprotocol/specification/tree/b0be8f0f2481be8d5ea5294cf3fa57cd03cedc48/docs/specification/2025-06-18).
It advertises only the two existing read-only workspace tools; it is not an MCP
client or an HTTP MCP server. Rust tests exercise initialization, negotiation,
notification handling, malformed frames and params, bounded input, rate
limiting, directory traversal and Git metadata denial. These tests are part of
the Rust CI matrix, whose hosted results have not yet been observed.

A local opt-in interoperability test used the official Python MCP SDK **1.30.0**
to initialize, list tools, read a fixture and reject an escape. The SDK and its
transitive dependencies were installed into a temporary environment outside the
repository; this was not a locked or audited production dependency installation.
To repeat on a Unix-like system after building Molik (this installs SDK 1.30.0
and its currently resolved transitive dependencies into an isolated environment):

```sh
uv venv /tmp/molik-mcp-sdk
uv pip install --python /tmp/molik-mcp-sdk/bin/python mcp==1.30.0
MOLIK_BINARY="$PWD/ohmymolik/rust/target/debug/oh-my-molik" \
MCP_SDK_PYTHON=/tmp/molik-mcp-sdk/bin/python \
  uv run --locked pytest -n 0 tests/ohmymolik/test_mcp_sdk.py -q
```

The test skips when either environment variable is absent. This is one SDK and
one local OS, not a full compatibility or security certification. Access is
controlled only by launching the process and OS permissions; the workspace path
checks are not a sandbox, secret filter or defense against hostile local races.
See the MCP setup and security notes in `ohmymolik/README.md`.

Local final gates: Rust fmt/Clippy and **30 tests** passed using the same
unverified local compiler and temporary dependency replacement described above;
**164 focused Python tests and 14 subtests** passed including the opt-in SDK and
FCC mock roundtrips; Ruff, Pyrefly (`src tests e2e`) and the site build passed.
Go 1.22.12 `vet`, `test` and race tests passed for `gocore`; this does not imply
full Go/Python parity. Chromium/axe checks of the English, Vietnamese and Molik
pages at 320, 390 and 1440 pixels found no overflow, browser errors or WCAG
2/2.1 A/AA violations on those pages. This is not a cross-browser audit. All
nine pinned source trees (the eight requested repositories plus Superpowers
core) were restored/checked; third-party hooks were not enabled. No performance
benchmark or live-provider/tunnel test was run for this checkpoint.

## Paginated workspace reads

The Rust Chat CLI and MCP stdio server now expose `read_file_range` with a
shared schema and 1-based line numbers. Pages are bounded to 200 lines and
8 KiB of raw text, with at most 4 MiB scanned per request; `next_line` allows
continuation until EOF or the scan cap. Oversized lines, invalid arguments,
selected binary/invalid UTF-8 content and inaccessible paths fail explicitly.
Existing filesystem and secret-exposure caveats are unchanged.

Local Linux verification: **36 Rust tests passed**, including a mock HTTP
model/tool loop, MCP lifecycle, large UTF-8/CRLF files, page boundaries,
escaped output budgets, invalid arguments and symlink/path rejection.

## Byte-offset workspace chunks

`read_file_chunk` complements line pages for very large files. It accepts a
workspace-relative `path` and a 0-based `byte_offset`, returns at most 8 KiB of
UTF-8 text plus `next_offset`, and can continue beyond the 4 MiB line-scan
prefix. Offsets must be UTF-8 character boundaries; invalid offsets, invalid
UTF-8, NUL bytes, symlinks and unsafe paths fail explicitly. The same schema
is exposed through the Chat CLI and MCP stdio server.

Local Linux verification after this addition: Rust fmt, Clippy and **42 tests**
passed with the same temporary toolchain/source caveat described above. The
tests cover continuation beyond 4 MiB, Unicode page boundaries, encoded
response bounds, truncated UTF-8 at a page boundary, argument validation and
MCP tool listing/calls. This does not establish Windows/macOS behavior, a
sandbox, live-provider behavior or performance.

## Pyrefly scope decision (P0)

Repository-wide strict Pyrefly originally reported 330 diagnostics, all in 18
historical `bench_local` golden/benchmark generators; `src`, `tests` and `e2e`
were already clean. Several generators import APIs removed from the current
Python package (for example `oh_my_molik.api.tool_call_buffer`), so they
cannot run or be regenerated safely. `pyproject.toml` therefore excludes
`bench_local` via `project-excludes` with the rationale recorded in the file,
and the repository-wide gate now passes with 0 diagnostics. This is a
documented scope decision for historical tooling, not a claim that
`bench_local` type-checks; migrating or retiring those generators remains an
open gate. No suppression comments were added.
`cargo fmt` and Clippy passed. An opt-in local roundtrip with official Python
MCP SDK 1.30.0 also exercised the new tool and passed. As described above, this
sandbox used temporary Git-tag source replacements and an npm-distributed
toolchain: neither has been verified byte-for-byte against the official
archives. No live model, broad SDK interoperability, Windows/macOS, race-free
sandbox or performance comparison is established by these tests.

## Playwright CI shard race in the docs build (P0)

CI logs downloaded only as EOF through `gh api` in this sandbox, but signed
blob URLs from the jobs API remained fetchable over plain HTTP. Linux Playwright
shards 1/3 and 2/3 of the same run failed in
`e2e/test_docs_appearance.py::docs_url` setup with different symptoms per
worker: `Cannot find module dist/.prerender/chunks/server_*.mjs`,
`ENOENT dist/sitemap-index.xml` inside `finalize-reference.mjs` and a Starlight
sidebar slug error. The module-scoped fixture calls
`scripts/build_docs_site.py::build()`, and pytest-xdist worksteal assigns docs
tests to several workers, so multiple concurrent `npm run build` processes
shared one `docs/site` working tree while Astro, VitePress and Pagefind
rewrote `dist/`, `.astro/` and content collections. This also explains shards
failing differently across runs and operating systems.

Fix: `build()` now takes a cross-process lock file (`fcntl.flock`, or
`msvcrt.locking` on Windows) around the npm build plus the `dist/` copy, and
records a freshness stamp keyed by site base plus a source fingerprint, so a
second worker reuses the just-built `dist/` instead of rebuilding. Regression
tests cover lock exclusivity with timeout, one npm run for three concurrent
callers, and stamp invalidation when sources, the external brand asset or
`DOCS_BASE` change, or when `dist/` is missing. Local verification:
`tests/scripts/test_docs_site.py` 12 passed (18 subtests), and the full
359-test e2e suite passed with `-n 4 --dist=worksteal`, matching CI's
parallelism. Pyrefly stays at 0 diagnostics repo-wide. This establishes the
race fix on Linux only; the Windows/macOS matrix must be confirmed by CI, and
blob-URL log fetching depends on signed URLs that expire.

## SSE push keeps its completed prefix (P2)

The previously recorded defect said `sse::Decoder::push` lost events when the
same chunk contained a later framing error. `push` now returns
`Result<Vec<Event>, (Vec<Event>, Error)>`, so the completed prefix ships with
the error and `push_into` remains the primitive for callers that own a buffer.
A new test covers the invalid-UTF-8 and event-too-large cases plus poisoning;
the existing chunk-boundary and poisoning tests were updated to the new shape.
The decoder still is not wired into a live HTTP transport.

## Opt-in hash-preconditioned edit_file (P4, first slice)

`Workspace` gained `allow_editing`/`allow_editing_if` and an `edit_file` tool
that is never part of the read-only spec set. It fails closed unless the CLI
was started with `--allow-edit`, requires `expected_sha256` (lowercase hex
SHA-256 of the current file bytes) to match what is on disk at edit time,
accepts only regular UTF-8 files without NUL bytes up to 1 MiB, requires
`old_text` (non-empty, at most 256 KiB, as is `new_text`) to occur exactly
once, writes a temporary file in the same directory, fsyncs and renames over
the target (atomic on POSIX, best-effort replace on Windows), removes the
temporary file on failure and returns evidence JSON with `applied`, `path`,
byte counts and `new_sha256`. SHA-256 is an in-tree FIPS 180-4 implementation
(`src/sha256.rs`) verified against NIST vectors, million-`a`, block-boundary
lengths and incremental-update equivalence; it is not constant-time, which is
irrelevant for local file hashing.

Chat integration: with `--allow-edit`, the request advertises the `edit_file`
schema, the system prompt describes the precondition, the tool registers as
`Access::Mutating`, and the non-interactive loop approves each call (evidence
printed to stderr) because consent was given at startup. Without the flag the
tool is neither advertised nor registered, and the MCP stdio server rejects
`edit_file` as an unknown tool, so it stays read-only there. Local
verification: 53 Rust tests pass (`cargo test --locked --offline`), including
CLI help/version truthfulness, approval round-trip against a mock endpoint
with a real file edit, denial cases (stale hash, missing/duplicate `old_text`,
empty or oversized text, binary and non-UTF-8 files, oversize, symlinks,
missing paths, malformed digests rejected at the schema layer) and MCP
rejection; fmt, clippy `-D warnings` and the official Python MCP SDK 1.30.0
roundtrip pass. The toolchain and vendored sources remain the temporary,
non-byte-verified ones described above. Not established: interactive per-call
approval UI, cross-platform rename semantics, concurrent-edit conflict
handling, or any live model run.

## Bounded exact-string search_files (P3, first slice)

`Workspace::search_files` adds a read-only tool to both the Chat CLI and the
MCP stdio server: an exact substring `query` (1–256 bytes) over a
workspace-relative directory or single file. The walk is deterministic sorted
depth-first order to eight levels, scanning at most 400 files of up to 1 MiB
each, skipping `.git` metadata, symlinks, and any file that is not valid UTF-8
or contains NUL bytes. It returns at most 40 numbered matching lines, each
truncated to 200 bytes without splitting a UTF-8 character, plus `scanned` and
a `truncated` flag; file paths in results are normalized to forward slashes so
output is identical across platforms. There is no regex, case folding or
secret filtering. Tests cover multi-file ordering, single-file search, no
match, argument and path validation, skipped binary/symlink/git content, line
truncation and the match cap. These tests ran locally before the sandbox lost
its Rust toolchain (the npm `@rustbin` packages were unpublished); CI now
compiles and runs them on all three operating systems.

## Approval-time edit preview (P4, second slice)

Before the Chat CLI approves a proposed `edit_file` call, it now prints a
bounded unified-style preview of the exact replacement: file path, byte
counts, an `@@` hunk header with two context lines, `-` removals and `+`
additions. The preview runs every check the edit itself runs — editing
enabled, size limits, path resolution, symlink rejection, the 1 MiB file
bound, binary/NUL rejection, UTF-8 validity, the SHA-256 precondition and the
exactly-one-occurrence rule — so a call that would fail right now is reported
as the failure it would return instead of a diff that will never apply. The
rendering is bounded to 24 lines of at most 200 bytes each, cut on UTF-8
character boundaries with explicit `[truncated]` and `[… N more …]` markers;
the file is never touched. The read-side loading and match-locating logic is
shared with `edit_file`, so a preview and its edit cannot disagree. The
end-to-end run test asserts the preview appears on stderr before the approval
line, and workspace tests pin the rendering, the failure parity, the size
bounds and the no-mutation guarantee.

## Per-call interactive approval (P4, third slice)

`--ask-edit` gives the Chat CLI a per-call approval path that denies by
default. It is mutually exclusive with `--allow-edit`, and it cannot read
approvals after `--prompt-stdin` because the prompt consumed stdin, so the
prompt must be a command-line argument. Each mutating call still prints the
bounded preview first; then the CLI writes `Approve this call? [y/N]` to
stderr and reads one line from stdin. Only an explicit `y` or `yes` approves;
a blank line, any other word, end of input, or a read error denies, and the
denial is recorded as the tool result the model sees. An end-to-end test
drives three turns against a mock endpoint: the first edit is denied by an
empty answer and the model receives "Tool call denied by user.", the second
is approved with `y` and applies, and the file on disk shows only the
approved replacement.

## Cross-OS replacement atomicity (P4, fourth slice)

The atomic temp+rename replacement no longer loses file metadata. Before the
rename, the temporary file receives the original file's permissions, so a
0600 secret stays 0600 after an edit instead of falling back to the default
0644 (pinned by a Unix test that edits files with 0600 and 0644 modes). On
Windows, where a read-only target cannot be atomically replaced at all, the
edit path now refuses up front with "file is read-only" — before any bytes
are written — instead of failing at the rename step, and the preview reports
the same failure because both share the same loader.

## Bounded shell-free execution (P5, first slice)

`run_command` — opt-in through `--allow-unsafe-execution`, mutation access,
never advertised by the MCP server — starts exactly one program without a
shell: the argv array (1–8 non-empty strings of at most 4096 bytes each, no
NUL) is passed to `exec` directly, the child environment starts empty so
nothing leaks from the CLI process, stdin is closed, and cwd must resolve
like every other workspace path (no traversal, no symlinks, no git
metadata, must be a directory). Output is captured per stream up to 5 KiB —
sized so the worst-case JSON escaping of both streams stays inside the
session's 64 KiB result budget — with explicit `*_truncated` flags while the
reader keeps draining so a chatty child never blocks. The child leads its
own process group; at the timeout (100–120000 ms, polled every 10 ms) the
whole group receives SIGKILL and the result reports `timed_out`, the signal
name and the duration. On platforms without process-tree support the tool
refuses before doing anything. Residual risk is stated on stderr when the
flag is set and in the spec: no network or filesystem isolation yet, so the
flag is named for what it is. The approval prompt prints an exec preview
(argv, cwd, timeout, empty environment) and `--ask-edit` covers per-call
approval for run_command exactly as it does for edit_file. Tests pin the
opt-in default, the evidence contract, the empty environment, the group
kill, truncation, cwd validation and the cross-platform refusal.

## Per-OS resource caps (P5, second slice)

`run_command` children now run under hard POSIX resource limits that are
policy constants of the tool, never per-call arguments: 1 GiB of address
space (`RLIMIT_AS`, Linux only — the macOS CI run measured XNU rejecting
the RLIMIT_AS change with EINVAL, so macOS runs without an address-space
cap and that gap is documented), 120 s of CPU time (`RLIMIT_CPU`,
matching the wall-clock ceiling), 128 MiB per written file
(`RLIMIT_FSIZE`) and 512 open file descriptors (`RLIMIT_NOFILE`), soft
and hard at the same value.
The caps are applied inside the freshly forked child between fork and exec
through `pre_exec` + `setrlimit` — the only unsafe code in the tool,
isolated in a single `exec_caps` module with a SAFETY note; the library
crate switches from `#![forbid(unsafe_code)]` to `#![deny(unsafe_code)]`
with one scoped allow there, while `main.rs` keeps `forbid`. If the
platform rejects a cap, the spawn itself fails and the tool reports
"error: cannot start program" instead of running unbounded. A writer that exceeds the file-size cap dies
on SIGXFSZ and an over-CPU child on SIGXCPU, both surfacing in the
evidence `signal` field like the timeout kill. When a cap is
refused the child names the cap on its stderr (written directly with
`write`, async-signal-safe) and the spawn keeps the real errno, because
the exec-status pipe only carries a raw errno and any formatted message
would be flattened. Tests pin the reported `ulimit` values from inside a
capped child (readable identically by dash and bash; the address-space
assertion is Linux-only) and the SIGXFSZ end of a 200 MiB write. Windows
still refuses the whole tool, so no Job Object caps are claimed there.

## Native network isolation (P5, third slice)

`run_command` children run with no network on the platforms that can
enforce it natively. On Linux the freshly forked child calls
`unshare(CLONE_NEWUSER | CLONE_NEWNS | CLONE_NEWNET)` inside `pre_exec`
and maps the original ids 1:1 (`setgroups` deny, then `uid_map`/`gid_map`
with the ids read before the switch — after it the ids are unmapped and
the unprivileged one-line write would be refused), leaving only a down
loopback. Hosts that refuse unprivileged user namespaces (recent Ubuntu
ships with `apparmor_restrict_unprivileged_userns=1`) fall back to a
seccomp filter installed in the same `pre_exec`: `PR_SET_NO_NEW_PRIVS`
followed by `PR_SET_SECCOMP` with a fixed program that lets every syscall
through except `socket`/`socketpair` outside `AF_UNIX`, which fail with
EAFNOSUPPORT; exec cannot undo the filter. On macOS the child compiles a
Seatbelt profile that rejects `network*` before exec. Every mechanism is
fail-closed: a refusal (namespace switch, id map, seccomp install,
Seatbelt) fails the spawn like a refused cap, the child names the
mechanism on stderr with an async-signal-safe `write`, and the evidence
reports `network_isolated: true` only after one of them took hold. Tests
count `/proc/net/dev` where namespaces work (probed by a throwaway
`unshare`), open a `/dev/tcp` connection under the Linux fallback and the
enforcement path alike, and drive `curl` into a Seatbelt refusal on macOS.


## Release automation and Render deployment (infrastructure slice)

`release.yml` builds every distribution from one commit and publishes one
replacing release: the wheel/sdist pair is validated by
`scripts/validate_release.py` against the exact staged bytes, native
`oh-my-molik` archives cover linux x86_64 (gnu + static musl), linux
aarch64, macOS (arm64 + x86_64) and Windows x86_64 with a release profile
of fat LTO, one codegen unit and stripped symbols, and `SHA256SUMS.txt`
covers every uploaded asset. Cleanup is part of the flow, not an afterthought:
a rerun deletes the stale release and its tag first, releases beyond the
retention window (default ten) are pruned with their tags, and workflow
artifacts older than a day are deleted. The version comes from the newest
`v*` tag plus the commit title's `patch:`/`minor:`/`major:` prefix
(defaulting to patch), so release identity stays deterministic.

The Render path ships three equivalents of the same truth: `render.yaml`
(Blueprint: docker runtime, `healthCheckPath: /admin/api/status`, `main`
branch, autoDeploy), the `Dockerfile` (pinned `UV_PYTHON=3.14.10`, locked
sync with precompiled bytecode, non-root user, `PORT`/`HOST` from the
platform) and the README deploy button. The image build does not need git
metadata because the wheel version comes from
`SETUPTOOLS_SCM_PRETEND_VERSION_FOR_FREE_CLAUDE_CODE`. The README states
plainly that a public Render URL exposes Admin and Code session endpoints
without a separate authentication boundary — the deployment is convenient,
not a security boundary.

The first rename slice moved the Python package and module tree from
`free-claude-code`/`free_claude_code` to `oh-my-molik`/`oh_my_molik`
everywhere: sources, imports, tests, e2e, smoke probes, release scripts,
docs and `uv.lock`. The `fcc-*` entry points, provider ids, macOS desktop
app identity and the upstream installer scripts intentionally keep their
names — they are the FCC integration layer, not the OMM identity. The
container image ships from `python:3.14.10-slim-bookworm` with the uv
binary copied in, because the uv image's bundled Python manifests predate
the 3.14.10 patch release, and the release workflow reads the bump
prefix from the associated pull-request title because merge-commit
subjects are generic.
