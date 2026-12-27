---
title: TypeScript workspace preview
description: The first Python-free control-plane slice, its design, capabilities and migration boundaries.
---

OMM is introducing a **TypeScript/Node.js control-plane preview** with a shared
Resonance workspace design. The backend runs natively in Node; it does not proxy
to or start Python. This is an opt-in migration slice, not full feature parity.

## What works

- Responsive task workspace, workflow library and runtime/limits screens.
- Light/dark appearance, keyboard controls and local draft export.
- Authenticated, revision-checked native draft creation, updates and removal.
- Private atomic file replacement, explicit conflicts and bounded request/storage
  sizes. Newer edits survive delayed saves; stale reads do not replace typing.
- Ten advisory workflows, kept aligned with the established registry by a
  compatibility test. Choosing a recipe grants no execution permissions.

## Run locally

Requires Node.js **22.23.4** or newer. No Python installation is required for
this preview. From the repository root:

```sh
cd ohmymolik/control-plane
npm ci --ignore-scripts
npm test
```

For a **public read-only design preview**, explicitly run:

```sh
OMM_DESIGN_PREVIEW=1 npm start
```

Open port 8094. This mode never opens persistent draft storage, and both the UI
and server reject saving/removal. Do not enter secrets. Editing/checklists and
local export work without calling a provider.

For authenticated storage, privately set `OMM_ADMIN_TOKEN` to a fresh 32–256
character URL-safe value, omit `OMM_DESIGN_PREVIEW=1`, and run `npm start`.
Browser Basic login uses username `omm` and that token as password. Set
`HOST=127.0.0.1` for local-only use; the default `0.0.0.0` supports reverse proxies.
The service speaks HTTP: a public deployment needs a trusted HTTPS reverse proxy.
Do not put tokens in URLs, source or shared logs. The Node generation command in
the [Render credential tutorial](../render/#generate-tokens-privately) can generate
a token on your own machine; do not reuse credentials between editions.

Drafts are stored under `OMM_DATA_DIR` (default `.omm-control-plane` in the current
working directory). Protect and back up this directory. Storage is single-process
and unencrypted; it is not a distributed database or multi-user sandbox. Bounds
are 32 drafts, 80 title characters, 16,000 task characters, 96 KiB request bodies
and a 4 MiB store file. Export local text before reconciling a revision conflict.

## Back up and restore saved drafts

Open **Runtime & limits → Backups & recovery** in the native TypeScript edition.

1. Save current edits first or use the draft editor's text export. The server
   backup includes **saved drafts only**, not unsaved text.
2. Choose **Download draft backup** and keep the JSON private. It contains
   plaintext task content, which may include sensitive information you typed.
3. In an **empty authenticated TypeScript workspace**, choose the portable JSON.
   The browser checks it locally and shows draft titles before upload. Review,
   explicitly consent, then choose **Restore draft copies**.
4. The server validates all entries again and commits one atomic batch. It never
   replaces a nonempty list: a concurrent save returns 409 without overwriting.
   Prefer a fresh private store; do not delete existing work just to bypass this
   guard. Export before any deliberate removal.
5. Restored copies have fresh IDs/revision 1. Current editor text stays intact as
   an unsaved local draft; select a restored entry explicitly to open it.

The portable v1 format allows 1–32 drafts with the usual field bounds; the
restore body is capped at 4 MiB, with one admitted restore at a time. Ordinary
draft writes retain their 96 KiB cap. Invalid UTF-8/JSON, unsupported versions,
unknown workflows/fields and any invalid entry reject the entire import. After
an interrupted response, refresh the list before retrying: an accepted restore
cannot be repeated into a nonempty target. There are no automatic retries or
periodic uploads.

This is **not** a backup of project files, providers, credentials, legacy agent
sessions or the root Render coding edition. Do not import `drafts.json` or
`.env.render.local`. Backups are neither encrypted nor signed by OMM. Public
preview cannot restore or expose saved drafts. A corrupt store still fails
closed; recover a valid portable backup into a fresh private data directory,
leaving the refused file untouched offline. Export before redeploy—free Render
storage is still ephemeral, and work without a backup cannot be reconstructed.

## What is not migrated

**Coding sessions, providers/credential management, real agent execution,
streaming, approval prompts, cancellation, workspace editing and uploads** still
belong to the established edition. The Python coding runtime remains supported
until these contracts have tested replacements. A saved task draft is not an
agent session. The preview accepts no provider secrets and makes no model calls.

The root Render coding Blueprint and image are unchanged. An opt-in native Node
Blueprint is available at `ohmymolik/control-plane/deploy/render.yaml`: in Render
use **New → Blueprint → Advanced → Blueprint Path** and select that file from
your fork. It requires no Docker or Python. The free plan has **ephemeral draft
storage**; export drafts before restart/redeploy. Authentication is on by default
and manual deploy is selected. This configuration has not been tested on a live
Render account; review the source operating guide before using it. Do not replace a working
coding deployment with this drafts-only preview expecting equivalent behavior.
No automatic installer, cloud deployment, paid resource or production data
migration is performed. No speedup is claimed just because the language changed.

See the [source operating guide and migration gates](https://github.com/MoLik-Labs/OMM/tree/main/ohmymolik/control-plane)
for API details, authentication boundaries and tests. Future screens must use the
shared shell and remain synchronized with API contracts and documentation.
