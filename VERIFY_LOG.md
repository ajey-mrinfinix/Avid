# Avid verification log

## Browser Review and Accept all · Avid 1.4.8

| Check | Result |
| --- | --- |
| Build | Extension TypeScript, ESLint, and `npm run dist` passed. Packaged desktop 1.4.8.0 and extension 0.7.3. Installer SHA-256 `3213fe224a70bd5ad7466f80f9c28d82a6b45d38a784800d2f5ab204fd2cc8b9`. |
| Chromium regression | Verified the Review panel wins hit-testing where a grammar underline and tone badge overlap it, and documented the result in `artifacts/screenshots/extension-review-layering.png`. With live LanguageTool and spaCy, Accept all corrected capitalization and past-tense suggestions in the sample narrative. The Gmail-style fixture covered grammar, capitalization, corrections split across inline nodes, Undo, and a style warning without a replacement. The first geometry check used a stale Chromium node identifier. The rerun used stable backend identifiers and passed. |

## Dashboard, Extensions, and editor imports · Avid 1.4.7

| Check | Result |
| --- | --- |
| Build and checks | Desktop and web TypeScript builds, ESLint, and ten desktop unit tests passed. |
| Editor import and paste | Electron uploaded TXT, DOCX, and PDF fixtures. It preserved Word bold, italics, and underline and pasted headings, alignment, lists, and tables. A spelling correction inside a table used the correct offsets, and rich formatting survived reload. |
| Extensions and pairing | The desktop suite checked Vivaldi’s guide URL and paired the bundled extension in Chromium. With the backend stopped, **Pair extension** started it and produced a valid code. Vivaldi desktop itself was unavailable in the test environment. |
| Desktop regression | The final suite passed Settings, Dashboard, Accept all and Undo, and wide and narrow Review layouts. The rerun restored the pre-import draft before plain-text assertions and allowed for the editor’s health poll after a service restart. Settings screenshots from the previous release were retained after fresh captures timed out. |
| Windows package | `npm run dist` built 1.4.7.0. Installer SHA-256 `48e4a4573696e48d347740a3fffabc6c605d2de2ed6790f0093cc24696cad2b4`. |

## Settings refresh · Avid 1.4.6

| Check | Result |
| --- | --- |
| Static checks and desktop tests | ESLint, desktop and web TypeScript builds, and all ten desktop unit tests passed. |
| Electron Settings and motion | Verified keyboard switches and radio controls, persisted values, light and dark themes, no horizontal overflow at 850 px, and instant switch updates in reduced motion. Reviewed both Settings screenshots. The motion regression suite passed. |
| Windows package | `npm run dist` built 1.4.6.0. Installer SHA-256 `90a1e337d7e1325b2e5f7bc66685f72fa0f38b572a853854b748480868a42e15`. |

## Automatic browser extension refresh · Avid 1.4.5

| Check | Result |
| --- | --- |
| Desktop unit tests and ESLint | Ten tests passed. Added cases for upgrade in place, an unchanged or newer local version, same-version repair, and retry after an interrupted copy. ESLint passed. |
| Electron and Chromium | Desktop smoke verified the older staged folder upgraded at launch and then paired through Chromium from the same folder. A separate packaged-app test refreshed the files while Chromium ran. Waiting for a headless service worker restart event timed out, so the rerun reopened the same browser profile and confirmed the new version reported the same extension ID and retained its stored settings. |
| Windows package | `npm run dist` built desktop version 1.4.5.0. Installer SHA-256 `3a38e9d81582fc544761811543c45a0f0aafb096ac6d8537d68713ce71e5a9ba`. |

## Browser underline alignment · Avid 1.4.4

| Check | Result |
| --- | --- |
| Chromium with live LanguageTool and FastAPI | A single wave matched the complete `don't` range across two adjacent inline elements within one CSS pixel. The wave disappeared when the text scrolled out of view, returned on scroll back, and opened the correct suggestion. The extension regression suite passed. |
| Build and lint | ESLint and `npm run dist` passed. The installer contains desktop version 1.4.4.0 and extension 0.7.2. Installer SHA-256 `45b2cce9b091f55e48aabd855320d5e1f319f523bc0fa99f19efe943ca9e6fbe`. |

