# CSV Deck — 工程交接文档（Handoff）

> 面向后续接手开发、维护或迭代的工程师 / AI Agent。文档记录项目的不可妥协红线、完整架构地图、关键设计决策、已知坑点与验证流程。

---

## 1. 产品定位与三条不可妥协红线

- **插件身份**：`CSV Deck`（Plugin ID: `csv-deck`，仓库 `https://github.com/zengkaimin/csv-deck`，`minAppVersion: 1.8.7`）
- **定位**：Obsidian 本地优先、Linear 风格的 `.csv` 多维表格工作区——在**完全不破坏原 CSV 文本格式**的前提下，提供表格、画廊、看板、统计图表、行详情卡片、富字段样式、条件格式高亮、派生公式列和深度 Obsidian 联动。

### 三条红线（任何改动均不得违背）
1. **字节级 CSV 往返保真（Byte-for-Byte Preservation）**
   - 打开文件且不做修改时，`getViewData()` 必须原样返回读入的字符串；修改单元格时，仅重序列化被修改字段，未触碰的字段保留原始引号、分隔符、换行符（CRLF/LF）、BOM 与尾部换行。
   - 打开时通过 `verifyRoundTrip()` 校验，校验不通过自动进入只读保护模式并提示使用纯文本视图修复。
   - **所有视图状态（视图模式、筛选、排序、分组、列宽、隐藏列、公式列、富字段格式、固定标签配色、条件格式规则）绝不修改 `.csv` 文件。**
2. **零附属文件（Zero Sidecar Files in Vault）**
   - 所有按文件路径保存的元数据统一存储在 `.obsidian/plugins/csv-deck/data.json` 中，绝不在用户 Vault 内生成 `.formulas.json` 等额外文件。
   - 通过 `vault.on('rename')` / `vault.on('delete')` 实时迁移/清理。在 Obsidian 之外删除的文件不会在启动时清理：同步中的 Vault 里文件可能晚于 `data.json` 到达，按"文件不存在"清理会误删别的设备上的视图状态。这类条目由 `pruneFiles` 的 200 条上限按新旧淘汰（`state.ts` 里的 `pruneMissingPaths` 有单测但未接入）。
3. **100% 主题自适应 + 原生体验 + 双语自动切换**
   - 严禁硬编码浅色/深色背景或主色，一律基于 Obsidian CSS 变量（`--interactive-accent`、`--text-accent`、`--background-primary`、`--color-*` + `color-mix`）。
   - 图标统一使用 `src/icons.ts` 内置的定制 `100×100` Linear 风格双色 SVG 图标集（不依赖 Lucide）。
   - 文案通过 `src/i18n.ts` 根据 Obsidian `getLanguage()` 自动切换中英文。

---

## 2. 模块地图（Module Map）

