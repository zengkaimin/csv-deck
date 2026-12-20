<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo/csv-deck-horizontal-dark.svg">
    <img src="docs/brand/logo/csv-deck-horizontal.svg" alt="CSV Deck" width="320">
  </picture>
</h1>

An **Airtable & NocoDB-style, local-first database workspace** for plain `.csv` files in Obsidian — with **zero vendor lock-in** and **100% native CSV portability**.

[![Buy Me a Coffee](docs/images/buy-me-a-coffee.svg)](https://buymeacoffee.com/zengkaimin)

Browse, analyse, and edit any `.csv` as a **table**, **card gallery**, **Kanban board**, **interactive Pele/Mermaid chart**, or **swipeable row detail sheet** — while keeping your underlying `.csv` completely standard so you can open, script, share, or migrate it freely with Excel, Numbers, Google Sheets, Python/Pandas, Git, or any other tool at any time.

Requires Obsidian **1.8.7** or later. Works seamlessly on **desktop and mobile**. Adapts automatically to your Obsidian theme and accent colour, and switches automatically between **English** and **Chinese** (`getLanguage()`).

![Table view with pills, tags, progress bars and the row detail panel](docs/images/table.png)

| Kanban board | Chart | Embedded in a note |
| --- | --- | --- |
| ![Kanban board grouped by status](docs/images/board.png) | ![Bar chart of budget by owner](docs/images/chart.png) | ![A CSV embedded in a Markdown note](docs/images/embed.png) |

---

## Why CSV Deck?

- **Airtable / NocoDB experience, right inside Obsidian.** Get multi-view switching (Table, Gallery, Kanban Board, Charts), rich field types (multi-select tags, star ratings, progress bars, currency, percentage), conditional colour highlighting, derived formula columns, visual filters, summaries, and a grouped row card inspector — without running a database server or leaving your vault.
- **100% native CSV — open and migrate anywhere.** Views **never touch your `.csv` file** and **never create sidecar/attachment files** in your vault. All view configuration (filters, sorting, hidden columns, rich formats, pinned tag colours, conditional rules, chart settings, derived formulas) lives strictly inside `.obsidian/plugins/csv-deck/data.json`, automatically following file renames and deletions. Click around all day and `git diff` on your `.csv` stays empty.
- **Byte-for-byte safe editing.** When you edit a cell (inline in the grid, in a row card, by dragging a Kanban card, via Find & Replace, Fill Down, Bulk Edit, Dedupe, or the New Row form), every untouched field keeps its exact original raw text — quoting, delimiter (`,` / `;` / `\t` / `|`), line endings (`CRLF`/`LF`), UTF-8 BOM, and trailing newline preserved verbatim. If a malformed file cannot round-trip cleanly on open, CSV Deck opens it read-only and explains why instead of risking silent data corruption.

---

## Install

**From Community plugins (recommended).** Open **Settings → Community plugins → Browse**, search for **CSV Deck**, install, and enable.

**From a GitHub release.** Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/zengkaimin/csv-deck/releases/latest) and copy all three into `<vault>/.obsidian/plugins/csv-deck/`. Or install via [BRAT](https://github.com/TfTHacker/obsidian42-brat) using `zengkaimin/csv-deck`.

**From source.**

```sh
npm install
npm run build
npm run install-to-vault -- "/path/to/your/vault"
```

Enable **CSV Deck** under **Settings → Community plugins** and open any `.csv` file. You can also click the CSV Deck icon in Obsidian's left ribbon to search and open a CSV quickly.

> **One plugin per extension.** Obsidian assigns `.csv` to one plugin at a time. Disable any other CSV plugin before enabling CSV Deck.

---

## Features

### Airtable / NocoDB-style views
- **Table, Gallery, Kanban Board & Chart views (`Alt+1` / `Alt+2` / `Alt+3` / `Alt+4`).**
  - **Table:** Spreadsheet grid virtualised by row and by column, built for long and wide CSVs, with pinned columns, column drag-and-drop reordering, auto-fit widths, multi-line row densities, grouping, checkboxes, and range selection stats.
  - **Gallery:** Responsive card grid with automatic cover image previews, collapsible groups, and conditional row accent stripes.
  - **Kanban Board:** Group rows into horizontal swimlanes by any column, drag cards across lanes (or press `Shift+←/→`) to write directly to the CSV with undo support, add cards directly inside a lane, and expand long lanes on demand.
  - **Interactive Charts (Obsidian Pele / Mermaid):** Group visible rows by any column (including multi-select tag splitting), aggregate by **Count**, **Sum**, **Average**, **Min**, or **Max**, switch between **Bar**, **Line**, and **Pie** charts rendered natively via Obsidian's built-in Pele/Mermaid engine (`loadMermaid()`), **Copy as Mermaid** straight into any Markdown note, and click any group in the breakdown list below to drill down and filter the table instantly.
- **Rich field formats & pinned tag colours.** Right-click any column header to display plain CSV values as **Single-select pills**, **Multi-select tags** (1-click inline tag toggle menu), **1–5 Star rating** (clickable right inside cells & cards), **Progress bar (%)** (live slider in cards & New Row modal), **Currency (`$` / `¥` / `€`)**, or **Percentage (%)**, and pin fixed semantic colours for specific options — all without altering the CSV syntax.
- **Conditional highlighting rules.** Automatically highlight matching cells or entire rows across Table, Gallery, Kanban Board, and embedded previews using 8 theme-adaptive semantic tones (`>`, `>=`, `<`, `<=`, `equals`, `contains`, `is empty`, etc.).
- **Row detail card inspector (`Alt+I`).** Inspect and edit every column in a clean property sheet — docked beside the table on desktop (expandable to a centre card) and presented as a unified iOS-style bottom sheet with left/right swipe navigation on mobile. Pure URLs render as 1-tap link cards; image URLs and `![[image.png]]` show clickable thumbnails; empty fields tuck neatly behind a collapsible disclosure.

### Native Obsidian integration
- **Rich `![[file.csv]]` live embeds.** Embed any `.csv` in a Markdown note, in Live Preview or Reading view, to render a live-updating table card that inherits your saved filters, sort, hidden columns, derived columns, rich field formats, and conditional rules — with clickable header sorting, 1-click **Copy as Markdown**, and **Open in CSV Deck**.
- **Row → Markdown note.** Turn any row into a native `.md` note with YAML Frontmatter properties (numbers, booleans, dates, multi-select arrays, and `source: "[[file.csv]]"`) plus optional `[[link]]` write-back straight from the row context menu or row detail card.
- **`[[Wikilink]]` highlighting, Page Preview & live `[[` autocomplete.** Inline `[[notes]]` highlight inside cells, support native Obsidian **Page Preview** on hover and `Mod+click` open, and trigger live Vault note autocomplete as soon as you type `[[`.
- **Drag notes from File Explorer.** Drop any `.md` file from File Explorer directly onto a table cell to insert `[[Note]]`.
- **Native menus, controls & desktop status bar.** Integrates with File Explorer right-click menus (**New CSV file** on folders, **Copy as Markdown table** on `.csv` files), pane `⋯` menus, Obsidian's native controls, and the desktop status bar (click range stats to copy).

### Fast filtering, data hygiene & spreadsheet ergonomics
- **Active filter chips & quick cell filtering.** Active column filters appear as removable chips beneath the toolbar with column header indicators; right-click any cell to **Filter by this value** or **Exclude this value** with zero typing.
- **Visual Filter Builder & filtered export.** Build multi-column filters (`contains`, `is`, `is not`, `>`, `>=`, `<`, `<=`, `is empty`, `is not empty`) or power-user expressions (`10..20`, `/regex/`, `and`/`or`), then **Export filtered rows to a new CSV** or **Copy filtered rows as Markdown** in one click.
- **Data Hygiene Toolkit.** **Remove duplicate rows** (by column or entire row, first/last keep, live duplicate preview), **Bulk edit selected rows** (works with Shift-selected rows or dragged cell ranges), **Trim column whitespace**, and **Find & Replace (`Cmd/Ctrl+H`)** — all single-step `Cmd/Ctrl+Z` undoable.
- **Formulas, summaries & power shortcuts.** Derived formula columns ([docs/formulas.md](docs/formulas.md)), footer & group summaries, native fuzzy **Quick Jump (`Cmd/Ctrl+G` / `Cmd/Ctrl+Shift+G`)**, **Fill Down (`Cmd/Ctrl+D`)**, range fill (`Cmd/Ctrl+Enter`), multi-column sort (with explicit **Write order to file**), TSV range copy/paste, and a built-in **`?` keyboard shortcuts cheat sheet**.

---

## Keyboard shortcuts

Press **`?`** anywhere inside CSV Deck to open the bilingual shortcuts cheat sheet.

| Context | Shortcut | Action |
| --- | --- | --- |
| **Global** | `Cmd/Ctrl + F` | Focus search bar (or field search when inside row card) |
| | `Cmd/Ctrl + H` | Open Find & Replace |
| | `Cmd/Ctrl + G` / `Cmd/Ctrl + Shift + G` | Quick jump to row / Quick jump to column |
| | `Alt + 1` / `Alt + 2` / `Alt + 3` / `Alt + 4` | Switch to Table / Gallery / Board / Chart view |
| | `Alt + I` | Toggle row details panel |
| | `Alt + N` | Open New Row card modal |
| | `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Undo / Redo CSV edits |
| | `?` | Open keyboard shortcuts cheat sheet |
| **Table** | `↑` `↓` `←` `→` / `Tab` / `Shift+Tab` | Move active cell (auto-scrolls vertically & horizontally) |
| | `Cmd/Ctrl + ↑/↓/←/→` / `Home` / `End` | Jump to first/last row or column |
| | `Shift + Arrows` / `Shift + Space` / `Cmd/Ctrl + A` | Extend selection / select row / select all |
| | `Space` | Toggle checkbox, or open/close row details card |
| | `Enter` / `F2` / type | Edit cell (`Cmd/Ctrl + Enter` fills range) |
| | `Cmd/Ctrl + D` | Fill down (top row of range, or cell above) |
| **Row card** | `←` `→` `↑` `↓` / `[` `]` / `Home` `End` | Step previous/next or first/last row card |
| | `Alt + ←/→` or `Alt + ↑/↓` | Step row cards even while typing in a field |
| | `Esc` | Exit edit / exit centre card / close inspector |
| **Gallery & Board** | `↑` `↓` `←` `→` / `Enter` / `Space` | Navigate cards across grid or swimlanes & open details |
| | `Shift + ←` / `Shift + →` (Board) | Move focused Kanban card to the left/right lane |

---

## Commands

All major actions are registered in Obsidian's Command Palette and can be bound to custom hotkeys in **Settings → Hotkeys**:

- Create new CSV file
- Convert Markdown table to a CSV file
- Add a new row
- Search in current CSV
- Find and replace
- Remove duplicate rows
- Show keyboard shortcuts
- Fill down
- Jump to row / Jump to column
- Switch to table / gallery / board / chart view
- Conditional highlighting
- Toggle row details panel
- Clear all filters
- Export filtered rows to new CSV
- Copy filtered rows as Markdown / Copy as Markdown table
- Toggle between the table and the plain text

---

## Privacy & offline guarantee

CSV Deck runs **100% locally and offline**:
- Zero network requests, telemetry, analytics, or external services.
- Zero extra files created inside your vault (no `.formulas.json` or hidden sidecar files).
- Your data stays in standard, human-readable `.csv` files you own forever.

---

## Support

I maintain CSV Deck in my spare time. If it saves you time, you can support development on [Buy Me a Coffee](https://buymeacoffee.com/zengkaimin).

---

## Documentation & development

- CSV format & round-trip guarantees: [docs/csv-format.md](docs/csv-format.md)
- Derived column formula reference: [docs/formulas.md](docs/formulas.md)
- Development workflow & architecture: [docs/dev-workflow.md](docs/dev-workflow.md) · [docs/handoff.md](docs/handoff.md)

```sh
npm install
npm run dev     # esbuild watch → main.js
npm test        # unit tests under Node (no Obsidian required)
npm run build   # typecheck + production bundle
npm run lint    # ESLint + obsidianmd rules
```

## License

[0BSD](LICENSE) — Copyright (C) 2026 by zengkaimin.