## Contraction suggestions and compose feedback · Avid 1.4.3

| Check | Command or fixture | Result |
| --- | --- | --- |
| Diagnosis | LanguageTool 6.6 CLI and live local API | `HE_VERB_AGR` marked `do` with a two-character range. The adapter now sends a complete contraction when the replacements are forms of `do` and the source word ends in `n't`. |
| Regression | Four targeted pytest cases plus live LanguageTool and FastAPI | Verified straight and curly apostrophes, positive forms, and Unicode offsets with an emoji in US, UK, and Indian English. |
| Full backend suite | `python -m pytest -q` with local API fixture permissions | 54 passed. The suite emitted the existing Starlette TestClient deprecation warning. |
| Browser | `node scripts/browser_smoke.mjs extension` with live LanguageTool | Chromium showed both complete replacements, applied `doesn't` correctly, and kept Undo by Review and away from the compose toolbar. |
| Build | ESLint, Ruff, mypy, and `npm run dist` | Static checks and build passed. Installer includes extension 0.7.1 and desktop 1.4.3.0. SHA-256 `29623663008838e10d7ddd26e02866ead2645fc9cc8e7452b976301336cd6d57`. |

## Browser extension refinement · Extension 0.7.0 and Avid 1.4.2

| Check | Command or fixture | Result |
| --- | --- | --- |
| Build and static checks | `npm --prefix extension run build`, `npm run lint`, and `npm run dist` | Extension and web TypeScript, ESLint, and the desktop package passed. Eight desktop unit tests passed. |
| Field isolation test correction | Chromium regression after navigation from 127.0.0.1 to localhost | The test expected text corrected on the previous page. It now records the secondary field’s initial text after navigation and verifies that Accept all leaves that field unchanged. |
| Compose fixture encoding | Chromium Gmail-style draft with an emoji and formatted words | An assertion accidentally accepted the matching text from the earlier textarea fixture. The compose check now uses only requests recorded after Gmail navigation and the HTML fixture declares UTF-8. |
| Browser regression | `node scripts/browser_smoke.mjs extension` with an isolated live spelling backend and a loopback fixture for pairing and streaming | Passed localized corrections, site and master switches, sample onboarding, a field batch with spelling and punctuation, single-click Undo, rewrite preview and version switching, Copy and Replace, a failed comparison variant, Gmail-style formatting and quote exclusion, reduced motion, and no inline injection in the Google Docs fixture. Saved light and dark popup screenshots and Review and rewrite screenshots. |
| Desktop integration | `node scripts/desktop_smoke.mjs` with the isolated local toolchain and loaded Chromium extension | Passed the desktop guide, real pairing from the redesigned popup, site controls, token rotation, editor operations, and managed shutdown. |
| Windows installer | `npm run dist`, packaged manifest, icon hashes, and `Get-FileHash` | Built the unsigned per-user installer with packaged desktop version 1.4.2.0 and extension 0.7.0. The installed bundle uses the same Avid icon as the extension source. Installer size is 124,188,724 bytes. SHA-256 is `b2832e8fcf9740043df1ea2f33dfaafc47b4b77bf3b283bfca4327bda168b46c`. |

## Setup and editor layout · Avid 1.4.1

| Check | Command or fixture | Result |
| --- | --- | --- |
| Installer diagnosis | Inspected the previous pip temporary directory and queried the official PyTorch CDN with a one-byte Range request | The hidden CUDA download had stopped at 2,425,618,432 of 2,867,372,330 bytes. The CDN returned HTTP 206 at that offset. |
| Real setup and reuse | Ran the compiled Balanced setup routine with a copy of the partial wheel in an isolated runtime, followed by the same routine with package fetches disabled | The remaining CUDA bytes downloaded and passed SHA-256. PyTorch detected CUDA, both saved models matched their bundled hashes, and all seven component rows reported reuse on the repeat run. |
| Desktop static checks and unit tests | `npm run lint`, desktop and web TypeScript build, and `node --test desktop/compiled/test/*.test.js` | Eight tests passed, including retry, existing package reuse, old partial-wheel migration, and detection of a complete external Qwen model. |
| Existing Ollama model | Ran compiled Full setup with package downloads blocked, first against the running server, then with its port hidden from setup | Full setup reused all eight components. On-disk discovery launched a temporary loopback Ollama instance and verified Qwen without requesting a pull. |
| Desktop wizard and editor | `node scripts/desktop_smoke.mjs` with the isolated Balanced setup and Chromium fixture | Balanced setup showed 100% after the live offline-capable self-test and ran both models. The first Review width test timed out because the injected fixture let the app report the rotated backend as offline. The fixture now provides its own matching health response. The rerun passed at 1420 px and 850 px window widths with a 1,895-character text span and a 500-character unbroken diagnostic. |
| Windows package | `npm run dist`, executable metadata, and `Get-FileHash` | Built the unsigned per-user NSIS installer. The packaged app reports version 1.4.1.0. The installer is 124,182,184 bytes with SHA-256 `45df05cebf473d51e520871cf7ec5ced50eed9c1fbf99c4b2d7bdcc4a7a2e2d7`. |

