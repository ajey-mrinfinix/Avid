# Avid Extensions

Open **Extensions** from Avid’s sidebar. Its desktop route is `avid://app/extensions`. The page shows the current loopback endpoint, recent client heartbeats, installed and bundled browser versions, the Word certificate, and site and integration preferences. Outlook is shown as **Coming soon**.

## Chrome, Edge, Brave and Vivaldi

1. In Avid, choose **Install extension** and select the browser. The guide opens its extensions page, shows where to turn on **Developer mode**, and prepares the local folder for **Load unpacked**.
2. Continue to **Connect to Avid** in the guide and generate the six-digit code, or choose **Pair extension** directly. Avid starts its local backend if needed. In the browser’s Avid popup, open **Desktop connection**. If you changed the API port, enter the port shown in the guide under **Advanced connection settings**. Enter the code and choose **Pair extension**. Codes expire after two minutes and can be redeemed once. The browser registers its own extension origin.
3. Confirm the desktop status changes to **Connected**. In the popup, use **Try a sample** to check the example and see its first correction. The extension sends a heartbeat at pairing and then every minute. Avid considers a heartbeat fresh for 95 seconds.
4. After a desktop update, open Avid. It refreshes an existing `%APPDATA%\WritingAssistant\extension\` folder automatically. Select **Reload** on Avid’s card in the browser and refresh your writing tabs. **More → Repair extension files** is available if the local files need repair. To uninstall the extension, use **Remove** in the browser and remove its origin from Avid’s allowlist.

When upgrading from an older Avid release that loaded the extension directly from the install directory, remove that browser entry once and load Avid through the stable folder in the new guide.

Firefox is outside the bundled Chromium build. Avid displays **Not paired** before the first connection and **Previously connected** when a registered browser goes quiet. If a browser reports an older version and the local bundle is already staged, Avid shows **Ready to reload**. The popup can also use a manually entered token after its extension ID is added to the allowlist.

Vivaldi opens its extension manager at `vivaldi://extensions/`. Use the Vivaldi option in Avid’s setup guide. Depending on browser branding settings, a connected Vivaldi extension may report its browser as Chrome or Chromium. [Vivaldi extension help](https://help.vivaldi.com/desktop/appearance-customization/extensions/)

### Reviewing and rewriting a field

Click **Review** beside the active writing field or press **Alt+Shift+A**. **Accept all** applies the first usable replacement for each eligible suggestion in that field, including grammar and capitalization. Review shows how many suggestions still need an individual decision. Avid checks the updated text after each batch. Use **Undo** in the confirmation to restore the batch before editing the field again.

### Autofill forms

1. In the Avid desktop app, open **Extensions → Autofill presets → Manage presets**. Create a preset and save the details you want to use. You can keep up to 20 presets.
2. Pair the browser extension if needed. Open the form, click the Avid toolbar icon, and open **Autofill**.
3. Choose a preset and a form if the page contains more than one. Review the matched fields and uncheck anything you want to keep private.
4. Click **Fill selected**. Avid leaves existing values alone. To reverse the latest fill, reopen **Autofill → Undo fill** while you’re on the same page. Fields you edited after the fill keep their new values.

Presets are encrypted on disk with your Windows account. Autofill supports standard controls on the main page of HTTPS sites and local development forms. It uses browser field hints and recognized English labels. Passwords, payment fields, and one-time codes are outside this feature. Submit the form yourself when you’re ready.

Select text and choose **Rewrite** to see a live preview, highlighted changes, and **Replace** and **Copy** actions. If a later version fails, completed versions remain available. The extension respects the browser’s reduced-motion preference.

Google Docs displays its own status in the popup. Copy a passage into Avid’s desktop editor to check it. For Gmail, try a draft or reply before sending. Avid excludes quoted replies and recognized signature blocks from its checks.

## Word for Windows

