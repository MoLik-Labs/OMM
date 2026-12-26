# Deep debugging: coding-session lifetime and state access

## Scope and baseline

Baseline: `cadfb6484a65ea222248d053a76cd97e0255fd50`. This increment changes browser
session bookkeeping and upload lifetime, not provider routing, permissions, model execution, native sandbox behavior or Render billing/storage.
It uses the pinned systematic-debugging and verification-before-completion
workflow referenced in `docs/design/skill-workflow.md`: reproduce first, identify
the owner/lifetime boundary, add a regression, change only that boundary, verify.

## Findings and fixes

### 1. A late upload could continue after leaving its session view

**Reproduction:** choose two files, hold the first upload response, navigate to
the library and reopen the conversation, type a new draft, then release the old
response. The old handler updated detached composer state and started the second
POST. The pre-fix Chromium reproduction failed with **2 upload requests instead
of 1**. A detached input event could overwrite the newer session draft snapshot.

**Fix:** each upload batch has an AbortController and must still own the active,
connected composer before every request and after each awaited response/body.
Shell replacement and view deactivation abort the batch. Late bodies are cancelled
where possible, stale results cannot edit a draft, and remaining files are not
posted. A valid upload appends to the current live input, preserving intervening
edits. Interrupted UI status explicitly says files may already exist on the
server: cancellation is not a server rollback or proof that no bytes arrived.
No upload is automatically retried.

The regression deliberately holds a completed response even after cancellation,
so it checks ownership guards as well as the happy-path fetch abort behavior.
The server-backed E2E case also verifies that the first stored file remains and
the second file was never sent; no model turn is started.

### 2. Stream/control updates repeatedly parsed whole draft snapshots

**Finding:** receipt reconciliation, Retry Send display, send eligibility and the
workflow picker fetched full mutable state just to inspect pending-command flags.
For a long next-turn draft this repeatedly decoded hundreds of kilobytes during
streaming, even though the draft had not changed.

**Fix:** state snapshots expose a frozen, cached two-scalar summary:
`hasPending` and `operationId`. Metadata is derived from the serialized snapshot,
not a caller-owned object, and invalidated on every write. Receipt reconciliation
checks the operation ID before requesting the full mutable copy. Control updates
share the summary. Full reads still return isolated mutable copies; pending Send
payloads, retry identities and persistence compatibility keys are unchanged.

Deterministic Node tests verify that 1,000 summary reads decode a newly written
800,000-character draft **once**, then reuse the immutable metadata. They also
cover mutation isolation, custom serialization, invalid persisted root values,
blocked/quota storage and correct invalidation. A Chromium source-UI regression
observes zero large-draft JSON parses across 25 subsequent simulated stream
updates. A server-backed browser test covers the same large next-turn draft with
the existing controlled harness.

### 3. Confirmed deletion retained large composer state

**Finding:** removing a session record did not clear its cached/persisted composer
snapshot. Long drafts/pending text could remain in this page after the server
confirmed deletion.

**Fix:** confirmed deletion (event or the existing confirmed-404 path) forgets
that session's composer state. Large text is replaced by a small empty tombstone
and storage removal is attempted. The tombstone prevents stale pending work from
being reloaded in this page if storage refuses removal. Other sessions are not
touched. This is best-effort browser persistence, not guaranteed secure erasure;
blocked removal can leave an old stored copy across a full reload. File-editor
drafts and server project files are separate mechanisms and are not deleted by
this change. Failed/uncertain conversation deletion does not invoke this cleanup.

## Measured optimization — limited to state access

Run serially on Linux, Node **v22.22.3**, Intel Xeon @ 2.60 GHz. Seven measured
rounds after warm-up; 200 simulated cycles per round, five scalar checks per
cycle. The baseline decoded the full snapshot for each check; the optimized path
used cached metadata for an unchanged snapshot. There were no network/provider
calls. Synthetic ASCII drafts and a small pending command were used.

| Draft characters | Baseline median (range), ms / 1,000 checks | Cached metadata median (range), ms / 1,000 checks |
| ---: | ---: | ---: |
| 8,192 | 3.659 (3.317–4.419) | 0.105 (0.052–0.184) |
| 65,536 | 22.349 (21.850–22.904) | 0.069 (0.056–0.138) |
| 800,000 | 539.053 (457.804–600.123) | 0.099 (0.061–0.179) |

These are **state-access microbenchmarks, not whole-page or model speedups**.
Cold metadata construction, state writes/persistence, DOM layout, transcript
rendering, uploads, inference and service load are not timed. Very short cached
measurements have substantial relative timer/runtime noise. The deterministic
parse-count regression is the CI performance guard; there is no flaky wall-clock
threshold and no claim of end-to-end throughput improvement.

Reproduce from the repository root (no third-party benchmark dependency):

```sh
mkdir -p untracked/bench
git show cadfb6484a65ea222248d053a76cd97e0255fd50:src/oh_my_molik/api/admin_static/code_session_state.js > untracked/bench/code-state-before.js
node scripts/bench_code_session_state.mjs untracked/bench/code-state-before.js
```

## Verification and remaining limits

Local: 39 Node cases across the browser clients/state store; 117 targeted Python
cases across workflow/setup/Admin/deployment contracts; source-UI Chromium with
healthy/blocked/quota storage, navigation/late upload, deletion cleanup, held
catalog reads, retry identity and large-draft stream checks. Scoped desktop/mobile
axe checks are part of the source-UI regression, not a full accessibility
certification. Ruff/type checks cover the changed Python E2E tests.

The new full-server browser regressions still require supported-runtime CI on the
commit containing this increment. The baseline CI was green; that does not prove
these new changes pass. The actual Render image gate remains required. This work
does not perform a live Render deployment, an authorized real-provider coding run,
a hostile-local-process sandbox test, or complete the broader OpenCode/WebDAV/iOS
roadmap.

## Follow-up: late file reads and keyboard focus

A held workspace-file response reproduced a separate focus race: click a file,
then type in the message composer while the read is pending. When the read
completed, unconditional `focus()` moved the caret into the editor. The source-UI
Chromium regression failed before the fix, observing the editor rather than
`codeComposer` as the active element.

File reads still populate the same connected session panel, but only focus the
editor if the original initiating control still owns focus, the workspace remains
open, and the coding view is active. Moving to the composer or directory field,
collapsing the workspace, or deactivating the code view no longer allows a delayed
read to take focus. An uninterrupted file-open action still focuses the editor.
No file write or model execution is introduced. The response ownership/version
checks and editor draft handling are unchanged.

Local follow-up verification: all five focus scenarios passed in Chromium,
alongside the existing blocked/quota/healthy composer regressions; 39 Node tests
passed; the five corresponding server-backed E2E cases passed Ruff/format/type
checks but require exact-head supported-runtime CI before a full-server claim.
The prior increment's CI retry remained blocked by macOS runner allocation,
not a failed assertion; GitHub reported hosted macOS arm64 capacity constraints.
