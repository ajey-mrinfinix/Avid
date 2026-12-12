# Avid cinematic intro

The full welcome intro runs for 30 seconds on a new desktop profile and fades into setup or the Writing Desk. It saves the first-run state once. Replay is available from About, Settings → About, Help, and the tray.

Press Space or click during the first three acts to jump to the logo at 17 seconds. From there, Space or click finishes the intro. Escape exits from any act. Reduced motion shows a silent four-second version. Off skips the intro.

## Timeline

The shared playhead and audio settings live in [introConfig.ts](web/src/intro/introConfig.ts).

| Act | Time | Sequence |
| --- | ---: | --- |
| Darkness and ink | 0–5 s | Indigo glow, falling ink, impact ring |
| The problem | 5–11 s | Drifting misspellings and typed examples |
| Order from chaos | 11–17 s | Light sweep, spelling corrections, and shockwave |
| The logo forms | 17–23 s | Traced mark, pen nib, and check resolve to the original logo |
| The promise | 23–30 s | Wordmark, feature text, and final fade |

## Sound

The Windows release bundles an original 30-second instrumental score and five synchronized effects. The full intro starts with sound enabled. Mute silences both. Chapter skips seek the music to the logo and skip intervening cues. Exiting stops playback. All audio plays locally.

Regenerate the bundled score with `npm --prefix desktop run intro:score` using Node.js 22 or newer. A local-only build can include a 30-second WAV at `web/intro-local/three-note-bloom.wav` by setting `VITE_AVID_INTRO_SOUNDTRACK=/audio/three-note-bloom.wav` when running `npm --prefix desktop run dist`. This writes the Windows installer to `desktop/dist-local`. The public workflow uses the original Avid WAV.

## Verification

`node scripts/intro_smoke.mjs` records frames at 1, 7, 13, 18, 22, 27, and 30 seconds. The test checks that the revealed logo matches the original SVG byte for byte, all five effects fire, and the 30-second track starts automatically and follows skip, mute, and replay. Set `AVID_INTRO_PACKAGED` to test a packaged executable and `AVID_TEST_SOUNDTRACK` to its custom audio path when applicable.

The measured 30-second lab run delivered 1,794 frames at **59.8 fps**, with **20.9 ms p95 frame interval** and **4.8 ms p95 render work**. The smoke test writes the title-card capture to `artifacts/screenshots/intro-27s.png`.
