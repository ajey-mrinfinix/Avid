# Avid desktop assets

Avid uses the selected **Nib Monogram**. The production drawing is hand-authored geometry with an A-shaped nib, a breather hole, and a proofreading check cut into the letter. The asset build uses local SVG source, Sharp, and png-to-ico. Interface glyphs use either the hand-authored 24-unit strokes or MIT-licensed Lucide icons through the installed package.

## Palette

The theme values live in `web/src/assets/assets.css` and are shared by the desktop and browser UI. Icons inherit `currentColor`. The PNG and BMP files contain fixed colors for native Windows surfaces.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| Accent | `#5B5BF0` | `#5B5BF0` | Primary actions, brand tile and progress |
| Accent text | `#403EB7` | `#C2C2FF` | Accented text on themed surfaces |
| Ink | `#1C2341` | `#F0F2FF` | Text and illustration foreground |
| Surface | `#FFFFFF` | `#192344` | Illustration panels |
| Detail | `#657193` | `#A6B4D8` | Supporting illustration strokes |
| Error | `#E5484D` | `#FF8990` | Spelling marks and errors |
| Grammar | `#3B82F6` | `#8DBBFF` | Grammar and punctuation |
| Style | `#22C55E` | `#82E5A2` | Style issues |
| Clarity | `#A855F7` | `#D1A1FF` | Clarity issues |
| Warning | `#F59E0B` | `#FFCA74` | Warnings and retries |
| Success | `#16A34A` | `#7DE7A1` | Success and ready states |

## React asset inventory

The typed entry point is `web/src/assets/index.ts`. Icon viewboxes are 24 × 24 with weight 1.75 and round joins and caps. Render size is configurable. The outlined illustrations are authored SVG components with a 240 × 180 viewbox.

| Assets | Source | Viewbox or default size | Where used |
| --- | --- | --- | --- |
| BrandMark, BrandWordmark, BrandLockup | `web/src/assets/icons.tsx`, `web/src/assets/brand/geometry.json` | 24 × 24, 43 × 24, 72 × 24 | Editor branding, desktop rail and window title bar |
| System, Download, Install, Verify, Done | `web/src/assets/icons.tsx` | 24 × 24 | Setup steps |
| Python, Java, LanguageTool, Ollama, GPU, LanguageModel, Dictionary | `web/src/assets/icons.tsx` | 24 × 24 | Setup component choices and dashboard GPU card. These are original function glyphs. |
| Success, Warning, Error, Pending | `web/src/assets/icons.tsx` | 24 × 24 | Setup and review status, showcase |
| Spinner | `web/src/assets/icons.tsx`, `web/src/assets/assets.css` | 24 × 24 | Setup, dictionary, checking and rewrite loading |
| ProgressShimmer | `web/src/assets/components.tsx`, `web/src/assets/assets.css` | Stretch × 5 CSS px | Indeterminate setup progress |
| Editor, Dashboard, Dictionary, Extensions, Settings, About | `web/src/assets/icons.tsx` | 24 × 24 | Desktop navigation rail |
| Spelling, grammar, punctuation, style, clarity | `web/src/assets/icons.tsx`, `web/src/assets/components.tsx` | 24 × 24 glyph. 13 px glyph and 5 px dot in the badge. | Suggestions and inline issue popovers |
| Rewrite, Shorten, Expand, Formal, Casual, Friendly, Confident, Accept, Dismiss, Dictionary, Copy, Undo, Redo | `web/src/assets/icons.tsx` | 24 × 24 | Editor, bulk suggestions, selection rewrite menu, issue popover, dialog and integration settings |
| Formal, casual, friendly, confident, neutral, urgent | `web/src/assets/components.tsx`, `web/src/assets/icons.tsx` | 24 × 24 glyph. 14 px in the badge. | Review tone badge and showcase |
| Running, Stopped, Restarting, Unreachable | `web/src/assets/icons.tsx` | 24 × 24 | Dashboard service cards |
| WelcomeArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Setup welcome |
| AllSetArtwork | `web/src/assets/illustrations.tsx`, `web/src/assets/assets.css` | 240 × 180 | Setup completion. CSS draws the check and animates the rays. |
| NoIssuesArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Review panel with no suggestions |
| EmptyDictionaryArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Empty words or exact names list |
| EmptyHistoryArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Service log with no events |
| OfflineArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Local proofreading offline |
| MissingModelArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Rewrite dialog when its local model is unavailable |
| NoInternetArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Setup network warning |
| LowDiskArtwork | `web/src/assets/illustrations.tsx` | 240 × 180 | Setup storage warning |
| EmptyState | `web/src/assets/components.tsx` | Responsive with up to 148 px artwork | Shared empty and error layout with title, description, and optional action |
| BrandVariant, WindowsPreview | `web/src/assets/previews.tsx` | Native dimensions in the table below | Typed wrappers for the visual catalog |

Motion respects the operating system's reduced-motion preference. Tone labels outside the six illustrated categories use the neutral glyph and keep their original label.

## Build and review

Run from the Avid project directory.

```powershell
npm.cmd --prefix desktop run assets
npm.cmd --prefix desktop run build
npm.cmd run dist
```

The first command regenerates the exports from `desktop/build/assets.mjs`. The build also regenerates them automatically. The unsigned installer is `desktop/dist/WritingAssistant-Setup.exe`.

Open `avid://app/dev/assets` in the desktop renderer or `/dev/assets` in the web build. The route is reachable directly and is omitted from production navigation. The showcase renders both themes and is split into its own lazy-loaded bundle.

Playwright captures the showcase, wizard, editor, and dashboard as `artifacts/screenshots/desktop-{assets,wizard,editor,dashboard}-{light,dark}.png`. The Windows-native installer and tray are packaged separately from these renderer screenshots.

