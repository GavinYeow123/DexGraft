# DexGraft v1.7.2 · 可可极速切换与沉浸陪伴升级

## 中文

- **极速切会话与首帧减负**：新增 `park()` / `rebind()` 挂起复用 WebGL2 上下文与解码纹理、会话内缓存工厂与贴图免重传、切换会话即时唤醒同步与大历史会话首块提前挂载；首帧挂载改为延迟分片注水（仅注基础底图，首帧载荷直降 44.3%），结果底图后台静默补齐。
- **全身昼夜环境光与精灵特效重构**：WebGL2 主着色器新增全身昼夜色温与侧边环境光（深色工作态左下屏幕青蓝微光、深夜 23:00–05:00 柔和台灯暖光）；前景叠加层 `drawAccent` 重构为预烘焙精灵图集（零逐帧纹理重传），新增熟睡慢漂 `Zzz`、上下文压缩向内收拢光弧并蒸发高压汗滴、以及连续摸头蹭手微光。
- **更细腻的陪伴状态反馈**：支持真实空闲时长与深夜困意梯度；切回窗口 2 分钟内补播后台完成的重回合迟到报喜；清晰区分「审批等待（端正等待 + 低频暖琥珀星芒提醒）」与「提问（持续好奇歪头抬头）」；新增上下文高压呼吸偏深与额角小汗滴、多子智能体并行巡屏视线与左上星点、会话内连胜开心余韵 / 连败专注态与修复翻盘升格庆祝，以及打盹被摸迷糊抖呆毛再醒来。
- **在线升级**：安装版和便携版均可从 v1.7.1 / v1.7.0 / v1.6.2 通过「设置 → 关于与更新」获取签名适配器增量包，原生组件（0.15.0.24）不变。本版未新增设置项，从 v1.7.1 升级或回退均无额外偏好步骤。
- **回退提醒**：回退到 v1.7.0 前请将「可可尺寸」恢复为「标准」并等待保存；回退到更早不含可可的版本前，请先开启可可、关闭「可可减少动画」并恢复尺寸默认，避免旧版暂停统计。Windows 可执行文件未作 Authenticode 签名。

## English

- **Instant session switching & 44.3% lighter first frame**: Parks and rebinds the live WebGL2 context and decoded textures across conversations, caches the companion factory and hydrated plates, wakes the runner immediately on switch, mounts early on large histories, and defers outcome plates to background hydration (cutting initial CDP bootstrap payload by 44.3%).
- **Full-body ambient lighting shader & sprite-atlas accents**: Adds circadian color grading and soft directional rim lighting in WebGL2 (subtle cyan laptop glow in dark mode while working; cozy warm desk-lamp tint from 23:00–05:00) and replaces per-frame accent canvas uploads with a pre-baked WebGL2 sprite atlas, adding drifting sleep `Zzz`, inward compaction-release arcs that clear pressure sweat, and consecutive head-pat nuzzle sparkles.
- **Richer companionship cues**: Adds real idle and late-night drowsiness gradients, 2-minute tab-return catch-up cues for heavy background turns, distinct visual postures for approvals (steady posture + gentle amber star nudge) vs questions (curious head tilt), high-context-pressure breathing & sweat drop, multi-subagent patrol gaze & orbiting micro-stars, win-streak afterglow / fail-streak focus with comeback boost, and sleepy-wake & consecutive-nuzzle head-pats.
- **Online updates**: From v1.7.1, v1.7.0 or v1.6.2, use Settings → About & updates for the signed adapter update in either edition; native files (0.15.0.24) stay in place. No new settings keys are added.
- **Rollback**: Reverting to v1.7.1 requires no preference reset. Reset Keke size to Standard before reverting to v1.7.0, and restore all Keke defaults before reverting to pre-Keke builds. Windows executables have no Authenticode signature.

DexGraft 1.7.2 · Adapter 0.22.2 · Native 0.15.0.24

## 下载 · Downloads

- [安装版 · Setup](https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.2/DexGraft-1.7.2-Setup-x64.exe)
- [便携版 · Portable](https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.2/DexGraft-1.7.2-Portable-x64.zip)
- [源码 · Source](https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.2/DexGraft-1.7.2-Source.zip)
- [SHA-256](https://github.com/GavinYeow123/DexGraft/releases/download/v1.7.2/SHA256SUMS.txt)
- [安装与回退 · Guide](https://github.com/GavinYeow123/DexGraft/blob/v1.7.2/native/START-HERE.txt)
- [隐私 · Privacy](https://github.com/GavinYeow123/DexGraft/blob/v1.7.2/PRIVACY.md)
