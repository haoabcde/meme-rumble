# 香蕉猫与咕咕嘎嘎技能素材 UI 接入说明

此包交付香蕉猫和咕咕嘎嘎的说明文案、实机短片、封面及数据，不改游戏主界面。队长可将两个角色的数据与 `大肥鱼与奶蛙角色交付_20261126` 合并入四角色“操作说明”。`index.html` 是素材核对页，解压后双击可看，也可从本地服务打开。

## 文件

| 文件 | 用途 |
| --- | --- |
| 给队长的角色设计与接入总结.md | 已确认设计、两角规则边界与接入验收清单 |
| 技能清单.json | 两角色技能卡的唯一数据入口，UTF-8，包含默认键位与逻辑命令 |
| 玩家技能说明.md | 面向玩家的文字，可复制进操作说明 |
| videos/角色名/*.mp4 | 各技能独立短片，H.264、AAC、1920×1080、每秒 60 个源逻辑帧，正常速度 |
| posters/角色名/*.jpg | 与短片一一对应的封面 |
| 录制与文件校验.json | 实际录制帧率、战斗事件、视频 SHA-256 与来源版本 |
| 素材验收.json | 逐段音视频解码、帧数及关键事件自动化验收结果 |
| index.html | 本地素材预览，选择角色／技能后看按法、说明、视频 |

`videos/` 和 `posters/` 必须与 JSON／预览页保持相对位置。所有文件一起复制，或在接入时统一加资源路径前缀；不要只复制 HTML。

## 数据约定

顶层 `characters` 仅有 `banana` 和 `gaga`。每个角色的 `skills` 记录一张技能卡：

| 字段 | 含义 |
| --- | --- |
| id | 稳定技能卡 ID，如 `banana.wave`、`gaga.sword-rise`；不随显示名或改键变化 |
| name、category、description、tips | 技能名、分类、效果及必要限制，可直接用于玩家 UI |
| p1、p2 | 本素材对应主线版本的默认按法，供核对／后备显示；不覆盖玩家的重绑设置 |
| command | 逻辑输入：key 为 `A`／`B`／`C`／`ULT`；`direction`、`posture`、`form`、`hold`、`repeat`、`trigger`、`condition` 表示方向、地空、觉醒形态、持按、连按和触发条件 |
| actionIds、actions | 对应主线 `4bc60dc` 动作 ID 及槽位／帧数／伤害；用于版本核对，不是另一份战斗配置 |
| video、poster | 相对于素材根目录的资源路径 |
| cost | 有消耗时给玩家看的文字（大招气或眼泪）；未写表示该技能不消耗大招气与眼泪 |
| recording | 编码与逐帧导出规格。`encodedFps` 是文件帧率，`sourceLogicalFps` 为源场景逻辑帧率；`sourceFrames` 记录导出帧数 |

P1 当前逻辑映射是 `A→J`、`B→U`、`C→I`、`ULT→O`、`jump→K`、`dash→L`。P2 对应数字小键盘 `1`、`4`、`5`、`6`、`2`、`3`；玩家说明统一显示数字小键盘按键。`direction:up` 应映射到方向 `W／↑`，不是跳跃键。

`form:jo` 代表该卡属于香蕉猫 JO 化觉醒形态，不是要求玩家额外按形态键。`trigger` 描述自动或条件触发；例如 `gaga.xiranite-guard` 是地面按 `S＋I`，在有效窗口内接住正面攻击后自动反击。

## 推荐挂接方式

1. 玩家进入“操作说明”，选角色后按常态／方向变招／特色机制／觉醒形态（香蕉猫）或大招分组列出。
2. 每张卡只展示名称、实际按法、消耗、效果、必要限制及一个视频。动作帧数、版本号与文件校验保留给维护者。
3. 把 `command` 交给当前 `settings.ts` 绑定生成可见按法，避免写死按键。
4. 视频默认静音、手动播放，允许开启声音、暂停、重播与全屏。切角色／技能或关闭说明时暂停旧视频。使用 `playsinline`、`preload="metadata"`，只加载被选中的视频。
5. 建议与 `大肥鱼与奶蛙角色交付_20261126` 合并为完整四角色资料库（大肥鱼、奶蛙的最终键位以当前主线统一映射为准）。

示例（资源前缀由项目部署决定）：

```js
const card = guide.characters.find(c => c.id === selectedCharacter).skills[selectedSkill];
video.pause();
video.src = resourceBase + card.video;
video.poster = resourceBase + card.poster;
video.muted = true;
video.load();
title.textContent = card.name;
description.textContent = card.description;
// 正式按键标签应由 card.command 与游戏当前 bindings 生成。
```

## 演示边界

短片来自主线 `4bc60dc` 的正式角色包、战斗逻辑和渲染器。统一使用余晖货港，1× 速度；演示初始化提供固定站位、眼泪与气量，JO 觉醒技能卡从已觉醒状态直接开始演示，不修改任何判定、伤害或持续时间。

画面逐逻辑帧以 960×540 逻辑画幅 2× 背板直接绘制到 1920×1080，无损 PNG 送入单次 H.264 高画质编码（GOP 120），像素素材关闭平滑、矢量特效按高清尺寸绘制。每秒 60 帧，命中停顿与时停均如实保留，高清导出与实机录屏事件逐条核对一致。

音轨复用同一输入脚本的实机游戏声音总线录制（含 `__FIGHTER_AUDIO__`、`__BANANA_SOUNDS__`、`__GAGA_SOUNDS__`），不使用麦克风或系统混音。
