# 自介条生成器 · Profile Card Generator

<p>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2f7d32.svg"></a>
  <img alt="Vanilla JS" src="https://img.shields.io/badge/vanilla-JS-f7df1e.svg">
  <img alt="No build" src="https://img.shields.io/badge/build-none-4c8bf5.svg">
  <img alt="Offline" src="https://img.shields.io/badge/offline-ready-6c5ce7.svg">
</p>

> ### ⚠️ 本项目由 AI 生成
> 全部代码（HTML / CSS / JavaScript / 文档）均由 AI 编写，已通过语法检查与 DOM 级自动化测试，
> 但请在使用前自行评估。欢迎自由修改、二次分发。

一个**完全离线、零构建、零框架**的「自介条生成器」：在浏览器里编辑自己的资料，实时预览一张漂亮的个人介绍卡片，然后导出成图片、PDF、HTML 或可再编辑的数据文件。

- 纯原生 HTML / CSS / JavaScript，**双击 `index.html` 即可打开使用**（无需安装、无需联网、无需服务器）
- 不引用任何 CDN、外部字体、外部脚本；PDF / ZIP 所需库全部放在本地 `vendor/`
- 数据驱动：所有内容是一个 JS 对象，预览完全由它渲染；浏览器自动保存，随时导出备份

---

## 一、功能一览

### 五个分区（Tab，切换不丢数据）

| 分区 | 能做什么 |
| --- | --- |
| **编辑器** | 添加预制区 / 区块类型，编辑内容，排序、显隐、复制、删除；右侧实时预览（空白时会提示从哪开始） |
| **预览区** | 干净的所见即所得画面（无任何编辑按钮），可缩放、新窗口查看；**导出一律以它为准** |
| **设置区** | 简单全局修改（宽度、背景、字体、字号、颜色、圆角、间距、对齐…）+ 高级 CSS 编辑器 |
| **操作区** | 导出 PNG / PDF / 单文件 HTML / 多文件 ZIP / 数据 ZIP；保存与导入 |
| **数据区** | 查看、复制、直接编辑并应用当前全部数据（JSON） |

### 区块类型（六种）

| 类型 | 说明 |
| --- | --- |
| ① 普通标签式 | 多个小标签，按内容**自动排列换行**；每个 ≤25 字，可单独设文字色 / 背景色 |
| ② 普通条目式 | 一行一条，文本可换行；可切换「整行大框」或「小框 + 大框」，**切换会记住且不丢已填内容** |
| ③ 普通文本式 | 一个大文本框，宽高自适应内容 |
| ④ 图片式 | 宽度撑满，高度按原图比例自适应（不变形），支持上传 / 拖拽 / 粘贴 |
| ⑤ 图片标签式 | 左侧固定宽度小图 + 右侧标签 |
| ⑥ 图片条目式 | 左侧固定宽度小图 + 右侧条目（个人资料区就是这种） |

### 预制区（一键插入，内容可自由增删）

个人资料区（图片条目式：头像 + CN / 生日 / MBTI / 主圈）、标签、雷点、圈子列表、备注、主推 / 主CP。

> **默认是空白的**：打开工具时没有任何区块，按需用「预制区」一键插入，或从「区块类型」从零开始。
> 预制区插入的是空模板（字段名保留，如 CN / 生日 / MBTI / 主圈），直接填值即可。
> 「设置区 → 重置所有数据」会回到这份空白状态。

### 区块大标题

每个区块都可以有一个醒目的大标题（`.card-label`），显示在区块内容上方：

- 预制区自带标题：**基本信息 / 标签 / 雷点 / 圈子 / 主推 · 主CP / 备注**
- 从「区块类型」新建时按类型给默认标题：标签 / 条目 / 文本 / 图片 / 图片标签 / 图片条目
- 编辑器里每个区块顶部都有「区块标题」输入框，随时改名；**留空则不显示标题**
- 标题样式：加粗 + 主题强调色 + 左侧小色条 + 底部细分隔线，可用高级 CSS 的 `.card-label` 覆盖
- 内容为空的区块仍然不占版面（连标题一起隐藏），填上内容就会显示

### 编辑便利性

