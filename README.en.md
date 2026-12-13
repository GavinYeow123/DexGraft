<p align="center">
  <img src="docs/brand/hero.svg" alt="DexGraft — Graft new capabilities onto Codex." width="100%">
</p>

<p align="center"><a href="README.md">简体中文</a> &nbsp; | &nbsp; <strong>English</strong></p>

# DexGraft v1.0.0-beta.2

DexGraft adds usage views and optional controls to the Codex desktop app. Open the overview from the native sidebar or check context, tokens and speed next to the composer. Turn individual modules off in Settings.

**Unsigned Windows x64 public beta.** Testing used isolated automation. A live desktop acceptance pass was not performed. Enhanced startup opens a local debugging port that other programs on the machine may access. Local logs may contain chat text, and totals may span accounts. Read the [privacy notice](PRIVACY.md#privacy-and-local-data) first.

## Downloads

| File | Use |
| --- | --- |
| [Installer](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Setup-x64.exe) | Per-user installation with the runtime and Maintenance |
| [Portable ZIP](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Portable-x64.zip) | Extract into a separate, empty, writable folder. Read START-HERE.txt and run Launcher.exe |
| [Source ZIP](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/DexGraft-1.0.0-beta.2-Source.zip) | Source, build tools, test fixtures and license files |
| [SHA-256](https://github.com/GavinYeow123/DexGraft-Releases/releases/download/v1.0.0-beta.2/SHA256SUMS.txt) | Run `Get-FileHash -Algorithm SHA256 -LiteralPath '<downloaded file>'` in PowerShell and compare the matching entry |

[Release notes](https://github.com/GavinYeow123/DexGraft-Releases/releases/tag/v1.0.0-beta.2) · [Startup and recovery](native/START-HERE.txt) · [Report an issue](https://github.com/GavinYeow123/DexGraft-Releases/issues)

## Getting started

1. Run as a standard user. This build targets Windows x64 and the Microsoft Store OpenAI.Codex app after package checks. Windows PowerShell and .NET Framework 4.x are required. Node.js is included.
2. Wait for active tasks and quit the desktop app and tray completely. Choose either setup or portable. Keep system protections enabled.
3. Click **Install now** and open **Codex Powertools**. **Customize** offers sign-in startup, shortcut reuse, opening after setup and importing preferences. For portable use, extract the full archive into an empty writable folder and run Launcher.exe.
4. Statistics, composition estimates, cross-session access, quota alerts and on-demand price and exchange rate updates are enabled on first launch. Turn individual options off in **Settings → Features** or **Alerts**.
5. Change access, network, language and overview storage under **Settings → Privacy & data**. Retention defaults to seven days. Choose memory only, one, seven or 30 days and click **Save choices**.

## When DexGraft disappears after a Codex update

Codex can reopen after an update without the enhanced startup arguments. DexGraft briefly notifies you if it detects this transition. You can also recover if you missed the notice.

1. Open the **Codex Powertools** shortcut or the portable `Launcher.exe`. If Codex is closed, enhanced startup begins immediately.
2. If you see a **Retry** prompt, let tasks finish, quit Codex from the system tray, then choose **Retry**. If Maintenance shows an update disconnect, quit Codex and choose **Reconnect** there instead. While the app is running you stay in control of when to retry.
3. Check the sidebar or composer. Use **Refresh** in Maintenance to verify the connection and mount points. If safe mode is active, quit Codex completely before leaving safe mode in Maintenance.

DexGraft never stops the active client. Cancel leaves no pending restart. Read-only checks identified the update restart on Microsoft Store build `26.1209.5187.0`. Recovery was tested in isolation. Attachment to a live session on this build has yet to be verified.

## Recovery

Use Maintenance for safe mode, shortcut restoration or uninstall. Fully quit the app and tray to close the debugging port. Restore shortcuts before removing a portable copy.

The product version is 1.0.0-beta.2 and the native build is 0.15.0.8. The adapter and registration retain 0.15.0. The full installer supports upgrades from the original R1, v1.0.0-beta or v1.0.0-beta.1, and rollback with the matching original portable ZIP. Switching keeps general preferences and shortcuts and resets caches and software update options. In-place upgrades from both Beta builds keep saved privacy settings. Downgrades reset privacy settings and enable safe mode.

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
