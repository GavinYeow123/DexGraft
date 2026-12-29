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
  <strong>See output speed, remaining context and turn duration in the Codex composer.</strong><br>
  Check weekly quota from the sidebar.<br>
  Focus a subagent in the right sidebar to inspect its model, activity and usage.
</p>

<p align="center">
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Setup-x64.exe"><strong>Download Setup · EXE</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Portable-x64.zip"><strong>Download portable · ZIP</strong></a>　·　
  <a href="https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/SHA256SUMS.txt">SHA-256</a>　·　
  <a href="docs/showcase.en.md#quick-tour">Quick tour</a>
</p>

<p align="center">Stable release <a href="https://github.com/GavinYeow123/DexGraft/releases/tag/v1.16.0">v1.16.0</a> · <a href="docs/release-v1.16.0.md#english">What’s new</a> · The gallery uses synthetic data and predates this update.</p>

<p align="center">
  <a href="docs/showcase.en.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="docs/showcase/preview/en-US/light/hero.png">
      <img src="docs/showcase/preview/en-US/dark/hero.png" alt="Device usage, budget and daily trends with synthetic data" width="100%">
    </picture>
  </a>
</p>

**Faster local statistics.** Overview, quota trends and weekly reviews read eligible local files in parallel. The active chat and sidebar update first when you switch conversations. Scan scope and cache retention stay the same.

**Review scans and cache.** Open **Account quota**. Verified chats for the same account and user share results. In **Settings → Privacy & data → Overview and review cache**, choose 1, 7 (default) or 30 days to reuse unchanged files after a restart. Choose **Memory only** to avoid disk storage. On Home, DexGraft checks the default CLI identity to show recent local records before you send a message. If verification fails, you can still refresh quota online. The review appears below the trend chart with file progress. You can switch tabs, close the panel or minimize the window while the scan runs. Return to see the result. Reload reuses unchanged records. Compare local totals, the same elapsed time or the same share of weekly usage. Inspect projects, sections, models, effort or anonymous chats. You can save a local label when the cause of an early reset is unclear.

**On-demand views.** DexGraft loads the quota chart, weekly review and request analysis from your device the first time you open each view. If loading fails, select **Loading failed. Retry** in the same view. Reopening a view reuses its code until the add-on reloads.

**Weekly quota review.** Open **Account quota** and select **Weekly quota review**. **Compare** selects the longest of 12, 24 or 48 hours for which both cycles have quota readings and local activity on the same plan. Otherwise it shows cycle totals. You can also choose cycle totals or the first reading at 10%, 50% or 80% usage. **Breakdown** covers the entire selected cycle. In **Past cycles**, select a reference, swap cycles or export the totals. Expand the reset cause to review the evidence and edit its local label.

**Request analysis.** The separate **Session analysis** tab has been removed. Open DexGraft from the sidebar and select **Request analysis** to group usage by chat or turn, or choose **Individual requests**. Select a chip under **Worth a look** to inspect high usage, unusual response counts, hit rate drops or uncached input spikes. Select it again to clear it. Expand a row to open its execution timeline. A unique, visible main chat in the native sidebar can be opened directly. Choose **All cycle requests** in the weekly quota review to inspect matching activity for the verified account and user. Observed quota changes cannot be allocated to individual requests.

**Overview and requests.** Hover over a trend to see its value at a point in time. The other three cards keep their totals visible and mark the same moment. Select a day or a 15-minute interval and choose **View requests** to inspect matches across the authorized scan. Request analysis ranks chats and native turns by token usage. Filter by date or sort by uncached input. The view separates the match count from scan coverage. Sort by time, input, hit rate or cost using column headers or the compact menu in narrow windows. Press `/` to search, arrow keys to navigate, Enter to expand a record and Esc to collapse it.

**Subagents.** The right sidebar groups failures and interruptions together and shows how many tasks are waiting. Hover over a row or focus it with the keyboard to inspect the latest recorded activity, model and usage.

**Speed and context.** Select the speed reading to compare full turns with final replies or review previous turns at the same model and effort. Open the context ring and select the used percentage for a history of window usage. Return from details in the same session to keep your selected reading and expanded sections.

**Keke** rests on the upper-right edge of the main Codex composer. In an empty new chat she stays idle locally. She reads, takes notes, sips a drink and checks off items while working. When idle, she may yawn or nap. Gently pat her head three times to play peekaboo. She raises her hand when she needs your attention. She is on by default. Disable her or reduce motion under **Settings → Personalization**. Keke can stay idle locally when the main switch is on and the other readers are off.