- 每个区块都能**上移 / 下移 / 显隐 / 复制 / 删除**（删除有确认）
- 预览里**点击任意区块或标签**，自动切到编辑器并定位、展开、聚焦到对应位置
- 每个区块都有自己的**大标题**（可改可留空），条目式还能随时切换整行 / 小框布局
- 每个区块可单独覆盖样式（标签色、背景、内边距、圆角、间距、对齐、左侧图片宽度…）
- 顶部快捷条：标题、区块底色、标签底色、标签字色，改完即时生效
- 撤销 / 重做（Ctrl+Z / Ctrl+Y），连续输入自动合并为一步

### 导出

| 格式 | 说明 |
| --- | --- |
| **PNG** | 1x / 2x / 3x 高清，可选透明背景 |
| **PDF** | 按预览区真实像素尺寸输出**一页**，不切版、不留多余白边 |
| **HTML 单文件** | CSS、图片、渲染代码全部内联进一个 `.html`，发给别人双击即可打开 |
| **HTML 多文件（ZIP）** | `index.html` + `css/` + `js/` + `images/`，结构清晰便于二次修改 |
| **数据 ZIP** | 完整项目文件 + `data.json`，之后可原样导入继续编辑 |
| **JSON** | 只要数据，轻量、方便分享与备份 |

### 其他

- 浏览器自动保存（localStorage，防抖 0.7 秒），状态栏显示「已自动保存 时:分:秒」
- 手动保存 / 读取浏览器存档；Ctrl+S 快捷保存
- 导入：JSON 或本工具导出的项目 ZIP（也支持拖拽）
- 图片过大自动压缩（最长边 1400px，背景图 1600px），优先输出 WebP 减小体积
- 空区块不报错、不占版面；导出前显示加载提示
- 移动端 / 窄屏可用：编辑器与预览上下堆叠，按钮自动换行

---

## 二、文件结构

```
profile_card/
├── index.html            # 唯一的页面入口（五个 Tab 的骨架）
├── css/
│   └── style.css         # 应用外壳 + 卡片基础结构 + 默认主题
├── js/
│   ├── data.js           # 默认数据、数据结构、区块类型元数据、校验/迁移
│   ├── render.js         # 预览渲染（数据 → DOM），用户 CSS 最后注入
│   ├── editor.js         # 区块增删改、排序、显隐、复制、各类编辑表单
│   ├── settings.js       # 设置区表单 + 高级 CSS 编辑器（行号/高亮/校验）
│   ├── export.js         # PNG / PDF / HTML / ZIP 导出与 JSON / ZIP 导入
│   └── main.js           # 入口、Tab、状态、撤销重做、持久化、预览缩放
├── vendor/               # 第三方库（本地，离线可用）
│   ├── html2canvas.min.js    # 备用截图（原生渲染失败时回退）  1.4.1  MIT
│   ├── jspdf.umd.min.js      # 把画布封装成 PDF        4.2.1  MIT
│   ├── jszip.min.js          # 打包 / 解包 ZIP        3.10.2 MIT 或 GPL-3.0
│   ├── html2canvas.LICENSE
│   ├── jspdf.LICENSE
│   └── jszip.LICENSE
├── README.md
└── LICENSE               # MIT
```

**脚本加载顺序**：`data.js → render.js → main.js → editor.js → settings.js → export.js`
（`main.js` 在 DOMContentLoaded 时统一启动，并在启动时取后三个模块。）

**分层约定**

- `index.html` 里只有页面结构，没有业务逻辑；
- `css/style.css` 只放样式，卡片结构规则与主题变量分离；
- 业务逻辑按职责分在 `js/` 六个文件中，关键函数都有简短注释；
- 第三方库不进业务文件，全部在 `vendor/`，页面通过 `<script src>` 本地引用（导出时才按需动态加载）。

---

## 三、使用方法

1. 解压（或直接打开目录），**双击 `index.html`**，用 Chrome / Edge / Firefox / Safari 等现代浏览器打开。
2. 在「编辑器」里改标题和内容；需要新内容就点上方「预制区」或「区块类型」。
3. 常改的样式去「设置区」；点预览里的区块也能直接跳到对应编辑卡片。
4. 想加特殊效果就写「高级 CSS」。
5. 到「操作区」导出图片 / PDF / HTML / 数据。

> 全部功能离线可用。若浏览器对本地文件限制较严（个别旧版浏览器禁止 `file://` 下读取同目录文件），
> 单文件 HTML / 多文件 ZIP 导出可能读不到源码，此时工具会自动使用内置兜底样式，并在控制台给出提示；
> 想要 100% 完整导出，可在项目目录执行 `python3 -m http.server 8000` 后用 `http://localhost:8000` 打开。

