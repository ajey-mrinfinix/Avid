# Avid

Avid is a writing assistant for Windows. Check spelling, grammar, and style in the editor, a supported browser, or Microsoft Word. Proofreading and rewrites run on your device.

[Download for Windows](https://github.com/ajey-mrinfinix/Avid/releases/latest/download/WritingAssistant-Setup.exe) · [Website and screenshots](https://ajey-mrinfinix.github.io/Avid/) · [Releases](https://github.com/ajey-mrinfinix/Avid/releases)

Avid v1.0 is the first stable release.

## Windows desktop installation

1. Download and run **WritingAssistant-Setup.exe** on Windows 10 or 11 x64. Choose the app’s installation folder in the installer.
2. Open **Avid Writing Assistant** from the Start menu. In the setup wizard, use **Choose model location** if you want to store the AI models on another drive.
3. Choose a resource profile and approve the downloads. Setup needs an internet connection. Writing checks run locally once setup is complete.

| Profile | What it includes |
| --- | --- |
| Light | Spelling, grammar, and style checks |
| Balanced | Light plus deep grammar and tone |
| Full | Balanced plus local AI rewrites |

To change profiles or repair the installation, open **Settings → Resources**. To reopen a section’s walkthrough, use **Help → Open section guide**.

## Write and review

- Type or paste into the **Editor**, or use **Upload file** to open a TXT file, Word document (.docx), or PDF with selectable text. Word imports keep supported formatting. Scan-only PDFs need OCR first.
- Click an underline or open **Review** to see a suggestion. **Accept all** applies eligible replacements. Open **Goals** to change the English spelling variant and writing preferences.
- With **Balanced** or **Full**, use **Deep grammar check** or press **Ctrl+Enter**. With **Full**, select a passage and press **Ctrl+Shift+R**, or choose **Fix it** to review a short draft rewrite.
- Use **Dictionary** to manage custom words and exact names. Choose **Export .txt** in the editor to save a plain-text copy of your draft.

## Use Avid in a browser or Word

- **Chrome, Edge, Brave, or Vivaldi.** Open **Extensions → Install extension** in Avid and follow the walkthrough. Choose **Pair extension** and enter the code in the browser’s Avid popup. Once connected, type in a supported field and click an underline or open **Review**. [Browser setup guide](EXTENSIONS.md#chrome-edge-brave-and-vivaldi)
- **Microsoft Word for Windows.** Open **Extensions → Set up add-in** and follow the walkthrough. In Word, open Avid from **Home → Add-ins** and choose **Check document** or **Check selection**. [Word setup guide](EXTENSIONS.md#word-for-windows)

### Fill forms with saved presets

1. In the desktop app, open **Extensions → Autofill presets → Manage presets** and save a preset with details such as your name, email, or address.
2. On a supported form, open the paired browser extension and select **Autofill**. Choose a preset and review the matched fields.
3. Select **Fill selected**. Avid skips fields that already have a value. Use **Undo fill** on the same page to reverse the fill. [Autofill guide](EXTENSIONS.md#autofill-forms)

## Updates and help

- If you already installed v1.7.0, run the [v1.0 Windows installer](https://github.com/ajey-mrinfinix/Avid/releases/download/v1.0/WritingAssistant-Setup.exe) manually to switch to the stable release series.
- Enable **Allow update checks** in **Settings → General**, then choose **Check for updates**. Download new installers from [GitHub Releases](https://github.com/ajey-mrinfinix/Avid/releases). [Subscribe to release updates](https://github.com/ajey-mrinfinix/Avid/releases.atom)
- If checking is offline, open **Dashboard** and select **Start services**. If setup is incomplete, use **Settings → Resources → Repair or re-download**.
- If a browser stops connecting after an update, reload Avid on the browser’s extensions page and refresh the writing tab. Use **Pair extension** again if the popup asks you to reconnect.
- Avid keeps settings, the custom dictionary, and service logs in `%APPDATA%\WritingAssistant`. [Report a problem](https://github.com/ajey-mrinfinix/Avid/issues)
