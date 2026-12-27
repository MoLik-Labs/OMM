# TypeScript control-plane migration

## Decision and constraints

New control-plane/frontend work can share TypeScript contracts and a native
Node.js service. The first implementation lives in `ohmymolik/control-plane/`;
it does not start Python, forward requests to the Python server or execute a
model. This is an opt-in edition while the established coding runtime remains
available. Removing a working execution adapter before parity is not a migration.

TypeScript is selected for shared browser/server types, testable UI lifecycles
and a unified development toolchain—not because changing languages proves lower
latency, faster inference or better resource use. Rust remains a possible fit for
profiled native/sandbox/process needs. No unmeasured performance comparison with
Python is made.

## Delivered slice

- Resonance workspace shell, semantic navigation, task editor, advisory workflow
  library and a truthful capability/limits screen; responsive light/dark themes.
- Node HTTP service, strict TypeScript, one versioned bootstrap contract, fixed
  static-asset routes and no runtime third-party dependencies.
- Authenticated draft create/read/update/remove; optimistic revisions and safe
  immediate identical-write replay for uncertain save receipts.
- Single-process serialized, bounded private-file storage. Advance in-memory
  revisions only after a successful temporary-file sync and rename. Corrupt or
  unsupported stores fail closed. This is not distributed/multi-process storage
  or a guarantee against storage-device failure.
- Request size/time/connection/admission limits, plus a bounded writer queue
  even when clients disconnect. Same-origin Basic mutations, explicit Bearer CLI
  authentication, no CORS wildcard, CSP, frame denial and no-store headers.
- Portable plaintext backups of committed drafts and explicit restore into an
  empty store, with strict validation, one atomic batch commit, fresh identities
  and no hidden overwrite. Browser preview/consent precedes upload; stale-list
  conflicts and delayed receipts preserve current editor text. This covers only
  the native draft edition, not legacy coding sessions or project files.
- Explicit public read-only design mode which opens no persisted draft store and
  rejects all mutations. Public preview is not public coding access.
- Late reads cannot replace newer typing; delayed save receipts cannot clear
  newer edits. Conflict/error handling retains local text and requires explicit
  reconciliation. Local export and manual saving are separate actions.

## Frontend and backend inventory

| Existing surface/contract | New edition status | Remaining acceptance gate |
| --- | --- | --- |
| Workspace visual shell and appearance | Implemented for the three new screens | Carry the shell into each migrated production screen without losing accessibility or consent |
| Advisory workflow catalog | Native read-only compatibility snapshot; parity test compares every field | Consolidate ownership during registry migration; do not maintain divergent recipes |
| Task draft persistence | Native implementation; separate from agent sessions | Portable v1 backup/empty-target restore implemented; future schema migrations and distributed storage remain gated |
| Code sessions and harness selection | Not migrated | Native adapter/session lifecycle and durable IDs, not a renamed draft object |
| Ordered event streaming and reconnect | Not migrated | Epoch/cursor ordering, acceptance reconciliation, replay and cancellation parity |
| Approval prompts and tool permissions | Not migrated | Single-owner answers, denial defaults, no implicit permission widening |
| Providers, cloud requests and credentials | Not migrated | Validated secure storage, explicit consent, strict routing, redaction and cooldown behavior |
| Workspace files/editor/uploads | Not migrated | Root/path boundaries, symlink policy, byte caps, revision conflicts, upload lifetime and cancellation tests |
| Setup and optional language tools | Not migrated | Inventory/planning without installs; installation remains explicitly user-initiated |
| Read-only/mobile client APIs | Not migrated | Separate credentials/scopes, bounded pagination and compatibility checks |
| Render default coding image | Unchanged; separate native Node preview config | Opt-in native Node Blueprint supplied; live cloud auth/storage smoke tests and execution parity still needed before any default switch |

The new edition must never advertise an absent execution adapter as available.
It accepts no provider secrets, runs no user code and does not pretend that a
saved draft or selected recipe is a successful coding session.

## Synchronization rules

1. Source, API contracts, UI capability states, README and bilingual website
   documentation must change together. The published site follows a successful
   main-branch Pages deployment, not merely a working-branch push.
2. `data/workflows.json` is a compatibility snapshot. The repository parity test
   compares it to the established registry. The Python test is migration tooling,
   not a runtime dependency of the new edition. Review both sides on changes.
3. Build the workspace mark from `ohmymolik/brand/resonance-mark.svg`; do not create
   another hand-maintained logo. Scope theme storage to the edition.
4. Version persisted/API contracts before incompatible changes. Never overwrite
   corrupt/future-version stores with an empty successful initialization.
5. Keep the Arena-linked branch. Integrate main on that branch, push only that
   branch, run exact-head checks, then merge only green changes. Recheck Pages
   deployment and remote/local refs after merge.

## Verification for the initial slice

Local checks: strict TypeScript build; 26 native Node tests; nine real
HTTP/browser integration scenarios against authenticated temporary stores and
public read-only mode; legacy workflow compatibility test; relevant existing
Node/Python contracts. Browser checks cover Unicode persistence, local export,
confirmed removal, stale reads, edits during accepted/held saves, revision
conflicts, navigation, themes, HTML-looking input and widths 320/390/768/1440.
A layout overflow at 320px was reproduced and fixed before completion.

Real child-process tests additionally launch the compiled entrypoint from the
repository root with `HOST=0.0.0.0` and no provider/client token. They verify
public liveness versus authenticated UI/API access, an accepted Unicode draft,
process stop/restart and recovery on the same local disk. POSIX shutdown must
exit with code zero; Windows termination is not treated as a graceful POSIX
signal. Another child process proves the public preview ignores and preserves
an existing corrupt store. These are local deployment-path tests, not evidence
of live Render operation or durability on Render's ephemeral free filesystem.

Rendered review and axe A/AA checks cover all three native views in both themes
at four widths. These are not full accessibility certification. The isolated CI
workflow runs native tests on Linux/Windows and Chromium integration on Linux.
Full legacy CI remains separate. Native model execution, hostile-process
sandboxing, Safari/Firefox, load testing, production data migration and live
TypeScript Render deployment have not been verified.

See the [operating guide](../../ohmymolik/control-plane/README.md) and
[website guide source](../site/src/content/docs/typescript.md). Design and testing
review follows the pinned references in [skill workflow](../design/skill-workflow.md);
no upstream hooks or agent installers are enabled.
