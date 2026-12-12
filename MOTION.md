# Avid motion and startup

**Settings → Appearance** has separate **Animations** and **Startup animation** controls. The choices persist in `settings.json`. Full allows spatial animations, Reduced uses opacity fades, and Off disables motion. The OS reduced-motion preference overrides Full. Startup can run the full sequence, a short sequence, or no sequence.

## Tokens and implementation

| Token | Value |
| --- | --- |
| Fast | 120 ms |
| Base | 200 ms |
| Slow | 320 ms |
| Page | 400 ms |
| Ease out | `cubic-bezier(.16, 1, .3, 1)` |
| Ease in/out | `cubic-bezier(.65, 0, .35, 1)` |
| Spring | 300 stiffness, 26 damping |

The reusable Framer Motion presets and accessible wrappers live in `web/src/motion/`. FormKit animates list item reflow. CSS handles single-property effects, and canvas-confetti loads only for a Full-motion setup celebration. The splash uses the Web Animations API and plain canvas to run independently of React.

## Startup timeline

| Full timeline | Effect |
| --- | --- |
| 0–350 ms | Navy backdrop and radial glow fade in. Up to 60 drifting particles begin. |
| 250–1,100 ms | The nib draws in with normalized SVG path length. Particles converge near the mark. |
| 1,000–1,500 ms | The check draws and briefly overshoots. A ripple scales and fades. |
| 1,300–2,000 ms | The Avid wordmark rises letter by letter at 40 ms intervals. The error underline draws and fades into the success color. |
| 1,800–2,500 ms | Status chips appear 120 ms apart. The supervisor reports working, ready, skipped-profile and error states. |
| 2,300–3,200 ms | The orbit holds if services are still starting. The handoff moves the nib toward the measured rail mark, scales/fades the background, and reveals the main window. |

`web/src/motion/startup.config.ts` contains the timing and palette constants. `startup.ts`, `startup.css` and `splash-entry.ts` render the standalone splash. `desktop/src/startup.ts` owns the temporary 520 × 360 transparent window and its restricted IPC. Fast boots use a shortened handoff inside the 2.4-second full-splash budget. Click, Space or Escape skip to the status view and keep waiting for readiness. A service error shows amber and leaves diagnostics in the Dashboard. A 20-second guard exits the splash even if it never receives a ready state. The Short preset compresses the sequence. Reduced mode uses a logo fade and progress line.

The browser loop caps particle draws near 60 per second and halves the particle count if one canvas batch exceeds 1.5 ms. Boot activity never waits for the renderer timeline. Local models retain their existing lazy-loading behavior and the Language models chip reports backend/configuration readiness.

## Where motion runs

