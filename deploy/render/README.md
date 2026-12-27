# Render free setup — safe automation

## Recommended: let the Blueprint do the setup

Use the root [`render.yaml`](../../render.yaml) with **New → Blueprint** in
Render, selecting this repository or your fork. Review the free plan before
confirming. This is the supported coding image, not the separate TypeScript
**draft-only** preview.

For a new Blueprint, Render generates independent strong Admin, client/API and
read-only tokens; enables authentication; binds `0.0.0.0`; selects `/health`;
and automatically deploys changes to `main`. There is **no provider-key prompt**
blocking initial deployment. Open `/admin/code`, sign in as `omm` with the private
`OMM_ADMIN_TOKEN` from Render Environment, then configure the provider you choose.
No Anthropic account is needed just to use Admin. The Blueprint uses the legacy
`ANTHROPIC_AUTH_TOKEN` name for compatibility: it is an OMM client password.

Free-oriented defaults:

| Setting | Value | Actual scope |
| --- | --- | --- |
| Plan / instances | `free` / `1` | No paid disk, database, worker or extra service |
| Region | `singapore` | Configured near Vietnam; not a latency guarantee |
| `HOST` | `0.0.0.0` | Bind the public service correctly; Render supplies `PORT` |
| `PROVIDER_MAX_CONCURRENCY` | `1` | One admitted operation per provider, not a global coding-process limit |
| `PROVIDER_MAX_ATTEMPTS` | `3` | Bounded per-model upstream tries, including the first; existing backoff remains |
| `FCC_OPEN_BROWSER` | `false` | No attempt to open a browser on a headless server |
| Health check | `/health` | Minimal public liveness; Admin routes remain protected |
| Deploy | automatic from `main` | Code changes still need merge; deploying can restart work |

These are conservative configuration choices, **not measured performance gains
or a promise that every coding task fits the free instance**. Use one active
coding session at a time; provider admission does not bound Codex process memory
or sandbox simultaneous sessions. Optional tools are never installed in the
background. No keep-awake pings, quota evasion, automatic paid upgrades or
unattended Full access permissions are added.

## Existing/manual service: one local setup command

Repository updates do not retroactively populate a manually created service's
environment. To avoid hand-typing weak tokens, explicitly run this on **your own
trusted computer** using Node.js 22.23.4 or newer, from the repository root:

```sh
node deploy/render/setup.mjs
```

No npm install, Python, network connection or account credential is required.
This creates **`.env.render.local`**, a secret file containing fresh independent
OMM tokens and the free-oriented settings above. It does not print token values,
call Render, update your cloud account, install anything or start a server.

1. This is **credential replacement**, not a merge with old secrets. Before
   importing, remove an existing `OMM_API_TOKEN` in Render: the generated file
   uses the compatible `ANTHROPIC_AUTH_TOKEN` name. Two different alias values
   would correctly fail startup. Do not delete provider keys you still need.
2. In the existing service's **Environment → Edit / Add from .env**, import/paste
   the local file privately. Check the intended service and linked environment
   groups; groups can reintroduce old conflicting values. Do not import the file
   into the separate TypeScript draft service.
3. Save and redeploy. Keep the default container start command and `/health` as
   the service health check. Inspect logs for the **new** deployment.
4. Update any clients using previous OMM credentials. Browser Basic login uses
   `omm` and the newly generated Admin token; cached browser credentials may need
   to be re-entered. No upstream provider key is changed by the generated file.
5. Keep the file private or remove it after import if no longer needed. It is
   ignored by Git and Docker context rules, but **do not upload it**, attach it to
   chat, commit it forcibly, copy it into an image, or expose it in screenshots.

The helper refuses to overwrite an existing file or symlink. To deliberately
rotate again, move the old file to private storage or remove it locally first.
An explicit output directory is supported, with the same required filename:

```sh
node deploy/render/setup.mjs --output /private/existing-directory/.env.render.local
```

New files use mode `0600` on POSIX; on Windows, protect the folder with suitable
account ACLs. The helper cannot protect against malware or other users already
controlling your machine. It never changes an existing service until **you**
import and redeploy. Never send generated values to an assistant.

## What cannot be automated away on free Render

- Free instances may sleep and have cold starts. Do not deploy keep-awake jobs
  to pretend the free service has a paid always-on guarantee.
- Workspace files and Admin configuration on local disk are **ephemeral**.
  Export/download important work before deploy/restart. Code setup automation
  does not make that disk durable or automatically back up your files.
- Provider access and credits are separate. You must choose an authorized
  provider and supply whatever account/key it legitimately requires. OMM tokens
  do not grant provider access. Optional provider keys can be set in the service
  environment to survive replacement of the local config file; keep them private.
- An existing manually created service does not automatically become managed
  by a Blueprint just because the repository has a YAML file.
- Automated tests validate local configuration and processes; no live Render
  account deployment or paid-plan change is performed by these scripts.

Use [the full Render guide](../../docs/site/src/content/docs/render.md) for
first sign-in, uploads, troubleshooting and the storage/permission boundaries.
