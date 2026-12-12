# Avid verification report

See [VERIFY_LOG.md](VERIFY_LOG.md) for Windows verification commands and results.

## Avid Windows desktop

### Browser Review and Accept all · Avid 1.4.8 and extension 0.7.3

Review sits above Avid’s underlines and tone badge. Accept all uses the first usable replacement across suggestion types, including grammar and capitalization. Review counts suggestions that need individual attention, and Avid checks the field after applying a batch. The batch retains Undo and avoids rewriting protected quote and signature content.

### Dashboard, Extensions, and document imports · Avid 1.4.7

Dashboard separates live metrics, the local service controls, and service logs. Extensions puts its local connection and browser and Word setup actions first. Pairing can start the backend before requesting a code. The browser guide includes Vivaldi, and an extension without a heartbeat appears as **Not paired**.

The editor reads TXT, Word (.docx), and PDFs with selectable text locally. Formatted paste and Word import preserve supported document structure and rich text. Plain-text drafts remain readable, and rich drafts keep both the editor document and its proofreadable text. PDF import extracts lines as editable text. Legacy .doc files need conversion to .docx, and scanned PDFs need OCR.

### Settings refresh · Avid 1.4.6

Settings uses icon-led Appearance, Resources, General, and integration cards with a responsive layout. The appearance and resource choices use keyboard-accessible segmented controls. General preferences use full-row switches with moving thumbs and a check mark for the on state. Theme selection in Settings uses the same saved theme as the title bar. Full motion adds staggered card entrances and animated selection changes. Reduced and Off suppress control movement.

### Automatic browser extension refresh · Avid 1.4.5

Avid checks the existing browser extension folder when the desktop app opens and copies in a newer bundle at the same path. First-time preparation still happens through the extension guide. Avid publishes the manifest after the other files so an interrupted update can retry on the next launch. The Extensions screen shows when the staged version is ahead of the version running in the browser.

### Browser underline alignment · Avid 1.4.4 and extension 0.7.2

Avid draws a clickable wave beneath each flagged text range. Adjacent fragments on the same line join into a continuous underline, including when part of a contraction sits in a separate inline element. The overlay follows the visible range while the field scrolls.

### Complete contraction suggestions · Avid 1.4.3 and extension 0.7.1

LanguageTool marked the auxiliary `do` inside `don't`, and Avid displayed the raw replacement. The check API now expands matching auxiliary corrections to the whole contraction and preserves the apostrophe used in the draft. The browser extension places the batch Undo notice beside the active field’s Review button, clear of the compose toolbar in the test fixture.

### Browser extension refinement · Extension 0.7.0 and Avid 1.4.2

The popup identifies the current site and connection state, walks through pairing, and offers a sample check. The field Review panel lists suggestions, batches eligible spelling and punctuation fixes, and offers an Undo action scoped to that edit. The rewrite panel streams a preview, preserves completed versions after individual failures, and supports animated version switching, Copy, and Replace. Animations follow the browser’s reduced-motion preference.

The Chromium suite covers live local proofreading and deterministic pairing and rewrite fixtures, including a partial comparison, Unicode offsets, and protected Gmail quote areas. Signed-in Gmail and Google Docs behavior remains a manual check. In Gmail, open a new draft, bold one misspelled word, italicize another, apply the batch, and undo it. Repeat in a reply and verify the quoted message and signature stay intact. In Google Docs, focus the document and confirm the popup explains inline support and offers the desktop-editor workflow.

### Setup progress and Review panel · Avid 1.4.1

Balanced setup resumed a saved CUDA PyTorch download in an isolated Windows runtime. The wheel passed SHA-256 verification and PyTorch detected the RTX 3050 Laptop GPU. A repeat run reused all seven components with package downloads disabled. In Electron, the wizard reached 100% after the local proofreading self-test. Live requests then exercised both deep grammar and tone.

Setup shows an animated overall percentage and byte-based progress for downloads with known sizes. It checks the selected model folder, installed runtime versions, and compatible libraries before downloading. Full setup reused an existing Qwen installation with downloads blocked, including from disk when setup could not reach the default Ollama port.

Playwright verified the Review tabs, readability metrics, and action buttons at 1420 px and 850 px window widths with a long text span and an unbroken diagnostic. Screenshots are in `artifacts/screenshots/desktop-setup-progress.png` and `artifacts/screenshots/desktop-long-text-review.png`. The setup run used an isolated runtime, with the installed desktop app left available for the user to upgrade.

### Motion and Extensions setup · Avid 1.4.0

