## DexGraft 1.3.0 · Windows x64

**本次升级使用完整包，包括从 v1.2.0 升级。** 等任务完成，完全退出 Codex 和托盘，再从增强入口启动。

[下载安装版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/DexGraft-1.3.0-Setup-x64.exe) · [便携版](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/DexGraft-1.3.0-Portable-x64.zip) · [源码](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/DexGraft-1.3.0-Source.zip) · [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/SHA256SUMS.txt)

### 本次更新

- **用量与构成**　打开概览，悬停预览，单击选中日期。切换 Token、响应、输出或费用后，可按会话来源、模型或推理档位查看构成。日期菜单也可选择「整个时段」。
- **按时间范围切换图表**　近 7 天显示每日柱状图，近 30 天显示日历，更长时段显示紧凑热力图或月度柱状图。选择「查看当天」可细看每 15 分钟的用量，具体粒度取决于可用数据。「返回原时段」恢复先前的筛选、选择和浏览位置。
- **输入框速度**　读数省略 `≈`，悬停仍可看到本轮估算提示。计算方式不变。

### 升级与回退

v1.2.0、v1.1.0、v1.0.0、公开版 beta.3 和 beta.5 可通过「设置 → 关于与更新」下载对应完整包。手动更新时选择「下次启动安装」。本次原生组件已更新，需要重新增强启动。更早版本请按[随包指南](https://github.com/GavinYeow123/DexGraft/blob/v1.3.0/native/START-HERE.txt)手动升级。

回退前先导出偏好。回到 v1.2.0 可保留「子智能体实时状态」的关闭设置。回到 v1.1.0 或更早版本前，若已关闭该功能，请重新开启并等候保存。回到 v1.0.0 或更早版本前还需重置曾修改的「趣味思考」。增强启动会开放本机调试端口，统计可能读取包含正文的日志。[隐私说明](https://github.com/GavinYeow123/DexGraft/blob/v1.3.0/PRIVACY.md)

## English

**This release requires a full package, including upgrades from v1.2.0.** Finish your work, fully quit Codex and its tray process, then use the enhanced launcher.

[Windows Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/DexGraft-1.3.0-Setup-x64.exe) · [Portable ZIP](https://github.com/GavinYeow123/DexGraft/releases/download/v1.3.0/DexGraft-1.3.0-Portable-x64.zip)

- **Overview** now shows usage and its breakdown together. Hover to preview a day or click to select it. Compare tokens, responses, output or cost by session type, model or effort. Use the date menu to select **Full period**.
- **Charts** adapt to the range. The last seven days use daily bars, the last 30 days use a calendar and longer ranges use a compact heatmap or monthly bars. **View day** shows 15-minute intervals when available. **Restore previous range** brings back your filters, selection and scroll position.
- **Composer speed** drops `≈` from the reading. The calculation is unchanged. Hover to see when the current turn is an estimate.

From v1.2.0, v1.1.0, v1.0.0, public beta.3 or beta.5, get the full package in **Settings → About & updates**. For manual updates, choose **Install on next launch**. The new native components take effect on the next enhanced launch. Earlier builds need a manual upgrade.

Before rollback, export preferences. **Live subagent status** can stay off for v1.2.0. For v1.1.0 and earlier, turn it back on if disabled and wait for the save to finish. For v1.0.0 and earlier, also reset **Playful thinking** if customized. Enhanced launch opens a local debugging port. Logs used for stats may contain chat text. [Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.3.0/PRIVACY.md#privacy-and-local-data)

Native 0.15.0.15 · Adapter 0.18.0 · Ed25519-signed manifests. Windows executables have no Authenticode signature. Windows 程序未做 Authenticode 签名，在线更新使用 Ed25519 签名清单。
