# 嵌套三角 · Stacked Triangles

一个用于 Ingress IITC 的共底三角形规划插件。选定两个 Portal 作为锚点 A、B，再在地图上圈出候选范围，插件会从已勾选的选区中寻找一组由内到外的嵌套三角形。规划区会列出顶点顺序和各 Portal 所需的钥匙数量，选好的方案可写入 Draw Tools。

![嵌套三角的规划面板和地图上的共底三角形](docs/images/stacked-triangles-overview.png)

## 安装

### IITC Button

1. 安装并启用 [IITC Button](https://iitc.app/download)，在插件列表启用 **Draw tools**。
2. 点击浏览器工具栏上的 IITC Button 图标，再点击右上角齿轮。在设置中进入「插件 → 添加外部插件」。
3. 将下面的脚本地址粘贴到「Install from URL」，点击「安装」。也可以下载 [插件脚本](https://raw.githubusercontent.com/gomixo/ingress-stacked-triangles/main/double-anchor-planner.user.js) 后，在同一页面上传 `.user.js` 文件。
4. 刷新 [Ingress Intel Map](https://intel.ingress.com/)，从 IITC 工具箱打开「嵌套三角」。

```text
https://raw.githubusercontent.com/gomixo/ingress-stacked-triangles/main/double-anchor-planner.user.js
```

<p>
  <img src="docs/images/iitc-button-settings.png" alt="IITC Button 插件列表和右上角的设置入口" width="235">
  <img src="docs/images/add-external-plugin.png" alt="添加外部插件页面，支持粘贴脚本地址和上传文件" width="520">
</p>

### Tampermonkey 等脚本管理器

先安装 [IITC 核心脚本和 Draw Tools](https://iitc.app/userscripts)，再打开 [嵌套三角安装地址](https://raw.githubusercontent.com/gomixo/ingress-stacked-triangles/main/double-anchor-planner.user.js)，在脚本管理器中确认安装。刷新 Intel 地图后，从 IITC 工具箱打开插件。

如果你以前装过名为「固定双锚叠层规划」的试用版，请停用旧条目。使用同一个浏览器配置文件和 Intel 网址时，新版可以继续读取之前保存的锚点组、选区和历史。

## 使用

### 1. 选择锚点

在地图上点击第一个 Portal，再在面板点击「选为 A」。用同样的方法选第二个 Portal 并点击「选为 B」。插件会将底边显示在 Draw Tools 中。

展开「锚点组」可以切换已保存的组，或在「底边方向」选择 A → B、B → A。底边的方向决定哪一个锚点多需要一把钥匙。

### 2. 添加并勾选选区

点击「添加选区」，在地图上依次点击多边形顶点，再点起点闭合。可以移动地图并继续添加选区，先前画过的范围会保留在地图上。

- 用面板里的复选框勾选选区，也可以点击地图上的选区范围或编号。所有勾选的区域一起参与计算，重叠的 Portal 会去重。
- 「定位」「补抓 Portal」「移除」分别作用于按钮所在的那一行。若选区内的 Portal 数量偏少，放大地图，等待 IITC 加载，再点击「补抓 Portal」。
- 展开「选区」后，可以用「顶点侧」自动选侧，也可以指定 A → B 的左侧或右侧。

### 3. 查看和调整规划

「规划区」显示层数、计划 Link 数和钥匙清单。地图编号从最内层开始，依次向外。钥匙数量按从零搭建整套方案计算。

- 点击地图上的编号会选中对应的 Portal，也可以在弹窗里点「跳过此点」。表格中也有「跳过」按钮。
- 将编号拖到附近的候选 Portal，可以试换顶点，插件会重新计算规划。
- 「锁定当前层」适合确认现有层以后继续加选区。「恢复初始规划」可撤回手动调整并按当前选区重算。

![地图上的编号顶点与规划区中的顺序和钥匙清单](docs/images/numbered-portals.png)

### 4. 保存或导出

- 点击「保存草案」，可在当前锚点组的「规划历史」中找到并恢复该版本。锚点组、选区和规划历史保存在当前浏览器。
- 在面板顶部选择颜色和填充透明度，再点「添加到 Draw Tools」。导出的是包含 A、B 的嵌套三角形。透明度设为 100% 时只显示轮廓。
- 要检查方案与现场 Link 的冲突，可在 IITC 中启用 **Cross links**，并配合 Draw Tools 查看。

拖动面板标题栏可以移动位置，拖动底边把手可以调整高度。插件会记住这些设置。
