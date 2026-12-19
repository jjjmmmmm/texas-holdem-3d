<h1 align="center">♠　留灯酒馆</h1>

<p align="center"><strong>LATE LAMP　·　TEXAS HOLD’EM</strong></p>
<p align="center">在吧台点一杯，挑张牌桌，和最多七位 AI 常客打一场无限注德州扑克。</p>

<p align="center">
  <a href="https://github.com/jjjmmmmm/texas-holdem-3d/blob/codex/photoreal-tavern/index.html"><strong>获取游戏</strong></a>　·　
  <a href="#第一手牌">第一手牌</a>　·　
  <a href="#逛逛酒馆">逛逛酒馆</a>　·　
  <a href="#开发与构建">开发与构建</a>
</p>

![VIP 包间八人桌。翻牌前，老周加注到 700，你拿到黑桃 8 和黑桃 4。](rebuild/previews/game/supplement-eight-seats.png)

<details>
<summary><strong>轮到你了。底池 1,000，跟注要 700。拿着 8♠ 4♠，你会跟吗？</strong></summary>

我会弃牌。老周平时挑牌很严，这次又在前位加注。你手里的两张牌虽然同花，点数却偏小，身后还有四位玩家可以再加注。

先把局面简化一下。假设你跟注后其余人都弃牌，双方直接摊牌，你投入 700，能争夺的总底池是 1,700。打平这笔跟注需要的权益约为 **41.2%**，也就是 `700 ÷ (1,000 + 700)`。

实战中，翻牌、转牌和河牌都可能有人继续下注。下次再拿到两张同花牌，先看看谁加了注，还有谁没行动。

</details>

## 第一手牌

