## DexGraft 1.0.0 · Windows x64

首个正式版。从输入框查看上下文和轮级速度，从侧栏进入用量概览、账号额度及设置。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/DexGraft-1.0.0-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/DexGraft-1.0.0-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/DexGraft-1.0.0-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/SHA256SUMS.txt) · [功能图册](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0/docs/showcase.zh-CN.md)

### 从 beta.5 升级后的变化

- **上下文**　按占用量排列五类构成，标注提醒阈值。空间偏紧时提示 `/compact`，压缩记录可核对前后读数。
- **额度**　双环查看短周期与周额度。点卡片切换趋势，同周期的新余额保留本机历史。周额度预测仅供参考。
- **统计**　固定顶栏、跨页快照、热力图下钻至 15 分钟、费用估算与数据覆盖说明。导出时冻结数据，可切换中英文 JSON 键或 CSV 表头。
- **速度与缓存**　动态、同模型历史、仅上轮三种模式。用 12 或 24 轮双轴图对照缓存命中率，查看整个会话的模型与档位切换。轮级计时包含工具与等待，不能代表请求流式速度。
- **侧栏与子智能体**　悬停查看模型和档位。授权后可查看直接子智能体的独立窗口，速度页仅接收数值汇总，统计与导出可包含各级匿名用量。
- **设置与维护**　可还原未保存的隐私更改。更新确认有时限，支持失败重试。原生界面支持深色和中断恢复。

### 安装与更新

beta.5 和 beta.3 用户可在「设置 → 关于与更新」检查更新。Stable 和 Beta 均可接收本版，安装版和便携版均使用完整包。选择「下次启动安装」后，等任务结束，完全退出 Codex 和托盘，再从增强入口启动。beta.2 及更早版本需手动升级。手动迁移便携版前先导出普通偏好并还原受管理的快捷方式，解压到新的可写空目录。

新装默认使用 Stable，已有渠道选择保留。增强启动会开放本机调试端口，统计默认读取本机日志，可能含对话正文。请在可信设备上使用。[安装与恢复](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0/native/START-HERE.txt) · [隐私说明](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0/PRIVACY.md)

## English

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/DexGraft-1.0.0-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.0.0/DexGraft-1.0.0-Portable-x64.zip) · [Gallery](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0/docs/showcase.en.md)

This first stable release adds a ranked context breakdown, compaction history, selectable quota windows and a heatmap that drills down to 15-minute intervals. Export a frozen snapshot with Chinese or English fields. Compare turn speed and cache hit rate over 12 or 24 turns and inspect model changes across a session. Turn averages include tools and waits.

The sidebar shows the latest model and effort. Authorized subagent views separate direct context windows from numeric speed summaries and anonymous totals across all levels. Settings now support discarding privacy edits, timed update confirmation and recovery after interrupted updates.

On beta.5 or beta.3, check **Settings → About & updates** on either channel. Both editions use a full package. Finish your work, fully quit Codex and the tray process, then use the enhanced launcher. Earlier builds require a manual upgrade. Extract portable copies into a new writable folder. Fresh installations use Stable. Existing channel choices carry over.

Enhanced launch opens a local debugging port. Stats can read local logs containing chat text. [Review privacy settings](https://github.com/GavinYeow123/DexGraft/blob/v1.0.0/PRIVACY.md#privacy-and-local-data).

Native 0.15.0.12 · Adapter 0.15.0. Ed25519 protects update manifests. Windows executables have no Authenticode signature. Windows 程序无 Authenticode 签名，在线更新使用 Ed25519 签名清单。
