# DexGraft feature gallery

[Home](../README.en.md) · [简体中文](showcase.zh-CN.md) · [Roadmap](roadmap.en.md) · [Stable release v1.5.4](https://github.com/GavinYeow123/DexGraft/releases/tag/v1.5.4)

**DexGraft v1.5.0 features.** Each language and theme has 23 stills and a 12-second loop. We captured these examples in isolation with synthetic data before updating the version labels, so some still show v1.4.1. The opening image pairs excerpts from Overview with a separately captured context popover.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/hero.png">
    <img src="showcase/preview/en-US/dark/hero.png" alt="Usage changes, budget progress and turn context" width="100%">
  </picture>
</p>

## Quick tour

<details>
<summary>Play the 12-second tour of context, compactions, subagents and timing</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/tour.gif">
    <img src="showcase/preview/en-US/dark/tour.gif" alt="Four captured popover views in a loop" width="368">
  </picture>
</p>

</details>

<details open>
<summary><strong>01 · Start with the composer</strong></summary>

The example uses 64.2% of the window. Tools and results account for 44.5% of used space. Open the context ring and switch between Latest, Turn and Session to inspect cache and usage. Copy `/compact`, then paste and send it yourself. Paired reports for compaction 8 show a drop from 96K to 42K tokens.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/composer.png">
    <img src="showcase/preview/en-US/dark/composer.png" alt="Context and speed beside the synthetic composer" width="760">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/context.png">
    <img src="showcase/preview/en-US/dark/context.png" alt="Turn cache, context composition and Copy command" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/compaction.png">
    <img src="showcase/preview/en-US/dark/compaction.png" alt="Compaction events with paired readings" width="340">
  </picture>
</p>

</details>

<details>
<summary><strong>02 · Will the weekly quota last?</strong></summary>

The example has 22% left for roughly three and a half days. Remaining quota fell by seven percentage points in six hours. The suggested ceiling is about 6.3 percentage points a day. Switch to daily usage and open the selected day in Overview. Local activity and account quota have different sources. The chart cannot establish actual charges.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/quota.png">
    <img src="showcase/preview/en-US/dark/quota.png" alt="Weekly quota, suggested pace and cycle trend" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>03 · Which models and projects account for usage?</strong></summary>

Compare the last seven days with the previous seven. Delta badges sit beside current totals. Changes in cache hit rate use percentage points. Check the three largest token changes by model, then hover over or focus a model segment to highlight its row. The $42 weekly budget uses the filtered API estimate.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/overview.png">
    <img src="showcase/preview/en-US/dark/overview.png" alt="Period comparison, model changes, delta badges and budget progress" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/heatmap.png">
    <img src="showcase/preview/en-US/dark/heatmap.png" alt="Daily usage with a model segment and matching row highlighted" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/projects.png">
    <img src="showcase/preview/en-US/dark/projects.png" alt="Usage, cache and cost by project" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>04 · Share filtered totals</strong></summary>

Switch to Usage by project to compare workspaces. Check local project names before sharing screenshots. The JSON and CSV preview freezes current-period data and filters, uses numbered projects and offers both field languages. Under Export stats, choose Copy Markdown brief for a summary with available period changes and the top three models by usage.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/export.png">
    <img src="showcase/preview/en-US/dark/export.png" alt="Frozen Overview JSON preview and language switch" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>05 · Where did the 30 seconds go?</strong></summary>

The first token took 2.6 seconds. Tools took 8.5 seconds. The remaining 18.9 seconds may include generation, reasoning or other waits. Reasoning accounted for 28.9% of output tokens. Choose Same-model history to compare speed with cache hits, then check model or effort changes in Current session. Turn averages cannot establish request streaming speed.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed.png">
    <img src="showcase/preview/en-US/dark/speed.png" alt="Last-turn timing breakdown and reasoning share" width="320">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed-history.png">
    <img src="showcase/preview/en-US/dark/speed-history.png" alt="Same-model history and the 12-turn chart" width="320">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/model-cache.png">
    <img src="showcase/preview/en-US/dark/model-cache.png" alt="Five metrics around a model or effort change" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>06 · Sidebar and subagents</strong></summary>

Right-click DexGraft or focus it and press Shift+F10. Copy actions leave sending to you. With cross-session access, hover details and the context preview enabled, focus a thread to inspect its model, effort, status and context usage. Independent child sessions also require Include subagents. Context lists up to 12 direct agents. Speed receives only authorized numeric totals.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/menu.png">
    <img src="showcase/preview/en-US/dark/menu.png" alt="Sidebar shortcut menu and copy actions" width="381">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/sidebar.png">
    <img src="showcase/preview/en-US/dark/sidebar.png" alt="Sidebar status and 64.2% context preview" width="485">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/subagents.png">
    <img src="showcase/preview/en-US/dark/subagents.png" alt="Independent context windows for direct subagents" width="340">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/speed-agents.png">
    <img src="showcase/preview/en-US/dark/speed-agents.png" alt="Subagent totals in the speed panel" width="320">
  </picture>
</p>

</details>

<details>
<summary><strong>07 · Settings, privacy and updates</strong></summary>

Browse grouped features and choose Classic blue or DexGraft violet in Display. Chat presets edit a draft and the current CLI determines whether the auto-compaction threshold appears. The privacy example turns off online pricing in a draft. Use the sticky bar to save or discard it. The update view simulates a portable copy before its first check.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/settings.png">
    <img src="showcase/preview/en-US/dark/settings.png" alt="Feature groups, search and optional in-page shortcuts" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/chats.png">
    <img src="showcase/preview/en-US/dark/chats.png" alt="Chat presets, context capacity, compaction threshold and concurrency" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/privacy.png">
    <img src="showcase/preview/en-US/dark/privacy.png" alt="Pending privacy choices and sticky save bar" width="930">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/updates.png">
    <img src="showcase/preview/en-US/dark/updates.png" alt="Portable update options and version information" width="930">
  </picture>
</p>

</details>

<details>
<summary><strong>08 · Setup and Maintenance</strong></summary>

Setup explains signing and data access. Maintenance cards show a built-in sample connection. Recovery simulates an interrupted update. For actual use, follow the [setup and recovery guide](../native/START-HERE.txt).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/installer.png">
    <img src="showcase/preview/en-US/dark/installer.png" alt="Setup and customization options" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/maintenance.png">
    <img src="showcase/preview/en-US/dark/maintenance.png" alt="Maintenance status cards and recovery actions" width="704">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="showcase/preview/en-US/light/recovery.png">
    <img src="showcase/preview/en-US/dark/recovery.png" alt="Verification and recovery after interruption" width="704">
  </picture>
</p>

</details>

## How these images were made

DexGraft ran in an isolated headless Chrome profile with temporary settings and synthetic session data. The composer and sidebar are test fixtures. WinForms previews show client areas without system title bars. The loop holds each capture for three seconds. Crops, sample values and settings vary across views.

These examples do not verify a live client, account or production update. Read the [privacy notice](../PRIVACY.md#privacy-and-local-data) before use.
