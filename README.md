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

## 使用

### 1. 选择锚点

在地图上点击第一个 Portal，再在面板点击「选为 A」。用同样的方法选第二个 Portal 并点击「选为 B」。插件会在地图上预览底边。

用「锚点组」下拉菜单切换已保存的组，在「底边方向」选择 A → B 或 B → A。底边的方向决定哪一个锚点多需要一把钥匙。

点击「重选锚点」，选择「更换 A」或「更换 B」，再在地图上点击新的 Portal。另一端沿用原锚点。新组合会复制当前选区及其勾选状态，再自动选侧并重新规划。已有的组合会打开它自己的草案。原锚点组及其历史仍可从下拉菜单打开。

### 2. 添加并勾选选区

点击「添加选区」，在地图上依次点击多边形顶点，再点起点闭合。可以移动地图并继续添加选区，先前画过的范围会保留在地图上。

- 用面板里的复选框勾选选区，也可以点击地图上的选区范围或编号。所有勾选的区域一起参与计算，重叠的 Portal 会去重。
- 「定位」「补抓 Portal」「移除」分别作用于按钮所在的那一行。若选区内的 Portal 数量偏少，放大地图，等待 IITC 加载，再点击「补抓 Portal」。
- 在「选区」标题旁，可以用「顶点侧」自动选侧，也可以指定 A → B 的左侧或右侧。

### 3. 查看和调整规划

「规划区」显示层数、计划 Link 数和钥匙清单。地图编号从最内层开始，依次向外。钥匙数量按从零搭建整套方案计算。

- 缩放到 14 级及以下时隐藏地图上的 A、B、编号和 Portal 名称，15 级起显示。选区标签在 13 级及以下隐藏，超过 13 级就显示。各缩放级别都可点击选区边界或范围切换勾选。
- 点击地图上的编号会选中对应的 Portal，也可以在弹窗里点「跳过此点」。表格中也有「跳过」按钮。
- 将编号拖到附近的候选 Portal，可以试换顶点，插件会重新计算规划。
- 「锁定当前层」适合确认现有层以后继续加选区。「恢复初始规划」可撤回手动调整并按当前选区重算。
- 地图图层「嵌套三角 · 冲突预览」会用红色虚线标出与当前规划边相交的现有 Link。检测范围是 IITC 当前已加载的 Link，规划边包括底边和相邻顶点之间的边。

![地图上的编号顶点与规划区中的顺序和钥匙清单](docs/images/numbered-portals.png)

在「规划区」点击「估算 MU」，插件才会向 [DuckMU 在线服务](https://duckmubot-production.dickhard.workers.dev/#api) 提交当前方案的 Field 顶点坐标。每个顶点 Portal 旁显示对应主层的 MU，「侧三角明细」可以展开查看。总量以当前方案的 Field 全部成场为前提。若只收到部分结果，面板会显示已估算小计，并可重试失败项。

### 4. 自动保存和导出

- 草案随修改自动保存到当前浏览器。每次修改规划时，会将有选区的上一版草案加入当前锚点组的「规划历史」，每组最多保留最近 3 个版本。
- 在面板顶部选择颜色和填充透明度，再点「添加到 Draw Tools」。导出包含 A、B 的嵌套三角形，规划面板和地图预览会继续显示。透明度设为 100% 时只显示轮廓。

拖动面板标题栏可以移动位置，拖动底边把手可以调整高度。插件会记住这些设置。

### 5. 在多个设备上同步规划

在各设备安装本插件和 IITC Sync，并通过 IITC 的「Sync」登录同一个 Google 账号。Sync 通常每 3 分钟检查一次云端更新。草案仍会先保存到本机，离线时也可以编辑。

- Sync 按锚点组同步选区、当前草案和最近 3 条规划历史。面板位置、高度以及当前打开的锚点组由各设备分别保存。
- 首次同步会合并各设备已有的锚点组。同一组被并行修改时，两份草案会保留，可在该组的「同步冲突」里查看并采用另一份草案。
- 钥匙需求由当前规划重新计算。库存和已导出的 Draw Tools 图形分别由 IITC 的 Keys 和 Draw Tools 管理。
