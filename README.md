# Avid

Avid is a local writing assistant for Windows. Its web editor shows suggestions, readability, and tone as you type. The API combines LanguageTool, SymSpell, optional spaCy style checks, T5 grammar correction, DistilBERT tone classification, and Ollama rewrites. The custom dictionary is stored in SQLite.

[Download for Windows](https://github.com/ajey-mrinfinix/Avid/releases/latest/download/WritingAssistant-Setup.exe) · [Project website and screenshots](https://ajey-mrinfinix.github.io/Avid/) · [Release notes](https://github.com/ajey-mrinfinix/Avid/releases) · [Release feed](https://github.com/ajey-mrinfinix/Avid/releases.atom)

![Avid Writing Desk with a sample document and review sidebar](docs/images/editor.png)

## Windows desktop installation

Run **WritingAssistant-Setup.exe** from `desktop/dist` and open **Avid Writing Assistant** from the Start menu. Setup starts with **Light**, which includes proofreading and style checks. On the RTX 3050 Laptop GPU with 4 GB of VRAM, use **Balanced** when you need deep grammar and tone. **Full** adds Qwen 7B rewrites and may offload to RAM on this GPU during generation. You can change profiles and the idle timeout in **Settings**.

The wizard asks before downloading runtime components and lets you place model files on another drive. If you already have Avid’s grammar or tone files, select **Choose model location** and pick the folder containing their model subfolders. Setup verifies compatible runtimes and model files before reusing them. The progress ring tracks setup through the local proofreading check, and each download with a known size shows its own percentage. Select **Pause setup** and return to the wizard to resume.

Settings, the dictionary and service logs live in `%APPDATA%\WritingAssistant`. The desktop app can keep proofreading available to its other clients when the editor window closes. **Quit** from the tray stops the services Avid owns.

Open **Extensions** in the sidebar to test the backend, install and pair the Chromium extension, or set up the Word add-in. The tab also manages the API token, registered origins, and site rules. Word loads Microsoft’s Office.js integration from its CDN. Follow the [Extensions guide](EXTENSIONS.md) for the first-time Windows certificate and Word catalog steps.

Use **Upload file** in the editor to open TXT, Word (.docx), or a PDF with selectable text. Word imports and formatted clipboard text keep supported structure and styles, including headings, lists, tables, links, and inline formatting. PDF import extracts editable text and line breaks. Scan-only PDFs need OCR first. All three file types are read on your device.

To build the per-user x64 installer from the project root with Node.js and npm:

```powershell
npm.cmd --prefix web ci
npm.cmd --prefix extension ci
npm.cmd --prefix desktop ci
npm.cmd run dist
```

Code signing is optional via `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`. Update checks are off by default. Enable **Allow update checks** in Settings to check GitHub Releases, then use **GitHub Releases** to download the installer when a new version is available. Launch-time checks run only after this opt-in. `AVID_UPDATE_URL` can override the HTTPS feed. A matching `vX.Y.Z` Git tag runs the Windows release workflow.

Interactive guides appear on the first visit to Setup, Editor, Dashboard, Dictionary, Extensions, Settings, and About. Choose **Show me** to jump to the control being explained. Use **Help → Open section guide** to replay the current one.

## Start Avid on Windows

Double-click **Start Avid.cmd** to start the local services and open the Writing Desk. In that window, type **W** and press Enter to open Word, type **S** for service status, or press **Enter** on an empty line to stop the services this launcher started. Healthy services from another session are reused. **Start Avid Word.cmd** opens Word directly using the same launcher.

On a fresh Windows setup, install Python 3.11, Java 17 or later, and Node.js 22.12 or later with npm. Install Ollama if you want AI rewrites. Then double-click **Setup Avid.cmd** once to prepare the Python environment, LanguageTool, the web and extension builds, and Word dependencies. Setup installs SymSpell with its bundled dictionary. [LanguageTool server setup](https://dev.languagetool.org/http-server.html) · [Ollama for Windows](https://docs.ollama.com/windows)

Use these PowerShell commands from the Avid project directory when you need additional setup or diagnostics.

```powershell
# Show detected tools and local service status without starting anything.
& '.\Setup Avid.cmd' -Check

# Download the configured local Ollama model as part of setup.
& '.\Setup Avid.cmd' -Rewrites

# Install the spaCy, tone, and deep grammar models as well as the rewrite model.
& '.\Setup Avid.cmd' -Models

# Install missing Windows prerequisites with WinGet and set up local rewrites.
& '.\Setup Avid.cmd' -InstallPrerequisites -Rewrites

# Check local services, or start them without opening a browser.
& '.\Start Avid.cmd' --status
& '.\Start Avid.cmd' --no-browser
```

Setup creates `backend/.env` when it is missing and preserves an existing file. If you add models to an existing installation, enable the corresponding engines in that file and restart Avid. Full model setup installs CPU PyTorch only when PyTorch is absent. Existing CUDA environments can keep using their installed build. Setup downloads dependencies and models. It sends no document text.

```text
Writing Desk (5173) -------+
Browser extension ---------+--> Avid API (8000) --> LanguageTool (8081)
Word --> HTTPS pane (3010) -+         |          --> Ollama (11434 by default)
                                     +----------> Local models and SQLite
```

Launcher logs are in `backend/data/logs`. If a port is occupied by an incompatible service, the launcher identifies the port and leaves that process running. If a rewrite model is missing, proofreading stays available. If an old Word pane is still running, close its **node server.mjs** window once, then choose **W** again. The Word launcher checks the same startup URL that Word uses and reports HTTPS, version, and backend failures separately. First-time Word certificate approval remains a Windows prompt.

## Use Avid in Microsoft Word

1. In the **Start Avid.cmd** window, type **W** and press Enter. If Windows prompts you on first run, approve **Developer CA for Microsoft Office Add-ins**. Once the launcher says the Word pane is ready, choose **Home → Avid** in the Word test document.
2. Choose **Check document** to review the main body or highlight text and choose **Check selection**. Use **Show in Word** to select the issue in the document, then click a suggestion to apply it. Avid checks the reviewed text again after a fix.
3. To rewrite, highlight a passage, choose a rewrite style, then click **Rewrite selection**. Click **Use version** to apply a completed preview to the original selection.

The Word task pane uses the local HTTPS address `https://localhost:3010`. Checks and rewrites go to the local Avid backend. Word loads the Office.js framework from Microsoft. Individual corrections edit the changed span and preserve the surrounding formatting. Rewrites replace the highlighted range using Word's native text insertion, so formatting inside the rewritten passage follows Word's behavior for pasted plain text. Word search can fail to identify a few kinds of ranges, including those that cross paragraph breaks. The pane reports that instead of changing an ambiguous match.

To make Avid available from your own documents, add `word-addin/manifest.xml` to a trusted Word add-in catalog while the local pane server is running. [Microsoft's Windows sideloading guide](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/create-a-network-shared-folder-catalog-for-task-pane-and-content-add-ins)

If Word opens without the pane or your organization restricts developer sideloading, see [Microsoft's Word add-in guide](https://learn.microsoft.com/en-us/office/dev/add-ins/tutorials/word-tutorial).

## Install the Chrome or Edge extension

1. Double-click **Start Avid.cmd** to start the local backend.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge. Turn on **Developer mode** and choose **Load unpacked**.
3. Select the built `extension/dist` folder inside the Avid project. Open or refresh a page with a text field, then type a draft and click an underline to use or dismiss a suggestion.

If Avid is already installed, click **Reload** on its extension card and refresh the tabs where you want to use it.

To rewrite with AI, select a passage in an editable field and click **Rewrite**. Pick a mode, then choose a completed version to replace the selection. The rewrite sends only the selected passage to the local Avid backend and uses local Ollama. The selection can be up to 2,800 UTF-8 bytes.

Browser setup references are available for [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) and [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

The toolbar popup shows backend status, an on/off switch, a per-site switch, and the English variant. Avid checks a supported field after a 500 ms pause. It sends the focused field's text to the local Avid API only. Passwords, one-time codes, and fields marked for payment data are skipped.

Try a plain textarea with “Teh cat”, an unsent Gmail compose draft, and an unsent LinkedIn post. In each, type an error and confirm that accepting a suggestion changes only the highlighted text. Refresh existing tabs after installing or reloading the extension. Google Docs’ canvas editor is outside the supported fields.

To rebuild the extension from source, use Node.js 22.12 or later:

```powershell
cd extension
npm ci
npm run build
```

If `AVID_API_PORT` in `backend/.env` differs from 8000, set the same `AVID_API_PORT` in the build shell, rebuild the extension, and reload it. The extension uses the local API only.

## Open the web editor

On this Windows workspace, double-click **Start Avid.cmd** in the Avid folder. It starts LanguageTool, Ollama, the Avid backend, and the built editor, then opens the browser. It can reuse services that are already ready. Keep the launcher window open and press Enter there to stop the services it started. If startup fails, the console points to the relevant log.

To run the editor separately, start LanguageTool and Avid using the Windows setup below. Start Ollama as well to use selection rewrites. Open PowerShell in the Avid project directory and run:

```powershell
.\backend\.venv\Scripts\python.exe -m http.server 5173 --bind 127.0.0.1 --directory .\web\dist
```

Open [Avid Writing Desk](http://127.0.0.1:5173). The editor checks after a 500 ms pause. Click an underline or a suggestion in the Review panel to apply or dismiss it. Use **Deep grammar check** in that panel to run the local T5 model on the current draft. Select text to open Rewrite and choose a completed version. The Goals panel stores your audience, formality, domain, and English variant. The current check API accepts the goal settings, and the English variant controls proofreading rules.

Choose **Fix it** to get correction suggestions for the whole draft without selecting it first. Review a version before applying it. Whole-draft fixes use the same 2,800-byte limit as selection rewrites.

If Avid flags a correctly spelled name, click the underline and choose **Allow name**. Avid remembers that exact spelling and capitalization. Other spellings and grammar checks still apply.

Draft text, title, goals, and theme are saved in this browser. Import extracts plain text from `.txt` and `.docx` files. Export downloads a UTF-8 `.txt` copy. The editor and fonts are served locally, and text checks go to the loopback API.

For a fresh checkout or changes to the web source, use Node.js 22.12 or later and run from the project directory:

```powershell
cd web
npm ci
npm run build
```

For development, use `npm run dev` from `web`. To use an Avid API port other than 8000, set `VITE_AVID_API_URL` to its loopback URL before building or starting Vite.

See [REPORT.md](REPORT.md) for the latest verification results, manual checks and commands for running the test suite.

## Manual Windows setup for the backend

Copy the commands inside the code blocks into PowerShell.

Install Python 3.11 and Java 17 or the Java version required by your LanguageTool distribution. Download and extract the standalone LanguageTool ZIP. Dependency installation and the LanguageTool download can use the internet. Avid runs on loopback after setup. [LanguageTool server setup](https://dev.languagetool.org/http-server.html) · [Java requirements](https://dev.languagetool.org/java-api.html)

In one PowerShell window, from the extracted LanguageTool directory:

```powershell
java -cp languagetool-server.jar org.languagetool.server.HTTPServer --port 8081
```

In another PowerShell window, from the Avid directory:

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m app.main
```

Avid listens at `http://127.0.0.1:8000`. Edit `backend/.env` to change the port, engine toggles, dictionary file, or Word add-in origin. Start the API from `backend` so it can find the file. The default SQLite path is `backend/data/avid.sqlite3`. Avid serves its API contract at `/openapi.json`.

## Enable the Phase 2 models

From `backend`, install spaCy and the English pipeline, then set `AVID_STYLE_ENABLED=true` in `.env`. Avid uses spaCy's parser for sentence boundaries, passive voice, and weak adverbs. It also flags repeated words, wordy phrases, and sentences longer than 30 words. Readability is available with either the spaCy or basic sentence splitter. Syllable counts are estimated and reading time assumes 238 words per minute. [spaCy linguistic features](https://spacy.io/usage/linguistic-features)

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-style.txt
.\.venv\Scripts\python.exe -m spacy download en_core_web_sm
```

For deep grammar, install PyTorch 2.6 or later in the same virtual environment. Use a CUDA-enabled build for GPU inference, or use the CPU build and set `AVID_GEC_DEVICE=cpu`. [PyTorch installer](https://pytorch.org/get-started/locally/)

This is the CUDA 12.8 build verified with Avid on Windows and Python 3.11. Use the installer above if you need a different build.

```powershell
.\.venv\Scripts\python.exe -m pip install 'torch==2.10.0' --index-url https://download.pytorch.org/whl/cu128
```

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-gec.txt
.\.venv\Scripts\hf.exe download vennify/t5-base-grammar-correction --revision 9e4a09d21dca1072a69302df9261289d03c3ed78 --local-dir models/t5-base-grammar-correction --include "*.json" "*.model" "pytorch_model.bin"
```

Set `AVID_GEC_ENABLED=true` in `.env` and restart Avid. The example checkpoint uses a noncommercial license. For another compatible local T5 checkpoint, set `AVID_GEC_MODEL_PATH` and `AVID_GEC_PREFIX` to match the model. [Vennify checkpoint and license](https://huggingface.co/vennify/t5-base-grammar-correction)

The models load on first use and remain in memory for that backend process. The T5 model uses fp16 on CUDA and fp32 on CPU. Stop the backend to release its memory and GPU allocations. Setup downloads the models. Requests read only the installed local models.

## Enable tone and rewrites

Tone uses the six labels from the English DistilBERT emotion checkpoint. It runs on CPU to leave GPU memory available for grammar and rewrites. The scores express the model's confidence across those six labels. [DistilBERT checkpoint and labels](https://huggingface.co/bhadresh-savani/distilbert-base-uncased-emotion)

Install PyTorch and the Transformers dependencies from the Phase 2 setup if they are missing. Download the tone files from `backend`, then set `AVID_TONE_ENABLED=true` in `.env`.

```powershell
.\.venv\Scripts\hf.exe download bhadresh-savani/distilbert-base-uncased-emotion --revision 98864ce5bb9cb58a41e882e62f1d8e55173b5ac6 --local-dir models/distilbert-emotion --include "*.json" "vocab.txt" "model.safetensors"
```

Install Ollama for Windows, then start it in local-only mode in a separate PowerShell window. If Ollama is already running, exit it before starting the local-only instance. [Ollama local-only settings](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

```powershell
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve
```

If another application is already using port 11434, use a free port such as `127.0.0.1:11435` in `OLLAMA_HOST`. Set `AVID_OLLAMA_URL=http://127.0.0.1:11435` in Avid's `.env` and restart Avid to use that instance.

In another PowerShell window, download the model. Set `AVID_REWRITE_ENABLED=true` in `.env` and restart Avid to load the new settings. [Qwen 2.5 7B Q4_K_M](https://ollama.com/library/qwen2.5:7b-instruct-q4_K_M)

```powershell
ollama pull qwen2.5:7b-instruct-q4_K_M
```

The web editor, extension, and Word pane generate one rewrite by default. Use **Compare 3 versions** to request alternatives. API clients can set `variants` to 1, 2, or 3. Requests that omit it still ask for three versions.

Ollama releases the model after 30 seconds by default. `AVID_OLLAMA_KEEP_ALIVE=0` unloads it after each generation. Deep grammar and tone also release their model weights after 30 idle seconds. Set `AVID_MODEL_IDLE_SECONDS=0` to keep those two models warm until Avid exits. The next request after an unload has to load the model again. The web editor waits for two seconds of quiet before scoring tone and pauses that work while the tab is hidden or a rewrite is generating.

Avid-launched Ollama keeps one model resident and uses Flash Attention with an 8-bit context cache by default. If needed, set `OLLAMA_KV_CACHE_TYPE=f16` before opening Avid to keep the full-precision cache. Ollama servers already running outside Avid use their own settings. [Ollama memory settings](https://docs.ollama.com/faq#how-can-i-set-the-quantization-type-for-the-kv-cache)

The first rewrite can take longer while Ollama loads Qwen. Increase `AVID_OLLAMA_TIMEOUT` from its default of 180 seconds if the model needs more time on your machine.

## Manual checks

```powershell
$api = 'http://127.0.0.1:8000'
Invoke-RestMethod "$api/health"
$body = @{ text = 'Teh cat are asleep.'; language = 'en-US' } | ConvertTo-Json
(Invoke-RestMethod "$api/check" -Method Post -ContentType 'application/json' -Body $body).issues
$word = @{ word = 'Teh' } | ConvertTo-Json
Invoke-RestMethod "$api/dictionary" -Method Post -ContentType 'application/json' -Body $word
Invoke-RestMethod "$api/dictionary"
Invoke-RestMethod "$api/dictionary" -Method Delete -ContentType 'application/json' -Body $word
```

Repeat the check after adding the word to see the spelling suggestion disappear. Restart Avid and check that saved dictionary words persist. If `/health` reports LanguageTool as unavailable, check that Java is running the server on the configured loopback port. Set `AVID_LANGUAGETOOL_ENABLED=false` and restart Avid to run SymSpell alone.

| Endpoint | Contract |
| --- | --- |
| `POST /check` | Accepts `text`, optional `language` (`en-US`, `en-GB`, `en-IN`), and optional `goals` (`audience`, `formality`, `domain`). Returns issues, counts, Flesch Reading Ease, Flesch–Kincaid grade, average sentence length, and estimated reading time in minutes. |
| `POST /check?deep=true` | Adds T5 suggestions when configured. Sentences exceeding 256 model tokens are skipped by T5 and still receive standard checks. |
| `POST /tone` | Accepts `text`, optional half-open `selection: {"start": ..., "end": ...}` in Unicode code points, and optional `top_k` (default 3, maximum 6). Returns `{"tones": [{"label": "...", "confidence": 0.0}]}`, ranked by confidence. |
| `POST /rewrite` | Accepts `text` (up to 2,800 UTF-8 bytes), `mode` (`fix`, `shorten`, `expand`, `formal`, `casual`, `friendly`, or `confident`), and optional `stream` (default false). Returns `{"variants": [...three strings...]}` or a server-sent event stream. |
| `GET /health` | Reports the state of LanguageTool, SymSpell, and SQLite. |
| `GET /dictionary` | Returns `{"words": [...]}`. |
| `POST /dictionary`, `DELETE /dictionary` | Accepts `{"word": "..."}` and returns HTTP 204. Updates match case-insensitively. |
| `GET /dictionary/names`, `POST /dictionary/names`, `DELETE /dictionary/names` | Lists and updates exact-case spelling exceptions for names. The response and request shapes match the main dictionary. |

Offsets are half-open Unicode code-point indices into the original input. JavaScript clients should convert these indices to UTF-16 before slicing or applying edits. The API accepts up to 100,000 code points and checks long documents in chunks, preferring paragraph boundaries. `en-IN` uses LanguageTool's British English rules. The goals fields are accepted for client compatibility. The API returns 503 for a failed LanguageTool check when that engine is enabled.

In a rewrite stream, `token` events carry the variant's zero-based `index` and text fragment. A `reset` clears a partial version before retrying, and `variant_error` clears that version if the retry fails. A `variant` event carries the complete text for that index. The terminal event is `done` with the completed count, or `error` when the stream cannot continue. When Ollama is stopped or the model is missing, Avid returns HTTP 503 before opening a stream.

## Tests and latency

From `backend`:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

The tests exercise real SymSpell and SQLite, style rules and readability formulas, plus mocked LanguageTool, T5, tone inference, and Ollama JSON and streaming responses.

After enabling the Phase 2 models, try a style check and a deep grammar check:

```powershell
$api = 'http://127.0.0.1:8000'
$draft = @{ text = 'The report was written yesterday. In order to finish, we really need to review review it.' } | ConvertTo-Json
Invoke-RestMethod "$api/check" -Method Post -ContentType 'application/json' -Body $draft | ConvertTo-Json -Depth 6
$grammar = @{ text = 'This sentences has has bads grammar.' } | ConvertTo-Json
Invoke-RestMethod "$api/check?deep=true" -Method Post -ContentType 'application/json' -Body $grammar | ConvertTo-Json -Depth 6
```

After enabling the Phase 3 engines, try tone, JSON rewrites, and a streaming rewrite.

```powershell
$api = 'http://127.0.0.1:8000'
$tone = @{ text = 'I am delighted to share this wonderful news!' } | ConvertTo-Json -Compress
Invoke-RestMethod "$api/tone" -Method Post -ContentType 'application/json' -Body $tone
$draft = @{ text = 'Hey, can you send the draft by Friday?'; mode = 'formal' }
$body = $draft | ConvertTo-Json -Compress
Invoke-RestMethod "$api/rewrite" -Method Post -ContentType 'application/json' -Body $body
$draft.stream = $true
$draft | ConvertTo-Json -Compress | curl.exe -N -H 'Content-Type: application/json' --data-binary '@-' "$api/rewrite"
```

With Avid and LanguageTool running, paste the commands inside this PowerShell block. The example builds a 500-word draft in memory, warms up the server, and stops if a request fails.

```powershell
$api = 'http://127.0.0.1:8000'
$paragraph = 'The team arrived early to review the latest draft before the meeting. Several members brought handwritten notes and compared them with the published schedule. After lunch we shared the revised draft with two colleagues and collected their comments.'
$draft = ((($paragraph + ' ') * 20).Trim() -split '\s+' | Select-Object -First 500) -join ' '
$body = @{ text = $draft; language = 'en-US' } | ConvertTo-Json -Compress
$warmup = 1..3 | ForEach-Object {
    Invoke-RestMethod "$api/check" -Method Post -ContentType 'application/json' -Body $body -ErrorAction Stop
} | Select-Object -Last 1
if ($warmup.stats.word_count -ne 500) { throw 'Expected a 500-word draft.' }
1..10 | ForEach-Object {
    (Measure-Command {
        Invoke-RestMethod "$api/check" -Method Post -ContentType 'application/json' -Body $body -ErrorAction Stop | Out-Null
    }).TotalMilliseconds
}
```

The LanguageTool and SymSpell configuration targets under 300 ms on a warm server. Deep model inference has its own latency and runs only on an explicit deep check.
