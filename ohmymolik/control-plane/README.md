# OMM TypeScript control plane — draft workspace preview

A real **Node.js/TypeScript backend and browser client**. No Python process,
upstream proxy, model request or coding agent is started. This is the first
migration slice, **not a complete replacement for the supported OMM edition**.
It provides a shared Resonance shell, native persistent task-draft APIs and the
existing ten advisory workflows. Real coding sessions, provider settings,
streaming, permission prompts and workspace editing are not migrated yet.

## Run authenticated draft storage

Use Node.js **22.23.4** or newer (22.23.4 is the tested CI version). From this
directory, explicitly install development dependencies and compile:

```sh
npm ci --ignore-scripts
npm test
```

In a POSIX terminal, generate a new private credential in the environment and
start Node. Do not print, commit or share the credential:

```sh
export OMM_ADMIN_TOKEN="$(node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('base64url'))")"
export HOST=127.0.0.1
npm start
```

Open `http://127.0.0.1:8094`. Basic login username is `omm`; password is the token
you set privately. You can retrieve it in your local trusted environment when
needed; never put it in a URL. A password manager can supply a token instead of
the generation command. For PowerShell, set the same variables using `$env:`.
No provider credential is needed or accepted.

| Setting | Meaning |
| --- | --- |
| `OMM_ADMIN_TOKEN` | Required outside public read-only mode. 32–256 ASCII letters, digits, `_` or `-`. Full draft access, no per-user scopes. |
| `OMM_DATA_DIR` | Defaults to `.omm-control-plane` in the current working directory; holds `drafts.json`. Keep it private and back it up. |
| `HOST` | Defaults to `0.0.0.0` for reverse-proxy/preview hosts. Prefer `127.0.0.1` for a local-only process. |
| `PORT` | Defaults to 8094. Integer 1–65535. |
| `OMM_DESIGN_PREVIEW=1` | Explicitly starts the public **read-only** design preview. Does not open the data directory, use supplied credentials or allow mutations. |

All routes and assets except `/health` require authentication in normal mode.
**Node serves HTTP, not TLS**: expose it publicly only behind a trusted HTTPS
reverse proxy. There is no public account signup, OAuth or multi-tenant isolation.
Do not reuse credentials from another OMM edition. Do not enter provider keys,
secrets or sensitive project data in a public preview.

## Inspect the design without saving data

```sh
OMM_DESIGN_PREVIEW=1 PORT=8094 npm start
```

The UI shows a prominent read-only banner. Editing, checklist insertion, theme
selection, navigation and local text export work. Save/Remove are disabled and
the server rejects all mutations even if someone calls the API directly.
No persisted drafts are loaded. To test actual storage, use authenticated mode
above; do not turn public mode into an unguarded writable service.

## Implemented boundaries

- **Native draft CRUD**: `GET /api/drafts`, `GET /api/drafts/:uuid`,
  `PUT /api/drafts/:uuid`, `DELETE /api/drafts/:uuid?revision=N`.
- PUT JSON: `title`, `task`, `workflow`, `expected_revision`. Start at revision 0.
  IDs are client-generated UUID v4 values. A stale base returns 409 without
  changing accepted data. Replaying the immediately succeeding identical write
  returns the existing receipt. No automatic retries or silent overwrite.
- A list contains metadata only; detail requests return task text. They are all
  protected, not public catalogs of user activity.
- Up to **32 drafts**, **80 title characters**, **16,000 task characters**,
  **96 KiB per request body**, and a **4 MiB store-file limit**. Character limits
  use JavaScript UTF-16 code units. JSON requests are decoded as strict UTF-8.
- One process owns one store file. Mutations are serialized; private temporary
  files are synced then renamed before in-memory state advances. Failed writes
  preserve the previous revision. This is not a distributed database, file lock
  across processes, backup system, or a guarantee against power/filesystem loss.
- Existing corrupt, future-schema or oversized stores fail closed without
  being overwritten. Symlinks are refused when the host's `O_NOFOLLOW` is
  supported; this is not protection against a hostile local OS/user.
- Request/header timeouts, connection and in-flight-request limits bound common
  resource use. The draft writer also caps its pending queue at 32 operations,
  including after a client disconnects. There is no per-identity rate limiter
  or DDoS protection.
- Basic browser mutations require the same Origin host and HTTP(S) scheme;
  CLI clients can use an explicit Bearer header without an Origin. Cross-origin
  browser writes are rejected. No CORS wildcard is emitted. CSP, frame denial,
  `no-store`, `nosniff` and no-referrer headers cover the served UI/API.
- Draft text is unencrypted application data on the configured disk. Protect
  the host and backups. A draft is not a provider secret store or workspace file.
- The UI keeps newer edits during a delayed save, ignores stale reads after
  typing, and preserves text on conflict/network errors. Refreshing the draft
  list does **not** reconcile or overwrite the editor. Export local text before
  explicitly loading another version and manually reconcile conflicts.