The Electron checks cover 88 examples per theme, loaded SVG and PNG previews, no overflow inside the showcase cards, and at least 4.5:1 contrast for the editor and its primary action. The ICO directory contains all seven requested sizes. Windows extracted the nib icon from the packaged executable. The native install wizard and tray appearance still need a manual look on an installed Windows session.

## Exported file inventory

| Path | Dimensions | Bytes | Where used |
| --- | --- | ---: | --- |
| `electron/resources/tray/tray-checking-alt-dark-16.png` | 16 × 16 | 289 | Alternate frame for the dark Windows tray |
| `electron/resources/tray/tray-checking-alt-dark-32.png` | 32 × 32 | 480 | Alternate high-DPI frame for the dark Windows tray |
| `electron/resources/tray/tray-checking-alt-light-16.png` | 16 × 16 | 363 | Alternate frame for the light Windows tray |
| `electron/resources/tray/tray-checking-alt-light-32.png` | 32 × 32 | 626 | Alternate high-DPI frame for the light Windows tray |
| `web/src/assets/brand/favicon.svg` | 24 × 24 | 404 | Editor favicon and PNG master source |
| `web/src/assets/brand/geometry.json` | 24-unit mark and 43 × 24 wordmark geometry | 268 | Canonical SVG paths |
| `web/src/assets/brand/lockup-dark.svg` | 72 × 24 | 542 | Theme-specific brand export and showcase |
| `web/src/assets/brand/lockup-light.svg` | 72 × 24 | 542 | Theme-specific brand export and showcase |
| `web/src/assets/brand/mark-dark.svg` | 24 × 24 | 289 | Theme-specific brand export and showcase |
| `web/src/assets/brand/mark-light.svg` | 24 × 24 | 289 | Theme-specific brand export and showcase |
| `web/src/assets/brand/wordmark-dark.svg` | 43 × 24 | 326 | Theme-specific brand export and showcase |
| `web/src/assets/brand/wordmark-light.svg` | 43 × 24 | 326 | Theme-specific brand export and showcase |
| `electron/resources/app-icon.png` | 1024 × 1024 | 49145 | BrowserWindow icon and master for Windows sizes |
| `desktop/build/icon.png` | 1024 × 1024 | 49145 | Build-resource copy of the PNG master |
| `desktop/build/icon.ico` | 16², 24², 32², 48², 64², 128², 256² | 372526 | Windows executable, installer and uninstaller icon |
| `electron/resources/installerHeader.svg` | 150 × 57 | 735 | Raster source for NSIS |
| `electron/resources/installerHeader.bmp` | 150 × 57 | 25818 | Native NSIS artwork |
| `electron/resources/installerSidebar.svg` | 164 × 314 | 805 | Raster source for NSIS |
| `electron/resources/installerSidebar.bmp` | 164 × 314 | 154542 | Native NSIS artwork |
| `electron/resources/preview/app-128.png` | 128 × 128 | 5093 | Showcase preview |
| `electron/resources/preview/app-16.png` | 16 × 16 | 754 | Showcase preview |
| `electron/resources/preview/app-24.png` | 24 × 24 | 1266 | Showcase preview |
| `electron/resources/preview/app-256.png` | 256 × 256 | 9755 | Showcase preview |
| `electron/resources/preview/app-32.png` | 32 × 32 | 1572 | Showcase preview |
| `electron/resources/preview/app-48.png` | 48 × 48 | 2522 | Showcase preview |
| `electron/resources/preview/app-64.png` | 64 × 64 | 2808 | Showcase preview |
| `electron/resources/preview/installerHeader.png` | 150 × 57 | 1890 | Showcase preview |
| `electron/resources/preview/installerSidebar.png` | 164 × 314 | 5621 | Showcase preview |
| `electron/resources/tray/tray-checking-dark-16.png` | 16 × 16 | 288 | Native tray and showcase |
| `electron/resources/tray/tray-checking-dark-32.png` | 32 × 32 | 471 | Native tray and showcase |
| `electron/resources/tray/tray-checking-light-16.png` | 16 × 16 | 367 | Native tray and showcase |
| `electron/resources/tray/tray-checking-light-32.png` | 32 × 32 | 615 | Native tray and showcase |
| `electron/resources/tray/tray-error-dark-16.png` | 16 × 16 | 280 | Native tray and showcase |
| `electron/resources/tray/tray-error-dark-32.png` | 32 × 32 | 464 | Native tray and showcase |
| `electron/resources/tray/tray-error-light-16.png` | 16 × 16 | 348 | Native tray and showcase |
| `electron/resources/tray/tray-error-light-32.png` | 32 × 32 | 612 | Native tray and showcase |
| `electron/resources/tray/tray-idle-dark-16.png` | 16 × 16 | 266 | Native tray and showcase |
| `electron/resources/tray/tray-idle-dark-32.png` | 32 × 32 | 447 | Native tray and showcase |
| `electron/resources/tray/tray-idle-light-16.png` | 16 × 16 | 333 | Native tray and showcase |
| `electron/resources/tray/tray-idle-light-32.png` | 32 × 32 | 565 | Native tray and showcase |
| `electron/resources/tray/tray-paused-dark-16.png` | 16 × 16 | 278 | Native tray and showcase |
| `electron/resources/tray/tray-paused-dark-32.png` | 32 × 32 | 465 | Native tray and showcase |
| `electron/resources/tray/tray-paused-light-16.png` | 16 × 16 | 351 | Native tray and showcase |
| `electron/resources/tray/tray-paused-light-32.png` | 32 × 32 | 606 | Native tray and showcase |