## Windows desktop implementation

### Motion and guided integration setup

| Check | Result |
| --- | --- |
| Build, type-check and lint | Final checks passed. Addressed the optional FormKit disposal type and kept transient hover styling out of ProseMirror-managed markup after Electron exposed a click regression. |
| Packaged startup | Captured native Electron videos and traces, a handoff still, and eight deterministic screenshots from the packaged timeline inspector. First paint was 212 ms with capture and 1,132 ms in the separate measurement run. Particle draws reached a 0.2 ms p95. |
| Electron motion smoke | Passed live startup skip and readiness, OS Reduced Motion without navigation transforms, suggestion popup open/close, both motion routes, and fast typing at a 7.1 ms frame p95. |
| Existing desktop and browser checks with motion Off | Passed the revised Extensions guide, live Chromium pairing, site disable, token rotation, proofreading, Undo and shutdown. All 50 backend tests and nine desktop and Word unit tests passed. |

### Extensions and pairing

| Check | Result |
| --- | --- |
| Ruff, mypy, desktop and extension builds, Word type-check, ESLint | Passed after tightening the stored policy type and removing an unused desktop import. |
| Backend pytest | Sandboxed TestClient runs stalled. The local rerun outside the sandbox passed all 50 tests, including pairing expiry, one-time use, origin revocation, key authentication, and SQLite site persistence. |
| `node scripts/desktop_smoke.mjs` with loaded Chromium extension | Passed install guide, live pairing and heartbeat, desktop site toggle and removal of browser underlines, token rotation, backend offline recovery, and shutdown. Playwright answered the rotation dialog inside the test profile only. |
| Word manifest and packaged HTTPS smoke | The first manifest check could not reach Microsoft from inside the sandbox. The allowed rerun passed. The packaged pane used a temporary certificate and validated forwarding, missing-key rejection, and origin checks. |
| `npm run dist` | Passed. The Avid 1.3.0 NSIS installer is unsigned and 124,101,245 bytes. Windows trust, catalog changes, and Word sideloading remain manual. |

### Nib Monogram and themed assets

| Check | Result |
| --- | --- |
| `npm --prefix desktop run assets` and native resource inspection | Generated and inventoried 40 files. Confirmed the seven ICO sizes, the two 24-bit BMP dimensions, and the 16 transparent tray variants. Windows extracted the nib icon from the packaged executable. |
| `npm run lint`, strict TypeScript and `npm run dist` | Passed. NSIS packaged Avid 1.2.0 under the existing unsigned installer configuration. Vite still reports the existing editor chunk-size warning. |
| `node scripts/desktop_smoke.mjs` | Verified both themes, loaded previews, showcase card bounds, typing and primary-button contrast, and captured the showcase, wizard, editor and dashboard. Live proofreading, bulk accept, Undo and shutdown passed. |
| Visual review | Reviewed the light and dark screens. Increased dark illustration stroke contrast and used full-page wizard captures so the setup controls are included. |

### Desktop visual refresh

| Check | Result |
| --- | --- |
| Lint, desktop unit tests and production installer build | Passed. Avid 1.1.0 installer built at 123,574,265 bytes. |
| Electron smoke test and screenshot review | The first run saw a theme mismatch after reload. The rerun added assertions before capture and passed dark and light palette, contrast and caret checks, theme persistence, minimum-width layout, dashboard metrics, Settings, live proofreading, Accept all, Undo and shutdown. Reviewed the redesigned Editor and Dashboard screenshots. |
| Packaged Word smoke test | The Windows certificate script opened, and the localhost HTTPS pane forwarded its API token successfully. |