**只需下载 [index.html](https://github.com/jjjmmmmm/texas-holdem-3d/blob/codex/photoreal-tavern/index.html)。** 在 GitHub 文件页点右上角的 **Download raw file**，用桌面版 Chrome 或 Edge 打开下载的文件。首次启动请联网，浏览器会从 jsDelivr 加载 Three.js 和插件。

在吧台点 **入座开桌**，选普通牌桌或 VIP 包间，再点 **开始对局**。两张桌都支持 2–8 人无限注德州扑克。默认 6 人，每人带入 10,000 筹码，起始盲注 100 / 200。

| 今晚想怎么玩 | 开桌时这样选 |
| :--- | :--- |
| 边打边学 | **常客桌** · **公开风格** · **桌边提示与复盘**。看看老周和露娜会在什么位置加注。 |
| 练习读人 | **陌生人桌** · **完全隐藏**。每次开桌随机分配身份和策略，试着从下注里认出那位爱打小注的常客。 |
| 打到只剩一人 | **短锦标赛**。每 4 手升一次盲，最高升到初始盲注的 16 倍。 |

### 如果刚才换个打法呢？

开桌时把教练设为 **仅牌后复盘**，先自己做决定。结算后点 **教练复盘**，选中犹豫最久的那一步，看看当时的牌面、对手下注和跟注代价。

| 想看清刚才发生了什么 | 想试试另一种打法 |
| :--- | :--- |
| **查看本局回放**　从俯视机位逐步重看原局，点击行动记录就能跳到那次下注。 | **从这个决定重打**　保留你的手牌、已翻开的公共牌和此前行动，重新洗入未知牌。练习有独立的筹码结算。 |

![普通桌实机画面，右下方为教练分析与下注操作区](rebuild/previews/game/supplement-coach-live.png)

## 逛逛酒馆

<p align="center">
  <img src="rebuild/previews/05-bar.jpg" width="32%" alt="吧台灯下的酒架与高脚椅">
  <img src="rebuild/previews/05-lounge.jpg" width="32%" alt="窗边的皮沙发与茶几">
  <img src="rebuild/previews/05-vip.jpg" width="32%" alt="VIP 包间的牌桌与陈列柜">
  <br><sub>Blender 场景预览　·　吧台　／　休闲区　／　VIP 包间</sub>
</p>

- **先逛一圈。** 休局时打开「机位」，从 11 个固定视角里挑一个，或切到「自由机位」。用 <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> 移动，按住鼠标左键环顾，<kbd>Esc</kbd> 返回。
- **坐下再点。** 从橙皮威士忌到暖杯咖啡，酒单上有七种饮品。开局后点「点单」，杯子会送到手边。找找酒单里的垂耳兔，去「手记」看看解锁了什么。
- **换个角度。** 对局中可在自己的座位、对面座位、桌边侧视和桌面俯视之间切换。拖动鼠标环绕牌桌，滚轮拉近看筹码。

> 想留着某一手复盘，记得在「结束本桌」之前看完。返回吧台会清除本桌筹码和回放。常客观察、收藏和偏好保存在当前浏览器中。

## 开发与构建

写实酒馆位于 `codex/photoreal-tavern` 分支。页面将游戏逻辑、样式、GLB 模型和两首 OGG 配乐打包进一个 HTML 文件。编辑 [src/](src/) 或更新 [assets/](assets/) 后，在仓库根目录运行以下命令。

```bash
python build_index.py
```

| 从哪里读起 | 实现 |
| :--- | :--- |
| 一手牌如何结算 | [牌型判定](src/js/10_eval.js) 从七张牌中选出最佳五张。[规则引擎](src/js/20_engine.js) 处理下注权、全下、边池与平分底池。 |
| 常客与教练如何判断 | [常客策略](src/js/30_ai.js) 定义七位对手的行动倾向。[酒馆规则](src/js/35_tavern_rules.js) 负责教练分析、手牌还原与重打。 |
| 牌桌如何动起来 | [场景](src/js/50_scene.js) 和 [镜头](src/js/52_camera.js) 负责空间与视角。[筹码](src/js/60_chips.js) 和 [纸牌](src/js/70_cards.js) 根据引擎事件播放动画。 |
| 如何修改酒馆 | [Blender 主场景](rebuild/late_lamp.blend) · [场景导出](rebuild/export_game.py) · [打包脚本](build_index.py) |

<details>
<summary><strong>从 Blender 导出酒馆</strong></summary>

在 Blender 中保存对 `rebuild/late_lamp.blend` 的修改，再从仓库根目录依次运行。第一步会更新 `assets/tavern_rebuilt.glb`，第二步会重新生成游戏页面。

```bash
blender --background rebuild/late_lamp.blend --python-exit-code 1 --python rebuild/export_game.py
python build_index.py
```

从脚本重建整间酒馆会重新生成主场景，手工编辑前请另存副本。完整流程见[重建工作计划](rebuild/重建工作计划.md#复现)。早期四人桌的网格统计和资产校验见[初版技术记录](https://github.com/jjjmmmmm/texas-holdem-3d/blob/732798800929d7e56be0c5ccd3a52eb752e8652b/README.md#blender-资产流水线)。

</details>

<details>
<summary><strong>运行规则测试与浏览器测试</strong></summary>

牌型、规则引擎、AI 和酒馆逻辑可直接用 Node.js 验证。

```bash
node tests/eval.test.js
node tests/engine.test.js
node tests/ai.test.js
node tests/tavern.test.js
```

浏览器测试读取根目录的 `index.html`。请先构建页面，并准备好 Google Chrome 和 Node.js 可加载的 `playwright` 包。

```bash
node tests/e2e.js
node tests/camera.e2e.js
node tests/tavern.e2e.js
node tests/render-stability.e2e.js
node tests/table-visibility.e2e.js
node tests/stress.js --hands=100 --seats=8 --room=vip
```

</details>

## 素材与配乐

酒馆的木饰面、皮革、砖墙和部分家具取自 Poly Haven，采用 CC0 许可。各项来源见[场景素材清单](rebuild/重建工作计划.md#素材)。

Kevin MacLeod 创作的 [Night on the Docks – Piano](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100135) 与 [Local Forecast – Slower](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300011) 已转码为 OGG，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。

---

<p align="center">
  <a href="设计文档.md">设计文档</a>　·　
  <a href="工作计划.md">工作计划</a>　·　
  <a href="增补计划-01.md">第一轮增补</a>　·　
  <a href="增补计划-02.md">第二轮增补</a>　·　
  <a href="rebuild/重建工作计划.md">场景重建与验收</a>
</p>