```
src/
├── main.ts                  插件注册、19+ 命令面板指令、File Explorer 右键菜单、桌面状态栏、data.json 防抖读写与路径跟随
├── view.ts                  CsvDeckView (TextFileView)：读写文件、往返校验、撤销/重做栈、纯文本切换、pane 菜单、leaf Scope 快捷键
├── embed.ts                 Markdown `![[file.csv]]` 嵌入卡片：阅读模式走 post-processor，实时预览走 CodeMirror 扩展
├── commands.ts              新建 CSV、Markdown 表格转 CSV、筛选结果导出新 CSV、整表复制 Markdown
├── clipboard.ts             写剪贴板并在失败时提示（全插件统一入口）
├── markdownTable.ts         纯函数 Markdown 管道表解析/序列化（无 Obsidian 依赖）
├── state.ts                 data.json 数据结构、解析、向后兼容迁移、重置与条目上限淘汰（无 Obsidian 依赖）
├── history.ts               撤销/重做栈，每步只存序列化文本的差异补丁（无 Obsidian 依赖）
├── i18n.ts                  EN / ZH 双语字典与格式化函数（无 Obsidian 依赖）
├── icons.ts                 定制 100×100 双色 SVG 图标集注册
├── modals.ts                确认框、输入框、公式编辑器弹窗
├── settings.ts              Obsidian 插件设置页
├── csv/                     纯 CSV 内核（零 Obsidian 依赖，4000 次 fuzz 测试覆盖）
│   ├── document.ts          CsvDocument / RawField 内存模型（保留 raw 文本）
│   ├── parse.ts             分词、分隔符/BOM/EOL/引号风格探测、告警
│   ├── serialize.ts         最小化重序列化与 verifyRoundTrip
│   ├── types.ts             列类型推断（text/number/date/boolean）与排序比较器
│   └── model.ts             增删改行列、拖拽移动列、写回排序等全部写操作
└── table/
    ├── viewModel.ts         ViewState / TableModel / ModelCache（筛选、多列排序、派生公式求值；纯函数）
    ├── viewHelpers.ts       行高密度、分组构建、虚拟滚动窗口、链接/图片/wikilink 提取、选区统计、自动列宽（纯函数）
    ├── richFields.ts        富字段解析格式化（multiSelect/rating/progress/currency/percent）、固定配色、条件格式编译与求值（纯函数）
    ├── chartModel.ts        统计图表分组聚合引擎与 Mermaid/Pele 语法生成器（count/sum/avg/min/max、多选拆分、xychart-beta/pie；纯函数）
    ├── filter.ts            列筛选表达式编译器（数值/日期比较、范围 `..`、正则、`and`/`or`；纯函数）
    ├── filterBuilderModel.ts 可视化筛选行 ↔ 筛选表达式双向转换（纯函数）
    ├── findReplaceModel.ts  批量查找替换计算（支持全表/筛选范围、大小写、全字匹配；纯函数）
    ├── dataCleanModel.ts    数据清洗纯算法（整行/按列去重、列去空格、多选行批量改值；纯函数）
    ├── rowToNoteModel.ts    CSV 行转 Obsidian Markdown 笔记与 YAML Frontmatter 生成器（纯函数）
    ├── inspectorModel.ts    行卡片数据组装、字段搜索过滤、布尔切换（纯函数）
    ├── formula.ts           派生公式列词法/语法/求值引擎（纯函数）
    ├── summary.ts           底部汇总与分组统计（纯函数）
    ├── fields.ts            布尔值识别、URL 判定、枚举选项提取（纯函数）
    ├── range.ts             矩形选区、TSV 复制粘贴规划（纯函数）
    ├── richRender.ts        表格/画廊/看板/详情卡片/嵌入预览共用的富字段 DOM 渲染器
    ├── dom.ts               弹出窗口安全的 DOM 类型守卫（`asElement` / `isTextEntry`）
    ├── grid.ts              主视图编排器：单行工具栏、活跃筛选胶囊条、虚拟滚动表格、事件委托、键盘导航、列/行菜单
    ├── gallery.ts           响应式卡片画廊视图（支持封面缩略图、分组、分页、条件高亮、键盘导航）
    ├── board.ts             拖拽看板视图（泳道切换、按泳道加载更多、条件高亮、拖拽写回 CSV、`Shift+←/→` 键盘移卡）
    ├── chartView.ts         基于 Obsidian 内置 Pele/Mermaid 引擎（`loadMermaid()`）的统计图表视图（KPI、柱状图/折线图/饼图、一键复制 Mermaid、点击分组明细下钻筛选）
    ├── inspector.ts         行详情卡片面板（桌面停靠/展开居中卡片 + 移动端底部抽屉与左右滑动切行）
    ├── conditionalModal.ts  条件格式高亮规则配置弹窗（单元格/整行作用域 + 8 语义色板）
    ├── dataCleanModal.ts    去重预览与批量修改选中行弹窗
    ├── rowToNoteModal.ts    从单行生成 Obsidian Markdown 笔记（含可选回链）弹窗
    ├── shortcutsModal.ts    `?` 双语键盘快捷键速查弹窗
    ├── filterBuilder.ts     可视化筛选构建器弹层 + 一键导出当前筛选结果
    ├── fieldPicker.ts       列显隐控制弹层
    ├── createRowModal.ts    竖排表单新增行弹窗
    ├── findReplaceModal.ts  查找与替换弹窗（单步撤销）
    ├── jumpModal.ts         Obsidian 原生 FuzzySuggestModal 快速跳转行/列
    ├── cellSuggest.ts       单选标签列单元格内补全
    └── noteSuggest.ts       编辑单元格/卡片输入 `[[` 时触发的 Vault 笔记实时补全
```

---

## 3. 多维表格持久化结构（`data.json`）

`data.json` 顶层结构：
```json
{
  "settings": { "showRowNumbers": true, "rememberViewState": true, ... },
  "files": {
    "path/to/file.csv": {
      "viewMode": "grid | gallery | board | chart",
      "boardColumn": "status",
      "sort": [{ "column": 0, "descending": false }],
      "filters": { "status": "= Done" },
      "groupBy": "category",
      "hidden": ["notes"],
      "rowDensity": "compact | medium | tall | extra",
      "summaries": { "budget": "sum" },
      "pinned": 1,
      "types": { "budget": "number" },
      "widths": { "title": 240 },
      "pills": ["status"],
      "derived": [{ "id": "a1b2c3", "name": "Total", "formula": "[price] * [qty]" }],
      "fieldFormats": { "tags": { "kind": "multiSelect" }, "budget": { "kind": "currency", "symbol": "¥" } },
      "optionColors": { "status": { "done": 1, "blocked": 7 } },
      "conditionalRules": [{ "id": "r1", "columnKey": "budget", "operator": "gt", "value": "1000", "tone": 2, "scope": "row" }]
    }
  }
}
```

- **性能说明**：`data.json` 仅存轻量视图配置（单文件约 0.5–3 KB），Obsidian 启动时一次读入内存对象 `this.files`，切换文件/视图为 `O(1)` 内存查表，写入经 500ms 防抖且零磁盘全表扫描。

---

## 4. 关键工程约束与避坑指南

1. **Node 22 Type-Stripping 单测约束**
   - `npm test` 直接运行 `node --test 'tests/*.test.ts'`，**不加载 `obsidian` 模块**。
   - 任何被 `tests/` 引入的源码文件绝对不能 `import ... from 'obsidian'`；所有相对路径导入必须带 `.ts` 后缀；类构造函数禁用参数属性简写（`constructor(private x: number)`）。
2. **`eslint-plugin-obsidianmd` 规则**
   - DOM 元素类型守卫必须使用 Obsidian 扩展的 `el.instanceOf(HTMLElement)` / `el.instanceOf(HTMLInputElement)`（避免在多窗口 popout 下 `instanceof` 失效）；但 `TFile` / `TFolder` 正常使用 `instanceof`。
   - 命令面板 `name` 必须使用 Sentence case（仅首字母及专有名词大写，如 `Switch to chart view`）。
   - 使用 `getLanguage()` 要求 `manifest.json` 与 `versions.json` 中 `minAppVersion >= 1.8.7`。
   - `SearchComponent` 在 `obsidian` 类型定义中未暴露 `containerEl`，如需给外层加 class 使用 `searchComp.inputEl.parentElement?.addClass(...)`。
3. **Obsidian CSS 按钮优先级陷阱**
   - Obsidian 核心及社区主题对通用 `button` 设置了 `height: var(--input-height); background-color: var(--interactive-normal);`。
   - 插件内所有自定义按钮选择器必须写成 `.csv-deck button.csv-deck-xxx`（移动端同步加 `.is-mobile .csv-deck button.csv-deck-xxx`），并显式重置 `height`、`box-shadow`、`background-color`。
4. **虚拟滚动防回弹规则**
   - `grid.ts` 中 `renderBody()` 必须在清空 `tbody` **之前**读取 `scrollTop`、`clientHeight`、`offsetHeight`，否则浏览器强制重排会把滚动条瞬间夹回 0。
   - 超过 30 列的表按列虚拟化：一行只画固定列、视口内的列和两侧各 4 列，其余用 `td.csv-deck-gap`（`colspan`）占位，表头、表尾和 `<col>` 仍是全量。因此**不能假设某个单元格一定在 DOM 里**：`cellEl()` 可能返回 `null`，需要操作单元格时先 `scrollColumnIntoView()` 再 `renderBody(false)`（见 `beginEdit`）。
5. **8 色语义色板统一编号**
   - `is-tone-0..7`（以及 `is-rule-tone-0..7`）在 `styles.css`、`conditionalModal.ts`、`chartView.ts` 中统一为：
     `0=蓝(--color-blue)`, `1=绿(--color-green)`, `2=橙(--color-orange)`, `3=紫(--color-purple)`, `4=粉(--color-pink)`, `5=青(--color-cyan)`, `6=黄(--color-yellow)`, `7=红(--color-red)`；图表空值桶单独使用 `is-tone-empty`（`--text-faint`）。
6. **`tests/state.test.ts` 兼容断言**
   - 现有单测断言 `parseViewState({ viewMode: 'kanban' }).viewMode === 'grid'`，因此看板模式名固定为 `'board'`，四个合法 `ViewMode` 为 `'grid' | 'gallery' | 'board' | 'chart'`。

---

## 5. 日常开发、校验与发布流程

```sh
# 本地监听构建（配合 dev vault 的 hot-reload 插件）
npm run dev

# 完整质量门禁（发版前必跑）
npm run lint && npm test && npm run build

# 安装到本地测试库
npm run install-to-vault -- "/path/to/your/dev-vault"
```

### 发布新版本步骤
1. 同步更新 `package.json`、`manifest.json`、`versions.json` 版本号。
2. 跑通 `npm run lint && npm test && npm run build`，确认 0 errors 且单测全部通过。
3. 在 Dev Vault（桌面 + 移动端窄屏）做冒烟验收：
   - 打开未修改的 `.csv` 等待 2 秒自动保存，确认 `git diff` 为空；
   - 测试 4 种视图模式（表格 / 画廊 / 看板 / 统计）切换与记忆；
   - 测试富字段（多选标签、点击打星、进度条/滑块、货币、百分比）与固定选项配色；
   - 测试条件格式（单元格/整行高亮）与统计图表（Pele 柱状图/折线图/饼图 + 复制 Mermaid + 点击明细筛选）；
   - 测试 `![[file.csv]]` 嵌入、单元格 `[[` 补全与拖拽笔记入格、查找替换、导出筛选结果。
4. `git tag <version> && git push origin main --tags`，GitHub Actions 自动上传 `main.js`、`manifest.json`、`styles.css` 到 Release。

---

## 6. 明确不做与后续可选方向

- **明确不做（当前决策）**：跨 CSV 关联表 / Lookup / Rollup（保持单 CSV 文件独立自治、无外键耦合）。
- **未来可选打磨方向**：
  - 多视图标签栏拖拽排序；
  - 图表视图增加折线图/按日期月份自动分桶；
  - 导出图表摘要为 Markdown 表格；
  - 日历视图（按日期列渲染月视图）。