## Feature guide

[Browse the gallery](docs/showcase.en.md) · [See release history and plans](docs/roadmap.en.md)

**Upgrade support** covers the three most recent stable predecessors and one representative per native generation. Older installations can still try the updater. If direct upgrades are unavailable, export your preferences under Settings → Maintenance, back them up and quit Codex and its tray process. Uninstall and reinstall the latest setup edition, or extract the portable edition to a new folder and keep the old one. Cached data may be lost. Keep the original installation intact if signature verification fails or recovery is pending.

**Updating from v1.13.0 through v1.15.1?** Check **Settings → About & updates**. Both editions reuse the native program and download only the signed groups needed for the new adapter.

**Updating from v1.12.1 or an earlier supported version?** Go directly to v1.16.0 in **Settings → About & updates**. The first upgrade also updates the native components. The updater selects signed components or the full package for your edition. If prompted to restart, finish your tasks, fully quit Codex and its tray process, then use the enhanced launcher.

| Question | Where to look |
| --- | --- |
| Where can I find a setting? | Select the settings icon at the top of a popover to jump to speed mode or ring diameter under **Display**. Change a warning or critical threshold to preview the ring at that percentage. Set notification thresholds under Alerts. Combine **Modified only** with search to compare current and default general preferences. Reset matching preferences by category and undo the reset. Amounts reset together with their currencies. Retry a failed save from the affected screen. |
| How do I jump to quota or settings? | Right-click DexGraft or focus it and press Shift+F10. Choose Overview, Request analysis, Account quota or Settings. You can also copy a session summary or `/compact`. Clicking the sidebar entry always toggles Overview. Use the Update button at the top or Settings → About & updates to check versions. With cross-session access, hover over or focus a thread to see model and effort. Enable hover context usage and the context ring to see the percentage. |
| Has usage changed? | In Overview, compare today, yesterday, the last 24 hours, 3, 7 or 30 days, this week, this month or custom dates with the previous period at the same point. Expand the six metrics or select one of the three largest model changes to filter both periods. Both periods share filters and prices. Incomplete coverage suppresses changes. JSON and CSV keep the current period only. |
| Where can I check model prices? | In **Overview → API estimate → Price details**, choose **All model rates** to view the full price list without changing filters or totals. Each response uses [OpenAI Standard text prices](https://developers.openai.com/api/docs/pricing/). An asterisk marks a built-in rate for a model omitted from an online price list, including older models. Responses missing a required price or token count are excluded. Model availability depends on account access. |
| How fast is the reply? How long did the turn take? | In a main chat, Dynamic shows one reading beside the composer. Elapsed time (`4s` or `1:23`) gives way to the turn average (`26.0 tok/s`) at the first usage report. The rate updates with each report and settles on the full turn average at completion. Hover to see how long ago usage was reported. Select the reading for first-token delay, time until the final reply began and the reply average. When DexGraft can verify active tools, the popover times the longest-running one. Open **Time & reasoning** or **Speed details** for total runtime, tool time and reasoning share. Total runtime counts overlaps once and excludes idle gaps and separate subagent runtimes. |
| How much context is left? | Open the ring to see occupancy, remaining space and changes between consecutive paired responses with the same model and capacity. Select the change to inspect category estimates. Category shares use occupied space. Cache hits use the input for Latest, Turn or Session. Select the hit rate to expand usage details. Open **Compactions** for the recorded method and net change. A dash marks missing or incomparable readings. The alert line does not trigger compaction. With paired usage records you can copy `/compact` and send it yourself. |
| Will my quota last until reset? | Open DexGraft in the sidebar and select **Account quota**. Both weekly and five-hour views open on the current cycle. For a weekly window, choose the last 24 hours or daily usage. The five-hour window also shows the last hour. When both adjacent weeks have confirmed start times, the comparison uses the closest reading within 30 minutes of the same point last week. The weekly view suggests a daily limit when enough observations show fast spending. Open a day in Overview from the daily chart. The weekly usage link includes its dates and data source. |
| When did usage spike? | Choose a metric and select **Go to peak**. Ties select the latest interval. Hover or use the arrow keys to preview values and click to pin. Double-click a populated date, press Shift+Enter or choose **View day** to switch between hourly and 15-minute intervals. The first day of a weekly quota window and the first and last months of a custom range respect their original boundaries. Choose **View full day** to expand a partial day. Press Esc to return one level. |
| Which models, sections and projects were active on a given day? | Select a date and switch the breakdown from **Full period** to **Selected date**. Click another date to update the breakdown. Totals and exports still cover the full period. Active main chats are counted once per filtered selection. Find section, project and session type under **More filters** or **Filters** in narrow windows. Request analysis inherits section and project filters. Reselect them if the snapshot expires. Current chat requests exclude subagents. |
| Why does the budget differ from filtered costs? | With a model or effort selected, the budget shows progress across the period and source, plus the selection’s share. When the total is unavailable for a project, section or session type filter, only its contribution is shown. The API estimate card identifies partial pricing and shows how many responses have a price. |
| How much did each Codex section use? | In **Overview → Device**, select **Usage by section**. Choose a row or use **All sections** to filter trends, active main chats, hit rate and API estimates for both periods. Combine this with project, model and effort filters. Historical usage and subagents follow the main chat’s current section. Requires cross-session access and a verifiable local assignment. |
| Which project used the most? | In the **Device** overview, select **Usage by project**. Sort by tokens, API estimate or hit rate. Hover over or focus a segment to highlight its row. Use ⓘ for details. Select a project to filter both periods and remove its chip to clear the filter. Folder names appear locally when safe. Exports use anonymous numbers. |
| When can I get an alert? | Set a budget and currency under **Settings → Alerts** and a monthly fee and currency under **Display**. Press Enter or leave the input to save. Both keep their own amounts and currencies when the report currency changes. With online pricing enabled, a CNY budget or fee can fetch an exchange rate even for a USD report. See **Price details** for the date and update status. Open the matching period in Overview from Alerts. Viewing Today, This week (from Monday) or This month can trigger an alert for that local calendar period. Rolling 7 and 30 days are for reference only. Alerts require any applicable exchange rate. Long-turn alerts are off by default and require output speed. Completion, failure or interruption can trigger an in-window notice and optional offline chime. |
| How do I keep a notice on screen? | Hover over it or move keyboard focus to it to pause its 6.5-second timer. It resumes when you leave. Dismiss notices individually or select a message with an arrow to view the related page. A notice never starts compaction, runs the CLI or installs an update. |
| How do I compare speeds across turns? | Choose Dynamic, Same-model history or Last turn in the speed popover. The composer follows your choice. With enough samples, switch between full-turn speed, final-reply speed and cache hits across 12 or 24 turns. Click to pin a point, use the arrow keys to inspect other turns and press Esc to unpin. |
| How can I trace a usage spike? | In **Request analysis → Individual requests**, choose the current session and sort by cost or total tokens. You can also pin an interval in Overview and choose **View requests**. Return to Overview to see the pinned interval. |
| Which model did a request use? | Open **Request analysis** next to **Overview**. Choose **Individual requests** to see usage records in the current session or across permitted local sessions. Search configured, requested or returned models and fingerprints. Filter by model, effort, main session or subagent, model evidence or unpriced status. Totals cover all matching pages. Hit rate is weighted by input tokens and the estimate includes only priced requests. Sort by time, cost, input, output, total tokens or hit rate. Choose 12, 25 or 50 rows per page. With a row focused, use Page Up and Page Down to change pages. Expand it for model details, token usage and itemized API estimates or copy its statistics as JSON. Returned models, backend fingerprints and turn-level reroute notices appear only when available. These signals alone cannot verify which model served a particular request. |
| Which agent is still running? | The right sidebar checks up to 12 direct subagents, prioritizing active tasks, then known failures and interruptions. The enhanced list puts issues first, counts waiting tasks under In progress and shows turn duration. In mixed lists, three or more successes collapse by default. Select a heading to change the fold for this chat. Over-limit and unverified counts appear separately. Native rows show status in place. Expand the read-only summary for unmatched entries. Select an available row to open native details only on a unique match. Requires cross-session access and **Include subagents**, **Tokens and cache** and **Live subagent status** in Settings → Features. |
| Which model and how many tokens did a subagent use? | Hover over an enhanced row or press Tab to focus it. Uniquely matched native rows also support this view. The popover distinguishes the assigned model from the latest response model and shows reasoning effort, the latest recorded event time and the subagent’s own cumulative tokens. Enable **Context ring by the composer** for window usage. Prior readings, missing data and partial totals are labeled separately. |
| How can I share the same figures twice? | In **Overview**, download JSON or CSV directly, or open a preview. The preview freezes the data and filters while you switch field languages, copy or save. You can also copy a Markdown brief with changes since the previous period. Manage **Include subagents** in Settings → Features. Temporarily filter Overview to the main chat or its subagents. Exports follow that filter. |
| Can I change the “Thinking” label? | Playful thinking is on by default. Turn it off in **Settings → Personalization**. Choose English, Chinese or custom phrases. Specific progress, timers and prompts stay visible. Pressing Esc saves valid custom phrases before closing. |
| How do I set the context window and subagent limit? | Under **Settings → Chats**, enter a context size in tokens supported by your model and the maximum number of open subagents per chat, excluding the primary agent. Select **Save to Codex**. Three presets fill in the draft and preserve your manual threshold. Expand **Common values** for individual presets. If it exceeds the window, you can adjust it separately. If the current CLI supports it, you can also set a separate auto-compaction threshold. Clear a field and save to remove its user override. Check the resolved values and the latest reported context capacity. Drafts survive category changes. When closing the main panel, choose whether to keep editing or discard the draft. These are Codex user settings. Restart Codex and start a new chat. Project and model limits still apply. |
| Can I open panels from the keyboard? | **In-page shortcuts** are off by default. Enable them under Settings → Features. Outside text fields and in a verified main Codex composer, use Alt+Shift+G for Overview or Alt+Shift+Q for Account quota. In chats with messages, use Alt+Shift+C for Context or Alt+Shift+S for Output speed. Shortcuts pause during text composition, in other editors and in host dialogs. Closing the panel restores your selection if the conversation, composer and draft are unchanged. |
| Where do I manage access and updates? | Search Settings, discard pending privacy changes or choose an update channel. After an interrupted update, Maintenance, Launcher or Setup can guide you through verification and recovery. |

## Download and get started

[Release notes](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.16.0) · [Matching source ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.16.0/DexGraft-1.16.0-Source.zip) · [Installation and recovery](native/START-HERE.txt) · [Privacy](PRIVACY.md#privacy-and-local-data)

1. Use a standard Windows x64 account with the Microsoft Store OpenAI.Codex package, Windows PowerShell and .NET Framework 4.x. DexGraft checks the app’s identity. Both editions include Node.js.
2. In the download folder, run the command below. For portable use, substitute the ZIP filename. Compare the result with the matching SHA-256 entry above. Finish your work and fully quit Codex, including the tray process. Review the local debugging port and data access notes below before your first enhanced launch.
3. **Setup** — Choose **Install now** and open **Codex Powertools** on the desktop. **Customize** lets you change startup options or import general preferences. **Portable** — Extract into a separate, empty, writable folder. Read `START-HERE.txt` and run `Launcher.exe`.
4. The initial language follows your system. Adjust **Features**, **Display** and **Alerts** in Settings. Save access and cache retention choices in **Privacy & data**. **Display → Interface language** uses your saved permissions. Resolve any pending edits when prompted.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\DexGraft-1.16.0-Setup-x64.exe
```

## Updating DexGraft

**Starting with beta.3**, both editions can check for updates in **Settings → About & updates**. Fresh v1.16.0 installations default to Stable, which accepts final releases only. Upgrades retain your saved channel and update preferences. Switching channels keeps your current version. By default, DexGraft checks roughly every 12 hours in the background. With automatic checks enabled, opening **About & updates** or changing channels also checks for updates, subject to the retry delay after a failed check. You can still check manually with automatic checks off. Automatic download and installation start off disabled.

**Upgrading from v1.5.3 through v1.12.1.** Both editions prefer signed components to update the native program and adapter together. The updater reuses a verified matching Node runtime. If components are unavailable, it can use the full package for your edition. DexGraft checks the Ed25519 manifest signature, file sizes and SHA-256 digests. If verification fails, keep your current installation intact and leave files in `online/` unopened.

**Upgrades from public beta.3, beta.5 or stable v1.0.0 through v1.5.2** use the full package for your edition. Select **Install on next launch**, finish your tasks, fully quit Codex and its tray process, then use the enhanced launcher.

Compatible versions can switch workers while Codex stays open. If the handoff is deferred, save your edits, then select **Retry now** in **About & updates** if available. If the issue persists, record the error code and follow the restart instructions above.

**Getting future updates after installing v1.16.0**

When a newer adapter uses the same native version, DexGraft checks local files against a signed index and downloads only missing or changed groups. Core code, on-demand views and Keke artwork can update independently. DexGraft rebuilds and verifies the complete version before switching. Opening a view never downloads code or images. Leave `.bin` files to the updater. [How verification works (Chinese)](docs/adapter-bundles.md)

- **Check for a new release.** When the **Update** badge appears to the right of DexGraft in the sidebar, open Overview and click **Update** at the top to see **About & updates**.
- **Cancel a download.** Track progress in **About & updates** or Windows Maintenance. Select **Cancel download** during a transfer to stop it. If installation is already scheduled, use **Cancel installation** instead.
- **Choose how to update.** Where supported, choose **Manual**, **Check only**, **Auto-download** or **Update automatically**. Downloads are verified. Automatic installation stays within one major version. Resuming a paused download leaves automatic installation off. Scheduled installations and rollbacks stay in place. Before switching starts, use **Cancel installation** to keep the verified download without installing. Canceling or rolling back pauses automatic installation of that release. You can retry manually. Rollbacks and active switches cannot be canceled.
- **Apply a compatible update.** After installing a signed, compatible update within the same major version, the update panel briefly offers cancellation, then closes automatically. Other panels and unsaved edits defer activation. DexGraft confirms the new version in the current enhanced window without restarting Codex. Migrating from v1.5.2 to the first handoff-capable release still requires one normal exit and enhanced launch.
- **Background component updates.** After migration, a same-major native update can switch workers when the signed release declares compatibility. DexGraft reuses matching local Node files. Enhancements briefly pause while Codex stays open. Success appears only after the replacement confirms it is running.
- **When a restart is needed.** New host flags, major version changes, rollbacks, busy maintenance tools or an unsafe transfer defer activation to the next enhanced launch. Once your tasks finish, fully quit Codex and the tray process, then use the enhanced launcher. If a previous version is available, schedule a restore from the same page.

<details>
<summary>Manual migration, compatibility and rollback</summary>

Beta.2 and earlier builds need one manual upgrade. Before using Setup, fully quit Codex, its tray process and Maintenance. The v1.16.0 installer supports in-place upgrades from original 0.15.0 R1, v1.0.0-beta, beta.1, beta.2, beta.3, beta.5 and all original stable builds from v1.0.0 through v1.12.1. It keeps general preferences, shortcuts and safe mode. Those beta and stable builds also retain saved privacy and update choices and eligible unexpired snapshots. R1 upgrades reset caches and update preferences and apply the new privacy defaults.

For a manual portable upgrade, export general preferences from **Settings → Maintenance** and restore managed shortcuts first. Extract the new copy into a fresh folder, launch it and import the preferences. Review privacy and update options separately. Keep the original folder intact.

Save a preference JSON file in **Settings → Maintenance** before rollback. Returning to any version from v1.9.0 through v1.12.1 preserves independent currencies for budgets and monthly fees. Versions up to v1.8.1 cannot read independent currencies and can pause statistics. Match the currency of each filled amount to the report currency, restore the default currency for each empty amount and wait for the save. Versions v1.7.1 through v1.12.1 can keep custom Keke preferences. Under **Settings → Personalization**, reset Keke size to Standard before rolling back to v1.7.0. For v1.6.2 or earlier, also turn Keke on and Reduce Keke motion off. Wait for the changes to save. Earlier versions may pause statistics with incompatible Keke preferences. You can keep compatible v1.5 preferences when returning to v1.5.0 through v1.12.1. **Before rolling back to v1.4.1 or earlier**, restore these defaults and wait for the save. Maintenance tools in those versions cannot manage `.runtime/ux-options.json`. Setup v1.16.0 blocks downgrades to them while that file remains. Rolling back or uninstalling keeps chat settings saved to Codex.

- Under **Features**, disable in-page shortcuts and enable context usage on sidebar hover.
- Under **Display**, choose Classic blue and clear the monthly fee.
- Under **Alerts**, set the budget period to daily and clear the amount before turning budget alerts off. Set the minimum duration to 60 seconds and enable the chime before turning long-turn alerts off.
- For v1.1.0 or earlier, also turn **Live subagent status** back on. For v1.0.0 or earlier, also search for **Playful thinking** under **Modified only** and reset the matches. Wait for the changes to save.

**Rollback after an online update.** If your copy has an online update history, especially when the native files and adapter come from different releases, use **About & updates** to upgrade or roll back. When available, you can restore the immediately preceding version offline on the next enhanced launch.

**Downgrading with Setup.** To return an installed copy to a supported original release through v1.12.1, open v1.16.0 Setup and select the original portable ZIP for that release. Restore English Start menu shortcuts in Maintenance first. This downgrade keeps general preferences and shortcuts, clears privacy settings, caches and update options, and enables safe mode. If interrupted, keep all folders, records and locks. Reopen the same installer and follow its verification prompts. See [START-HERE.txt](native/START-HERE.txt).

In Maintenance, **Start normally** skips enhancements for this launch. Under **Uninstall**, choose **Uninstall and keep preferences** or **Uninstall and delete settings**. Both restore shortcuts, remove caches and privacy choices, and keep chat settings written to Codex. **Cancel and return** or Esc leaves everything in place.

</details>

<details>
<summary>When DexGraft disappears after a Codex update</summary>

DexGraft checks for an update restart for up to 30 seconds after a connected Codex process exits. DexGraft verifies the new process and reconnects automatically if the updated client retains both the update marker and the original loopback debugging port. Manual recovery may be necessary if Windows reopens Codex in ordinary mode, the update takes too long, or verification fails.

Open **Codex Powertools** or the portable `Launcher.exe`. If prompted to retry, finish your work and fully quit the app and tray first. Maintenance also offers recovery after it detects a disconnected restart. Check the connection again and, if necessary, leave safe mode after quitting the client. DexGraft leaves active tasks running.

</details>

## Before you start and how to read the figures

| Topic | What to know |
| --- | --- |
| Scope and versions | DexGraft is an independent third-party project, unaffiliated with and not endorsed by OpenAI. It targets the Windows desktop package above. DexGraft v1.16.0 uses native file version 0.15.0.29 and adapter 0.31.0. The Windows uninstall entry and `installed.flag` retain 0.15.0 for compatibility. The executables have no Authenticode signature. Check file integrity and keep system protections enabled. |
| Debugging and exit | Use a trusted device. Other local software may read or control the page through the debugging port. Even after pausing stats or enabling safe mode, fully quit the client and tray process to close the port. Use Maintenance to restore shortcuts or uninstall. Restore managed shortcuts before removing a portable copy. |
| Default access | New installs enable stats, cross-session access, context analysis and on-demand price and exchange-rate updates. Local logs can include text and mix accounts sharing a directory. Overview and review snapshots omit conversation text and default to 7 days. Memory only, 1 day and 30 days are available. Manual quota checks and software updates have separate network access. |
| Context and agents | The latest report supplies the total. Category shares estimate used space. The parent window counts messages it receives from agents. Independent usage requires both cross-session access and **Include subagents**. Context shows up to 12 direct windows. Speed receives authorized numeric totals only. Overview and exports can include verified anonymous figures at every depth. |
| Speed and cache | The turn average divides cumulative output tokens, including reasoning, by the seconds from turn start to the latest usage report, including tool time and waits. You can verify past times with the local CLI. With **Analyze context composition** enabled, Dynamic checks the last 3 seconds of reply growth every 200 ms. It prefers native text updates for the same turn and message and falls back to visible text. The popover marks text estimates with ≈. Pauses and text sampling limits leave the turn rate intact. The separate final reply average divides that message’s native content token count by its duration. The count may include a closing marker. Cache hit rate uses comparable input only. Input coverage shows its share. |
| Quota and cost | Manual refresh uses the official CLI’s default account and keeps matching local history. Available resets appear when reported. Only **Check expiry** requests details. Official usage analytics opens in the default browser using its signed-in account. The browser, CLI and current session can use different accounts. Weekly forecasts and standard text API costs are estimates. Check your provider’s bill for actual charges. |

## Contribute

[Issues and ideas](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [Contributing and isolated tests](CONTRIBUTING.md#english) · [On-demand modules and size checks (Chinese)](docs/render-capacity.md) · [Code of conduct](CODE_OF_CONDUCT.md#english) · [Security reports](SECURITY.md#english) · [Roadmap](docs/roadmap.en.md)

Include only versions, redacted error codes and reproduction steps. Report vulnerabilities or data exposure privately. Builds use Node.js 24.19.0 x64, PowerShell 7.4+ and Chrome or Edge for testing. Run `pwsh -NoProfile -File scripts/review.ps1` from the root of a clean `work/source` copy for a full review. Historical migration checks require the corresponding older archives. Gallery media live separately in the Git repository.

Thanks to WhiteBr1ck and the [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) contributors for inspiring the sidebar, usage panels and statistics views. We adapted speed sampling, outlier filtering and fixed-width readings, retaining the [original copyright and MIT license](licenses/agy-powertools-LICENSE.txt).

© 2026 GavinYeow123 · [MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Privacy](PRIVACY.md#privacy-and-local-data)