---

## 四、导出说明

- **图片 / PDF 以「预览区」为准**：Tab、按钮、编辑器等界面元素绝不会进入导出结果。
- **渲染方式：原生优先**。PNG / PDF 先把卡片序列化成 `SVG <foreignObject>` 交给浏览器自己绘制
  （渐变、渐变文字、flex 都能正确呈现，不会出现 `addColorStop` 之类的解析错误）；
  若浏览器不支持或渲染失败，会自动回退到 html2canvas，并把渐变背景换成纯色再试一次。
  导出成功的提示里会注明「原生渲染 / 已用兼容模式」。
- 在「设置区 / 操作区 / 数据区」点导出也没关系：工具会临时切回编辑器测量真实尺寸，
  导出完成后自动回到原来的分区；尺寸仍异常时会直接提示，不会产出 1×1 的空白图。
- PDF 页尺寸 = 卡片真实像素尺寸，一页装下，不会切版；透明背景在 PDF 中会自动垫白底。
- 单文件 HTML 里内联了 `data.js` 与 `render.js`，打开后直接渲染那张卡片，不需要任何外部文件。
- 多文件 HTML 版包含 `images/` 目录与 `data.json`，可直接改 CSS 再部署到任意静态站点。
- 数据 ZIP = 整个可编辑项目（含 `README.md`、`LICENSE`、`vendor/`），用「操作区 → 导入」读回即可继续编辑。
- 导出的文件名带时间戳，例如 `自介条_单文件_20260101-1200.html`。

---

## 五、自定义 CSS 说明

「设置区 → 高级 CSS」里的内容会作为**用户样式**保存（`settings.userCss`），
每张卡片末尾以 `<style id="card-user-css">` 注入，**优先级最高**，可以覆盖除内联 `style` 外的几乎所有规则。
它只影响生成的卡片外观，**不改动任何核心代码文件**；导出 HTML / 项目 ZIP 时一并带走。

**常用选择器**

| 选择器 | 目标 |
| --- | --- |
| `.card-root` | 整张卡片（含所有 CSS 变量） |
| `.card-inner` / `.card-stack` | 内容容器 / 区块列表 |
| `.card-title` | 标题 |
| `.card-block` | 所有区块 |
| `[data-kind="tags"]` | 指定类型区块（`tags` / `list` / `text` / `image` / `imageTags` / `imageList`） |
| `[data-block-id="blk-xxxx"]` | 指定区块（在编辑器里点「复制选择器」即可拿到） |
| `.card-tag` / `.card-item` / `.card-item__key` / `.card-item__value` | 标签 / 条目 / 条目名 / 条目内容 |
| `.card-image` / `.card-media-row__thumb` | 图片 / 左侧小图容器 |
| `.card-label` | 区块大标题（如「基本信息」「雷点」） |
| `.card-text` | 文本式区块内容 |

**可用 CSS 变量**（在 `.card-root` 上定义，部分带简写别名）

```
--card-width / --width          卡片宽度
--card-font / --font-family     字体
--card-font-size                基础字号
--card-text / --text-color      文字颜色（别名 --accent）
--card-bg / --bg                背景（纯色或渐变或图片）
--card-radius / --radius        卡片圆角
--card-padding                  内边距
--card-block-radius             区块圆角
--card-block-gap / --gap        区块间距
--card-tag-gap / --tag-gap      标签与条目间距
--card-block-bg                 区块背景色
--card-block-border             区块描边
--card-tag-color / --tag-color  标签文字色
--card-tag-bg / --tag-bg        标签背景色
--card-tag-radius / --tag-radius 标签圆角
--card-tag-padding              标签内边距
--card-align                    内容对齐
--card-title-align              标题对齐
--card-media-w                  左侧图片宽度（图片标签/条目式）
```

**示例**

```css
/* 让每个区块像一张浮起的小卡片 */
.card-block { box-shadow: 0 6px 18px rgba(80, 60, 140, .12); }

/* 标签改成胶囊形 */
.card-tag { border-radius: 999px; }

/* 只改某一个区块 */
[data-block-id="blk-abc123"] { background: #ffe4f0; }

/* 标题换成描边字 */
.card-title { -webkit-text-fill-color: transparent; -webkit-text-stroke: 1px #6b4fc4; }
```

