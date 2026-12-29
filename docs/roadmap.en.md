# DexGraft roadmap

[Home](../README.en.md) · [简体中文](roadmap.zh-CN.md) · [Gallery](showcase.en.md) · [Public releases](https://github.com/GavinYeow123/DexGraft/releases)

## Windows x64 stable release

**[v1.16.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.16.0) is the stable Windows x64 release** with Setup and portable editions. Versions v1.13.0 through v1.15.1 can use an adapter update. Earlier versions also update native components. Updaters from v1.5.3 through v1.12.1 prefer signed components and can reuse a verified runtime. If components are missing, they can use the full package. Public beta.3, beta.5 and stable versions from v1.0.0 through v1.5.2 use the full package for their edition. Fresh installations default to Stable. Upgrades retain saved update preferences. [Upgrade and rollback guide](../README.en.md#updating-dexgraft)

<details>
<summary>Earlier releases</summary>

| Version | Milestone |
| --- | --- |
| [beta](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta) | First public context, usage, turn timing, model cache and quota views. |
| [beta.1](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.1) | Restore enhancements after a Codex update. |
| [beta.2](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) | Simpler first launch with stats and access enabled on new installs. Existing choices carry over. |
| [beta.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.3) | Two update channels, signed manifests, installation on the next launch and rollback. |
| [beta.5](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5) | Improved startup, update recovery, usage attribution, keyboard navigation and localized export fields. The beta.4 tag shipped no public installers. |
| [v1.0.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0) | First stable release with context categories, quota charts, heatmap drill-down, three speed modes, bilingual exports and update recovery. |

</details>

## v1.16.0 · Weekly quota comparisons and request analysis

[Release notes](release-v1.16.0.md#english) · Compare two cycles at the same elapsed time or quota usage, then inspect requests for the full cycle. Request analysis groups usage by chat or turn and shows an execution timeline. The separate Session analysis tab has been removed.

## v1.15.1 · Faster overview and quota loading

[Release notes](release-v1.15.1.md#english) · Overview, quota trends and weekly reviews read eligible local files in parallel. The active chat and sidebar update first when you switch conversations. Scan scope and cache retention stay the same.

## v1.15.0 · Background quota review and local cache

[Release notes](release-v1.15.0.md#english) · Review appears directly in Account quota. Scans continue after you close the panel. Verified chats in the same account can reuse unchanged records after a restart.

## v1.14.0 · Weekly quota review

[Release notes](release-v1.14.0.md#english) · Compare actual quota windows and label early resets. Overview now streams up to 1 GiB per part.

## v1.13.0 · Signed update groups and direct upgrades

[Release notes](release-v1.13.0.md#english) · When a newer adapter uses the same native version, the updater checks local files against a signed index and downloads only missing or changed groups. Views still load from local files. The current and previous versions each have a complete local copy for offline rollback. If you have updated online, use **About & updates** to upgrade or roll back. [How verification works (Chinese)](adapter-bundles.md)

## v1.12.1 · On-demand quota charts and request history

[Release notes](release-v1.12.1.md#english) · Each view loads locally on first use and offers a retry if loading fails. Reopening a view reuses the code until the add-on reloads. The [module guide (Chinese)](render-capacity.md) explains how to check the size of the initial view, individual modules and updates for older clients.

An isolated browser test compared the [renderer change](https://github.com/GavinYeow123/DexGraft/commit/855231b479a01098cd211a904c719643286de550) with v1.12.0. The median size of the initial mount request fell by 4.83%. Startup still checks every script. Median time from those checks to the first heartbeat rose by about 1.9 ms. Opening the chart or table for the first time took about 2.2 ms and 1.8 ms longer, respectively. Each version ran 21 times with synthetic sessions, excluding Codex startup and real log reads.

## v1.12.0 · Subagent details, usage trends and settings

[Release notes](release-v1.12.0.md#english) · Inspect failures first and focus a subagent for its model, activity and usage. Review context trends and compaction changes. Compare final replies with full turns, trace usage peaks to itemized requests and compare quota to last week. Change language in Display and undo preference group resets.

## v1.11.0 · Sections, model rates and turn speed

[Release notes](release-v1.11.0.md#english) · Compare usage across projects by Codex section. Browse all model rates and identify built-in rates used for missing online entries. The composer shows elapsed time followed by the turn average. Select it to inspect reply and tool timing.

## v1.10.0 · Desktop views and update controls

[Release notes](release-v1.10.0.md#english) · Light and dark panels share card and switch styles. Inspect one trend while the other three cards retain their totals. Request history separates matches from scan coverage. Click DexGraft in the sidebar for Overview and select Update at the top for About & updates. Track or cancel downloads there or in Maintenance.

## v1.9.0 · From usage peaks to requests

[Release notes](release-v1.9.0.md) · Inspect requests at a selected time and filter by main chat or subagent. Live, final reply and whole-turn speeds have distinct readings. Review modified preferences and keep independent currencies for budgets and fees.

## v1.8.1 · Linked readings and keyboard navigation

[Release notes](release-v1.8.1.md) · Compare four metrics at one instant. Sort request history by column and navigate rows by keyboard. Find settings directly and use the refined quota charts, compact views, Windows Setup and Maintenance.

## v1.8.0 · Popovers and settings

[Release notes](release-v1.8.0.md) · Inspect individual points in speed trends, expand context details and return to your selection. Settings previews the composer and supports undoable resets of search matches. Maintenance explains status, diagnostics and uninstall options.

## v1.7.5 · Keke companion

[Release notes](release-v1.7.5.md) · Added reading, note-taking, drink and checklist poses, plus yawns, naps and peekaboo.

## v1.6.0 · Interface and workflows

[Release notes](release-v1.6.0.md#english) · Project filters, request search, session views, exports, settings navigation and context-aware Maintenance actions.

## v1.5.5 · Update checks and reminders

[Release notes](release-v1.5.5.md#english) · Opening About & updates or switching channels refreshes the result when automatic checks are enabled. Versions 1.5.3 and 1.5.4 can use a signed adapter update.

## v1.5.4 · Compressed history

[Release notes](release-v1.5.4.md#english) · Overview reads compressed logs and large parts. Version 1.5.3 can use the adapter update.

## v1.5.3 · Background updates

[Release notes](release-v1.5.3.md#english) · Compatible updates can switch workers in the current window and reuse a matching Node runtime. Upgrading to this release requires one full restart.

## v1.5.2 · Segmented conversations

[Release notes](release-v1.5.2.md#english) · Follow log rotation and deduplicate responses across segments. Request history moves next to Overview.

## v1.5.1 · Request history and Codex 26.1215 compatibility

[Release notes](release-v1.5.1.md#english) · [Request history and local data](../PRIVACY.md#privacy-and-local-data)

- Filter up to 200 recent completed responses with usage records by model in **Settings → Request history**. Check tokens and any returned model or backend fingerprint. Reroute notices identify a turn in the current session.
- Restored subagent groups and elapsed time in the right summary and playful phrases during ongoing thinking. Tool progress, timers and approval prompts retain their original text.
- Upgrades from v1.5.0 require a full package. Product 1.5.1 uses adapter 0.20.1 and native build 0.15.0.20. Rolling back to v1.5.0 can keep v1.5 preferences.

## v1.5.0 · Project usage, budget alerts and chat presets

[Release notes](release-v1.5.0.md#english) · [Browse isolated examples](showcase.en.md) · [Review local data and rollback precautions](../PRIVACY.md#privacy-and-local-data)

- **Find settings** with grouped controls, consistent selectors and light and dark themes. Switch between Classic blue and DexGraft violet. Sticky save bars keep chat and privacy actions visible. Correct invalid playful phrases without losing the draft.
- **Configure chats** using Light, Balanced or Parallel presets. Each fills a draft. The auto-compaction threshold is independent of context capacity and requires CLI support. Saving checks the revision and reads back the result.
- **Inspect a turn** with Latest, Turn and Session usage, cache and Copy `/compact`. Speed shows the reasoning share of output and available first-token, tool and remaining time. Overlaps are flagged. Optional in-page shortcuts start off.
- **Review usage** for this month or custom dates against a previous period. Delta badges and the three biggest token changes by model help explain shifts. Model segments highlight their rows. Compare projects by workspace. JSON and CSV use anonymous numbers. Markdown briefs omit folder names.
- **Manage quota and alerts** with suggested daily limits and a link from daily usage to that day in Overview. Daily, weekly and monthly budgets show progress in matching periods. Compare API estimates with an optional monthly fee. Long-turn alerts start off, require output speed and can play a locally generated chime.
- **Navigate and maintain** with sidebar copy actions, context percentages on hover and grouped subagents linked to native details. Windows Maintenance separates status cards, routine actions and recovery.
- **Upgrading from v1.4.1 requires a full package.** Product 1.5.0 uses adapter 0.20.0 and native file version 0.15.0.19. Before rollback, export preferences, reset new options to defaults and wait for the save.

## v1.4.1 · Period comparisons and shortcuts

- Right-click DexGraft for quick access to quota and settings. Compare periods in Overview and copy `/compact` when context runs low.
- Check user values against resolved settings and the reported context capacity. Keep drafts across settings categories and review privacy changes before saving.
- Cancel queued installs before switching. Improved rollback protection, navigation recovery, CLI checks and dynamic estimates.
- Upgrading from v1.4.0 requires a full package. Product 1.4.1 uses adapter 0.19.1 and native build 0.15.0.18.

## v1.4.0 · Chat settings and dynamic speed

- Set the user-level context window and concurrent subagent limit per chat in **Settings → Chats**. Clear either field and save to restore its default.
- Context and speed appear after the first message in a main Codex chat. View quota from the sidebar. With **Analyze context composition** enabled, dynamic speed estimates visible reply growth over the last 3 seconds.
- Refresh API prices from the updated OpenAI table. DexGraft can reconnect after a verified Codex update restart that preserves the original debugging port. Ordinary restarts still require manual recovery.
- Upgrading from v1.3.1 requires a full package. Product 1.4.0 uses adapter 0.19.0 and native file version 0.15.0.17.

## v1.3.1 · Composer compatibility

- Keep context, speed and quota indicators in the composer when the approval mode changes or the permission menu has its own wrapper.
- Wait briefly for the model picker when switching chats so the quota indicator can appear beside it without jumping across the toolbar.

## What changed in v1.3.0

- In **Overview**, hover to preview a day or click to keep it selected. Compare tokens, responses, output or cost by session type, model or effort for that day or the full period. **View day** opens the details. Returning restores the previous filters and scroll position.
- **Charts** adapt to the range. The last seven days use daily bars, the last 30 days use a calendar and longer ranges use a compact heatmap or monthly bars. A single day can show 15-minute intervals when available.
- The **composer speed** reading drops `≈`. Hover to see when the current turn is an estimate. The calculation is unchanged.
- **Upgrading from v1.2.0 requires a full package.** Finish tasks, fully quit Codex and its tray process, then use the enhanced launcher. Setup supports in-place upgrades from and rollback to v1.2.0. Product 1.3.0 uses adapter 0.18.0 and native file version 0.15.0.15.

## What changed in v1.2.0

- The right summary groups subagents by status, shows elapsed time and links to native details. Playful thinking now defaults to on and respects saved opt-outs.
- When the **Update** badge appears, select DexGraft in the sidebar to open **About & updates**. Checks run about every 12 hours by default. Enable automatic updates or choose downloads only.
- **Upgrading to v1.2.0 requires the full package.** Finish tasks, fully quit Codex and the tray process, then use the enhanced launcher. Once installed, DexGraft can try to apply future compatible signed adapter updates within the same major version when the panel closes.
- Setup adds in-place upgrades from and rollback to v1.1.0. Product 1.2.0 uses adapter 0.17.0 and native file version 0.15.0.14.
- The release workflow runs isolated checks in parallel, skips duplicate tests and verifies main branch results and public assets against the intended commit.

## What changed in v1.1.0

| Area | What to look for |
| --- | --- |
| Runtime | Open the speed popover for the current or last turn and total main session runtime. Overlaps count once and gaps between turns are excluded. Tool time, time to first token and sample counts appear when available. You can check session times through the official local CLI. |
| Account quota | The quota ring sits beside the model picker when space allows. Weekly and five-hour charts open on this cycle. Gaps break the line and unchanged readings show their observed span. Manual refresh can show available resets. Expiry requires a separate check. Open official analytics in your browser from quota details. |
| Overview | Filters update the count of distinct active main sessions. Switch from the heatmap to Daily breakdown to compare main sessions and subagents, models or effort levels. Cache and cost estimates include coverage information. |
| Context and speed | Changes in occupied tokens appear next to remaining space for consecutive paired responses with the same model and capacity. The custom marker is a reminder. Speed comparisons favor matching models, effort levels and timing methods. |
| Sidebar and agents | The entry aligns with native navigation. With cross-session access and subagents enabled, you can verify known relationships in the current session. |
| Setup and maintenance | Full Setup supports in-place upgrades from and rollback to v1.0.0. Existing R1 and beta paths remain available. Product 1.1.0 uses adapter 0.16.0 and native file version 0.15.0.13. |

## Live subagent status in the right panel

Expand Subagents in the Codex summary to see up to 12 verified direct subagents, with separate controls to collapse Running and Completed. If any task failed or was interrupted, the second group reads Finished and the affected rows retain their status. This requires cross-session access, Include subagents and Tokens and cache. You can turn the display off in Settings → Features.

Elapsed time freezes when the turn ends and restarts on a new turn. Hover over a time to check whether it comes from parent notifications. A dash means the timing is unknown. Rows show tool categories only when verified. After 15 minutes with no reliable updates, a running task shows an unknown status until a fresh update arrives. If the visible section is ambiguous, DexGraft leaves it alone.

Names follow Codex formatting. Avatars use the client's built-in images with initials as a fallback. Selecting a row opens the native list for the current conversation and opens details for a unique name and avatar match. Use the native list if names and avatars collide, the list is incomplete or the host layout changes.

Before rolling back to v1.1.0 or earlier, turn Live subagent status back on if disabled and let the save finish. Older builds may reject the new preference field.

## Playful thinking · Optional

This is on by default. Turn it off under **Settings → Playful thinking**. Saved opt-outs are preserved. If an older version left no record, the new default applies. Only the native “Thinking” or “正在思考” label changes. Tool activity, specific progress, timers and prompts keep their original text. If the current conversation or label structure is ambiguous, DexGraft leaves the display alone.

English and Simplified Chinese each have 64 phrases. The default follows the native label and changes every 4 seconds. Choose an interval from 2 to 15 seconds. Each conversation draws from its own shuffled list without repeats in a cycle. Preview a phrase, shuffle, add your own lines or use them alone. A blank list falls back to the built-ins. No model requests are made.

Older maintenance tools may reject the extra preferences file. Before rolling back to v1.0.0 or earlier, export your preferences, reset the Playful thinking group and wait for the save to finish.

## Ongoing priorities

- Check cold launches, tray exit, attachment after client updates and window scaling on authorized Windows desktops.
- Review redacted feedback on missing data, shared account directories, quota cycles, agent attribution and compatibility with localized export fields.
- Before each release, recheck upgrades and recovery for both editions, signed manifests, download links and release notes. Public releases define availability and supported platforms.

[Issues and ideas](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [Contribute](../CONTRIBUTING.md#english) · [Report security issues privately](../SECURITY.md#english)
