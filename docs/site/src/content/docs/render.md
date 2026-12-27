---
title: Deploy OMM to Render
description: Step-by-step Blueprint and existing Docker service setup, private credentials, first coding session and startup troubleshooting.
---

Run OMM's web control plane and bundled Codex coding runtime on Render. The
browser connects to a server: its project folders are **not folders on your
computer or phone**. Python is the supported backend; this image includes Git
and the Codex browser-session runtime, not optional language toolchains or an
OpenCode browser adapter.

## Recommended free-tier automation

The root Blueprint is the recommended coding edition for a new free service:
Render generates separate strong OMM credentials, enables authentication, uses
`/health`, binds `0.0.0.0` and auto-deploys `main`. There is no provider-key prompt
blocking initial setup. Configure your chosen provider privately after sign-in.
Free-oriented defaults use `PROVIDER_MAX_CONCURRENCY=1`,
`PROVIDER_MAX_ATTEMPTS=3` and `FCC_OPEN_BROWSER=false`. Provider admission is not
a global Codex process/session/memory cap. Use one active coding session at a
time; these defaults are conservative choices, not measured speedup claims.

For an **existing/manual service**, explicitly run this locally from the repo:

```sh
node deploy/render/setup.mjs
```

The Node-only helper creates private `.env.render.local`, generates independent
strong tokens and prints no secret values. Import the file via the service's
Environment editor, then save/redeploy. It never overwrites an existing file,
installs tools, calls Render or changes a cloud account. This replaces OMM
credentials: remove a pre-existing `OMM_API_TOKEN` first because this compatible
file uses `ANTHROPIC_AUTH_TOKEN`; update clients after import. Keep the file
private, out of chat/source/images, and remove it when no longer needed.
Existing manual services do not automatically become Blueprint-managed.
See the [complete local helper guide](https://github.com/MoLik-Labs/OMM/tree/main/deploy/render).

**Free sleep, cold starts, ephemeral disk and memory limits remain.** Export
important work before restarting/redeploying. No keep-awake pings, automatic
paid resources, provider credits or automatic Full access permissions are added.
The separate TypeScript edition remains a draft workspace, not coding parity.

## No Anthropic account or key? You can still open Admin

**`ANTHROPIC_AUTH_TOKEN` is a password you generate yourself for OMM clients, not
an API key issued by Anthropic.** You do not need an Anthropic account to deploy,
sign in to Admin or enter another provider's key.

For the image already shown in your logs:

1. Privately generate two different random values with the Node command under
   [Generate tokens privately](#generate-tokens-privately).
2. Put one in Render Environment as `OMM_ADMIN_TOKEN`, the other as
   `ANTHROPIC_AUTH_TOKEN`, and set `PROXY_AUTH_ENABLED=true`.
3. Save/redeploy. Open `/admin/code`; sign in with username `omm` and your
   **Admin token**, not the model/client token.
4. Configure your chosen provider through Admin. Only an upstream provider that
   you actually select may need its own API key/account. These local tokens
   do not create provider access or free credits.

Newly updated coding containers also accept **`OMM_API_TOKEN` in place of
`ANTHROPIC_AUTH_TOKEN`**. This friendlier alias applies to the coding container
entrypoint, not every native launcher or the separate TypeScript preview.
Older images still need the legacy name until rebuilt. Set only one name; if
both are present they must match. The existing Blueprint keeps generating the
legacy variable to avoid invalidating deployed clients during upgrades.

A later `listening on 0.0.0.0:10000` message followed by successful status requests
shows that process opened its port. Earlier graceful shutdown/port-timeout lines
alone do not explain why Render stopped a previous instance. Check deployment
events and set **`/health`**, not `/admin/api/status`, as the public health check.

## Choose your deployment path

### A. New service using the Blueprint

1. Sign in to Render. Use the [Deploy to Render button](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FMoLik-Labs%2FOMM), or choose **New → Blueprint** and select your fork or paste `https://github.com/MoLik-Labs/OMM`.
2. Review `render.yaml` before confirming. It selects Docker, the repository's
   `Dockerfile`, `main`, one instance and `/health` as the public health-check path.
   The default plan is a free, ephemeral preview; no persistent disk is included.
3. The Blueprint requests independently generated `OMM_ADMIN_TOKEN`,
   `ANTHROPIC_AUTH_TOKEN` and `OMM_READ_TOKEN` secrets, and sets
   `PROXY_AUTH_ENABLED=true`. Check their presence privately in the service's
   **Environment** settings. Never post their values in chat, issues or screenshots.
4. Deploy. Wait for the service to pass `/health`, then continue with
   [sign-in and your first session](#sign-in-and-your-first-session).

Changes on an unmerged PR branch are not deployed by the default `main`
Blueprint. A fork must also contain the intended changes. This guide does not
claim your deployment succeeded merely because a build or CI check succeeded.

### B. Existing service or manually created Docker service

**A successful image build does not populate an existing service's environment.**
`generateValue: true` in `render.yaml` is a Blueprint instruction, not a value to
paste into a manually configured service. Updating the Dockerfile alone does not
create credentials or retroactively synchronize an existing service.

1. Open the intended service in Render. Check that its repository/branch points
   at the version you intend to run. Select Docker with `Dockerfile` at the
   repository root and Docker context `.`. Keep one instance.
2. Open **Environment** and add or update the settings below. Generate a separate
   random value for each token; do not reuse your provider API key.
3. Keep the image's default startup command. Do not override it with `fcc-server`
   to bypass the credential preflight. Use `/health` as the health-check path;
   `/admin/api/status` requires authentication and is not a public liveness probe.
4. Save the environment changes and deploy/redeploy the service so the new process
   receives them. A Render environment group must actually be linked to this
   service; setting a variable on another service does not affect this one.
5. If startup is still refused, use the [troubleshooting table](#startup-troubleshooting).

## Environment checklist

| Variable | Required for this container? | Meaning |
| --- | --- | --- |
| `OMM_ADMIN_TOKEN` | Yes | Full Admin access, including coding actions. Use a private random token. |
| `ANTHROPIC_AUTH_TOKEN` | Yes | Client credential for **OMM's model API**. It must differ from the Admin token. Despite the compatibility name, this is **not an upstream Anthropic API key**. |
| `PROXY_AUTH_ENABLED` | Yes | Set to `true`; keep model proxy authentication enabled. |
| `OMM_READ_TOKEN` | Optional for manual setup; generated by the Blueprint | Limited read-only API credential. If present, it must be strong and distinct from both other tokens. It is not an Admin login. |
| `HOST` | Default is sufficient | The image binds `0.0.0.0`. If explicitly set, use exactly `0.0.0.0`. |
| `PORT` | Supplied by Render | Let Render inject its port. If explicitly configured, it must be an integer from 1 to 65535 matching the service's listener. |
| `OPENAI_API_KEY` | Optional | Upstream provider credential, where applicable. It does **not** replace either required OMM token. Configure the intended provider in Admin. |

Each token must be **32–256 characters**, using only `A–Z`, `a–z`, `0–9`, `_`
and `-`. No spaces, surrounding quotation marks, `Bearer ` prefix or line breaks.
All supplied tokens must be different. Do not enter the variable name, an example
placeholder or the string `generateValue: true` as the secret.

### Token format rejection after a successful build

If the image builds but startup reports
`Container credentials must each contain 32-256 URL-safe ASCII characters`,
correct the **service environment**, not the Docker cache. A short password,
`#`, `=`, quotes, spaces or a trailing newline is invalid. Use the local Node
command below to generate a fresh token for each role. Rotate any token that
was visible in a screenshot or chat; never post the replacements.

Newer images append the invalid variable's **name only**, never its value.
Older images show just the generic prefix: check `OMM_ADMIN_TOKEN`, the selected
`OMM_API_TOKEN`/`ANTHROPIC_AUTH_TOKEN`, and `OMM_READ_TOKEN` if present. An unused
`OMM_READ_TOKEN` must be removed entirely, not set to an empty value. Set
`PROXY_AUTH_ENABLED=true`, save changes and redeploy. Inspect logs from that
**new deployment** rather than rereading the failed deployment's history.

### Generate tokens privately

Use a trusted password manager capable of generating the required format, or run
one of these commands on your own computer **once per token**. Each invocation
produces a new 64-character URL-safe value. These commands are alternatives; you
do not need both languages installed.

Node.js:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Python:

```sh
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
```

Copy each result directly into the corresponding Render secret field. Terminal
output contains a real secret: do not share it, capture it in public logs or
commit it to the repository. Use a new value if one is exposed. OMM does not
create or print deployment credentials at startup.

## Sign-in and your first session

1. Open `https://YOUR-SERVICE.onrender.com/admin/code` over HTTPS. For the browser's
   Basic authentication prompt use username **`omm`** and your private
   **`OMM_ADMIN_TOKEN`** as the password. Do not put credentials in the URL.
2. Configure a provider and an available model in Admin. A successful Admin login
   does not validate provider authorization, credits, model entitlement or
   connectivity. Provider secrets and OMM access tokens have separate purposes.
3. Create a Code session with server folder **`/home/omm/workspace`**. Upload your
   files or prepare a repository there; the folder is on Render, not your device.
4. Select the model and permission mode, review your task, and Send a small,
   authorized test task. Inspect the result before trusting the deployment with
   important work. A new session using the same folder does not isolate files.

### Verify access boundaries

With your own service hostname, these unauthenticated checks should return `200`
for liveness and `401` for protected Admin status:

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/health
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/admin/api/status
```

To check authenticated Admin status from an interactive terminal, curl can prompt
for the password instead of embedding it in a command:

```sh
curl --user omm -sS -o /dev/null -w '%{http_code}\n' https://YOUR-SERVICE.onrender.com/admin/api/status
```

Enter `OMM_ADMIN_TOKEN` at curl's password prompt; expect `200` on a healthy,
correctly configured service. Do not enable verbose credential logging or paste
real tokens into commands. A `200` from `/health` proves liveness only—not a
successful coding run, durable storage or effective sandboxing.

## Startup troubleshooting

| Log or symptom | Interpretation and action |
| --- | --- |
| `Set separate OMM_ADMIN_TOKEN and ANTHROPIC_AUTH_TOKEN secrets before starting the coding container` | At least one required token is missing or empty. Set **both** on this service, then redeploy. Build success does not mean these variables exist. |
| `Container credentials must each contain 32-256 URL-safe ASCII characters` | One supplied token has an invalid format. Replace it privately; remove spaces, quotes and prefixes. Check the optional read token too. |
| `Admin, model API and optional read-only credentials must be distinct` | Tokens were reused. Generate separate values and update affected clients after redeploying. |
| `PROXY_AUTH_ENABLED must be true for the coding container` | Set `PROXY_AUTH_ENABLED=true`. Do not disable the guard to make deployment pass. |
| `The coding container must bind HOST=0.0.0.0` | Remove an incorrect explicit HOST or set it to `0.0.0.0`. Do not bind the container to localhost. |
| `PORT must be an integer between 1 and 65535` | Remove an invalid override and use Render's injected port. |
| Build succeeds, then process exits with status 1 | Read the **first** `OMM container refused startup:` line. Repeated restarts repeat the same configuration error; rebuilding the same image alone will not fix missing secrets. |
| Health check reports 401 | Verify the configured path is `/health`, not `/admin/api/status`. Keep Admin protected. |
| Admin login returns 401 | Use username `omm` and the Admin token—not the model API, read-only or provider credential. Re-enter the updated password after rotation. Never send secrets for diagnosis. |
| Admin works, model/coding request fails | Investigate provider configuration, model availability, authorization, limits and coding-runtime diagnostics separately. Do not rotate identities to bypass provider limits. |

The container intentionally fails closed. Do not bypass its entrypoint, expose
an unauthenticated service, disable TLS verification or publish `.env` files as a
workaround. Existing native/source startup has different legacy defaults; that is
not a safe shortcut for a public coding service.

## Persistence, permissions and updates

The free Blueprint is an **ephemeral preview**. Project files, native session
history and saved provider/Admin configuration can disappear after replacement,
restart or redeploy. Workspaces live at `/home/omm/workspace`; configuration is
under `/home/omm/.fcc`. Render environment secrets are managed separately from
that filesystem. Export/download important work before replacing an instance.

Free services can sleep and coding may exceed available memory. For sustained
use, explicitly select a suitable paid plan and configure durable storage,
backups and correct ownership for container UID **10001**. The repository does
not provision paid resources for you. Confirm persistence with a harmless file
and saved configuration before relying on it.

Admin credentials authorize code execution by a trusted operator; this is not a
multi-tenant sandbox. Host-kernel limitations can restrict native sandbox
features. Review permissions and do not select Full access merely to silence an
error. Keep instance count at one unless the storage/session architecture has
been explicitly changed and validated.

For image details, upgrade gates and the bounded GET-only deployment probe, see
the [repository Render/Docker runbook](https://github.com/MoLik-Labs/OMM/blob/main/deploy/README.md).
CI builds and boots the image; it does not prove your live Render service,
provider credentials or real coding task succeeded.
