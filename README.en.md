<p align="center">
  <img src="docs/brand/hero.svg" alt="DexGraft. Graft new capabilities onto Codex." width="100%">
</p>

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

# DexGraft

**See your context. Understand your token usage.**

DexGraft is an independent enhancement for the Codex desktop app. See context occupancy and turn-level speed beside the composer, explore token usage, cache reuse and model distribution from the native sidebar, and examine compaction history, model changes and quota trends.

**Windows x64 · v1.0.0-beta.2 · MIT License · English / 简体中文**

> [!WARNING]
> **The downloads below are for v1.0.0-beta.2, which has no online update source.** The [v1.0.0-beta.3 development build](#updating-dexgraft) checks GitHub Releases. Windows binaries are unsigned and live desktop acceptance testing is incomplete. Enhanced startup opens a local debugging port that other programs on the same machine may use to read or control the page. New installations read local logs by default. These may include chat text and records from several accounts. The overview caches snapshots for 7 days and can fetch prices and exchange rates when opened. Use only on a trusted device, read the [privacy notice](PRIVACY.md#privacy-and-local-data) first, and keep system protections enabled.

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><img alt="Download Windows Beta (v1.0.0-beta.2)" src="https://img.shields.io/badge/Download%20Beta%20.2-Windows%20x64-7865D4?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-3B825D?style=flat-square"></a>
  <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><img alt="Public prerelease" src="https://img.shields.io/badge/Release-Public%20beta-555B70?style=flat-square"></a>
</p>

<p align="center"><a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2"><strong>Download Windows Beta</strong></a> · <a href="docs/showcase.en.md">Feature gallery</a> · <a href="docs/showcase.en.md#demos">Watch demos</a> · <a href="https://github.com/GavinYeow123/DexGraft/issues">Report an issue</a></p>

<p align="center"><img src="docs/showcase/v1.0.0-beta/screenshots/en-US/dark/hero.png" alt="DexGraft sidebar and usage overview with heatmap, model distribution and token statistics; isolated demo" width="100%"></p>

*Isolated demo with synthetic data, not live desktop acceptance testing. API costs are estimates, not actual bills. [Light theme](docs/showcase/v1.0.0-beta/screenshots/en-US/light/hero.png)*

New installations of **v1.0.0-beta.2** work immediately without a first-run questionnaire. Gallery images and GIFs show the original **v1.0.0-beta** in isolation. The installer and switch positions may differ from the current release.

## What DexGraft adds

### 01 · Context at a glance, right beside the composer

See the latest reported context occupancy and available turn-level speed metrics. Open the context ring for token and cache details, estimated composition and compaction history. You can turn off context alerts in Settings.

![Expanded context ring showing estimated context composition, tokens and cache; isolated demo](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/composer-context.png)

*Isolated demo, synthetic data. Composition and current-turn speed are estimates. Per-request streaming timings are unavailable.* [Collapsed composer view](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/composer.png) · [Compaction history](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/compaction.png)

### 02 · Make sense of your usage

Open the overview from the native sidebar. Filter attributable records by time, model and effort level, and explore usage heatmaps, token totals, cache hit rates and model distribution. Cross-session access is on by default and lets the overview include verified sessions and subagents on this device. Cost estimates use standard text API rates for eligible responses.

<details>
<summary>Watch the sidebar and heatmap demo (GIF)</summary>

![Sidebar and heatmap demo](docs/showcase/v1.0.0-beta/demo/demo-overview.en-US.gif)

*Recorded in an isolated environment with synthetic data; not an actual response-time demonstration.*
</details>

### 03 · What changes when you switch models?

Compare observed cache hit rates, token counts and context snapshots before and after model or effort changes. Inspect settings history and explore estimated current-turn speed, previous-turn averages, time to first token and recent same-model timings.

![Cache comparison around model and effort changes; isolated demo](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/model-cache.png)

*Isolated demo, synthetic data. Observed differences do not establish that model switching caused cache loss. Turn timings include thinking, tools and waiting; they are not per-request streaming timings.* [Speed details](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/speed.png) · [Same-model history](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/speed-history.png)

### 04 · Understand your quota pace

Open the quota view for last-reported remaining percentages, reset times and available historical trends. Low-quota, reset and projected early weekly depletion alerts are on by default. Turn them off individually in **Settings → Alerts**.

![Account quota windows and history; isolated demo](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/quota.png)

*Isolated demo, synthetic plan and quota data. Available windows vary by account. Projections are estimates; alerts are in-window only and do not increase quota. Local history may span accounts or have missing observations.* [Alert settings](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/quota-alerts.png)

### 05 · Follow session and subagent usage

Inspect current-session details, filter by date, model, effort and directory relationship, and preview or export JSON / CSV summaries. With cross-session access enabled, separate verified main-session and subagent usage and inspect subagents' independent context windows.

<p align="center"><a href="docs/showcase/v1.0.0-beta/screenshots/en-US/dark/subagents.png"><img src="docs/showcase/v1.0.0-beta/screenshots/en-US/dark/subagents.png" alt="Separate subagent context windows, synthetic data" width="336"></a></p>

*Isolated demo, synthetic data. Verified subagents have independent windows. Their context is excluded from the main window.*

[Statistics](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/statistics.png) · [Subagents](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/subagents.png) · [Export preview](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/statistics-export.png) (isolated demos, synthetic data)

### 06 · Turn off what you don't need

DexGraft supports English and Simplified Chinese, light and dark views, and individual controls. Statistics, indicators and alerts are enabled on new installations. In **Settings → Privacy & data**, turn off cross-session access, context analysis or online prices and exchange rates. Change the default 7-day overview cache to memory only, 1 day or 30 days. Fully quit the client and tray process to close the debugging port, even if you turn off statistics.

[Feature settings](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/settings.png) · [Privacy & data](docs/showcase/v1.0.0-beta/screenshots/en-US/dark/privacy.png) (isolated demos, test preferences, not defaults)

[Explore the complete curated gallery and demo videos →](docs/showcase.en.md)

## Download and get started

| Download | Choose this for |
| --- | --- |
| [Windows Setup · EXE](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Setup-x64.exe) | Per-user installation with the runtime and Maintenance |
| [Windows Portable · ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Portable-x64.zip) | Extracting into a separate, empty, writable folder |
| [Source ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Source.zip) | The source, build scripts, tests and licenses used for this release's verification |
| [SHA-256 checksums](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0-beta.2/SHA256SUMS.txt) | Checking download integrity |

1. Check your environment: Windows x64, the Microsoft Store OpenAI.Codex desktop app after package checks, Windows PowerShell and .NET Framework 4.x. Both distributions include Node.js. Use a standard user account.
2. Verify SHA-256 after downloading. Finish active tasks and fully quit the desktop app and tray. Choose setup or portable; do not merge installations. Keep system protections enabled if blocked.
3. For a new installation, choose **Install now**, then open **Codex Powertools** on your desktop. Choose **Customize** to change startup options or import general preferences. For portable use, read `START-HERE.txt`, then run `Launcher.exe`.
4. Open DexGraft from the sidebar or beside the composer. The initial language follows your system. Turn off individual options under **Features**, **Display** or **Alerts** in Settings. Use **Privacy & data** to change the language, limit access or clear the overview cache.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '<downloaded file>'
```

Compare the result with the matching entry in `SHA256SUMS.txt`. A checksum checks integrity; it is not a substitute for a digital signature or system security protections.

[Release notes](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) · [Setup, exit and recovery](native/START-HERE.txt) · [Native setup and maintenance previews](docs/showcase.en.md#setup-and-maintenance-previews)

## Updating DexGraft

**New in the v1.0.0-beta.3 development build.** Public beta.2 and earlier builds need one manual upgrade. Wait for active tasks to finish, then quit Codex, its tray process and Maintenance before switching.

- **Installed copy** — Run the new full installer to upgrade in place. See “Compatibility, legacy builds and recovery” below for supported versions and what carries over.
- **Portable copy** — Export general preferences from **Settings → Maintenance** in the old copy and restore any managed shortcuts. Extract the new ZIP into an empty, writable folder, run `Launcher.exe` and import preferences under **Maintenance**. Keep the old folder intact. Review privacy and update preferences separately in the new copy.

Open **Settings → About & updates → Check for updates** to see the product version, publication date and release notes. New beta installations default to the Beta channel. Stable accepts final releases only. Changing channels never downgrades the current version. Automatic checks are on by default, usually once every 12 hours. Automatic downloads and installation are off by default.

**Download update** selects an adapter-only update when compatible, or the full package for your distribution. DexGraft verifies the release manifest with its built-in public key and checks the file size and SHA-256 digest. Older releases without a signed manifest require manual installation. Choose **Install on next launch** and continue working. Once tasks finish, quit Codex and its tray process completely and use the enhanced launcher. Automatic installation applies only to automatic downloads in the same major version. Online upgrades preserve local data and a previous program version. When available, use **Restore** on this page to switch back on the next enhanced launch.

## When DexGraft disappears after a Codex update

Codex can reopen after an update without the enhanced startup arguments. DexGraft briefly notifies you if it detects this transition. You can also recover if you missed the notice.

1. Open the **Codex Powertools** shortcut or the portable `Launcher.exe`. If Codex is closed, enhanced startup begins immediately.
2. If you see a **Retry** prompt, let tasks finish, quit Codex from the system tray, then choose **Retry**. If Maintenance shows an update disconnect, quit Codex and choose **Reconnect** there instead. While the app is running you stay in control of when to retry.
3. Check the sidebar or composer. Use **Refresh** in Maintenance to verify the connection and mount points. If safe mode is active, quit Codex completely before leaving safe mode in Maintenance.

DexGraft never stops the active client. Cancel leaves no pending restart. Read-only checks identified the update restart on Microsoft Store build `26.1209.5187.0`. Recovery was tested in isolation. Attachment to a live session on this build has yet to be verified.

## Before you try it

| Question | Answer |
| --- | --- |
| Is this an official plugin? | No. DexGraft is an independent third-party tool, unaffiliated with and not endorsed by OpenAI. It does not increase model capability or account quota. |
| Are the numbers real-time and exact? | They use the latest available local reports, which may lag. Composition, dynamic turn speed, API costs and weekly quota projections are estimates. Missing data is not zero. |
| Does it support the web app, macOS or remote sessions? | This beta targets only the verified Windows x64 Microsoft Store desktop app. Host layout or session-attribution changes may make features unavailable. |
| What data does it access? | By default, statistics read local logs that may contain chat text and span multiple accounts. Overview snapshots exclude chat text. See the [privacy notice](PRIVACY.md#privacy-and-local-data) for network access, retention and cleanup. |
| How can I exit or restore? | Use Maintenance for safe mode, shortcut restoration or uninstall. Restore shortcuts before removing a portable copy. Fully quit the client and tray to close the local debugging port. |

<details>
<summary>Compatibility, legacy builds and recovery</summary>

The public beta.2 uses native file version 0.15.0.8. The beta.3 development build uses 0.15.0.9. Shortcuts keep the name Codex Powertools. The bundled adapter and Windows uninstall registration retain 0.15.0.

The full beta.3 installer can upgrade original 0.15.0 R1, v1.0.0-beta, beta.1 and beta.2 in place. It keeps general preferences, shortcuts and safe mode. Beta upgrades also keep saved privacy settings, update preferences and eligible unexpired overview snapshots. Upgrading R1 resets caches and update preferences and uses the new privacy defaults.

To return to one of those legacy builds using the beta.3 installer, select the matching original portable ZIP. This downgrade keeps general preferences and shortcuts, clears privacy settings, caches and update preferences, and enables safe mode. Uninstalling and reinstalling can retain only general preferences.

Never overwrite earlier previews or merge program folders. After an interruption preserve all folders, records and locks. Reopen the same installer and choose **Verify and resume**. If only preparation was interrupted, follow the prompt to start the switch again. Do not force quit or clear lock folders. See [START-HERE.txt](native/START-HERE.txt) for full instructions.
</details>

<details>
<summary>Build from source and review</summary>

Use Windows x64, PowerShell 7.7, Node.js 24.19.0 x64, .NET Framework 4.x and Chrome or Edge. The build verifies the Node executable digest. Extract the source ZIP into a fresh `work/source` directory and run from the root containing `scripts`. Keep Git metadata, installations and personal data out of the review copy.

For the full review, use the named `DexGraft-1.0.0-beta.2-Source.zip` asset or the tagged source. The main branch also contains separate gallery files outside the release inventory.

```powershell
pwsh -NoProfile -File scripts/build.ps1 -Destination ../build-beta
pwsh -NoProfile -File scripts/review.ps1
```

Review covers independent builds, extraction, synthetic browser tests, isolated installation checks and temporary signing tests. Historical checks require the matching archives and are marked as incomplete when absent. Never distribute test signing assets. Isolated testing is not live desktop acceptance.
</details>

## Join the beta

Report entry compatibility, statistics, layout or maintenance issues via [Issues](https://github.com/GavinYeow123/DexGraft/issues). Include only your version, redacted error codes and reproduction steps. Do not upload logs, credentials, chats, private paths or installation folders. If DexGraft is useful to you, consider starring the repository.

For ordinary issues, use the [bug, compatibility or feature request forms](https://github.com/GavinYeow123/DexGraft/issues/new/choose). For suspected vulnerabilities or sensitive data exposure, follow [SECURITY.md](SECURITY.md) instead of filing a public issue. See the [roadmap](docs/roadmap.en.md) for current priorities, not delivery commitments.

## Acknowledgements and license

Thank you to WhiteBr1ck and the [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) contributors. Their sidebar entry, usage panels and statistics displays informed the design of DexGraft. We also adapted speed sampling and outlier filtering rules, along with styles that keep live readings at a stable width. We retain the upstream [copyright notice and MIT license](licenses/agy-powertools-LICENSE.txt).

Original DexGraft code is licensed under the [MIT License](LICENSE). Copyright © 2026 GavinYeow123. Third-party components retain their own terms and attribution. See [Third-party notices](THIRD_PARTY_NOTICES.md) and [Privacy](PRIVACY.md#privacy-and-local-data).

DexGraft is an independent third-party project, unaffiliated with and not endorsed by OpenAI.