### Accept all and packaged Word setup

| Check | Result |
| --- | --- |
| `npm run lint`, `npm run check:word`, Word and desktop unit tests | Passed all nine tests. |
| `node scripts/desktop_smoke.mjs` | Passed with embedded Python. Accept all fixed two words in separate paragraphs after an emoji, and a single Undo restored both. Theme, settings, authentication and shutdown checks passed. |
| `npm run dist` and `node scripts/packaged_word_smoke.mjs` | Avid 1.0.2 built successfully. PowerShell reached the packaged certificate script's argument validation. The packaged HTTPS pane loaded and forwarded the token to a local test backend. The test did not modify Windows certificate trust. |

### Theme fix · December 4, 2026

| Check | Result |
| --- | --- |
| `npm run lint`, desktop unit tests and `npm run dist` | Lint, all four tests and the production build passed. The unsigned Avid 1.0.1 NSIS installer built at 123,118,867 bytes. |
| `node scripts/desktop_smoke.mjs` | Passed with the embedded runtime. Covered conflicting saved desktop and editor themes, a shared palette, 4.5:1 minimum contrast, themed carets and persistence. Captured light and dark editor screenshots. Live proofreading and shutdown passed again. |
| Chromium with Vite production preview | The sandbox initially blocked loopback access. The rerun outside the sandbox passed the standalone web editor's light and dark toggles, caret colors and persistence. |

| Phase | Check | Result |
| --- | --- | --- |
| 1 | `npm run test` in `desktop` | Strict TypeScript compiled. Managed-service test reached the 3-retry limit and stopped cleanly. |
| 2 | Desktop downloader and settings tests | Verified a resumed byte range and SHA-256, rejected insecure sources, covered cancellation and atomic settings persistence. Pinned Python, Java, LanguageTool, spaCy, and model assets. |
| 2 | Embedded-runtime setup and import check | Installed the Light stack in a clean workspace directory. Used verified Python, LanguageTool and spaCy archives, installed dependencies via pip and reused a local Java 17. Imported FastAPI, spaCy and SymSpell and loaded the English model. |
| 3–4 | `npm --prefix desktop test` | Strict TypeScript and React production build completed. All four desktop tests passed. Vite reported its dependency directive warning and a chunk above 500 kB. |
| 3–4 | `node scripts/desktop_smoke.mjs` | Sandboxed Electron failed with `install_dir_access.cc:52` for the vendor binary directory. The allowed run outside the sandbox reached the wizard. Scoped the ambiguous Balanced-profile test selector and made changes to controlled settings visible while the atomic save completes. The rerun passed consent, settings persistence, live underlines, authentication and shutdown. |
| 3–4 | `node scripts/desktop_smoke.mjs` with freshly installed embedded Python | Passed again with the embedded Python and freshly extracted LanguageTool runtime. Java 17 was reused. |
| 5 | `ruff check app tests`, `mypy app launcher.py`, `pytest -q --cov=app` | Ruff and mypy passed. All 48 backend tests passed with 91% coverage, including token enforcement, restored pause and resume. Starlette reported its TestClient dependency deprecation warning. |
| 5 | `npm run lint`, `npm run check:word`, extension build, Word tests and `office-addin-manifest validate manifest.xml` | Passed. The extension production bundle rebuilt. All five Word tests passed and the official manifest validator accepted the manifest. |
| 6 | `npm run dist` | The initial sandboxed download failed to rename the Electron archive. The rebuild used the verified local Electron distribution and a workspace cache. Sandbox execution of `makensis.exe` still failed with `spawn UNKNOWN` and `Illegal System DLL Relocation`. Running the same build outside that sandbox passed. The final per-user unsigned installer is 123,118,912 bytes. |
| Laptop | `nvidia-smi` and OS memory probe | Detected an RTX 3050 Laptop GPU with 4,096 MiB and about 15.3 GiB visible RAM. The wizard uses detected hardware to select a CUDA or CPU build. |

