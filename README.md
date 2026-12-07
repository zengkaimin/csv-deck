# CSV Deck

A Linear-inspired, local-first Obsidian workspace for `.csv` files: browse and edit tabular data as a **table**, **card gallery**, **Kanban board**, or **swipeable row detail sheet** — while writing back **only what you changed**, byte for byte.

Requires Obsidian 1.8.7 or later. Desktop and mobile. Automatically adapts to your Obsidian theme accent colour and switches cleanly between English and Chinese based on your Obsidian language.

## Core guarantee

**Views never touch your CSV file — and never create extra sidecar files in your vault.** Sorting, column filters, summaries, derived formula columns, grouping, hidden columns, colour pills, row heights, and view settings are stored strictly in the plugin's own `.obsidian/plugins/csv-deck/data.json` (and automatically follow file renames/deletions, with dead-path cleanup on startup). Click around all day and `git diff` on your `.csv` stays empty.

When you edit a cell (inline in the table, inside a row card, by dragging a Kanban card across lanes, via Find & Replace, Fill Down, or the New Row form), every untouched field keeps its exact original raw text — quoting, delimiter, line endings, BOM, and trailing newline preserved verbatim. If a file cannot round-trip cleanly on open, CSV Deck opens it read-only and tells you why instead of risking data corruption.

## Install

**From Community plugins.** Search for **CSV Deck** under Settings → Community plugins → Browse, install, and enable.

**From a GitHub release.** Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/zengkaimin/csv-deck/releases/latest) and copy all three into `<vault>/.obsidian/plugins/csv-deck/`. Or point [BRAT](https://github.com/TfTHacker/obsidian42-brat) at `zengkaimin/csv-deck`.

**From source.**

```sh
npm install
npm run build
npm run install-to-vault -- "/path/to/your/vault"
```

Enable **CSV Deck** under Settings → Community plugins and open any `.csv` file.

> **One plugin per extension.** Obsidian hands `.csv` to a single plugin at a time. Disable any other CSV plugin before enabling CSV Deck.

## Features

### Views & reading experience
- **Table, Gallery & Kanban Board views.** Switch between a virtualised horizontal-first spreadsheet grid, a responsive card gallery (with automatic image cover thumbnails), and a drag-and-drop Kanban board (`Alt+1` / `Alt+2` / `Alt+3`). Dragging or shifting a Kanban card across lanes writes directly to the CSV with full undo support.
- **Row detail card inspector.** Inspect and edit all columns of a row in a clean, grouped property sheet — docked beside the table on desktop (expandable to a centre card) and presented as a unified iOS-style bottom sheet on mobile.
  - **Smart header & switching:** swipe left/right on mobile, click `Prev` / `Next`, or use keyboard arrows / `[` `]` / `Alt+←/→`.
  - **Rich field previews:** pure URLs render as 1-tap link cards; image URLs and `![[image.png]]` vault embeds show clickable thumbnails; `[[wikilinks]]` open notes directly with Page Preview; pill columns offer a 1-tap colour-coded dropdown.
  - **Zero clutter:** empty fields automatically tuck behind a collapsible disclosure.
- **Theme-adaptive Linear UI.** Custom duotone icons and surface styling derive live from Obsidian's CSS variables (`--interactive-accent`, `--text-accent`, `--background-primary`, etc.) across light, dark, and community themes.

### Deep Obsidian integration
- **Markdown `![[file.csv]]` live embeds.** Embed any `.csv` file inside a Markdown note to render a clean, live-updating read-only preview table with a 1-click **Open in CSV Deck** button.
- **`[[Wikilink]]` highlighting, Page Preview & live `[[` autocomplete.** Inline `[[notes]]` highlight inside table cells, support native Obsidian **Page Preview** on hover and `Mod+click` new-tab/split open, and pop up live Vault note autocomplete as soon as you type `[[` in any cell or card editor.
- **Drag notes from File Explorer.** Drop any `.md` file from Obsidian's File Explorer straight onto a table cell to insert `[[Note]]`.
- **Native menus, controls & desktop status bar.** Integrates with File Explorer right-click menus (**New CSV file** on folders, **Copy as Markdown table** on `.csv` files), pane `⋯` menus, Obsidian's native `SearchComponent` / toggle / dropdown skins, and the desktop bottom status bar.

### Fast data cleaning & analysis
- **Visual Filter Builder & Filtered Export.** Build multi-column filters (`contains`, `is`, `is not`, `>`, `>=`, `<`, `<=`, `is empty`, `is not empty`) or power-user expressions (`10..20`, `/regex/`, `and`/`or`), then **Export filtered rows to a new CSV** or **Copy filtered rows as Markdown** in one click.
- **Find & Replace (`Cmd/Ctrl+H`).** Search and replace across all editable columns or a single column, optionally restricted to filtered rows, with live match counts and single-step `Cmd/Ctrl+Z` undo.
- **Native Quick Jump (`Cmd/Ctrl+G` & `Cmd/Ctrl+Shift+G`).** Fuzzy-jump to any visible row or column using Obsidian's native `FuzzySuggestModal`.
- **Drag column headers to reorder.** Drag any column header left or right to reorder columns directly in the CSV; double-click any resize edge to auto-fit column width (CJK-aware).
- **Spreadsheet ergonomics.** `Cmd/Ctrl+D` Fill Down, `Cmd/Ctrl+Enter` range fill, live `Selected · Sum · Avg` stats on range drag, multi-column sorting (with explicit **Write order to file**), derived formula columns ([docs/formulas.md](docs/formulas.md)), footer & group summaries, checkboxes, and range TSV copy/paste.
- **Automatic English & Chinese UI.** Follows Obsidian's language setting (`getLanguage()`) automatically with zero configuration.

## Keyboard shortcuts

| Context | Shortcut | Action |
| --- | --- | --- |
| **Global** | `Cmd/Ctrl + F` | Focus search bar (or field search when inside row card) |
| | `Cmd/Ctrl + H` | Open Find & Replace |
| | `Cmd/Ctrl + G` / `Cmd/Ctrl + Shift + G` | Quick jump to row / Quick jump to column |
| | `Alt + 1` / `Alt + 2` / `Alt + 3` | Switch to Table / Gallery / Board view |
| | `Alt + I` | Toggle row details panel |
| | `Alt + N` | Open New Row card modal |
| | `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` | Undo / Redo CSV edits |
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

## Commands

All major actions are registered in Obsidian's Command Palette and can be bound to custom hotkeys in **Settings → Hotkeys**:

- Create new CSV file
- Convert Markdown table to a CSV file
- Add a new row
- Search in current CSV
- Find and replace
- Fill down
- Jump to row / Jump to column
- Switch to table / gallery / board view
- Toggle row details panel
- Clear all filters
- Export filtered rows to new CSV
- Copy filtered rows as Markdown / Copy as Markdown table
- Toggle between the table and the plain text

## Privacy & offline guarantee

CSV Deck runs **100% locally and offline**:
- Zero network requests, telemetry, or external services.
- Zero extra files created inside your vault (no `.formulas.json` or attachment files).

## Development

```sh
npm install
npm run dev     # esbuild watch → main.js
npm test        # unit tests under Node (no Obsidian required)
npm run build   # typecheck + production bundle
npm run lint    # ESLint + obsidianmd rules
```

## License

[0BSD](LICENSE) — Copyright (C) 2026 by zengkaimin.
