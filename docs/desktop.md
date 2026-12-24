# Humanoit Desktop

This independent fork runs the Humanoit editor in an application window. Open the [release list](https://github.com/youssef02/humanoit/releases) and check the platform notes for the build you want. Desktop preview builds are unsigned or ad hoc signed. They may trigger operating system security warnings.

| Platform | File | How to install |
| --- | --- | --- |
| Windows x64 | `.msi` | Double-click the installer. Start **Humanoit Desktop** from the Start menu. Requires the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). |
| macOS | `.dmg` | Choose arm64 for Apple silicon or x64 for Intel. Drag **Humanoit Desktop** to Applications. These preview builds have no Apple notarization. |
| Linux x64 | `.deb` or `.AppImage` | Install the Debian package with your software manager or mark the AppImage executable and run it. |

Choose **New Project** to start. Review Epic’s terms before downloading the character files from humanoit.dev. Allow about 86 MB for the initial pack, plus room for materials and thumbnails. Setup checks file sizes and SHA-256 digests. A retry reuses valid files. The app stores verified files privately and fetches additional library resources when needed. The first download and uncached resources require internet access.

Choose **Choose Projects folder** in the launcher to save editable `.humanoit` projects in your own folder. Back up these files independently. Settings, local presets and downloaded resources use the OS app data directory. Windows stores them under `%LOCALAPPDATA%\Humanoit`, separately from the installed executable. Uninstalling the MSI leaves these files intact.

## Companion and portrait hair

Opening Humanoit Desktop starts the included [Companion](companion.md) on this computer at `127.0.0.1:5868`. If Companion is already running, the editor uses that instance. Closing the app lets its own Companion finish active jobs before stopping. A separately started Companion stays open.

On first use choose **Connect** and check that the approval window shows `http://127.0.0.1:5848` for the desktop editor. Choose **Allow connection**. Leave **Remember this connection** enabled to reconnect on future launches. To revoke access, use **Settings → Integrations → Companion → Disconnect**.

For portrait fitting on supported Windows and Mac computers, open **Hair → Generate**. Review the separate SAFE-Hair terms before downloading the models and Python packages. The editor labels this feature for internal, noncommercial research only. Once setup passes its device test, select a portrait and choose **Generate 3D Hair**. You can use a local image without setting up a paid portrait provider.

## Build from source

Use Node.js 24 and run `npm ci` at the repository root. Use the build tools for the target operating system.

* **Windows** needs the .NET 8 SDK and WiX 4. Install the packaging tool with `dotnet tool install --global wix --version 4.0.5`.
* **macOS and Linux** use the pinned Electron build tools. Run `npm ci --prefix desktop/portable` first. Build macOS disk images on a Mac and Linux packages on Linux.

Run `npm run package:desktop` to generate installers under `output/installers/`. The Windows app uses WinForms and WebView2. The macOS and Linux apps use Electron. All three embed the same production editor and run the repository package audit before packaging. Keep local characters, projects, thumbnails and release binaries out of commits.

## Verify

Run `npm run test:public`, `npm run licenses:check`, `npm run packages:audit` and `node --test desktop/portable/store.test.mjs`. The latter uses synthetic data to check missing, damaged and installed files.

On Windows, run `node desktop/smoke.mjs --packaged` against the MSI staging executable. For a standalone Windows build use `npm run build:desktop` and `npm run test:desktop`. For the Electron build use `node desktop/portable/smoke.mjs` after packaging. The automated launcher checks use temporary profiles and close only the test process. No test accepts publisher terms by default.

## Weekly updates

[Weekly desktop release](https://github.com/youssef02/humanoit/actions/workflows/weekly.yml) runs each Monday at 06:17 UTC on this fork's default branch, `desktop`. You can also choose **Run workflow** on that branch. Upstream development happens on [azakhary/humanoit dev](https://github.com/azakhary/humanoit/tree/dev). Each run merges those commits into a temporary copy of the desktop branch, preserving this fork's workflows. It skips builds when the source tree matches the most recent desktop release.

The read-only **Desktop installers** workflow builds the same candidate on Windows, Linux and macOS. A separate job checks the installer list, advances the fork to the tested commit and verifies the uploaded SHA-256 digests before publishing a release. A conflict or failed build stops publication. Review the failed step in Actions, resolve any conflict on `desktop`, then rerun the weekly workflow. Ordinary code pushes run build checks without publishing.

Desktop packages use the two-digit year, month and weekly workflow run number. This gives installers an increasing version even when upstream keeps the same editor version. Each release links the exact editor and desktop commits. To upgrade, download the package for your platform from [the latest release](https://github.com/youssef02/humanoit/releases/latest). This job does not modify an installed app.
