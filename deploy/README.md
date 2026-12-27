# OMM on Render and Docker

## What this image includes

Selecting the OMM coding container explicitly includes **Codex CLI 0.153.0**
(Linux amd64 native runtime) and Git with HTTPS support. Python runs OMM; FCC
supplies its model-provider compatibility. This is not a new gateway-only edition.
The existing browser session adapter controls the bundled Codex app-server.

The npm platform package is locked by version, registry URL and integrity in
`codex/package-lock.json`. Its install hooks are disabled. Only its standalone
native payload is copied into the runtime image: Node/npm are build-stage tools,
not runtime package installers. No extra harness, compiler, language server or
language toolchain is installed at application startup or in the background.
Other optional setup remains user-initiated. OpenCode's launcher is supported,
but an OpenCode browser-session adapter is **not implemented** by this image.

Codex is an independently licensed upstream project:
https://github.com/openai/codex/tree/rust-v0.153.0 (Apache-2.0).
The unmodified upstream LICENSE and NOTICE are in `licenses/codex/` and ship in
`/usr/share/doc/omm/codex` inside the image. The package's included resources stay
beside its binary in `/opt/omm-codex`; do not relocate only the executable.

## Step-by-step tutorials

- [English website tutorial source](../docs/site/src/content/docs/render.md)
- [Hướng dẫn tiếng Việt](../docs/site/src/content/docs/vi/render.md)
- [README quick tutorial](../README.md#render-tutorial-credentials-and-first-sign-in)

These cover both new Blueprints and existing/manual Docker services. In
particular, updating an image does not create missing environment variables on
an existing service. The exact credential-refusal error and its safe recovery
are documented in each tutorial; keep the startup guard enabled.

## Free-tier automation

For the least manual setup, create a **new Blueprint** from the root
`render.yaml`: Render generates the three OMM credentials, sets protected
startup and `/health`, and deploys `main` automatically. No upstream provider
key is requested by the Blueprint; choose/configure one privately after sign-in.
The profile uses one admitted operation per provider, three tries per model and
`FCC_OPEN_BROWSER=false`. It does not enforce a global session/memory cap.

For an existing manual service, run `node deploy/render/setup.mjs` locally and
privately import `.env.render.local` into that service's Environment. The helper
prints no secrets, installs nothing and never overwrites existing files. It
replaces the OMM tokens; remove a pre-existing `OMM_API_TOKEN` alias before
importing the generated legacy-named token, then update clients. Read the
[full free setup guide](render/README.md) before importing or rotating secrets.

Free sleep/ephemeral storage/memory limits remain; no keep-alive evasion, paid
resource, automatic permission grant or provider credit is created. Export
important files before redeploy and keep one active coding session at a time.

## Render deployment

1. Deploy the repository's `render.yaml` Blueprint, or update an existing Docker
   service to this Dockerfile. The Blueprint tracks `main`: PR-only changes are
   not deployed until merged. To test a PR without merging it, explicitly select
   its existing branch on a separate Render test service.
2. For a **new Blueprint**, let Render generate **different** `OMM_ADMIN_TOKEN`,
   `OMM_READ_TOKEN` and `ANTHROPIC_AUTH_TOKEN` secrets. For an **existing/manual
   Docker service**, set the required Admin/model tokens explicitly in that
   service's Environment settings; read-only credentials are optional. Image
   updates do not generate or sync them automatically. Keep
   `PROXY_AUTH_ENABLED=true` and `HOST=0.0.0.0`; Render injects `PORT`. Save and
   redeploy after changing the environment. Do not put secrets in URLs, source
   or chat. `ANTHROPIC_AUTH_TOKEN` protects OMM's model API; it is not an upstream
   Anthropic/provider key.
3. Open `https://<service>.onrender.com/admin/code`. Browser Basic auth uses user
   `omm` and the Admin token as password. Configure a provider and model in Admin;
   the image does not supply provider credits, entitlement or a provider API key.
4. Create a session using **`/home/omm/workspace`** as its server folder. Upload
   files or work on a repository there. That path is on the execution host, not
   on the browser/phone. A new session does not isolate a shared project folder.
5. Choose the model and permission mode, review the task, and Send. An installed
   runtime does not prove a provider is reachable or that a real coding run will
   succeed. Test with an authorized provider before using it for important work.

The container entrypoint refuses startup if Admin/model credentials are absent,
weak, equal or if proxy authentication is disabled. Optional read-only credentials
must also be strong and distinct. Tokens must be 32–256 URL-safe ASCII characters.
This container-only rule does not change legacy native/source server startup.
Overriding the container command also bypasses this preflight; do not do that for
a public service without an equivalent guard. `/health` is the minimal public
liveness check used by both Docker and Render; Admin status stays protected.

**The default free Blueprint is an ephemeral preview, not durable storage.**
Files in `/home/omm/workspace`, native history and saved Admin configuration in
`/home/omm/.fcc` can be lost on restart/redeploy. Generated Render environment
secrets are separate from that filesystem. Export/download work before replacing
an instance. Free instances sleep, and active coding can exceed their memory.
For sustained work, explicitly choose a paid plan and arrange persistent storage,
backups and correct UID 10001 ownership for both workspace and configuration.
No paid service, disk or billing change is made by this repository's automation.

This is a single trusted-operator service, not a multi-tenant sandbox. The Admin
credential controls executable work on the container. Native sandbox features
still depend on host kernel capabilities and may be unavailable on managed
platforms; the image does not silently disable permission checks or select Full
access to work around them. Use a dedicated service and review permissions.

## Local reproduction

On an amd64 Docker host, generate private environment values in your terminal:

```sh
export OMM_ADMIN_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
export OMM_READ_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
export ANTHROPIC_AUTH_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
docker build -t omm-coding .
docker run --rm --name omm-coding -p 127.0.0.1:8082:8082 \
  -e OMM_ADMIN_TOKEN -e OMM_READ_TOKEN -e ANTHROPIC_AUTH_TOKEN \
  -e PROXY_AUTH_ENABLED=true omm-coding
```

This command is intentionally loopback-only on your local machine; Render uses
its HTTPS ingress. Add explicitly managed storage before retaining important
work. Do not publish an unguarded container or copy real environment files into
its build context. `.dockerignore` excludes local previews and common secrets.

In another terminal with the same protected environment:

```sh
python3 scripts/smoke_render.py --base-url http://127.0.0.1:8082
# For a deployed service, set its secrets privately in the environment instead:
python3 scripts/smoke_render.py --base-url https://YOUR-SERVICE.onrender.com
```

The smoke probe is GET-only: public liveness, unauthenticated rejection, protected
workspace pages/versioned assets, read-only scope, workflow registry and coding
availability. Credentials are sent only to the validated origin, redirects are
not followed, responses are capped, and upstream bodies are not printed on
failure. **It does not run a task, call a model, validate provider credentials,
prove persistence, or certify a sandbox.** It can contact the server's normal
startup/catalog infrastructure indirectly, just like opening Admin.

`smoke_codex_runtime.py` separately checks the installed stdio initialization
protocol without a thread/task. CI runs it in the actual image with `--network
none`, then boots the service with fresh masked credentials, runs the deployment
probe, and checks Docker's actual health state. A separate negative boot checks
that missing credentials are refused. See **Render container** in PR checks.

## Verification status and upgrade gates

Local checks for this increment include deployment/entrypoint/probe unit tests,
real local HTTP redirect/response-cap cases, and a real initialization handshake
with the locked Linux x64 Codex package. The sandbox has no Docker daemon, and
the supported Python download was unavailable through its network. Therefore
local results are **not** a completed Docker build, full-server test or live
Render deployment. The dedicated CI image gate must pass, together with the
supported-runtime API/browser suite, before claiming release readiness. No Render
account/deployment is connected to this session, so a live deployment remains an
operator action and a separate verification gate.

For upgrades, change the package and lock together, review upstream protocol and
license changes, rerun the no-network handshake and full session regressions,
then test an authorized real provider on the intended hosting plan. Do not use
an unpinned `latest` harness or treat a successful initialization as coding parity.


CI follow-up: the first image gate passed (build, negative startup, no-network
native handshake, protected service/assets and actual health state). The broader
suite then caught the new entrypoint outside the approved package-layer set.
It has been moved into the existing `runtime` composition layer without relaxing
the import policy. The following commit's full CI is the current release gate;
the previous image pass is not a substitute for that run or a live Render test.


### No Anthropic API key needed for Admin

The coding container's legacy `ANTHROPIC_AUTH_TOKEN` is a self-generated OMM
client credential, not a key purchased from Anthropic. Generate an independent
random value; do not reuse `OMM_ADMIN_TOKEN` or an upstream provider secret.
Updated container entrypoints also accept `OMM_API_TOKEN` instead (not a global
native-launcher setting). Older deployed images still require the legacy name
until rebuilt. Set one name; if both exist, they must match. The root Blueprint
keeps generating the legacy name for compatibility. Keep `PROXY_AUTH_ENABLED=true`
and use `/health` as the public health check. Sign in to Admin as `omm` with the
Admin token, then configure your chosen authorized provider. Provider access may
still require that provider's account/key; local OMM tokens do not grant credits.
