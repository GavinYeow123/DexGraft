# DexGraft roadmap

[Home](../README.en.md) · [简体中文](roadmap.zh-CN.md) · [Gallery](showcase.en.md) · [Public releases](https://github.com/GavinYeow123/DexGraft/releases)

## Available now

**[v1.0.0-beta.5](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.5) is a Windows x64 prerelease** with Setup and portable editions. It improves startup, update recovery, usage attribution, keyboard navigation and localized export fields. Beta.3 users can get a full package through the Beta channel. The beta.4 tag shipped no public installers. [Upgrade and rollback guide](../README.en.md#updating-dexgraft)

<details>
<summary>Earlier releases</summary>

| Version | Milestone |
| --- | --- |
| [beta](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta) | First public context, usage, turn timing, model cache and quota views. |
| [beta.1](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.1) | Restore enhancements after a Codex update. |
| [beta.2](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.2) | Simpler first launch with stats and access enabled on new installs. Existing choices carry over. |
| [beta.3](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.0.0-beta.3) | Two update channels, signed manifests, installation on the next launch and rollback. |

</details>

## Implemented in development

These changes came after the public beta.5 build and await a new release. The [bilingual gallery](showcase.en.md) uses isolated components and synthetic data.

| Area | What to look for |
| --- | --- |
| Context | A 340 px popover ranks five categories by size. Check the threshold marker, `/compact` guidance, paired readings and separate agent windows. |
| Account quota | Two rings and selectable cards lead to cycle charts. Newer matching balances update the display. Local history and weekly usage retain their original matching precision. |
| Usage and exports | Fixed navigation, snapshots across pages, heatmap drill-down, consistent cards and cost estimates with pricing coverage. Export a frozen dataset with either language’s field names. |
| Speed and cache | Incremental model events with up to 20,000 hot entries, three speed modes, 12- or 24-turn charts and full-session switch comparisons. Turn timing cannot measure request streaming speed. |
| Sidebar, permissions and recovery | Hover for model and effort. Access controls distinguish direct agent windows, numeric speed summaries and anonymous usage at every depth. Discard privacy drafts, confirm installs and restores within a time limit, and use dark native dialogs for interrupted updates. |
| Project resources | Bilingual home pages, theme-aware captures, issue forms, contribution guide, code of conduct and pull request template. |

## Before release

- Check cold launches, tray exit, attachment after client updates and window scaling on authorized Windows desktops.
- Review redacted feedback on missing data, shared account directories, quota cycles, agent attribution and compatibility with localized export fields.
- Recheck upgrades and recovery for both editions, signed manifests, download links and release notes. Public releases define availability and supported platforms.

[Issues and ideas](https://github.com/GavinYeow123/DexGraft/issues/new/choose) · [Contribute](../CONTRIBUTING.md#english) · [Report security issues privately](../SECURITY.md#english)