- Draft text is not automatically saved in browser storage. The theme setting
  is best effort; blocked storage must not break editing. Closing a page can
  lose unsaved text; save or export deliberately. A navigation warning is best
  effort and cannot protect against browser/process crashes.

## Shared data and design synchronization

`data/workflows.json` is a compatibility snapshot of the established registry,
not a newly invented workflow system. The existing repository CI parity test
`tests/scripts/test_typescript_catalog.py` compares every field to
`workflow_catalog()`. That compatibility check uses the legacy project's test
runtime; the TypeScript build/server never calls Python. Update the snapshot
with the registry and review their parity test together. We will consolidate
ownership after the execution contracts are migrated, not silently let them drift.

The build copies the original `../brand/resonance-mark.svg`; there is no second
hand-maintained logo. The new shell is scoped here: production icons, Admin,
Render Blueprint, provider consent and permission policies are unchanged.

## Tests and development

```sh
npm test
# Explicit test-browser installation; not performed by the server:
npx playwright install chromium
npm run test:browser
```

Seventeen dependency-free Node tests cover auth, origin boundaries, real HTTP
CRUD, replay/conflicts, input/body limits, private-file persistence/recovery,
concurrent writes, startup refusal and corruption. Six Chromium integration
cases exercise native backend/browser behavior, late reads/saves, conflicts,
export/removal, four responsive widths, navigation, themes and read-only mode.
The optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` selects an already-installed
Chromium executable for tests only. CI installs its test browser explicitly.
There is no production dependency on Playwright or its browser.

Native tests run on Ubuntu 24.04 (pinned for Playwright OS support) and Windows in the isolated TypeScript workflow;
Chromium runs on Linux. Symlink tests are skipped on Windows where creating a
symlink can require additional privileges. Separate local axe A/AA checks and
rendered review are not full accessibility certification. No provider/model run,
load-test result, Safari/Firefox coverage or end-to-end speedup is claimed.

## Migration gates

1. **This slice:** shared shell, native draft persistence and advisory catalog.
2. Versioned provider/session contracts, validated storage migrations and
   protected credential management; do not copy a Python secret store blindly.
3. Agent adapters, ordered event streaming, approval ownership, cancellation,
   cooldown interoperability and reconnect/idempotency parity.
4. Workspace explorer/editor, uploads, Setup, Cloud and every production screen
   migrated to the shared typed shell with accessibility/desktop/mobile tests.
5. Side-by-side functional/load/failure tests, optional deployment image and
   Render smoke gates. Switch defaults only after parity and rollback are proven.

The root Python edition remains the supported coding runtime during migration.
The current Render image does not include this preview. No Python removal,
automatic deployment, paid resources or production data migration occurs here.
A language switch is an architectural choice, not evidence of faster model work.

## Opt-in Render deployment (native Node, not the default coding edition)

The separate [`deploy/render.yaml`](deploy/render.yaml) uses Render's native
Node runtime, not Docker or Python. In Render, choose **New → Blueprint**, select
your fork and use **Advanced → Blueprint Path**:
`ohmymolik/control-plane/deploy/render.yaml`. Review the plan and environment
before creating anything. The root coding Blueprint remains untouched.

This config pins Node, explicitly installs build tools (no lifecycle scripts),
compiles the TypeScript service and starts Node directly. Render supplies `PORT`
and terminates HTTPS. The generated `OMM_ADMIN_TOKEN` protects all routes except
`/health`. Use username `omm` with that token from the private Render environment
panel; never publish it. Keep `OMM_DESIGN_PREVIEW=0` to retain authentication.
Manual deploy is selected to avoid silently redeploying this experimental slice.

**Free-plan storage is ephemeral**, including the configured `/tmp` data folder.
Saving proves a revision was accepted by the running process, not durable cloud
storage. Export drafts before restart/redeploy. For durable storage, deliberately
choose a paid plan/disk, mount a private directory and point `OMM_DATA_DIR` at it;
retain one instance and one owner process. This does not create a backup system.
Never share the store with another edition or multiple Node processes.

The lifecycle tests start the compiled entrypoint as a **real child Node process
from the repository root**, using the same start path as the Blueprint. A clean
child environment includes only host/runtime settings and the Admin token—no
Anthropic or other provider credential. Tests verify the public health route,
protected assets/API, authenticated save, process stop/restart and accepted-draft
recovery. On POSIX, shutdown must exit successfully; Windows process termination
is checked separately and is not claimed to exercise POSIX signal delivery.
A second real process proves public preview cannot read or overwrite even an
existing corrupt store. Tests use a temporary local disk; they do **not** imply
that Render free-plan files survive a restart/redeploy.

The local build/start/API path is tested. This Blueprint has not been deployed
to a live Render account or validated by Render's remote Blueprint validator.
Do not replace a production coding service with this drafts-only preview.
