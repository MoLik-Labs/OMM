# Read-only remote access

## Purpose and trust boundary

Set `OMM_READ_TOKEN` to give a trusted mobile/automation client access to server
status and coding-session snapshots without giving it Admin mutation privileges.
This is an incremental shared-secret boundary, **not** device pairing, multi-user
RBAC, a sandbox or a per-session permission system.

The credential can read **all sessions**, transcript text/tool details, working
directory paths and status metadata. Treat it as sensitive: transcripts may
contain source code or secrets produced by tools. It does not grant access to
configuration, workspace files, browser Admin pages, bootstrap, SSE, WebSockets,
provider operations or session mutations. No read access to future routes is
implicitly granted.

## Configuration

1. Enable `OMM_ADMIN_TOKEN` first. Both credentials must contain 32–256 URL-safe
   ASCII characters, and the read token must differ from the Admin token.
   Invalid combinations fail application construction rather than silently
   enabling public access.
2. Generate an independent random read token with a trusted secret manager or
   Python's `secrets.token_urlsafe(48)`. Format validation cannot prove entropy;
   do not choose human-readable passwords, reuse provider keys or commit `.env`.
3. Set `OMM_READ_TOKEN` in the server's deployment environment/secret store and
   restart the server. Updated Render blueprints generate it separately;
   existing services require manual environment synchronization.
4. Enter the read token into the iOS connection form and use a trusted HTTPS
   origin with a valid certificate. Do not send credentials in a URL, query
   string, shell command argument, screenshot, issue or chat.

Omitting the read token disables this credential type. Omitting the Admin token
retains legacy unguarded Admin behavior **only when no read token is configured**;
that legacy mode is unsuitable for an exposed deployment. This change does not
protect `/v1` model APIs: configure model/proxy authentication separately.

## Exact allowlist

Only Bearer authentication is accepted for a read token; browser Basic is
reserved for the Admin credential. One Authorization header is required.
Allowed HTTP methods: `GET`, `HEAD`.

- `/admin/api/status`
- `/admin/api/code/sessions` (including server-validated list cursors/limits)
- `/admin/api/code/sessions/{canonical-lowercase-UUID}`
- `/admin/api/code/sessions/{canonical-lowercase-UUID}/items` (history cursor)

Anything else beneath `/admin` returns 403 for a valid read credential. Unknown
credentials return 401; protected WebSockets are denied. Allowed responses keep
`Cache-Control: no-store` and the Admin response security headers. Server route
validation still applies; passing the credential guard does not guarantee the
requested session exists or the coding service is available.

The status endpoint exposes operational metadata, including cached model IDs,
provider readiness and integration state. Do not share this credential with
untrusted readers. A minimal mobile status projection is future work.

## Revocation and limitations

Replace/remove `OMM_READ_TOKEN` and restart **all** replicas. New requests with
the old token fail afterward; already downloaded data cannot be revoked. There
is no hot rotation, expiration, per-device revocation, enrollment UI, audit trail
or rate limiter yet. Use TLS, trusted ingress and deployment access controls.
Do not persist mobile credentials until device pairing/Keychain policy is ready.
The full Admin credential remains full-power even when used in a read-only app.

## Verification

Middleware tests cover allowed snapshot/history reads, denied mutation methods,
configuration/files/events/bootstrap access, Basic rejection, independent Admin
behavior and invalid configuration. A real FastAPI integration test additionally
checks status access and denial before configuration/mutation/event handlers.
Local isolated middleware tests run under Python 3.11; full runtime integration
requires the project's Python 3.14 CI. No real-device or production rollout is
implied by these checks.
