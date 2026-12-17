# Mneme

[English](README.md) · [繁體中文](README.zh-TW.md) · 简体中文 · [日本語](README.ja.md)

Mneme 是《最终幻想 XIV》的战斗复盘工具。在浏览器里打开 ACT 日志，就能看到团队发生了什么、自己能改进什么，每个结论都能跳回战斗中的对应时刻。

网站：[mneme.0x148.com](https://mneme.0x148.com)

## 为什么这样设计

打完一场，玩家想知道三件事：为什么灭团、自己怎样打得更好、该回看战斗的哪一段。下面四个事实决定了 Mneme 的做法。

1. 战斗日志是私人的，而且体积大。一晚的团本就有几百 MB。所以 Mneme 在你的浏览器里、用后台 worker 分段读取文件，不上传、不需要账号、没有服务器。首次打开之后，断网也能使用。
2. 算错的数字比没有数字更糟。每一项分析都用单独编写的脚本在真实日志上逐条比对过，两边完全一致才算通过。估算值会标明是估算，日志里没有的数据会说明缺了什么。
3. 游戏数据随版本和地区变化。复唱时间、职业量谱、增益 id 在不同版本可能不同。每份数据表都记录来源版本；只有地区、游戏版本和 ACT 插件版本都用真实日志验证过，页面才会标“已验证”。
4. 建议必须能核对。每一条发现都写明发生时间、判断依据和确定程度，并链接回时间轴上的那一刻。Mneme 不打总分、不追究责任，也不声称拿不出依据的伤害提升。

## 能看到什么

- 文件与场次：可以一次打开多份日志。按副本和进本分组，列出通关或灭团、灭团时 Boss 剩余的 HP，以及目前最好的一次。
- 单场总览：DPS（含计算团辅分摊的 aDPS、nDPS、rDPS）、承伤、治疗与过量治疗、死亡、全团伤害与减伤，以及战斗中的主要事件。
- 时间轴：团队或个人的每秒伤害、Boss HP、敌方读条、增益时段、死亡与复活、不可选中的时段。拖动框选一段时间即可重算区间统计。
- 死亡回放：死亡前受到的伤害与治疗、每一击前的 HP，以及当时身上的状态。
- 个人分析：GCD 利用率、冷却延迟、插入能力技、爆发对齐、防御技能、职业量谱，以及 21 个战斗职业各自的检查（依据 xivanalysis 的规则）。
- 多场趋势：同一个 Boss 跨场次、跨文件比较。

界面有繁体中文、简体中文、英文和日文，配色有浅色、深色和两种复古风格。玩家以角色名显示；要分享截图时，切换一下即可改成编号。

## 怎么用

1. 找到 ACT 的 network 日志。FFXIV 插件会写成 `Network_*.log`，默认位于 `%APPDATA%\Advanced Combat Tracker\FFXIVLogs`。
2. 打开 [mneme.0x148.com](https://mneme.0x148.com)，把一份或多份文件拖到页面上。
3. 为每份文件选择地区和游戏版本。日志里没有游戏版本，页面要靠它判断结果是否已验证。
4. 选择副本，再选择其中一场。点击成员即可查看个人分析。

## 工作原理

```
文件 → 字节分块 → 行 → 类型化事件 → 战斗场次 → 各项分析 → 报表 → 页面
```

- `packages/source-act` 把 ACT network log 的每一行解析为类型化事件，切分出战斗场次，并在一次读取中完成所有分析（`summarizeLog`）。
- `packages/combat` 存放与日志格式无关的统计。
- `apps/web` 是 Vue 3 网站。Web Worker 读取文件并生成报表，页面只负责展示。

核心包是纯 TypeScript，不访问 DOM、网络或系统时间，因此每一层都能单独测试。

## 开发

需要 Node 24 和 npm 11。

```sh
npm ci
npm run dev      # 本地开发服务器
npm run check    # lint、类型检查、测试和生产构建
```

| 文档                                         | 用途                                           |
| -------------------------------------------- | ---------------------------------------------- |
| [docs/how-it-works.md](docs/how-it-works.md) | 日志怎样变成报表，以及每个数字为什么这样算     |
| [docs/support.md](docs/support.md)           | 已验证的组合、已知限制、如何验证新的地区或版本 |
| [docs/verification.md](docs/verification.md) | 各项分析在真实日志上的比对结果                 |
| [docs/development.md](docs/development.md)   | 目录结构、命令、检查与部署                     |
| [AGENTS.md](AGENTS.md)                       | coding agent 改代码前需要知道的事              |

## 许可

Mneme 自己的代码采用 [MIT 许可证](LICENSE)。第三方内容沿用各自的许可：

- cactbot，[Apache-2.0](third-party/cactbot/LICENSE)：[职业缩写表](packages/source-act/src/job-abbreviations.ts)和[团队增益表](packages/source-act/src/party-buffs.ts)。文件头保留了版权声明、来源和 Mneme 所做的修改。
- xivanalysis，[MIT](third-party/xivanalysis/LICENSE)：冷却、量谱和职业规则的数据。

《最终幻想 XIV》的游戏数据与素材（包括技能名称、图标、复唱时间和充能次数）不在 MIT 许可范围内。详见[数据来源与素材使用规范](third-party/xivapi/README.md)。

© SQUARE ENIX