[MOTION.md](MOTION.md) documents the startup sequence, settings, implementation, tests, videos and frame measurements. The browser guide now carries users from installation through pairing, and Word setup gives instructions and a readiness check at each step. The 300 ms startup first-paint target was met in one measurement and missed in another.

### Extensions · Avid 1.3.0

See [EXTENSIONS.md](EXTENSIONS.md) for browser pairing, Word setup, site controls, and the local API.

Lint, type checks, 50 backend tests, four desktop unit tests, and five Word unit tests passed. Electron verified the route, install guide, pairing, token rotation, site settings, and offline recovery. The loaded Chromium extension turned the listing to Connected and removed its underlines when the site was disabled. Microsoft’s manifest validator accepted the Word manifest. The packaged Word HTTPS smoke test verified token forwarding and rejection of missing keys and foreign origins with a temporary TLS certificate.

Native Windows checks remain manual. In a test Windows account, generate the Word certificate and approve the Windows prompt. Verify that the certificate expiry appears, share only the staged catalog folder with that account, and register its UNC path after dismissing Word. Restart Word, sideload Avid from **Shared Folder**, paste its token, and check a test document. Remove the registration from Avid and confirm the app’s catalog entry and certificate disappear. Remove any cached add-in entry in Word and undo the manually created share if it is no longer needed.

The target is the laptop used for verification. It has an RTX 3050 Laptop GPU with 4,096 MiB of VRAM, 15.3 GiB of usable system RAM, and Windows x64 build 26300. Avid starts in **Light**. **Balanced** adds lazy-loaded grammar and tone models. **Full** adds the existing quantized Qwen 7B model, which may spill into system RAM while generating on this GPU. The desktop app keeps the existing writing engines and React editor.

| Phase | Status | Evidence and remaining checks |
| --- | --- | --- |
| 1 · Supervisor | Pass | TypeScript and watchdog tests passed. Electron started the live Java and FastAPI services, checked their health and stopped its backend at quit. Native Windows logoff and shutdown remain on the manual checklist. |
| 2 · Setup | Pass for Light | Electron wizard displayed the system check and required download consent. Fresh embedded Python, FastAPI, SymSpell, spaCy and LanguageTool installed with a reused JRE. The downloader passed integrity, resume and cancellation tests. Fresh portable-JRE installation and clean multi-gigabyte Balanced and Full installs remain unverified. |
| 3 · Desktop UI | Pass | The production editor and shell built. Playwright exercised settings persistence and live spelling underlines. Wizard and Settings screenshots are under `artifacts/screenshots/`. |
| 4 · Startup and background | Pass in automated scope | Preferences and idle controls persist. Pause is authenticated and survives a backend restart. Native sign-in, tray, global hotkey and the optional publisher-hosted update feed await manual verification. |
| 5 · Browser and Word | Pass in automated scope | Backend token and pause tests, extension production build, Word manifest validation and all five Word tests passed. Native Word sideloading and installed-extension use on external sites remain manual. |
| 6 · Packaging | Pass for build | The unsigned per-user x64 NSIS installer built at `desktop/dist/WritingAssistant-Setup.exe`, approximately 123 MB, below the 300 MB target. The package includes the app, backend source and integrations. The wizard handles runtime and model downloads. Fresh installation, uninstallation and Windows security behavior remain manual. |

Ruff and mypy passed. The backend suite passed 48 tests with 91% app coverage. Desktop unit tests passed 4 of 4. The Electron smoke test verified the setup screen, settings, the token requirement, a spelling underline and backend shutdown with the freshly prepared embedded Python and LanguageTool runtime. Current Vite and Starlette warnings are recorded in the log.

Updated December 4, 2026. Avid 1.0.1 uses a shared desktop palette and a theme-matched typing caret in the draft and title. Electron passed a regression test seeded with conflicting theme settings, verified contrast and persistence in both modes, and completed the existing live-proofreading and shutdown checks. Chromium also verified the standalone editor's theme switch and caret.

Avid 1.0.2 adds **Accept all** to the Review panel. It takes the first available replacement for each applicable suggestion, and one Undo reverses the batch. The Word setup now loads its certificate helper from an ordinary Windows filesystem path. Verification exercised bulk fixes and Undo in Electron, then ran the packaged PowerShell script and loaded the packaged pane over HTTPS with a temporary certificate. Windows certificate trust and native Word sideloading still require the user session.

Avid 1.1.0 adds a navy and violet desktop palette, a compact navigation rail, separate review cards, and a dashboard that uses live system memory, GPU memory and proofreading latency. Fresh desktop profiles start in the dark theme. Existing theme preferences carry over. The Editor, Dashboard and setup screenshots are under `artifacts/screenshots/`.

