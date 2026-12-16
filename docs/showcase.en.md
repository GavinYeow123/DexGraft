# DexGraft feature gallery

[Home](../README.en.md) · [简体中文](showcase.zh-CN.md) · [Roadmap](roadmap.en.md) · [Stable release v1.3.0](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.3.0)

Explore **v1.0.0** in 19 views, each available in both languages and themes. Native windows and the update page were captured with v1.0.0 in isolation. The image pairs a crop of Overview with a separately captured context popover.

See the [roadmap](roadmap.en.md) for the linked usage charts and breakdown in v1.3.0, subagent groups and update controls in v1.2.0, and quota, timing and Overview changes in v1.1.0.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/hero.png">
    <img src="showcase/preview/en-US/dark/hero.png" alt="Usage and context breakdown with synthetic data" width="100%">
  </picture>
</p>

## Quick tour

The loop shows context, compactions, subagents and same-model history. Expand any section below for still images that follow your theme.

<details>
<summary>Play the 12-second popover tour</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/tour.gif">
    <img src="showcase/preview/en-US/dark/tour.gif" alt="Loop of four isolated interface captures" width="388">
  </picture>
</p>

</details>

<details open>
<summary><strong>01 · Start with the composer</strong></summary>

The ring shows 77.3% used. The five categories are ranked by their share of used space. Tools and results lead at 41.4%. The bar marks the configured threshold. If space is tight, consider `/compact`. Event 7 has paired reports showing roughly 87.7K tokens freed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/composer.png">
    <img src="showcase/preview/en-US/dark/composer.png" alt="Context, turn speed and quota rings beside the composer" width="760">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/context.png">
    <img src="showcase/preview/en-US/dark/context.png" alt="Ranked context composition and cache usage" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/compaction.png">
    <img src="showcase/preview/en-US/dark/compaction.png" alt="Paired readings and interval between compactions" width="340">
  </picture>
</p>

</details>

<details>
<summary><strong>02 · Select a quota window</strong></summary>

Select the weekly card to see the current cycle. The simulated check updates the balance and keeps the local trend. Compare the remaining quota with the even-pace guide. Manual checks use the official CLI’s default account. Only live display matching permits ±60 seconds of reset drift. Local history and weekly usage keep the ±1,000 ms rule.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/quota.png">
    <img src="showcase/preview/en-US/dark/quota.png" alt="Simulated live balance, selected weekly card and cycle chart" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>03 · From a week to 15 minutes</strong></summary>

Open Overview from the sidebar. Its header stays in place. On return, a recent matching snapshot can appear first. The seven-day sample has 508 responses. Choose a day, switch to cost for 15-minute API estimates, then return to the previous range. Parent sessions and verified descendants have separate totals.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/overview.png">
    <img src="showcase/preview/en-US/dark/overview.png" alt="Seven days of usage, hourly heatmap and model shares" width="890">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/heatmap.png">
    <img src="showcase/preview/en-US/dark/heatmap.png" alt="Estimated costs by quarter hour and by model" width="890">
  </picture>
</p>

</details>

<details>
<summary><strong>04 · Share the same snapshot in two languages</strong></summary>

Filter Overview or Current session, then open the export preview. This freezes the data and filters. The language switch changes JSON keys and CSV headers. Check the schema before copying or confirming a download. Blank values can indicate missing, disabled or unattributable metrics.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/export.png">
    <img src="showcase/preview/en-US/dark/export.png" alt="Frozen session JSON preview with a field language switch" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>05 · From turn speed to a model switch</strong></summary>

Choose Dynamic, Same-model history or Last turn. The chart compares speed and cache hit rate over 12 or 24 turns. Turn duration includes reasoning, tools and waits. First-token latency measures waiting. Neither these figures nor the interval between reports gives request streaming speed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed.png">
    <img src="showcase/preview/en-US/dark/speed.png" alt="Current turn estimate and model switch shortcut" width="320">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed-history.png">
    <img src="showcase/preview/en-US/dark/speed-history.png" alt="Same-model history with the 24-turn chart selected" width="320">
  </picture>
</p>

Follow the switch link for the whole session. The example falls from 78.8% to 77.3%, a drop of 1.5 percentage points. Check cache reads, uncached input, output and turn speed alongside it. This comparison alone cannot establish a cause.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/model-cache.png">
    <img src="showcase/preview/en-US/dark/model-cache.png" alt="Full-session switch comparison with five metrics" width="908">
  </picture>
</p>

</details>

<details>
<summary><strong>06 · Sidebar and subagents</strong></summary>

Hover over a thread or focus it for 150 ms to see the latest model and effort. Summaries stay in memory for 60 seconds. Independent subagent reads require both cross-session access and Include subagents. Popovers also need usage and the related feature enabled.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/sidebar.png">
    <img src="showcase/preview/en-US/dark/sidebar.png" alt="Linked rings and a thread summary in the simulated host sidebar" width="448">
  </picture>
</p>

The parent breakdown counts messages received from agents. Direct windows show up to 12 agents, active ones first. Speed receives authorized numeric summaries only. Overview, session details and exports can include anonymous statistics from every depth.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/subagents.png">
    <img src="showcase/preview/en-US/dark/subagents.png" alt="Running direct subagent and its own context window" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed-agents.png">
    <img src="showcase/preview/en-US/dark/speed-agents.png" alt="Direct subagent totals in the speed panel" width="320">
  </picture>
</p>

</details>

<details>
<summary><strong>07 · Settings, privacy and updates</strong></summary>

Search for a feature. Save or discard pending privacy edits. Here online pricing has been turned off in a draft. About & updates shows a portable test copy before its first check. Fresh v1.0.0 installations default to Stable, and upgrades retain saved choices. Automatic installation depends on automatic download. Install and restore confirmations expire after 60 seconds and must be renewed on retry.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/settings.png">
    <img src="showcase/preview/en-US/dark/settings.png" alt="Feature switches and settings categories" width="920">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/privacy.png">
    <img src="showcase/preview/en-US/dark/privacy.png" alt="Unsaved privacy choices and discard control" width="920">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/updates.png">
    <img src="showcase/preview/en-US/dark/updates.png" alt="Portable edition before checking for updates, with adapter details" width="920">
  </picture>
</p>

</details>

<details>
<summary><strong>08 · Setup and maintenance previews</strong></summary>

Setup explains that the executable lacks a Windows signature and describes data access. Maintenance shows a built-in connection example. Recovery simulates an interrupted online update. Follow the [setup and recovery guide](../native/START-HERE.txt) for actual use.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/installer.png">
    <img src="showcase/preview/en-US/dark/installer.png" alt="Native Setup with Install now and Customize" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/maintenance.png">
    <img src="showcase/preview/en-US/dark/maintenance.png" alt="Maintenance with built-in sample status" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/recovery.png">
    <img src="showcase/preview/en-US/dark/recovery.png" alt="Simulated recovery after an interrupted online update" width="704">
  </picture>
</p>

</details>

## How these images were made

The interface components ran in an isolated headless Chrome profile on Windows 10 22H2 with temporary settings and synthetic sessions. The host composer and sidebar are fixtures. Quotas, costs, models and sessions are examples. Setup, Maintenance and Recovery show isolated WinForms client areas without system title bars. The animation cycles through captures at fixed intervals.

The images illustrate controls and measurement scope. They do not verify live accounts, production updates or Windows 11. Settings and samples can vary between views. See the [v1.0.0 release notes](release-v1.0.0.md) for the build shown here and read the [privacy notice](../PRIVACY.md#privacy-and-local-data) before use.