This log records the commands used, their results, and any fixes or verification limits. Tests that require a live Avid server use synthetic text.

| Check | Command | Result or fix |
| --- | --- | --- |
| 1 | `scripts/setup_windows.ps1` | Passed on the existing Windows workspace. It reused LanguageTool 6.6 and prepared Python, web, extension, and Word dependencies. |
| 1 | Python model probe and `nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv` | Python 3.11.9, spaCy English model 3.8.0, SymSpell 82,841 entries, T5 and DistilBERT weights present. Torch 2.10.0+cu128 reports CUDA true. The available hardware is an **RTX 3050 Laptop GPU with 4,096 MiB**, so an RTX 3060 result cannot be verified on this machine. |
| 1 | `GET http://127.0.0.1:11434/api/tags` | Passed. The default Ollama listener lists `qwen2.5:7b-instruct-q4_K_M`. The project configuration uses a separate listener on port 11435. |
| 2 | `npm install` in `web` and `extension` | Passed using the workspace npm CLI. |
| 2 | `npm install` in `word-addin` | First attempt failed in the agent shell because an Office tooling lifecycle script invokes `npm` by name. Exposed the existing npm CLI through a workspace-local `npm.cmd` shim and reran successfully. No global npm prefix was changed. |
| 2 | `ruff check app tests launcher.py ../scripts/smoke_test.py` | First run reported 30 findings. Applied the safe import and annotation fixes, replaced the instance-retaining SymSpell method cache, clarified string concatenation, used `pairwise`, and fixed smoke-test closure scope. The rerun passed. |
| 2 | `mypy app launcher.py` | First run reported 15 findings. Enabled Pydantic settings typing, scoped the missing stub exemption to SymSpell, and typed closeable rewrite streams as async generators. The rerun passed. |
| 2 | `npm run lint` and `npm run check:word` | First run found a Word cell-marker regex lint error and five JavaScript type errors. Made the cell marker explicit, typed DOM lookups and asset entries, and checked socket error shape. Both reruns passed. |
| 2 | `npm run build` in web and extension | Production builds and their `tsc --noEmit` checks passed. Vite emitted a dependency directive warning and a bundle size warning. Neither prevented production output. |
| 3 | `pytest --cov=app --cov=launcher --cov-report=term-missing -q` | 43 passed, 91% app line coverage. Added regressions for UTF-16 surrogate boundaries, skipped blank chunks, overlap resolution, persistent dictionary normalization, whitespace-only deep checks, malformed Unicode and cross-site writes. The launcher is exercised by live integration instead of this unit-test coverage command. |
| 4 | `scripts/smoke_test.py --only checks` | A separate process initially timed out connecting to the test-owned service. Reran under a single parent that started and waited for the live launcher and used a scratch SQLite database. Both supplied paragraphs, Unicode, empty text, dictionary routes and CORS passed. Corrected the long fixture to exactly 2,000 counted words after the first run reported 1,999. |
| 4 | `scripts/smoke_test.py --only models`, `--only rewrites`, and `--only offline` | Deep grammar and tone passed. All seven modes returned three complete variants and streaming sent a terminal event. A separate backend pointed to a stopped loopback listener returned 503 for both rewrite formats while proofreading remained available. |
| 5 | `scripts/smoke_test.py --only performance` | 20 warm checks, 500 words each, no deep mode. Initial p50 **96.19 ms**, p95 **141.29 ms**. No latency optimization was required. |
| 5 | `nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits`, sampled during live model runs | Initial peak **2,959 MiB** over 137 samples. T5, CPU tone model and Ollama were exercised in the same backend session. Ollama reported 2,313,546,628 bytes resident on GPU. |
| 8 | `office-addin-manifest validate manifest.xml` | Initial failure required a manifest version of at least 1.0 and a support URL. Updated the manifest to 1.0.0.0 and supplied a served local support page. The Microsoft validator passed on rerun. |
| 9 | Source audit of URL literals, process paths, environment keys and logging | Found an external Word origin could previously be configured and CORS alone did not prevent cross-site simple writes. Restricted Word origin to loopback and added request-side origin validation. Aligned the Word default port, made the extension API port build-configurable, and set no-referrer on Word assets. Office.js CDN remains the documented Word runtime dependency. |
| 2 | ESLint 10, Word `tsc --noEmit`, Ruff and `mypy app launcher.py ../scripts/smoke_test.py` | Upgrading the lint tool exposed one discarded fetch error cause. Preserved the cause without changing the friendly message. All four checks passed on rerun. |
| 4 | Live backend regression after CORS hardening | Corrected fixture reports exactly 2,000 words. Checks, dictionary CRUD, empty and Unicode input, CORS preflight and a blocked cross-site simple request passed. |
| 5 | 20-run performance regression after CORS hardening | p50 **172.49 ms**, p95 **237.84 ms**, maximum **280.29 ms** in the recorded run. The 300 ms target passed. |
| 6 | `node scripts/browser_smoke.mjs web` via the live harness | First browser navigation timed out at the launcher-owned port while it was starting. Changed the web test to start and use its own production Vite preview. |
| 7 | `node scripts/browser_smoke.mjs extension` via the live harness | Passed in persistent Chromium with the production unpacked extension and the live API. Tested textarea, Unicode offsets, suggestion acceptance, formatted contenteditable, per-site disable and global popup toggle. Screenshot saved. |
| 8 | `node scripts/browser_smoke.mjs word` via the live harness | Passed. Independently verified the local CA chain and localhost hostname, opened the exact Office URL, and checked live API health with a stub Office host in headless Chromium. Screenshot saved. |
| 9 | `.env.example` parity check and `rg --fixed-strings AvidVerificationPrivateCanary backend/data/logs` | All 20 settings documented. No synthetic canary marker found in the backend or managed service logs. |
| 4–5 | Live model regression after adding the cross-site guard | All seven rewrite modes, streaming completion, deep grammar, tone and stopped-Ollama recovery passed again. GPU peak remained **2,959 MiB** across 142 samples during the rerun. |
| 3 | Final `pytest --cov=app --cov-report=term-missing -q` | 43 passed, 91% application line coverage. Existing Starlette `TestClient` dependency warning remained. |
| 6–8 | Rebuilt web and reran `node scripts/browser_smoke.mjs` under the live Avid launcher | All three clients passed. Vite preview removed the navigation race. Verified accepted fixes before and after a Unicode offset change, per-site and master extension switches, the exact Office startup URL and local Word proxy. Saved four screenshots. The test-owned Avid services stopped on exit. |