Avid 1.2.0 adds the selected Nib Monogram, an indigo asset palette, themed illustrations and icons, state-specific Windows tray icons, NSIS artwork, and a hidden asset showcase. [ASSETS.md](ASSETS.md) lists the exports and their usage. Build and Electron checks passed. The native installer and live Windows tray still need a manual visual check.

Avid 1.4.0 installer SHA-256 `A6B2A385750B1E4E3DF07D0B1FF3EC6B6D2E11C89EB2BB673D4284DEC2E696CA`.

The desktop keeps proofreading on loopback and does not write document content to its logs. The consent-gated setup obtains runtime and model files, and the optional update setting requires a publisher-configured feed. Word's host integration still loads the Microsoft-hosted Office.js script. Requests containing document text go to the local Avid API. No new desktop VRAM or sustained latency benchmark was run. The earlier measurements below apply to the same laptop and the existing engines.

### Start and test the installed desktop app

1. Run `desktop/dist/WritingAssistant-Setup.exe` under a standard Windows account. Open **Avid Writing Assistant** from the Start menu. Complete **Light** setup and check `Teh dog arrived.`. Disconnect from the network and repeat the check. Reopen Avid and confirm the dictionary and settings persist.
2. In Settings, enable **Close to tray** and **Keep services running in the tray**. Close the window, then run **Test connection** from the extension. Pause checking in the tray, confirm checks are paused, resume, then quit and confirm the local API stops. Repeat with **Launch at login** and **Start minimized** after sign-in and with a Windows logoff or shutdown.
3. In Settings, select **Open extension folder**. In Edge or Chrome, visit `edge://extensions` or `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose that folder. Paste the desktop API token and port into the toolbar popup. Use the Gmail and Google Docs checks below.
4. For Word, use **Prepare Word add-in** in Settings and leave Avid open. In Word desktop's trusted add-in catalog, sideload the selected `manifest.xml`, then run the native editing checks below. Word versions that require a shared catalog can use **File → Options → Trust Center → Trust Center Settings → Trusted Add-in Catalogs**. Add the network-share URL for a folder containing the manifest, select **Show in Menu**, restart Word, and choose Avid from **Add-ins → Shared Folder**.
5. On a test Windows profile, check the unsigned installer's behavior with Windows Defender and SmartScreen. Uninstall twice with separate test installations. Select **No** once to keep `%APPDATA%\WritingAssistant`, and select **Yes** once to remove it. Models stored on a separate drive should remain.

The [desktop README section](README.md#windows-desktop-installation) gives the exact installer build commands, data location and development signing options.

## Model optimization follow-up

The web editor, extension and Word pane now request one rewrite by default, with an explicit three-version comparison. T5, DistilBERT and Ollama release their model weights after 30 idle seconds by default. The web editor skips hidden-tab health and tone work and waits for a longer pause before requesting tone. Avid-managed Ollama uses Flash Attention and an 8-bit context cache with the same Qwen 7B model weights.

| Measurement on RTX 3050 Laptop GPU | Before | After |
| --- | ---: | ---: |
| Warm rewrite request to completion, mean of two runs | 9.63 s for three versions | 3.75 s for one version |
| First completed version on the same warm requests | 3.22 s | 3.75 s |
| Fixed-prompt generation throughput | 8.22 tokens/s | 8.45 tokens/s |
| GPU memory after exercising rewrite, deep grammar and tone | 2,963 MiB | 2,921 MiB |
| GPU memory after 40 seconds idle | 2,963 MiB | 111 MiB |

The shorter warm request comes primarily from generating one version. The fixed-prompt throughput result is a single sample. On this machine, the first completed version after a cold Ollama start still took 81 seconds in the optimized run. Lower idle residency trades that reload time for idle memory. The previous full-project verification results follow below.

## Results

| Step | Status | Evidence |
| --- | --- | --- |
| 1. Environment | Pass for the available system. RTX 3060 unresolved. | Windows setup passed. Python 3.11.9, spaCy `en_core_web_sm` 3.8.0, SymSpell with 82,841 dictionary entries, T5 and DistilBERT weights, Java 17, LanguageTool on 8081, and Qwen on Ollama were verified. Port 11434 listed the model, and live integration used the configured port 11435. CUDA is available on the RTX 3050 Laptop GPU. |
| 2. Static checks and builds | Pass | Ruff and mypy passed. ESLint and TypeScript passed for the web editor, extension and Word add-in. All three production build commands completed. |
| 3. Backend unit tests | Pass | 43 pytest tests passed, with 91% line coverage of the `app` package. Added boundary, privacy and dictionary regressions. |
| 4. Backend integration | Pass | Live smoke tests checked both requested paragraphs, exactly 2,000 words, empty input and emoji offsets. Deep grammar, tone, seven rewrite modes, SSE completion and dictionary CRUD passed. With the configured Ollama listener stopped, both rewrite formats returned 503 and proofreading remained available. |
| 5. Performance | Pass on available hardware | 500-word checks met the 300 ms target. GPU use was below 11 GB. See the measurements below. |
| 6. Web editor | Pass | After moving startup to the test-owned production preview, live underlines, popup suggestions, acceptance, and Unicode offset remapping after an edit passed. Browser tracing found no external requests. [Suggestion](artifacts/screenshots/web-suggestion.png) · [Corrected draft](artifacts/screenshots/web-corrected.png) |
| 7. Browser extension | Pass | Production extension loaded in persistent Chromium. Live textarea and formatted contenteditable fixes passed with per-site disable and the master popup toggle. Gmail and Google Docs remain manual. [Screenshot](artifacts/screenshots/extension-suggestion.png) |
| 8. Word add-in | Automated checks pass. Desktop sideloading manual. | The official manifest validator passed. The local HTTPS certificate chain and hostname were verified, and the exact Office URL loaded the pane in Chromium with a stub Office host. The pane contacted the live Avid API. [Screenshot](artifacts/screenshots/word-pane.png) |
| 9. Hardening | Pass for Avid’s text-processing paths | All 20 settings were documented. Cross-site writes and external Word origins were rejected. The privacy canary was absent from service logs. Avid routes text to loopback. Word loads Microsoft’s Office.js dependency from its CDN, and setup uses package and model download sources. |
| 10. Deliverables | Pass | This report, [command log](VERIFY_LOG.md), [API smoke script](scripts/smoke_test.py), [browser tests](scripts/browser_smoke.mjs), and [screenshots](artifacts/screenshots/) are in the project. |

## Performance

| Measurement | Result | Method |
| --- | --- | --- |
| Ordinary `/check` before the hardening changes | p50 **96.19 ms**, p95 **141.29 ms** | 500 words, 3 warm-ups, 20 timed requests, deep mode off. |
| Ordinary `/check` after the hardening changes | p50 **172.49 ms**, p95 **237.84 ms**, max **280.29 ms** | Same text and sample count. Timed end to end over loopback. |
| GPU residency | **2,959 MiB peak** | 137 baseline and 142 regression `nvidia-smi` samples during deep grammar, tone and Ollama requests on the same backend. T5 used CUDA in auto mode, tone ran on CPU, and Ollama reported 2,313,546,628 bytes of its model on the GPU. |

Both performance runs met the target, so no latency or memory tuning was needed. The GPU result applies to this RTX 3050 Laptop GPU with 4,096 MiB of VRAM.

## Fixes

- Fixed lint and typing findings, including closeable async rewrite iterators, Pydantic settings, Word DOM lookups, and a per-instance SymSpell cache.
- Rejected cross-site writes even when a browser can send the request without a CORS preflight. Restricted the configurable Word origin to loopback and disabled referrer headers on the Word pane and its assets.
- Aligned the default Word origin with its HTTPS server and made the extension build honor the local `AVID_API_PORT` setting.
- Raised the Word manifest to version 1.0 and added its required local support page. The official validator accepted both changes.
- Made browser checks exercise production assets and added regression cases for code-point offsets, chunk boundaries, merge conflicts, blank text, malformed Unicode, and dictionary normalization.

## Unresolved and manual verification

- **Laptop hardware.** `nvidia-smi` reports `NVIDIA GeForce RTX 3050 Laptop GPU, 4096 MiB`. The desktop verification uses the detected hardware, as requested. Java and Ollama were available for the verified engine paths.
- **Office.js external dependency.** Word’s task pane loads `https://appsforoffice.microsoft.com/lib/1/hosted/office.js`. Microsoft requires its hosted framework for Office add-ins. The pane sends Avid check and rewrite requests to its own local origin. [Microsoft Office.js guidance](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/connect-to-javascript-framework)
- **Developer Word activation remains manual.** The headless test does not replace desktop Word sideloading or native editing verification. Build and tooling warnings are recorded in the verification log.

