# OMM workflow preparation — recipes, not execution modes

This increment adds a versioned registry, offline preparation CLI and admin API.
It does **not** change coding-session permissions, send a model request, execute
tools, install dependencies or enforce a token quota. Existing session permission
modes (`config`, `ask`, `auto_review`, `full_access`) remain separate and unchanged.

## Available recipes

| ID | Purpose |
| --- | --- |
| `plan` | Scope work, constraints, tests and rollback without changing files |
| `build` | Inspect targets, implement approved changes, build and smoke-test |
| `code` | Acceptance criteria, test-first patch and diff review |
| `debug` | Reproduce, identify root cause, apply a regression-tested fix |
| `review` | Evidence-backed findings without editing files |
| `test` | Meaningful test oracles, boundaries and failure coverage |
| `refactor` | Preserve characterized behavior across a focused structural change |
| `docs` | Verify sources, instructions, links and capability claims |
| `performance` | Baseline, profile and compare repeated representative workloads |
| `research` | Pinned sources, licensing, uncertainties and bounded experiments |

These are recipes, not proof that every harness supports or enforces each task.
Migration, release and incident workflows remain roadmap work. A Plan recipe's
instruction not to edit is guidance, **not a read-only sandbox**. A future executor
must check actual tool capabilities and permissions independently.

## Offline usage

From the source checkout, with a Python interpreter:

```sh
printf 'Investigate the failing parser test\n' | python3 scripts/omm_workflow_plan.py --workflow debug --profile economy
```

In PowerShell:

```powershell
'Investigate the failing parser test' | python scripts/omm_workflow_plan.py --workflow debug --profile economy
```

Task text is read from stdin (up to 8,000 characters), not a task command-line
argument. Output is JSON containing the task, recipe, advisory budget and warnings.
Treat stdout/files as potentially sensitive; do not upload task content to logs.
No provider credentials are needed. Unknown recipes/profiles fail explicitly.

## Resource profiles

| Profile | Preferred input cap | Preferred output cap | Context reserve |
| --- | ---: | ---: | ---: |
| `economy` | 4,000 | 1,024 | 1,024 |
| `balanced` | 12,000 | 2,048 | 1,024 |
| `deep` | 24,000 | 4,096 | 1,024 |
| `local-expanded` | 65,536 | 16,384 | 1,024 |

Preparation clamps these preferences against caller-supplied `context_window`
and `max_output_tokens`. Defaults are conservative inputs to planning (32,768
and 8,192), **not discovered model capabilities**. Local-expanded can therefore
be clamped below its preferred sizes. Model limits, host RAM and available disk
remain real constraints; this is not an unlimited setting or automatic local
provider selection.

Input cap must eventually include instructions, history, tool results and task.
No tokenizer or automatic context compression is implemented here. No token
savings are claimed. A future executor must measure/tokenize the final context,
reserve for tools and enforce limits before forwarding requests.

## Admin API

- `GET /admin/api/workflows`: schema version 1, ten recipes, four profiles,
  `execution_enabled: false`.
- `POST /admin/api/workflows/prepare`: accepts `workflow`, `profile`, `task`,
  `context_window`, `max_output_tokens`; returns a prepared recipe, never a run ID.
- Successful responses use `Cache-Control: no-store`.
- Payload is strict and forbids extra fields. Attempts to pass `permission`,
  `execute`, `auto_install`, credentials or provider selection are rejected.
- Unknown choices/invalid task content are 400. Field/type validation uses the
  application's established validation envelope (the isolated FastAPI router
  uses FastAPI's 422 default).
- Existing admin credentials and same-origin mutation policy apply when configured.
  The restricted snapshot reader credential does not acquire access to these APIs.
  No new unauthenticated bypass is introduced. Compatibility deployments without
  admin protection remain unprotected; configure the admin token and trusted TLS.

The response includes the submitted task. Task content is data, not trusted policy.
A read-only workflow browser at `/admin/workflows` uses the catalog GET endpoint.
The task-preparation POST endpoint is not called by that UI. Coding-session
execution is not connected yet. Nothing is persisted by this module.

## Verification and integration gates

