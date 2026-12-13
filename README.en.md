<p align="center">
  <img src="docs/brand/hero.svg" alt="DexGraft — Graft new capabilities onto Codex." width="100%">
</p>

<p align="center"><a href="README.md">简体中文</a> &nbsp; | &nbsp; <strong>English</strong></p>

# DexGraft v1.0.0-beta.1

DexGraft adds usage views and optional controls to the Codex desktop app. Open the overview from the native sidebar or check context, tokens and speed next to the composer. Turn individual modules off in Settings.

**Unsigned Windows x64 public beta.** Testing used isolated automation. A live desktop acceptance pass was not performed. Enhanced startup opens a local debugging port that other programs on the machine may access. Local logs may contain chat text, and totals may span accounts. Read the [privacy notice](PRIVACY.md#privacy-and-local-data) first.

## Downloads

| File | Use |
| --- | --- |
| [Installer](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.1/DexGraft-1.0.0-beta.1-Setup-x64.exe) | Per-user installation with the runtime and Maintenance |
| [Portable ZIP](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.1/DexGraft-1.0.0-beta.1-Portable-x64.zip) | Extract into a separate, empty, writable folder. Read START-HERE.txt and run Launcher.exe |
| [Source ZIP](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.1/DexGraft-1.0.0-beta.1-Source.zip) | Source, build tools, test fixtures and license files |
| [SHA-256](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.1/SHA256SUMS.txt) | Run `Get-FileHash -Algorithm SHA256 -LiteralPath '<downloaded file>'` in PowerShell and compare the matching entry |

[Release notes](https://github.com/GavinYeow123/DexGraft-Releases/releases/tag/v1.0.0-beta.1) · [Startup and recovery](native/START-HERE.txt) · [Report an issue](https://github.com/GavinYeow123/DexGraft-Releases/issues)

## Getting started

1. Run as a standard user. This build targets Windows x64 and the Microsoft Store OpenAI.Codex app after package checks. Windows PowerShell and .NET Framework 4.x are required. Node.js is included.
2. Wait for active tasks and quit the desktop app and tray completely. Choose either setup or portable. Keep system protections enabled.
3. Start the enhanced entry and open DexGraft in the sidebar or by the composer. Choose English or 简体中文 and confirm your data preferences. Cross-session access, composition estimates, online pricing and disk snapshots are separate opt-ins.
4. Manage modules, export statistics or clear the overview cache in Settings. Snapshots stay in memory by default. Optional retention is 1, 7 or 30 days. Costs are estimates. Request streaming speed may be unavailable without reliable timing. Production automatic updates are disabled.

## When DexGraft disappears after a Codex update

Codex can reopen after an update without the enhanced startup arguments. DexGraft briefly notifies you if it detects this transition. You can also recover if you missed the notice.

1. Open the **Codex Powertools** shortcut or the portable `Launcher.exe`. If Codex is closed, enhanced startup begins immediately.
2. If you see a **Retry** prompt, let tasks finish, quit Codex from the system tray, then choose **Retry**. If Maintenance shows an update disconnect, quit Codex and choose **Reconnect** there instead. While the app is running you stay in control of when to retry.
3. Check the sidebar or composer. Use **Refresh** in Maintenance to verify the connection and mount points. If safe mode is active, quit Codex completely before leaving safe mode in Maintenance.

DexGraft never stops the active client. Cancel leaves no pending restart. Read-only checks identified the update restart on Microsoft Store build `26.1209.5187.0`. Recovery was tested in isolation. Attachment to a live session on this build has yet to be verified.

## Recovery

Use Maintenance for safe mode, shortcut restoration or uninstall. Fully quit the app and tray to close the debugging port. Restore shortcuts before removing a portable copy.

The product version is 1.0.0-beta.1. The native file version is 0.15.0.7. Legacy shortcuts keep the name Codex Powertools and the adapter and registration retain 0.15.0. Use the full installer to upgrade from the original R1 or v1.0.0-beta, or select the corresponding original portable ZIP in this installer to roll back. Switching keeps preferences and shortcuts, resets caches, privacy choices and update options, and enables safe mode on rollback.

Never overwrite previews or merge program folders. After an interruption preserve all folders, records and locks. Reopen the same installer and choose **Verify and resume**. If only preparation was interrupted, follow the prompt to start the switch again.

## Building from source

Use Windows x64, PowerShell 7.7, Node.js 24.19.0 x64, .NET Framework 4.x and Chrome or Edge. The build verifies the Node executable digest. Extract the source ZIP into a fresh `work/source` directory and run from the root containing `scripts`. Keep Git metadata, installations and personal data out of the review copy.

```powershell
pwsh -NoProfile -File scripts/build.ps1 -Destination ../build-beta
pwsh -NoProfile -File scripts/review.ps1
```

Review covers independent builds, extraction, synthetic browser tests, isolated installation checks and temporary signing tests. Historical checks require the matching archives and are marked as incomplete when absent. Never distribute test signing assets. Please redact reports. Do not upload chats, logs, credentials or installation folders.

## Acknowledgements

Thank you to WhiteBr1ck and the [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) contributors. Their sidebar entry, usage panels and statistics displays informed the design of DexGraft. We also adapted speed sampling and outlier filtering rules, along with styles that keep live readings at a stable width. We retain the upstream [copyright notice and MIT license](licenses/agy-powertools-LICENSE.txt).

DexGraft is an independent third-party project. It is not affiliated with or endorsed by OpenAI.

## License and privacy

Original DexGraft code is licensed under the [MIT License](LICENSE). Copyright © 2026 GavinYeow123. Third-party components retain their own terms and attribution. See [Third-party notices](THIRD_PARTY_NOTICES.md).