## Manual checklist

### Gmail

1. Keep Avid running. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode**, and load or reload the project's `extension/dist` directory.
2. Refresh Gmail and open an unsent compose draft. Type `😀 Teh memebers arrived.` Confirm that Avid underlines the intended words, accepts **The** and **members**, and leaves the emoji intact.
3. Select the sentence and choose **Rewrite → Fix writing**. Confirm that applying a version changes only the selected text. Disable Avid for Gmail in its toolbar popup and confirm the markings disappear from the draft.

### Google Docs

1. Open a test document in Google Docs and type `Teh memebers arrived.`
2. Confirm Avid leaves the canvas editor alone. Inline proofreading in that editor is a known limitation. Paste the same text into Avid Writing Desk to verify the fallback.

### Microsoft Word desktop

1. Run **Start Avid.cmd** and enter **W**. If prompted, approve the local Office development certificate. If an older **node server.mjs** window is still open, close that specific window and enter **W** again.
2. In Word, open **Home → Avid**. Type `😀 Teh memebers arrived.` and bold `memebers`. Choose **Check document**, click **Show in Word** for the spelling issue, and apply **members**. Confirm the range and formatting are preserved.
3. Highlight the sentence and select **Check selection**. Try **Rewrite selection** and apply one preview. Verify the surrounding text remains intact.
4. Close the Word test document, stop Avid with Enter in its launcher, then start Avid and open Word again. Confirm that the pane reconnects and can check the document.