**语法错误不影响运行**：编辑器会做括号 / 注释 / 字符串配对检查并尝试用浏览器 CSS 解析器校验，
有问题时在底部提示具体行号（可点击跳转），页面照常工作，改好即可继续生效。

---

## 六、数据结构（给二次开发者）

```js
{
  version: 1,
  title: "自介条",
  settings: {                 // 全局设置，见 js/data.js 的 DEFAULT_SETTINGS
    width: 460, fontFamily: "sans", fontSize: 15, textColor: "#3b2f4a",
    radius: 16, blockRadius: 10, padding: 22, blockGap: 14, tagGap: 8,
    align: "left", bgType: "gradient", bgColor: "#fdf6fb", bgColor2: "#eef2ff",
    bgAngle: 150, bgImage: "", bgFit: "cover", titleVisible: true, titleAlign: "center",
    blockBg: "rgba(255,255,255,0.78)", tagRadius: 8, tagTextColor: "#5b3fa8",
    tagBg: "#efe9ff", tagPadding: "4px 10px", userCss: ""
  },
  blocks: [
    { id: "blk-…", kind: "imageList", label: "基本信息", hidden: false, image: "data:image/…",
      itemLayout: "key",                      // key = 小框 + 大框；full = 整行大框
      items: [ { id: "it-…", key: "CN", value: "子睿皓皓" } ],
      style: { color: "", background: "", padding: "", gap: "", radius: "",
               align: "", tagColor: "", tagBg: "", imageWidth: "96" } },
    { id: "blk-…", kind: "tags", label: "标签", tags: [ { id: "tag-…", text: "画画", color: "", bg: "" } ], style: {…} },
    { id: "blk-…", kind: "text", text: "……", style: {…} },
    { id: "blk-…", kind: "image", image: "", style: {…} }
  ],
  meta: { updatedAt: "2026-01-01T00:00:00.000Z" }
}
```

- `kind` 只能是 `tags` / `list` / `text` / `image` / `imageTags` / `imageList`；
- 标签文字最长 25 字；图片存为 data URL；
- 导入时 `CardData.normalizeData()` 会校验、补全默认值并跳过无法识别的区块，返回警告列表。

---

## 七、第三方库与许可

| 库 | 版本 | 用途 | 许可 |
| --- | --- | --- | --- |
| [html2canvas](https://html2canvas.hertzen.com/) | 1.4.1 | 备用截图（原生 SVG 渲染失败时回退） | MIT |
| [jsPDF](https://github.com/parallax/jsPDF) | 4.2.1 | 把渲染好的画布封装成 PDF | MIT |
| [JSZip](https://stuk.github.io/jszip/) | 3.10.2 | 打包 / 读取 ZIP | MIT 或 GPL-3.0-or-later |

三个库的原始许可文件已附在 `vendor/` 目录（`*.LICENSE`）。本项目自身采用 **MIT License**，详见 [LICENSE](LICENSE)。

---

## 八、常见问题

**Q：双击打开后导出的 HTML 里样式不完整？**
A：说明浏览器禁止 `file://` 读取同目录文件，已自动用内置兜底样式。用本地服务器（`python3 -m http.server`）打开即可获得完整导出。

**Q：换了浏览器 / 清了缓存，内容不见了？**
A：自动保存只存在当前浏览器的 localStorage。请用「操作区 → 导出数据 ZIP / JSON」做备份，换环境后「导入」读回。

**Q：图片太大导出很慢？**
A：上传时会自动压缩到最长边 1400px。仍偏大时可减少图片数量，或导出前降低 PNG 倍数。

**Q：能改成多个人的卡片吗？**
A：可以。在编辑器里点「复制区块」组一份新内容，或复制整个目录另开一份数据。

**Q：支持哪些浏览器？**
A：支持 ES5 语法可用的现代浏览器；导出功能依赖 Canvas、`Blob`、`Promise`、`fetch`/`XHR`，建议使用最近两年的 Chrome / Edge / Firefox / Safari。

---

## 九、许可

本项目采用 **MIT License**（宽松协议，仅要求保留版权与许可声明），见 [LICENSE](LICENSE)。

第三方库版权归各自作者所有，遵循其原有许可。