| Surface | Trigger and duration | Source |
| --- | --- | --- |
| Fresh issue underline and issue-color change | A new range or type from a check draws a 200 ms accent layer. Typing and re-reporting an existing range do not add the class. | `editor.ts`, `motion.css` |
| Suggestion popup | Open with fade, 8 px rise and slight scale, 150 ms. Exit 100 ms. | `App.tsx`, `Overlays.tsx`, `variants.ts` |
| Accept and dismiss | Replaced text flashes green for 600 ms. Dismissed review rows reflow in 180 ms. | `editor.ts`, `Review.tsx`, `components.tsx` |
| Checking and review | Toolbar shimmer and pulsing checking dot, 1.5 s and 1.3 s. Counts, gauges and badge changes use 200–320 ms effects. Hover highlights both issue representations. All-clear check draws in 320 ms. | `App.tsx`, `Review.tsx`, `components.tsx`, `motion.css` |
| Rewrites | Distinct variants stagger by 60 ms. The streamed variant shows a blinking caret. Accepting a variant scales the choice and fades siblings during a 140 ms handoff. | `Overlays.tsx`, `motion.css` |
| Setup | Checklist staggers by 35 ms. Step progress and disk bars scale in 320 ms. Active download rows shimmer, counters move in 320 ms, and terminal states draw a check or shake an error glyph. Setup completion plays a roughly 1.2-second confetti burst in Full. | `Desktop.tsx`, `components.tsx`, `motion.css` |
| Navigation and rail | Pages exit in 100 ms and enter in 400 ms. The active indicator and Review tabs use a shared spring. The icon-only rail fades its labels and changes width at once to keep the editor layout stable. | `Desktop.tsx`, `Review.tsx`, `variants.ts` |
| Common UI | Skeletons shimmer. Buttons lift and press in 120 ms. Checkboxes draw in 120 ms. Toggle knobs spring over 320 ms. Tooltips wait 400 ms. Menus reveal at 20 ms intervals. Illustrations float over 3 s in Full. | `motion.css`, `components.tsx` |
| Modal and toast | Modal/backdrop entrance 200 ms. Toast entry 200 ms and exit with a time bar over 5 s. Hover/focus pause dismissal and a right swipe closes it. | `motion.css`, `components.tsx` |
| Dashboard | Resource arcs and latency samples interpolate over 320 ms. Ready and starting indicators pulse. Errors shake once. New log lines enter in 200 ms and follow the tail when scrolled to the bottom. | `Desktop.tsx`, `components.tsx`, `motion.css` |
| Extensions | Cards stagger by 80 ms. Heartbeats produce a 700 ms ring. Pairing digits flip at 32 ms intervals and the countdown arc tracks the two-minute expiry. Certificate warning shifts as expiry approaches. Site rows reflow and switches spring. Token reveal fades and token rotation flashes a separate decorative mask. | `Extensions.tsx`, `motion.css` |
| Theme, window and tray | Theme crossfades over 250 ms with a 320 ms icon rotation. Window restore uses a 180 ms fade/scale and hide uses 140 ms. Checking tray artwork alternates every 500 ms in Full. | `Desktop.tsx`, `main.ts`, `motion.css` |
| Document import | A file dragged over the editor pulses its drop outline. Dropping uses the normal draft import flow and confirms before replacing an existing draft. | `App.tsx`, `motion.css` |

The main setup remains a single screen with animated progress. Native Windows maximize/restore uses the operating system's title bar controls. Avid has no command palette or imported-file list. Modal exits outside the suggestion popover still follow the existing close behavior. The token reveal animates opacity without blurring the secret.

## Review and verification

- **`/dev/motion`** shows both themes, token values, shared motion presets, and replayable demos. **`/dev/startup`** shares the standalone splash timeline and provides Replay, 0.25× playback and a timeline scrubber. Neither is in the sidebar.
- **`artifacts/videos/avid-startup.webm`** records the packaged splash. **`artifacts/videos/avid-startup-handoff.webm`** records the separate Electron main window. **`artifacts/screenshots/startup-keyframe-1.png`** through **`startup-keyframe-8.png`** show deterministic frames from the packaged timeline inspector. The native handoff still is **`startup-handoff.png`**.
- Production build and smoke commands are `npm.cmd run dist`, `node scripts/desktop_smoke.mjs`, and `node scripts/motion_smoke.mjs`. The motion script accepts `AVID_TEST_TOOLCHAIN` for local service testing and `AVID_TEST_PACKAGED=1` to launch the unpacked release executable with an isolated Windows profile. `AVID_STARTUP_PERF_ONLY=1` skips recording during the startup measurement.
- **Extensions setup** now puts all browser instructions and pairing into one four-step guide, with separate Word steps and advanced connection controls under a disclosure. See [EXTENSIONS.md](EXTENSIONS.md).

| Measurement | Result |
| --- | --- |
| Standalone splash payload | About 12 KB uncompressed for HTML, CSS and JavaScript. No React bundle is loaded by the splash. |
| Bundled renderer impact | About 75 KB gzipped across the renderer, startup assets, developer gallery and lazy celebration compared with 1.3.0. |
| Splash first paint | 212 ms during the recorded run and 1,132 ms on the separate unrecorded run. The 300 ms target was met in one run. |
| Splash frame sampling | 7.1–7.2 ms callback p95 with a 0.2 ms particle-draw p95. Three to four callback intervals exceeded 25 ms. |
| Rapid typing | 7.1 ms frame p95 over 160 callbacks. One exceeded 25 ms. The editor reported no running CSS or Web Animations while typing. |

The timing samples are local measurements, including Electron startup and test-environment scheduling. They do not establish that every slow frame was caused by motion. Build, strict type-checks, lint, all 50 backend tests and all nine desktop/Word unit tests passed. Electron verified the splash skip and readiness gate, OS Reduced Motion, popup entry and exit, and both developer routes. The full browser smoke test verified the new guide, actual Chromium pairing, site disable, and token rotation.