## Reproduce and start everything

Run these commands in PowerShell from the Avid project directory. The first command installs the optional language models and local rewrite model when needed. For an existing `.env`, enable the installed engines in that file if they were previously disabled.

```powershell
& '.\Setup Avid.cmd' -Models
& '.\Start Avid.cmd'
```

In the launcher, enter **W** to open Word, **S** to show status, or an empty line to stop managed services. Open the browser extension from its toolbar icon. The Writing Desk is at [http://127.0.0.1:5173](http://127.0.0.1:5173).

With Avid running and the default API port of 8000, run the live checks in a separate PowerShell window.

```powershell
& '.\backend\.venv\Scripts\python.exe' '.\scripts\smoke_test.py'
& '.\backend\.venv\Scripts\python.exe' '.\scripts\smoke_test.py' --only performance
```

Install development tools once, then run the static, unit and headless checks. The browser tooling uses Node 22.13 or later. The headless Word fixture needs port 3010 free, so leave the Word launcher closed during the browser test.

```powershell
& '.\backend\.venv\Scripts\python.exe' -m pip install -r '.\backend\requirements-dev.txt'
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run lint
npm.cmd run check:word
npm.cmd run test:browser
Push-Location backend
& '.\.venv\Scripts\python.exe' -m ruff check app tests launcher.py ../scripts/smoke_test.py
& '.\.venv\Scripts\python.exe' -m mypy app launcher.py ../scripts/smoke_test.py
& '.\.venv\Scripts\python.exe' -m pytest --cov=app --cov-report=term-missing
Pop-Location
```

## Autofill release

Avid 1.5.0 includes browser extension 0.8.0. The installer is `desktop/dist/WritingAssistant-Setup.exe` (124,645,901 bytes). SHA-256 is `A3666D46796C704A019843687EFBE1535DE9F32F8C47D993755355A6D7F28491`.

Presets are managed in **Extensions → Autofill presets** and encrypted with Windows DPAPI. The popup previews standard fields on the active page and fills selected fields after confirmation. Undo clears the latest values that remain unchanged. Autofill calculates age from the date of birth and leaves form submission to the user.

Backend checks passed with 55 tests, including preset access control and encryption. Ten desktop unit tests, the Chromium extension regression, lint, type checks, and the Windows installer build also passed. The broad desktop smoke run stopped before Autofill at a LanguageTool proofreading timeout. Autofill runs on top-level standard HTML form controls. Embedded forms and site-specific mappings are outside this release.

The focused Autofill smoke test passed through Electron, the local API, a paired Chromium extension and a synthetic form. It exercised creating and switching presets, keeping already filled fields, skipping a field edited after preview, selecting a country, filling a date, and undoing only values that had stayed unchanged. Screenshots are in `artifacts/screenshots/desktop-autofill-presets.png` and `artifacts/screenshots/extension-autofill-preview.png`.

## Desktop startup fix in 1.5.1

The desktop supervisor completes the first LanguageTool proofread for each supported rule set before reporting ready. The managed backend initializes spaCy during startup, and the editor shows **Starting engines…** until the required engines are ready. The exact `dont` underline passed after readiness in five consecutive full smoke runs against the packaged Avid executable. See [VERIFY_LOG.md](VERIFY_LOG.md) for the hypothesis checks, run timings, installer checksum, and log locations.
