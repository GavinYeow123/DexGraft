<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/logo-light.svg">
    <img src="docs/brand/logo-dark.svg" width="38" align="absmiddle" alt="">
  </picture>
  DexGraft
</h1>

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="Latest stable release" src="https://img.shields.io/github/v/release/GavinYeow123/DexGraft?sort=date&amp;style=flat-square&amp;color=6256C6"></a>
  <a href="https://github.com/GavinYeow123/DexGraft/releases"><img alt="Downloads across all release assets" src="https://img.shields.io/github/downloads/GavinYeow123/DexGraft/total?style=flat-square&amp;color=2868B8"></a>
  <a href="native/START-HERE.txt"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-345783?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-197567?style=flat-square"></a>
</p>

<p align="center">
  <strong>See remaining context and session runtime in the Codex composer.</strong><br>
  Check weekly quota from the sidebar.<br>
  Open Overview from the sidebar to see usage by date and category.
</p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.5/DexGraft-1.7.5-Setup-x64.exe"><strong>Download Setup · EXE</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.5/DexGraft-1.7.5-Portable-x64.zip"><strong>Download portable · ZIP</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.5/SHA256SUMS.txt">SHA-256</a>　·　
  <a href="docs/showcase.en.md#quick-tour">Quick tour</a>
</p>

<p align="center">Stable release <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.7.5">v1.7.5</a> · <a href="docs/release-v1.7.5.md#english">What’s new</a> · The gallery shows v1.6.0 with synthetic data.</p>

<p align="center">
  <a href="docs/showcase.en.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="docs/showcase/preview/en-US/light/hero.png">
      <img src="docs/showcase/preview/en-US/dark/hero.png" alt="Device usage, budget and daily trends with synthetic data" width="100%">
    </picture>
  </a>
</p>

**Keke** rests on the upper-right edge of the main Codex composer after a conversation has messages. She reads, takes notes, sips a drink and checks off items while working. When idle, she may yawn or nap. Gently pat her head three times to play peekaboo. She raises her hand when she needs your attention. She is on by default. Disable her or reduce motion under **Settings → Features**.

## Feature guide

[Browse the gallery](docs/showcase.en.md) · [See release history and plans](docs/roadmap.en.md)

**This release updates native components.** Choose **Install on next launch** under **Settings → About & updates**. Finish your tasks, fully quit Codex and the tray process, then use the enhanced launcher.

