# DexGraft v1.11.0 · 分区用量、模型单价与本轮速度

## 中文

- **按 Codex 分区看用量**　允许跨会话读取后，在「概览 → 本机」选择「分区用量」。点击一个分区即可跨项目查看两期的 Token、缓存命中率和 API 估算，也可叠加项目、模型和推理档位筛选。两期都按主对话当前所在的分区统计，子智能体跟随主对话。导出和简报使用匿名编号。
- **查看全部模型单价**　在「API 估算 → 单价与明细」点击「全部模型单价」，无需切换筛选。本版内置 54 个模型及配置的标准文本费率，包含历史型号。在线价表缺少某个型号时，可用的内置价格会标星。缺少必要价格或用量的响应单列为未计入。可选模型取决于账号权限，估算与订阅账单分开。
- **输入框速度**　动态模式先显示已用时间，首次收到用量后显示本轮均速。点击读数查看首 Token 延迟、最终回复开始前的耗时、回复均速和运行中工具的计时。文字估速需要授权，在浮窗中用 ≈ 标出。中英文设置搜索都能找到相关隐私选项。
- **升级**　v1.10.0 用户可在「设置 → 关于与更新」安装签名增量包，沿用原生组件。v1.5.3 至 v1.9.0 可用签名组件包，更早的受支持版本使用完整包。若提示重启，等任务完成后完全退出 Codex 和托盘，再从增强入口启动。Windows 程序未作 Authenticode 签名。

## English

- **Usage by section** · With cross-session access enabled, open **Overview → Device → Usage by section**. Select a Codex section to compare tokens, cache hit rate and API estimates across projects. Add project, model and effort filters as needed. Both periods and subagents follow the main chat’s current section. Exports and briefs use anonymous numbers.
- **All model rates** · Under **API estimate → Price details**, open **All model rates** without changing your filters. The built-in list covers 54 models and configurations, including older models. An asterisk marks a built-in rate used when the online list omits a model. Responses missing required rates or counts are excluded. Account access determines model availability. Standard text rates estimate API costs separately from subscription charges.
- **Composer speed** · Dynamic shows elapsed time until the first usage report, then the turn average. Select the reading for first-token delay, time before the final reply, reply speed and active tool timing. Text estimates require permission and carry ≈ in the popover. Settings search finds the privacy control in both languages.
- **Updates** · From v1.10.0, install the signed adapter update in **Settings → About & updates** and keep your native components. Versions v1.5.3 through v1.9.0 can use signed components. Earlier supported versions use full packages. If prompted, finish work, quit Codex and its tray process, then use the enhanced launcher. Windows binaries have no Authenticode signature.

DexGraft 1.11.0 · Adapter 0.26.0 · Native 0.15.0.28

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.11.0/DexGraft-1.11.0-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.11.0/DexGraft-1.11.0-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.11.0/DexGraft-1.11.0-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.11.0/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.11.0/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.11.0/PRIVACY.md)