## Model optimization follow-up

| Check | Command | Result |
| --- | --- | --- |
| Baseline and optimized model latency | Live scratch benchmark using `/rewrite` streaming and a fixed `/api/generate` prompt | Two warm requests averaged 9.63 s for three versions before and 3.75 s for one after. First completed version averaged 3.22 s before and 3.75 s after. Raw throughput on one fixed prompt was 8.22 and 8.45 tokens/s. Cold first version took 81 s in the optimized run. |
| Idle GPU residency | `nvidia-smi` and Ollama `/api/ps` before and 40 seconds after live rewrite, deep grammar and tone | Before, GPU memory stayed at 2,963 MiB and Qwen remained loaded. After, memory fell from 2,921 MiB to 111 MiB and Ollama listed no loaded model. |
| Static checks and backend tests | Ruff, mypy, ESLint, Word TypeScript and pytest | Passed. 47 backend tests, including new single-generation and timed model eviction cases. |
| Browser and API regression | Production builds, live smoke checks and `scripts/browser_smoke.mjs` | Live proofreading, dictionary behavior, CORS and the stopped-Ollama path passed. The first web run reached the 5-second assertion limit while the cold check was still running. The test now waits for the matching live check response, then verifies the same underline. Web, extension and headless Word passed on rerun, including one-version requests and optional comparison on the web. |

## Avid Autofill (1.5.0)