| Question | Where to look |
| --- | --- |
| Where can I find a setting? | Browse grouped controls or search for a feature. Choose Classic blue or DexGraft violet in **Display**. Save bars for Chats and Privacy stay in view as you scroll, and drafts survive category changes. Maintenance now shows client, connection and attachment status on cards. |
| How do I jump to quota or settings? | Right-click DexGraft or focus it and press Shift+F10. Choose Overview, Request history, Current session, Account quota or Settings. You can also copy a session summary or `/compact`. Use Settings → About & updates, or click the sidebar entry when it has an update badge. With cross-session access, hover over or focus a thread to see model and effort. Enable hover context usage and the context ring to see the percentage. |
| Has usage changed? | In Overview, compare today, yesterday, the last 24 hours, 3, 7 or 30 days, this week, this month or custom dates with the previous period at the same point. Expand the six metrics or select one of the three largest model changes to filter both periods. Both periods share filters and prices. Incomplete coverage suppresses changes. JSON and CSV keep the current period only. |
| How long has this session run? | The context and speed indicators appear after the first message in a main Codex conversation. Select the speed reading for elapsed time this turn or the duration of the last turn, plus total runtime for the main session. Overlaps count once. Idle gaps between turns and separate subagent runtimes are excluded. The speed popover breaks down first-token wait, tool time and the remainder where measured, and shows the reasoning share of output. Model history shows samples and aggregates, with a labeled fallback when history is insufficient. The context and speed popovers let you copy a session summary, open enabled session details or model comparison, and go to Settings. |
| How much context is left? | Open the context ring on the left. A change appears beside the remaining space for consecutive paired responses with the same model and capacity. Choose Latest, Turn or Session for usage and cache. With paired usage records you can copy `/compact` even below the warning threshold. You decide when to send it. Select ⓘ for the estimation method or **Compactions** for before-and-after readings. |
| Will my quota last until reset? | Open DexGraft in the sidebar and select **Account quota**. Both weekly and five-hour views open on the current cycle. Use the last 24 hours or daily usage for the week, or the last hour for a five-hour window. The weekly view suggests a daily limit when enough observations show fast spending. Open a day in Overview from the daily chart. |
| When did usage spike? | Open DexGraft from the sidebar. Filter by time, model and effort. Hover or use the arrow keys for exact trend readings. Select a day to see usage by session type, model or effort. Double-click a day with data, press Shift+Enter or choose **View day** to inspect 15-minute intervals. Step through days or return to the previous range. Active main sessions are counted once per filtered selection. |
| Which project used the most? | In the **Device** overview, select **Usage by project**. Sort by tokens, API estimate or hit rate. Hover over or focus a segment to highlight its row. Use ⓘ for details. Select a project to filter both periods and remove its chip to clear the filter. Folder names appear locally when safe. Exports use anonymous numbers. |
| When can I get an alert? | Set a daily, weekly or monthly budget under **Settings → Alerts**. Open a matching Overview period for progress and a warning at the limit. Enter a monthly fee under **Display** to compare it with this month’s or the last 30 days’ API estimate. Switching currency keeps the entered numbers. Long-turn alerts are off by default and require output speed. Completion, failure or interruption can trigger an in-window notice and optional offline chime. |
| How do I keep a notice on screen? | Hover over it or move keyboard focus to it to pause its 6.5-second timer. It resumes when you leave. Dismiss notices individually or select a message with an arrow to view the related page. A notice never starts compaction, runs the CLI or installs an update. |
| What changed when I switched models? | Open **Current session → Compaction and speed** or the speed popover. Choose Dynamic, Same-model history or Last turn. Compare speed and cache hit rate across 12 or 24 turns. Open **Model and effort changes** for a one-line finding and five before-and-after metrics. The comparison spans the full session. |
| Which model did a request use? | Open **Request history** next to **Overview**. View the latest 200 usage records in the current session or across permitted local sessions. Search requested or returned models and fingerprints. Filter by evidence or subagent, then sort by time, cost, input or hit rate. Choose 12, 25 or 50 rows per page. Expand one row to inspect it or copy its statistics as JSON. Returned models, backend fingerprints and turn-level reroute notices appear only when available. These signals alone cannot verify which model served a particular request. |
| Which agent is still running? | The live summary shows up to 12 direct subagents. Counts over the limit and unverified entries appear separately at the bottom. View all opens the native list when it can be uniquely identified. Expand Running and Completed independently in the right summary. Select a subagent row to open its native details. Ambiguous matches stay in the native list. Requires cross-session access, Include subagents and Tokens and cache. Turn off Live subagent status in Settings → Features. |
| How can I share the same figures twice? | In **Overview** or **Current session → Usage details**, download JSON or CSV directly, or open a preview. The preview freezes the data and filters while you switch field languages, copy or save. Both pages can copy a Markdown brief. Overview can include changes since the previous period. The pages share the **Include subagents** setting. Full-turn speed and compaction cover only the current session. |
| Can I change the “Thinking” label? | Playful thinking is on by default. Turn it off in **Settings → Playful thinking**. Choose English, Chinese or custom phrases. Specific progress, timers and prompts stay visible. |
| How do I set the context window and subagent limit? | Under **Settings → Chats**, enter a context size in tokens supported by your model and the maximum number of open subagents per chat, excluding the primary agent. Select **Save to Codex**. Three presets fill in the draft and preserve your manual threshold. If it exceeds the window, you can adjust it separately. If the current CLI supports it, you can also set a separate auto-compaction threshold. Clear a field and save to remove its user override. Check the resolved values and the latest reported context capacity. Drafts survive category changes until you close the panel. These are Codex user settings. Restart Codex and start a new chat. Project and model limits still apply. |
| Can I open panels from the keyboard? | **In-page shortcuts** are off by default. Enable them under Settings → Features. Outside text fields and in a verified main Codex composer, use Alt+Shift+G for Overview or Alt+Shift+Q for Account quota. In chats with messages, use Alt+Shift+C for Context or Alt+Shift+S for Output speed. Shortcuts pause during text composition, in other editors and in host dialogs. Closing the panel restores your selection if the conversation, composer and draft are unchanged. |
| Where do I manage access and updates? | Search Settings, discard pending privacy changes or choose an update channel. After an interrupted update, Maintenance, Launcher or Setup can guide you through verification and recovery. |