1. Open **Set up add-in** in Extensions. In **Certificate**, choose **Generate and trust certificate**, review the app confirmation, and approve the Windows prompt. Avid creates a local certificate specifically for its Word server. The card warns within 30 days of expiry.
2. In **Manifest**, choose **Open manifest folder**. Windows Word’s shared catalog uses a network path. In File Explorer, share that specific folder with your own account and copy its local UNC path. Avid does not create a Windows file share. [Microsoft’s shared catalog instructions](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/create-a-network-shared-folder-catalog-for-task-pane-and-content-add-ins)
3. Close Word. In **Trusted catalog**, paste the **Network Path** from the folder’s Sharing tab, such as `\\localhost\word-catalog`, and choose **Register catalog**. If Windows cannot open the share, paste the same path into File Explorer and check that it opens the folder containing `Avid-manifest.xml`. Avid verifies the manifest and registers its own catalog for the current Windows account.
4. Restart Word and open **Home → Add-ins → Advanced → Shared Folder**. Add Avid, open its pane, and paste the token copied from the Avid Extensions page. A successful heartbeat changes the card to **Connected**. The catalog listing only confirms registry setup, so the card uses **Catalog registered** until Word actually connects.
5. To undo setup, close Word and use **More → Remove add-in registration** with Avid’s backend running. The action removes Avid’s catalog entry, staged manifest, certificate, and allowed origin. It preserves the manually created share and unrelated Office certificates. If Word retains an already-sideloaded copy, remove it using the Office add-in or cache controls. [Microsoft’s removal instructions](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/create-a-network-shared-folder-catalog-for-task-pane-and-content-add-ins#remove-a-sideloaded-add-in)

If Avid opens in Word and reports an older browser engine, check the build under **File → Account → About Word**, check for Office updates, and verify that Microsoft Edge WebView2 Runtime is installed. An Office.js loading error means Word could not load Microsoft’s library. Check the connection and reopen the pane. [Microsoft’s add-in troubleshooting guide](https://learn.microsoft.com/office/dev/add-ins/testing/testing-and-troubleshooting) · [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

Word uses its local WebView storage for the API token. It stores its language preference in the document’s Office settings. Office RoamingSettings is an Outlook mailbox API and is not a credential store. [Office settings and persistence](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/persisting-add-in-state-and-settings), [RoamingSettings documentation](https://learn.microsoft.com/en-us/javascript/api/outlook/office.roamingsettings)

## Connection settings and site policies

- Avid listens on `127.0.0.1`. Changing the port restarts its local backend. Set the new port in the extension popup and reload the extension. The Word proxy stays on `https://localhost:3010` and is restarted against the new backend port.
- Open **Connection and security** under the integration cards when you need the port, token, or allowed origins. First-time pairing keeps those advanced settings out of the walkthrough.
- **Regenerate** confirms first and replaces the API token. Repeat browser pairing and paste the new token into Word. Desktop administration uses a separate process-local capability. Paired clients receive only the client token.
- Site rules apply to exact hostnames. **Disable on all sites except those enabled below** treats any host without an explicit enable rule as disabled. For enabled sites, Avid records the hostname and time of use after a check. It stores no page URLs or document text as integration metadata. The browser applies updates on heartbeat and revalidates policy before sending checks or rewrites.
- Integration preferences control markers, rewrite controls, tone, automatic checks, language and a preset goal profile. On-demand browser checking uses **Ctrl+Enter** in the focused field. Word checks on request by default. Its optional automatic mode debounces Word selection changes while the pane is open. Disabling Word markers hides the **Show in Word** highlight action while leaving suggestion cards available.

## Local API

The methods below belong to desktop-managed Avid. A legacy standalone Avid server can continue to use its existing authentication and does not expose desktop pairing. Open the editor inside the desktop app when using the managed backend.

| Method and route | Purpose |
| --- | --- |
| `GET /health` | Public local readiness probe |
| `GET /integrations/status` | Registered origins, last heartbeat, site policy, and preferences |
| `PUT /integrations/status` | Desktop-only origin registration/removal and integration preference updates |
| `POST /integrations/heartbeat` | Register a seen time for the authenticated browser or Word client |
| `POST /integrations/pair/start` | Desktop-only generation of a six-digit, 120-second code |
| `POST /integrations/pair/confirm` | Exchange a valid code from a Chromium origin for the token. After eight incorrect guesses the code is disabled. |
| `GET /integrations/sites` | Current rules and integration preferences |
| `PUT /integrations/sites` | Patch a hostname rule or touch its last-used timestamp. Changing allow-only mode requires desktop authority. |

Managed private endpoints require `X-API-Key`. CORS accepts the exact registered origins, with a narrow pre-registration exception for Chromium pairing. Integration state is in the same local SQLite database as the dictionary. Pairing codes are held in memory and disappear on backend restart. No activity counters are implemented.

Screenshots are saved under `artifacts/screenshots/` with the `desktop-extensions-` prefix. [REPORT.md](REPORT.md) lists the native verification still required.