The registry was test-first: the new tests failed on the missing module, then
57 unit/CLI cases passed after implementation. All 40 recipe/profile combinations
are checked against constrained model limits. Mutation isolation, invalid limits,
local bounds and stdin handling are covered.

Admin route tests are committed for catalog/preparation, strict payload validation,
unknown choices and task repr privacy. Local Python 3.11 cannot run these route
tests with the registry's standard-library TypedDict response models: Pydantic
requires Python >=3.12 for that form. The supported Python 3.14 CI must confirm
these tests. Targeted static checking passes; do not interpret it as runtime proof.

Next gates:
1. Green supported-runtime API and existing application CI.
2. Capability-aware resolver, including deny behavior for unavailable tools.
3. Explicit UI selection/preview, with permissions shown separately.
4. Executor integration with actual token accounting, cancellation and approval.
5. End-to-end golden tasks before advertising execution-ready specialized modes.


## Read-only workflow browser

Open **Workflow recipes** from the workspace navigation. Load the catalog, choose
a recipe, inspect its steps/deliverable and select a resource preference. Copy
exports the recipe plus explicit advisory-budget and no-execution warnings.
The page has no task, key, provider or project-path field and makes no API request
until Load recipes is clicked. Selection/copy generates no extra server call.

Numbers in this browser are **preferred** profile values from the registry.
They are not the clamped per-model plan returned by the preparation POST API,
not billed usage and not enforced limits. Local Expanded never changes the
provider and still requires actual context/RAM checks before execution.

Catalog reads use a fixed same-origin GET, no cache or redirects, a 15s timeout,
a 64 KiB response cap and fatal UTF-8 decoding. Aborting actively cancels a stalled
reader. Unknown schema/execution flags, duplicate IDs, malformed recipes and
invalid profile values are rejected. Unavailable/reloaded catalogs disable old
selection and copy actions. No history or choices are stored.

Verification of this UI increment: six new Node transport/validator/export tests;
Chromium source UI backed by the real pure registry; keyboard selection, copy via
mocked clipboard, local preference warning, safe reload failure and no task/API
POST checks. Desktop/tablet/mobile axe scans reported zero violations in tested
states, not a full accessibility certification. New full-server browser tests
are committed and still require supported-runtime CI confirmation.


Shared workspace markup now has seven lightweight regression cases checking
navigation consistency/current route, duplicate IDs, accessible references and
versioned source assets. This protects the three-page shell from silent drift
without requiring the full Python server for every local validation run.

## Coding composer: preview and append guidance

Existing coding sessions now offer a collapsed **Workflow guidance** disclosure.
This is separate from the session's permission **Mode** selector. Expanding it
does not fetch anything. **Load recipes** explicitly reads the same bounded
registry used by the standalone browser; the client module is imported only on
that action. Choose a recipe and an advisory profile to inspect the exact plain
text before **Append checklist to draft**. Existing task text is kept verbatim
and separated from the appended checklist by a blank line.

Appending dispatches only the existing local draft-input event. It does not call
the preparation POST endpoint, upload the task, change permissions/model settings
or start a run. You still review/edit the draft and choose **Send**. Guidance is
not an execution policy: a Plan recipe does not enforce read-only access, and a
resource profile is not a verified model limit or token enforcement mechanism.

Insertion is disabled during active runs, pending approval, send admission/retry,
settings changes or unavailable/unsynchronized session state. Registry reload
clears the old recipe selection; failure leaves the draft intact and exposes no
upstream body. Session navigation/shell replacement aborts pending reads and
prevents late results from modifying another session. Appends exceeding the
one-million-character message bound fail without replacing the draft. No recipe
choice is remembered across session navigation; appended draft text follows the
existing best-effort draft persistence, including its in-memory fallback.

The preview uses textContent and has a keyboard-focusable, labelled scrolling
region. Expanded composer height is bounded for fixed-height mobile workbenches.
Local Chromium checks with a mocked coding API and the real registry cover
preview/append, unchanged mode/no automatic send, busy-state lock, failed reload,
navigation during a held registry load and literal markup handling. Scoped axe
checks for the new picker passed at desktop/mobile widths (not a certification
of the entire existing Admin). The new server-backed E2E cases still await CI.
