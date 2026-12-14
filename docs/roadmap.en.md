# DexGraft roadmap

[Home](../README.en.md) · [简体中文](roadmap.zh-CN.md) · [Gallery](showcase.en.md) · [Public releases](https://github.com/GavinYeow123/DexGraft/releases)

## Available now

**[v1.0.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0) is the stable Windows x64 release** with Setup and portable editions. Public beta.3 and beta.5 builds can download the full package through the updater. Fresh installations default to Stable. Upgrades retain saved update preferences. [Upgrade and rollback guide](../README.en.md#updating-dexgraft)

<details>
<summary>Earlier releases</summary>

| Version | Milestone |
| --- | --- |
| [beta](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta) | First public context, usage, turn timing, model cache and quota views. |
| [beta.1](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.1) | Restore enhancements after a Codex update. |
| [beta.2](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) | Simpler first launch with stats and access enabled on new installs. Existing choices carry over. |
| [beta.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.3) | Two update channels, signed manifests, installation on the next launch and rollback. |
| [beta.5](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5) | Improved startup, update recovery, usage attribution, keyboard navigation and localized export fields. The beta.4 tag shipped no public installers. |

</details>

## What changed in v1.0.0

The [bilingual gallery](showcase.en.md) uses isolated browser and WinForms views with synthetic data.

| Area | What to look for |
| --- | --- |
| Context | A 340 px popover ranks five categories by size. Check the threshold marker, `/compact` guidance, paired readings and separate agent windows. |
| Account quota | Two rings and selectable cards lead to cycle charts. Newer matching balances update the display. Local history and weekly usage retain their original matching precision. |
| Usage and exports | Fixed navigation, snapshots across pages, heatmap drill-down, consistent cards and cost estimates with pricing coverage. Export a frozen dataset with either language’s field names. |
| Speed and cache | Incremental model events with up to 20,000 hot entries, three speed modes, 12- or 24-turn charts and full-session switch comparisons. Turn timing cannot measure request streaming speed. |
| Sidebar, permissions and recovery | Hover for model and effort. Access controls distinguish direct agent windows, numeric speed summaries and anonymous usage at every depth. Discard privacy drafts, confirm installs and restores within a time limit, and use dark native dialogs for interrupted updates. |
| Project resources | Bilingual home pages, theme-aware captures, issue forms, contribution guide, code of conduct and pull request template. |

## In development · Playful thinking

Turn this on under **Settings → Playful thinking** in a development build. It starts off. Only the native “Thinking” or “正在思考” label changes. Tool activity, specific progress, timers and prompts keep their original text. If the current conversation or label structure is ambiguous, DexGraft leaves the display alone.

English and Simplified Chinese each have 64 phrases. The default follows the native label and changes every 4 seconds. Choose an interval from 2 to 15 seconds. Each conversation draws from its own shuffled list without repeats in a cycle. Preview a phrase, shuffle, add your own lines or use them alone. A blank list falls back to the built-ins. No model requests are made.

Older maintenance tools may reject the extra preferences file. Before rolling back, export your preferences, reset the Playful thinking group and wait for the save to finish.

## Ongoing priorities

- Check cold launches, tray exit, attachment after client updates and window scaling on authorized Windows desktops.
- Review redacted feedback on missing data, shared account directories, quota cycles, agent attribution and compatibility with localized export fields.
- Before each release, recheck upgrades and recovery for both editions, signed manifests, download links and release notes. Public releases define availability and supported platforms.

[Issues and ideas](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [Contribute](../CONTRIBUTING.md#english) · [Report security issues privately](../SECURITY.md#english)