| Check | Command | Result |
| --- | --- | --- |
| Backend | Ruff, mypy, and `pytest -q` | Passed. 55 tests, including Windows DPAPI storage, read access after pairing, desktop-only writes, persistence, update, and deletion. Windows asynchronous tests needed loopback access in the verification environment. |
| Extension regression | `npm.cmd --prefix extension run build` and `node scripts/browser_smoke.mjs extension` | Passed in headless Chromium. Covered corrections, Accept all and Undo, rewrite streaming, and dragging the three extension panels with click-away persistence. Corrected the smoke fixture to distinguish standalone and paired connections. |
| Desktop compilation and installer | `npm.cmd --prefix desktop test` and `npm.cmd --prefix desktop run dist` | Ten desktop unit tests passed. Built the unsigned Windows x64 installer. Confirmed product version 1.5.0 and matching packaged extension assets at 0.8.0. |
| Lint | `npm.cmd run lint` and ESLint for `scripts/desktop_smoke.mjs` | Passed. |
| Paired Autofill | `node scripts/desktop_smoke.mjs --autofill` with `AVID_TEST_TOOLCHAIN` and `AVID_TEST_CHROMIUM=1` | Passed through the real desktop UI, backend, paired extension and Chromium form. Corrected automated tab selection, waited for the completed preview, and selected dropdowns by accessibility role. Verified switching presets, protecting existing and newly edited values, country and date, excluding PIN and hidden inputs, and Undo. |

## Desktop startup readiness · Avid 1.5.1

| Hypothesis | Evidence |
| --- | --- |
| JVM and rule initialization | A clean LanguageTool JVM returned HTTP 200 from `/v2/languages` after 5.985 s. The first US proofread took 14.185 s, exceeding the application’s 10 s per-request deadline. The next US check took 0.183 s. The first UK check took 5.117 s and the second took 0.117 s. |
| Port or health-check race | Both managed processes reported ready on the original packaged app. Desktop `/api/health` reported `ok` before the first proofread returned HTTP 503 after 10.095 s, explicitly identifying LanguageTool. The supervisor formerly used the language list as readiness. A later submission worked through the same loopback ports. |
| Lazy loading or idle unload | The fresh JVM reproduced the delay directly, without Python or model eviction. The packaged test used Light, so T5, the tone model, and Ollama were disabled. spaCy also had a separate lazy initialization cost, so the managed backend now initializes that required engine before it serves health. |
| CORS or token | The original packaged app returned 401 without a token and 200 with its token on the protected dictionary route. The same Electron proxy and credentials returned 503 for the cold proofread and 200 for the subsequent request. |
| Offsets or rendering | The successful identical request returned LanguageTool rule `EN_CONTRACTION_SPELLING` at offsets [4, 8), and the renderer underlined `dont`. The failed response supplied no issues to render. |

Baseline logs are under `artifacts/`: `desktop-smoke-baseline.log`, `desktop-packaged-cold-probe.log`, `packaged-baseline-zXLWHM/logs/`, `languagetool-cold-java.log`, and `languagetool-cold-probe.log`. A full packaged baseline also exposed a separate automation detour into the Dashboard while the smoke was waiting for the editor. The isolated packaged reproduction confirmed the cold-proofread failure from the Writing Desk itself.

The desktop supervisor warms US and UK rules with a fixed sample before advertising LanguageTool ready. The managed FastAPI process warms spaCy before its health endpoint becomes available. The desktop editor shows **Starting engines…** while required services start, polls for readiness at 750 ms during that state, and waits for health to confirm LanguageTool, SymSpell, and the dictionary. The watchdog keeps lightweight health probes after initialization. The underline and proofreading timeouts were retained.

### Packaged smoke runs

Ran `node scripts/desktop_smoke.mjs` repeatedly with `AVID_TEST_PACKAGED` pointing to the 1.5.1 packaged executable, `AVID_TEST_RUNTIME` pointing to the existing local runtime, and `AVID_TEST_CHROMIUM=1`. Each run creates a fresh desktop test profile. It exercises setup screens, themes, imports, settings, proofreading, browser pairing and Autofill, token rotation, service recovery, and process shutdown. The first timing starts at launch of the installed-profile app and includes readiness and the first rendered underline in the default draft. The second starts when the regression sentence is entered after health confirms readiness.

The source trial found that changing the idle timeout in Light queued two unnecessary full restarts. Light now saves that setting without restarting engines, and Balanced and Full apply it when selected. The pairing recovery test waits for engine readiness before checking the recovered code. The packaged harness allows up to 60 seconds for Playwright’s separate Electron debugger attachment. The proofreading regression uses a 30-second underline assertion.

