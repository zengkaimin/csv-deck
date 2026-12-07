# Session Handoff

## 当前目标
- 第三阶段（零配置版 + URL）：字段能力全部从列已有的数据推出来，不加配置、不加设置、不写伴随文件。用户明确不要复杂配置（"不想搞复杂"）。

## 完成标准
- 布尔列显示勾选框：点击或空格切换，写入该列自己最常用的写法（Yes/No、TRUE/FALSE、y/n）；用空白表示"否"的列取消勾选时清空；`n/a` 这类非布尔值保持文字不切换；选区内空格统一设成活动格切换后的状态；一步撤销；只读文件不写。
- 标签（pills）列编辑时下拉列出该列已有值：常用的在前，输入即过滤；只有开头匹配才自动高亮，完整输入的值排第一；Enter/Tab/Shift+Tab 取高亮项，第一次 Esc 放开高亮、按原样写入；可输入新值；鼠标点选；IME 输入法组字时不抢 Enter/方向键。
- URL 单元格（整格是 http/https 地址）显示为链接：Mac 上 Cmd+点击、其他平台 Ctrl+点击打开；普通点击照常选中。

## 不做
- 单/多选颜色配置、日期选择器、评分、任何需要按列配置的东西（docs/decisions.md 2026-12-08）。

## 已完成
- [x] src/table/fields.ts（booleanWords / toggledValue / isTicked / columnOptions / matchOptions / isUrl）+ tests/fields.test.ts（11 个）
- [x] src/table/cellSuggest.ts（编辑器下方的建议列表，挂在 document.body，滚动时跟随，编辑格滚出表格时隐藏）
- [x] grid.ts：RowPass.checks、勾选框渲染与点击/空格切换（toggleChecks）、链接渲染与 openLink、beginEdit/onEditorKey 接入建议列表、columnFacts 按 docVersion 缓存
- [x] styles.css：.rich-csv-check / .rich-csv-link / .rich-csv-suggest
- [x] README、docs/roadmap.md（新增 1.3 已完成；改写"Deliberately not"里"链接只当文字"的原则）、docs/decisions.md（新增 2026-12-08，并补上 12-07 条目末尾缺的空行）
- [x] 独立审查：2 个中等（筛掉的活动格仍可被空格切换；IME 组字 Enter 会选中建议）+ 9 个低级问题，已全部修复并复测
- 验证：339 tests pass，tsc 0，eslint 0 errors（4 个已知 deprecation 警告），build 通过

## 实测（隔离 Obsidian，CDP 驱动）
- 勾选框：点击、撤销、空白格空格→Yes→No、`n/a` 上空格打开检查面板、选区空格与撤销、TSV 文件 true/false/yes 混写、"全部勾上后再取消"写 false 而非空、双击勾选框不进入编辑、筛选后不可见的活动格按空格不写、手动设为布尔但值是 `x` 的列不显示勾选框
- 建议列表：打开/过滤/Enter/新值/Esc 放开/Esc 取消/方向键/直接打字开编/Tab/Shift+Tab/鼠标点选/仅包含匹配不自动高亮/多行文本时不高亮且方向键还给光标
- 链接：普通点击只选中、Cmd+点击打开（window.open 已打桩，未真正打开浏览器）、非链接文本 Cmd+点击不打开、双击可编辑、Shift+点击扩展选区
- 2 万行：2 万个不同值的列打开建议约 17ms，过滤每键约 4ms；3 个值的列约 4ms，缓存后 1.5ms

## 未验证
- [ ] 真实 IME（中文/日文输入法）组字时的 Enter/方向键（CDP 无法模拟 isComposing）
- [ ] Cmd+点击是否真的在系统浏览器打开（测试里打桩了 window.open）
- [ ] 只读文件里勾选框的锁定样式（逻辑已确认不写）
- [ ] 手机端：勾选框点按切换、建议列表点选（移动端 mousedown 阻止失焦是否可靠）；手机上链接不可打开（已在文档说明）
- [ ] 弹出窗口（popout）里点选建议
- [ ] 前两阶段遗留：真实触控板手感、与 Excel/Sheets 剪贴板往返

## 已知限制
- 勾选框列里，空格切换勾选而不再打开检查面板（其他格、只读文件不变）。
- 双击勾选框 = 切两次（两步撤销，净值不变）。
- Obsidian 默认 F2 是"重命名文件"（既有问题）。
- CDP 合成 Meta+A 会卡死渲染进程，需带 `commands:['selectAll']`。

## 关键文件
- src/table/fields.ts, src/table/cellSuggest.ts, src/table/grid.ts, styles.css, tests/fields.test.ts, docs/decisions.md, docs/roadmap.md, README.md

## 下一步（给下一个 agent）
1. 请用户手动确认：中文输入法在标签列编辑、Cmd+点击链接打开浏览器。
2. 可选：检查面板和画廊视图里也显示勾选框/链接（目前只在表格里）。
3. 可选：选区右键菜单（复制/粘贴/清空）；状态栏显示选区计数与求和。

## 决策 / 约束
- 2026-12-07 用户选第三阶段"零配置版，再加 URL"，并同意改写"链接只当文字"原则（只限整格 http/https，修饰键才打开）。
- 本目录不是 git 仓库；第一阶段前的源码备份在 /tmp/richcsv-backup。
- 实测方法：独立 `--user-data-dir` + 临时 vault + `--remote-debugging-port=9333`，加 `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling`；直接写 CDP 脚本。插件改动后用 `app.plugins.disablePlugin/enablePlugin` 重载；`grid.setColumnType` / `grid.togglePillColumn` 可直接设列类型和标签列。

## 最近更新
- 2026-12-07 by Droid：第三阶段（零配置版 + URL）完成，审查问题已修复并复测；测试实例已关闭，临时文件已清理。
