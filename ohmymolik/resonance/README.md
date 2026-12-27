# OMM / Resonance

A standalone **physics-inspired identity study**, not a replacement for the
production OMM branding or coding interface. Original wave/orbit geometry takes
inspiration from physics; the reference OMP π graphic is not reproduced. The
separate scalable mark is `../brand/resonance-mark.svg`; `mark.svg` is its local
preview copy. Existing icons/wordmarks are untouched.

## Run

Requires Node.js 22 or newer and npm. From this directory:

```sh
npm ci --ignore-scripts
npm test
# Serve this directory with any static HTTP server after compiling.
# For example, if Python is already installed (no package installation):
python3 -m http.server 8092 --bind 0.0.0.0
```

Open port 8092. `npm run build` compiles strict TypeScript to ignored `dist/`
modules. Do not open the HTML directly with `file://` because browsers restrict
module imports. No runtime dependencies, external fonts, provider calls,
credentials, analytics, package downloads or application installs occur in the
page. Dependency installation above is an explicit developer step only.

## Physics

Two coherent, equal-amplitude traveling waves in an ideal linear medium:

```
a = 0.5 sin(kx − ωt)
b = 0.5 sin(kx − ωt + φ)
u = a + b
maximum resultant displacement amplitude = |cos(φ / 2)|
k = 2π × spatial cycles, ω = 2π × 0.22 per simulated second
```

The graph uses dimensionless position and normalized displacement, not laboratory
units. Sources have equal frequency and fixed individual amplitude. Readouts show
**amplitude, not intensity or energy**. The signed cosine identity is retained in
the waveform; the amplitude readout uses its absolute value. It reaches 100% at
0°/360°, 0% at 180°, and approximately 71% at 90°. “Resonance” is a brand metaphor;
this experiment demonstrates **interference**, not driven-system resonance,
quantum mechanics, or faster AI inference. The orbital dot is a graphic device,
not a simulated electron trajectory.

## Language choice and cost

- **TypeScript**: typed state, testable math and small browser modules. Strict
  compilation catches type mistakes, not all runtime/scientific errors.
- **SVG**: three bounded 193-point paths, not a full-screen particle engine. Works
  without WebGPU or Canvas2D. A GPU implementation is unnecessary for this tiny
  diagram and no WebGPU performance claim is made.
- **Python backend remains unchanged**. TypeScript is suitable for this browser
  interaction; it is not universally faster or better than Python. Existing Rust
  work remains the candidate for measured native performance needs.

Animation is off by default. Play is explicit, rendering is capped at roughly
30 fps, and frame work is cancelled while hidden, paused or on pagehide. Return
from a background tab does not advance by the entire hidden duration. A new
reduced-motion preference pauses playback; a person may explicitly play again.
Space controls use native keyboard-accessible sliders, labeled outputs and plain
text interference states; the graph does not rely on color alone.

## Verification

`npm test` compiles the TypeScript and runs seven dependency-free Node tests:
superposition identity, cancellation/reinforcement, amplitude, bounded parameters,
fixed-size finite SVG paths, interference labels, and controller lifecycle
(including hidden-page cancellation, reduced motion and duplicate-loop prevention),
and synchronization of the preview/canonical vector marks. The isolated
`OMM Resonance study` workflow runs this command for relevant pull requests and
main-branch changes.

A separate local Chromium review checked phase presets, keyboard range changes,
play/pause/reset, reduced-motion changes, no horizontal overflow at 320/390/768/
1440px, and WCAG A/AA axe checks with zero violations. This is not a full
accessibility certification or a Safari/Firefox test. Desktop/mobile screenshots
are kept in the ignored design-review workspace, not shipped as app assets.

This study is not linked into the authenticated Admin or Render deployment yet.
It does not change coding-session behavior, install a toolchain, or execute a
model. The runtime module must be built before serving; the HTML supplies a
no-JavaScript explanation, not a server-rendered simulation.
