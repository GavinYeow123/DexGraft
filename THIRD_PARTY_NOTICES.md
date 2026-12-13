# DexGraft 第三方声明 / Third-party notices

DexGraft 自有代码采用 MIT 许可，Copyright (c) 2026 GavinYeow123。适用范围见同目录 `LICENSE`。以下第三方内容保留各自权利和分发条件。安装版、便携版含本文件所列的许可文本。签名更新包同时包含只读注释文件 `src/distribution-notices.mjs`，其对应的独立文本附件收录完整许可和隐私说明。

## agy-powertools

[WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) · Copyright (c) 2026 WhiteBr1ck and contributors · MIT。原始完整版权与许可文本见 [licenses/agy-powertools-LICENSE.txt](licenses/agy-powertools-LICENSE.txt)。以下版本的根许可文件相同。

| 版本与来源 | 参考或改写范围 |
| --- | --- |
| [2.20.0](https://github.com/WhiteBr1ck/agy-powertools/tree/16f4dd8ef3d3ee0ab3018ad5fbe4ffd3fabd7bc0) · [2.20.3](https://github.com/WhiteBr1ck/agy-powertools/tree/9147f83b526e2754f2b38c470140797387964ea4) | 参考用量看板、热力图、分组设置、独立面板的展示方式，以及分阶段安装、快捷方式备份与恢复的思路。 |
| [2.21.0-beta.6](https://github.com/WhiteBr1ck/agy-powertools/tree/b08849a0108e37823a9826cee9467397965b2e5b) | 参考侧栏状态思路。将 `lib/dashboard.mjs` 的速度样本筛选、持续时间与数量门槛、四分位距筛选等规则改写到 `src/speed.mjs`。DexGraft 按可用的本地计时证据另行处理缺测、模型选择和整轮回退。 |
| [2.21.0-beta.7](https://github.com/WhiteBr1ck/agy-powertools/tree/1bbbc3ba58d047dd55ee80f9ba8c075b57fcb5bd) | 参考侧栏、面板和自适应显示，保留 `lib/native-ui.js` 中实时读数预留宽度的样式思路与局部 CSS 改写（`src/widget.css`），以及与 `lib/native-panels.js` 相同的搜索框清除按钮样式规则（`src/panel.css`）。 |

本项目未随包提供 agy-powertools 应用、相关服务器、上游截图、Logo 或其整套前端依赖。上述致谢与许可同样适用于相关代码片段和样式的进一步修改。

## Node.js 与随附组件

Windows x64 安装版和便携版使用 [Node.js v24.19.0](https://nodejs.org/dist/v24.19.0/) 的未修改 `win-x64/node.exe`。Copyright Node.js contributors，部分代码来自 Joyent, Inc. and other Node contributors。Node.js 主体为 MIT。请保留完整 [licenses/Node-LICENSE.txt](licenses/Node-LICENSE.txt)，它与该版本[上游许可合集](https://github.com/nodejs/node/blob/v24.19.0/LICENSE)一致，含各组件版权人、许可、例外及声明。下列索引依照该版本的合并声明，组件的确切来源版本按 Node.js 固定源码树和各节说明识别。合集含开发及测试工具，不能据此断定每个项目都编入 Windows 二进制。

| 节次 | 上游许可合集中的组件 |
| --- | --- |
| 1–11 | Acorn、c-ares、merve、ittapi、amaro、swc、ICU、libuv、LIEF、llhttp、corepack |
| 12–22 | undici、postject、OpenSSL、Punycode.js、V8、SipHash、zlib、simdjson、simdutf、ada、minimatch |
| 23–33 | npm、GYP、inspector_protocol、jinja2、markupsafe、cpplint.py、gypi_to_gn.py、gtest、nghttp2、large_pages、caja |
| 34–44 | brotli、zstd、HdrHistogram、node-heapdump、rimraf、uvwasi、ngtcp2、nghttp3、node-fs-extra、on-exit-leak-free、sonic-boom |

安装包只内置 Node 运行时，未单独捆绑 npm、Corepack、外部 npm 模块或浏览器。运行时还报告 [SQLite 3.53.3](https://sqlite.org/copyright.html)（SQLite 核心由作者置于公有领域）、[ncrypto 0.0.1](https://github.com/nodejs/node/tree/v24.19.0/deps/ncrypto)（Node.js 源码树内组件，另见 OpenSSL 许可）、[nbytes 0.1.4](https://github.com/nodejs/node/blob/v24.19.0/deps/nbytes/LICENSE)（下附 MIT 全文）。Unicode、CLDR 与时区数据相关声明见 ICU 等节。

另请随附 [licenses/Node-extra.txt](licenses/Node-extra.txt) 的 15 节补充声明。它们来自同一版本的 [Node.js 及其 V8 源码树](https://github.com/nodejs/node/tree/cdc1b38d40cb567b7ad0b39c86addf830a0af0ae/deps)，覆盖 acorn-walk、Undici 的 fetch 实现、SQLite、Strongtalk、fdlibm、FP16、fast_float、UTF-8 解码器、rapidhash、SipHash、TimSort、Abseil 和 Highway。各节附来源、版权及相应许可。保留上游文本不表示每个可选模块都已编入目标程序。

## 本地构建工具 / Build tools

内部构建使用 PowerShell 7 随附的 Microsoft.CodeAnalysis 与 Microsoft.CodeAnalysis.CSharp（Roslyn）生成确定性 Windows 程序，引用 Windows 上已有的 .NET Framework 4.x 组件。原生实验另用系统框架编译器。这些构建工具和测试浏览器均不随产品分发。用户设备仍需相应的 Windows 和 .NET Framework 环境。

The local build uses Roslyn included with PowerShell 7 and references the Windows .NET Framework. The compiler, PowerShell toolchain and test browser are not bundled in the product.

## 外部环境、数据和设计参考

- [Codex++](https://github.com/BigPizzaV3/CodexPlusPlus/tree/594730a9e19f5308365daface81dd5e274868381) 及 [v2.9.11](https://github.com/BigPizzaV3/CodexPlusPlus/tree/ffb5f5c10d7668c3b3c935dfacfa736cf4a92e25) 为启动和设置导航定位研究参考。上游标明 [AGPL-3.0-only](https://github.com/BigPizzaV3/CodexPlusPlus/blob/594730a9e19f5308365daface81dd5e274868381/LICENSE)。本测试版沿用按本项目界面行为用例重新实现的设置导航定位，保留此前研究来源记录。未捆绑该应用或模块。DexGraft 的 MIT 许可不授予该上游代码的权利。
- Windows、.NET Framework、PowerShell、系统 curl、系统字体和浏览器由系统或开发者提供。品牌 SVG 和界面声明字体回退，发行物不含所列字体的字库。图标基于 DexGraft 自有 `docs/brand/app-icon.svg` 母版。
- 软件与用户已安装的 OpenAI Codex 桌面应用和随附 CLI 交互，未随包提供其程序、安装文件、原始界面资源或品牌标志。OpenAI、Codex 等名称归相应权利人所有。DexGraft 为独立第三方项目，无官方隶属或背书关系。
- 单价参考 [OpenAI API Pricing](https://developers.openai.com/api/docs/pricing.md)。外汇参考数据来源为 [European Central Bank（欧洲中央银行）](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml)，参见 [ECB 使用条件](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html)。人民币换算由 DexGraft 通过欧元参考汇率计算，金额为估算值，实际费用以服务商账单为准。未捆绑原始网页或下载日志。
- 网络访问与本机处理范围见 [PRIVACY.md](PRIVACY.md)。

## nbytes 0.1.4 · MIT

Source: https://github.com/nodejs/node/blob/v24.19.0/deps/nbytes/LICENSE

```text
MIT License

Copyright (c) 2024 Node.js

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
