# DexGraft v1.6.1

## 中文

- 修复热更新失败后「关于与更新」可能一直显示读取中或旧状态的问题。
- 兼容的完整包在切换前会短暂等待设置页关闭，并重新核对窗口身份。后台启动检查有独立的超时预算，保留原有签名、窗口、权限和运行锁检查。
- 交接失败后，更新页显示失败阶段。先保存设置，再点「重新应用」即可重试同一份已下载的更新。目标变化时需要重新核对更新。
- 安装版与便携版均可从 v1.6.0 使用签名增量包。旧版已卡住时，请保存工作，完全退出 Codex 和托盘后从增强入口启动，再检查更新。旧后台在本次运行中仍可能使用原来的交接逻辑。
- 保留冷启动回退。Windows 程序未作 Authenticode 签名。在线更新会验证发布签名和文件摘要。

## English

- Fixed stale or stuck About & Updates after a failed live update.
- Compatible full packages briefly wait for settings to close and recheck the window before switching. Background startup has its own deadline. Signature, ownership, privacy and lease checks remain in place.
- If activation is deferred, save your edits and select **Retry now** to reapply the same verified download. The page shows a diagnostic code. A changed target requires a fresh check.
- Setup and portable users on v1.6.0 can use the signed incremental update. If the old page has stalled, save work, fully quit Codex and its tray process, launch through DexGraft and check again. An existing background process may retain its previous handoff logic until the next launch.
- Cold-start recovery remains available. Windows executables are not Authenticode signed. Online updates verify the release signature and file digests.