## Download and get started

[Release notes](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.7.5) · [Matching source ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.5/DexGraft-1.7.5-Source.zip) · [Installation and recovery](native/START-HERE.txt) · [Privacy](PRIVACY.md#privacy-and-local-data)

1. Use a standard Windows x64 account with the Microsoft Store OpenAI.Codex package, Windows PowerShell and .NET Framework 4.x. DexGraft checks the app’s identity. Both editions include Node.js.
2. In the download folder, run the command below. For portable use, substitute the ZIP filename. Compare the result with the matching SHA-256 entry above. Finish your work and fully quit Codex, including the tray process. Review the local debugging port and data access notes below before your first enhanced launch.
3. **Setup** — Choose **Install now** and open **Codex Powertools** on the desktop. **Customize** lets you change startup options or import general preferences. **Portable** — Extract into a separate, empty, writable folder. Read `START-HERE.txt` and run `Launcher.exe`.
4. The initial language follows your system. Adjust **Features**, **Display** and **Alerts** in Settings. Use **Privacy & data** to change language, access or cache retention and save your choices.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\DexGraft-1.7.5-Setup-x64.exe
```

## Updating DexGraft

**Starting with beta.3**, both editions can check for updates in **Settings → About & updates**. Fresh v1.7.5 installations default to Stable, which accepts final releases only. Upgrades retain your saved channel and update preferences. Switching channels keeps your current version. By default, DexGraft checks roughly every 12 hours in the background. With automatic checks enabled, opening **About & updates** or changing channels also checks for updates, subject to the retry delay after a failed check. You can still check manually with automatic checks off. Automatic download and installation start off disabled.

DexGraft verifies the Ed25519 manifest signature, file size and SHA-256 digest. It selects a compatible adapter update, components or a full package for your edition. On v1.7.4, v1.7.3, v1.7.2, v1.7.1, v1.7.0 or v1.6.2, use **About & updates** for a signed adapter update in either edition. Native files stay in place. Upgrades from v1.6.1 or v1.6.0 include native components. Starting with v1.6.1, save your settings and select **Retry now** in About & Updates after a deferred handoff. On v1.6.1, v1.6.0, v1.5.5, v1.5.4 or v1.5.3, the updater can verify signed components and reuse the existing runtime. **Upgrades to v1.7.5 from v1.5.2, v1.5.1, v1.5.0, v1.4.1, v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0, public beta.3 or public beta.5 use the full package for your edition.** For a manual full-package update, choose **Install on next launch** in your current version. Finish your tasks, fully quit Codex and its tray process, then use the enhanced launcher.

**Keke artwork.** Updating from v1.7.4 automatically adds the new artwork. Direct updates from v1.6.2 through v1.7.3 use the five-image compatibility package and retain the earlier poses. Fresh Setup and portable downloads include all artwork.

**Getting future updates after installing v1.7.5**

- **Check for a new release.** When the **Update** badge appears to the right of DexGraft in the sidebar, click DexGraft to open **About & updates** directly.
- **Choose how to update.** Where supported, choose **Manual**, **Check only**, **Auto-download** or **Update automatically**. Downloads are verified. Automatic installation stays within one major version. Resuming a paused download leaves automatic installation off. Scheduled installations and rollbacks stay in place. Before switching starts, use **Cancel installation** to keep the verified download without installing. Canceling or rolling back pauses automatic installation of that release. You can retry manually. Rollbacks and active switches cannot be canceled.
- **Apply a compatible update.** After installing a signed, compatible update within the same major version, the update panel briefly offers cancellation, then closes automatically. Other panels and unsaved edits defer activation. DexGraft confirms the new version in the current enhanced window without restarting Codex. Migrating from v1.5.2 to the first handoff-capable release still requires one normal exit and enhanced launch.
- **Background component updates.** After migration, a same-major native update can switch workers when the signed release declares compatibility. DexGraft reuses matching local Node files. Enhancements briefly pause while Codex stays open. Success appears only after the replacement confirms it is running.
- **When a restart is needed.** New host flags, major version changes, rollbacks, busy maintenance tools or an unsafe transfer defer activation to the next enhanced launch. Once your tasks finish, fully quit Codex and the tray process, then use the enhanced launcher. If a previous version is available, schedule a restore from the same page.

<details>
<summary>Manual migration, compatibility and rollback</summary>

Beta.2 and earlier builds need one manual upgrade. Close Codex, the tray process and Maintenance. The v1.7.5 installer supports in-place upgrades from original 0.15.0 R1, v1.0.0-beta, beta.1, beta.2, beta.3, beta.5, v1.0.0, v1.1.0, v1.2.0, v1.3.0, v1.3.1, v1.4.0, v1.4.1, v1.5.0, v1.5.1, v1.5.2, v1.5.3, v1.5.4, v1.5.5, v1.6.0 and v1.6.1. It keeps general preferences, shortcuts and safe mode. Upgrades from v1.6.1, v1.6.0, v1.5.5, v1.5.4, v1.5.3, v1.5.2, v1.5.1, v1.5.0, v1.4.1, v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.0 and these betas also retain saved privacy and update choices and eligible unexpired snapshots. R1 upgrades reset caches and update preferences and apply the new privacy defaults.

For a manual portable upgrade, export general preferences from **Settings → Maintenance** and restore managed shortcuts first. Extract the new copy into a fresh folder, launch it and import the preferences. Review privacy and update options separately. Keep the original folder intact.

Export general preferences before rollback. Under Settings → Features, reset Keke size to Standard before rolling back to v1.7.0, and also turn Keke on and Reduce Keke motion off before rolling back to pre-Keke versions, then wait for the save. Earlier versions may pause statistics if they find custom Keke preferences. You can keep v1.5 preferences when returning to v1.6.1, v1.6.0, v1.5.5, v1.5.4, v1.5.3, v1.5.2, v1.5.1 or v1.5.0. **Before rolling back to v1.4.1 or earlier**, restore these defaults and wait for the save. Maintenance tools in those versions cannot manage `.runtime/ux-options.json`. Setup v1.7.5 blocks downgrades to them while that file remains. Rolling back or uninstalling keeps chat settings saved to Codex.

- Under **Features**, disable in-page shortcuts and enable context usage on sidebar hover.
- Under **Display**, choose Classic blue and clear the monthly fee.
- Under **Alerts**, set the budget period to daily and clear the amount before turning budget alerts off. Set the minimum duration to 60 seconds and enable the chime before turning long-turn alerts off.
- For v1.1.0 or earlier, also turn **Live subagent status** back on. For v1.0.0 or earlier, reset **Playful thinking** too. Wait for the changes to save.

To return to one of those versions through v1.7.5 Setup, select its original portable ZIP. Restore English Start menu shortcuts first. This downgrade keeps general preferences and shortcuts, clears privacy settings, caches and update options, and enables safe mode. In Maintenance, **Start normally** skips enhancements for this launch. When uninstalling, **Yes** keeps general preferences and removes caches and privacy choices. **No** also clears add-on settings. **Cancel** leaves everything in place. Chat settings written to Codex are retained. If interrupted, keep all folders, records and locks. Reopen the same installer and follow its verification prompts. See [START-HERE.txt](native/START-HERE.txt).

</details>

<details>
<summary>When DexGraft disappears after a Codex update</summary>

DexGraft checks for an update restart for up to 30 seconds after a connected Codex process exits. DexGraft verifies the new process and reconnects automatically if the updated client retains both the update marker and the original loopback debugging port. Manual recovery may be necessary if Windows reopens Codex in ordinary mode, the update takes too long, or verification fails.

Open **Codex Powertools** or the portable `Launcher.exe`. If prompted to retry, finish your work and fully quit the app and tray first. Maintenance also offers recovery after it detects a disconnected restart. Check the connection again and, if necessary, leave safe mode after quitting the client. DexGraft leaves active tasks running.

</details>

## Before you start and how to read the figures

| Topic | What to know |
| --- | --- |
| Scope and versions | DexGraft is an independent third-party project, unaffiliated with and not endorsed by OpenAI. It targets the Windows desktop package above. DexGraft v1.7.5 uses native file version 0.15.0.24 and adapter 0.22.5. The Windows uninstall entry and `installed.flag` retain 0.15.0 for compatibility. The executables have no Authenticode signature. Check file integrity and keep system protections enabled. |
| Debugging and exit | Use a trusted device. Other local software may read or control the page through the debugging port. Even after pausing stats or enabling safe mode, fully quit the client and tray process to close the port. Use Maintenance to restore shortcuts or uninstall. Restore managed shortcuts before removing a portable copy. |
| Default access | New installs enable stats, cross-session access, context analysis and on-demand price and exchange-rate updates. Local logs can include text and mix accounts sharing a directory. Overview snapshots omit conversation text and default to 7 days. Memory only, 1 day and 30 days are available. Manual quota checks and software updates have separate network access. |
| Context and agents | The latest report supplies the total. Category shares estimate used space. The parent window counts messages it receives from agents. Independent usage requires both cross-session access and **Include subagents**. Context shows up to 12 direct windows. Speed receives authorized numeric totals only. Overview, session details and exports can include verified anonymous figures at every depth. |
| Speed and cache | With **Analyze context composition** on, Dynamic estimates speed from visible reply growth over the last 3 seconds, checking the main chat every 400 ms while it runs. During pauses it shows the reported turn estimate or last turn average. Turn times include time to first token, reasoning, tools and waits. You can verify past times with the local CLI. Cache hit rate uses comparable input only. Input coverage shows its share. |
| Quota and cost | Manual refresh uses the official CLI’s default account and keeps matching local history. Available resets appear when reported. Only **Check expiry** requests details. Official usage analytics opens in the default browser using its signed-in account. The browser, CLI and current session can use different accounts. Weekly forecasts and standard text API costs are estimates. Check your provider’s bill for actual charges. |

## Contribute

[Issues and ideas](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [Contributing and isolated tests](CONTRIBUTING.md#english) · [Code of conduct](CODE_OF_CONDUCT.md#english) · [Security reports](SECURITY.md#english) · [Roadmap](docs/roadmap.en.md)

Include only versions, redacted error codes and reproduction steps. Report vulnerabilities or data exposure privately. Builds use Node.js 24.19.0 x64, PowerShell 7.4+ and Chrome or Edge for testing. Run `pwsh -NoProfile -File scripts/review.ps1` from the root of a clean `work/source` copy for a full review. Historical migration checks require the corresponding older archives. Gallery media live separately in the Git repository.

Thanks to WhiteBr1ck and the [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) contributors for inspiring the sidebar, usage panels and statistics views. We adapted speed sampling, outlier filtering and fixed-width readings, retaining the [original copyright and MIT license](licenses/agy-powertools-LICENSE.txt).

© 2026 GavinYeow123 · [MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Privacy](PRIVACY.md#privacy-and-local-data)