| Run | Result | Launch to first underline | Ready to regression underline |
| --- | --- | ---: | ---: |
| 1 | Pass | 66.859 s | 0.777 s |
| 2 | Pass | 51.183 s | 0.807 s |
| 3 | Pass | 50.303 s | 0.775 s |
| 4 | Pass | 49.507 s | 0.788 s |
| 5 | Pass | 48.549 s | 0.804 s |

The five-run command exited with code 0. Complete Electron and request traces are in `artifacts/desktop-readiness-five/run-1.log` through `run-5.log`. Each trace names the test profile that contains the individual LanguageTool and backend logs. Backend validation passed 56 tests, the supervisor suite passed 11 tests, and lint and type checks passed.

Verified `desktop/dist/WritingAssistant-Setup.exe` as 1.5.1 (124,646,901 bytes, SHA-256 `69A05B7DBE734EFD7DBC5053AA49A3FABD3A841EB5C4E3DA6DBECC93BEE566C7`).

## First-run intro and narration · Avid 1.5.2

The skippable 30-second animated proofreading demo opens after a new user completes setup. Existing installations can replay it from About. Narration is opt-in and selects only a local English Windows voice. Skip stops any active narration, and reduced-motion mode shows the example without the typing animation.

Twelve desktop unit tests, lint, type checks, and `node scripts/desktop_smoke.mjs --intro` passed. The intro smoke covered the 30-second exit, persistence, replay, navigation, and local voice selection and cancellation through a speech API test double. A packaged smoke found three actual local English voices and confirmed the intro layout, enabled narration control, and Skip without playing audio.

## Cinematic intro and local sound effects · Avid 1.6.0

Build, TypeScript, lint, 12 desktop unit tests, final Playwright keyframes and audio checks, packaged intro checks, and the packaged later-launch splash passed. The finished intro uses the original logo SVG asset byte for byte. See [INTRO.md](INTRO.md) for the timeline, controls, all seven screenshots, and measured frame times.

## Default intro audio and soundtrack · Avid 1.6.1

`npm --prefix desktop run intro:score` regenerated the same 18-second stereo WAV byte for byte. Lint, the production build, TypeScript, and all 12 desktop unit tests passed.

`node scripts/intro_smoke.mjs` captured all seven keyframes, matched the final logo to the original bytes, and verified the lab controls and five cue events. Its desktop test initially reported `MEDIA_ELEMENT_ERROR: Format error` until the Electron protocol enabled media streaming. Playback then started but could not seek to the logo reveal until the local audio route returned byte ranges. The Playwright retry with `--desktop-only` verified soundtrack and cue playback before interaction, mute, resume, the jump to the logo reveal, and playback stopping on exit.

Packaged `--desktop-only` passed the same audio checks, first-run persistence, skips in all five acts, and replay from About, Help, and Settings. The packaged soundtrack matches the source WAV. Verified `desktop/dist/WritingAssistant-Setup.exe` as version 1.6.1 (126,698,563 bytes, SHA-256 `C12DC355AEA240FEEFBC05CF2DF1994B9B8B64CFAA2CEFF90A3C482C8C19846E`).

## Cinematic intro, interactive guidance, and release stream · Avid 1.7.0

Lint, types, the extension build, and 12 desktop unit tests passed. The public and custom soundtrack variants passed packaged tests for exact 30-second duration, default playback and effects, mute, seek to 17 seconds, exit, first-run persistence, and replay. The custom soundtrack variant is built separately for local use. The public intro retained the exact logo SVG and delivered 59.8 fps in the measured lab run.

`node scripts/guide_smoke.mjs` passed on Setup, Editor, Dashboard, Dictionary, Extensions, Settings, and About. It confirmed step navigation, target highlighting, persistence after a reload, Help replay, and the version and release links in About. The GitHub Pages gallery uses screenshots from the test profile, with local paths and logs masked.

Verified the live GitHub Pages site at desktop and mobile widths, including the screenshot gallery and download link. GitHub’s installer, blockmap, and `latest.yml` match the local SHA-256 digests. The Atom feed lists 1.7.0. The packaged Settings button starts disabled, and after opting in it checked GitHub and reported that Avid was up to date. The local installer replayed the supplied song and displayed its Suno credit in About.
