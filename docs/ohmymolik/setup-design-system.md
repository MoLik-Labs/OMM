# OMM Optional Setup — workspace design pass

## Scope and intent

Implemented on `/admin/setup`. This is an operating surface, not a marketing
page. The old oversized terminal headline and sparse two-column form have been
replaced with a compact workspace layout. Other Admin views and Cloud Lab have
not been restyled in this pass; this is not a claim of a complete product redesign.

## Reference review

Reference: [decolua/9router](https://github.com/decolua/9router), pinned at
`e6214d74f5830fb8f2301cdf449d471031f0e154`.
Reviewed `src/shared/components/Sidebar.js`,
`src/shared/components/layouts/DashboardLayout.js`, and the beginning of
`src/app/globals.css`. Useful patterns: persistent navigation, grouped workspace
and configuration routes, a compact contextual header, explicit active states,
neutral surface levels and small semantic status badges.

OMM adapts those interaction/layout principles with its own graphite/green
palette, terminal character marks and vanilla HTML/CSS/JS. No 9Router components,
fonts, images, routing logic, installers or update/shutdown behavior were copied
or executed. The reference is credited, not represented as an integration.

## Visual and interaction rules

- Graphite canvas `#101312`, sidebar `#141816`, working surface `#181d1a`.
- Muted green `#c4e5a3` is reserved for selected navigation and primary actions.
- Sans-serif controls and prose; monospace for IDs, commands, metadata and compact
  terminal-style identity. No remote fonts, icon-font requests or visual dependencies.
- 242px desktop navigation; responsive horizontal navigation below 900px. The
  active route is brought into view when entering the narrow layout.
- Content is a toolchain list and a separate review panel, not a grid of decorative
  cards. A native selector and keyboard-activatable rows stay synchronized.
- Rows say **Not checked**, never pretend that the tool is installed. Counts refer
  to instruction guides, not verified runtimes.
- Changing selection clears installation acknowledgment. The external link is
  absent until acknowledged, not merely styled as disabled.
- Empty, loading, error, selected and acknowledged states are implemented. An empty
  catalog explains the recovery path rather than leaving a blank list.
- Reduced motion disables transitions. A skip link, visible focus, real labels,
  heading hierarchy and native buttons/select/checkbox remain in place.
- Mobile grids use explicit zero-minimum tracks to contain overflow. Navigation
  scrolls within its own element, not the whole page.

## Verification evidence

A static preview serves the real HTML/CSS/JS and application catalog. It does not
run the complete OMM server or make the other navigation destinations functional.
Screenshots were inspected before and after at desktop/mobile sizes.

Chromium interaction checks passed at 1440, 768 and 390px: no automatic catalog
request, ten rows, row/select synchronization, acknowledgment reset, safe error
messages, disabled installation link, focus visibility, reduced-motion setting,
no horizontal page overflow and no JavaScript errors.

The first mobile run exposed a grid min-content overflow; fixed and rerun.
An axe-core WCAG 2 A/AA + 2.1 AA scan initially found selected-row secondary text
contrast failures. Metadata on the selected tinted surface was corrected.
Subsequent selected-state scans at 1440 and 390px reported zero violations.
This automated scan is not an accessibility certification or a full manual audit.

The existing 21 Node tests pass. Server E2E tests now cover keyboard row selection,
selected state, empty catalog and invalid-link rejection; supported-runtime CI
must still confirm them. Targeted Ruff/type checks pass. Browser artifacts are
local review outputs, not committed production screenshots or provider evidence.

## Follow-up boundaries

Apply the validated layout vocabulary to Cloud Lab and remaining Admin surfaces
in separate tested increments. Preserve theme preferences and existing form,
save/apply and keyboard contracts before unifying global tokens. Do not add
unimplemented quota, health or update widgets merely to make a dashboard look busy.


## Follow-up implemented: Cloud Lab and shared workspace shell

Cloud Lab now uses the same navigation, spacing, typography, palette and button
vocabulary. Common tokens/layout rules live in `workspace.css`; page-specific
rules remain in `setup_center.css` and `cloud_lab.css`. Responsive navigation
alignment lives in `workspace_shell.js`, without API calls or saved state.
Both pages use versioned shared assets; no client framework, web fonts or new
production dependency was introduced.

Cloud Lab replaces its marketing-style hero with a model connection panel and
prompt/response work area. Copy is consistently English. Existing DOM IDs and
protocol behavior remain: explicit consent, strict route, no automatic replay,
60s timeout, text-only output, SSE terminal validation, export and cooldowns.
Credentials/filter/consent controls now lock during an active request so the
visible destination cannot drift away from the request in progress. A held-body
Chromium regression failed before the control fix and passed after. A matching
server E2E test was added.

Chromium source-UI checks with **mocked inference** covered JSON/SSE, strict
headers, HTML-as-text, export, incomplete streams, 429 reset hints, consent reset,
no replay and mobile overflow. No provider request or billing check was made.
Shared extraction was also rechecked against the existing Setup browser checks.
Axe scans in the Cloud Lab initial state and Setup selected state reported zero
violations at desktop/mobile widths after fixing selected-navigation badge
contrast. These scans do not prove full accessibility compliance.

The preview serves the real pages and Setup catalog. Cloud model API requests
return an explicit backend-unavailable response unless intercepted in a test;
other admin routes require the full OMM server. The remaining Admin/code-session
screens retain their existing themes and are not part of this visual migration.
