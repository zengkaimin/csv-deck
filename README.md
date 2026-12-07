# CSV Deck

An Obsidian workspace for `.csv` files: browse and edit tabular data as a **table**, **card gallery**, **Kanban board**, or **swipeable row detail sheet** — while writing back **only what you changed**, byte for byte.

Requires Obsidian 1.8.0 or later. Desktop and mobile. Automatically adapts UI text to English or Chinese based on your Obsidian language.

## Core guarantee

**Views never touch your CSV file — and never create extra sidecar files in your vault.** Sorting, column filters, summaries, derived formula columns, grouping, hidden columns, colour pills, row heights, and view settings are stored strictly in the plugin's own `.obsidian/plugins/csv-deck/data.json` (and automatically follow file renames/deletions, with dead-path cleanup on startup). Click around all day and `git diff` on your `.csv` stays empty.

When you edit a cell (inline in the table, inside a row card, by dragging a Kanban card across lanes, or via the New Row form), every untouched field keeps its exact original raw text — quoting, delimiter, line endings, BOM, and trailing newline preserved verbatim. If a file cannot round-trip cleanly on open, CSV Deck opens it read-only and tells you why instead of risking data corruption.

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

- **Table, Gallery & Kanban Board views.** Switch between a virtualised spreadsheet grid, a responsive card gallery, and a drag-and-drop Kanban board with one click. Dragging a card to another lane updates that cell directly in the CSV with full undo support.
- **Row detail card inspector.** Inspect and edit all columns of a row in a clean, grouped card view — docked beside the table on desktop (expandable to a centre card) and presented as a native bottom sheet on mobile.
  - **Left / right switching:** swipe left/right on mobile, use the `Prev` / `Next` footer bar, or press `Alt+←` / `Alt+→` on desktop.
  - **1-tap links & colour pills:** pure URL fields render as clickable link cards (with an edit button when you want to change the raw URL); `[[wikilinks]]` open notes directly; pill columns offer a 1-tap colour-coded dropdown populated live from existing values.
  - **Zero clutter:** empty fields automatically tuck behind a collapsible disclosure.
- **Visual Filter Builder & expressions.** Build multi-column filters with a structured popover (or mobile bottom sheet) supporting `contains`, `is`, `is not`, `>`, `>=`, `<`, `<=`, `is empty`, and `is not empty`, alongside power-user expressions (`10..20`, `/regex/`, `and`/`or`) in the optional header filter row.
- **New row card modal.** Add records comfortably on wide tables and phones via a vertical card form with live colour pill chips, boolean checkboxes, and `Cmd/Ctrl+Enter` submit.
- **Auto-fit column width & live selection stats.** Double-click any column resize handle to auto-fit its width (CJK-aware), and drag across multiple cells to see live `Selected · Sum · Avg` stats in the status bar.
- **Mobile-first compact chrome.** A single slim top bar keeps search and view tools tucked away until needed, giving maximum viewport height to your data on phones. URL cells also include a 1-tap open-link button.
- **Group by column & row density.** Group rows into collapsible sections with counts and live group subtotals; choose from 4 row heights (Short, Medium, Tall, Extra tall) with smooth virtualised scrolling.
- **Derived formula columns & footer summaries.** Compute extra read-only formula columns and per-column summaries without modifying the CSV file. See [docs/formulas.md](docs/formulas.md).
- **Spreadsheet editing ergonomics.** Multi-column sort (with explicit **Write order to file**), range copy/paste, checkboxes, pill autocomplete, `Cmd/Ctrl+Z` undo, and two-way Markdown pipe table conversion.
- **Automatic English & Chinese UI.** Follows Obsidian's language setting automatically with zero configuration.

## Commands

| Command | What it does |
| --- | --- |
| Convert Markdown table to a CSV file | Converts the pipe table under your cursor into a `.csv` file beside the note |
| Toggle between the table and the plain text | Switches between CSV Deck and the raw text editor |
| Toggle row details panel | Opens or closes the row card inspector |
| Toggle between table and gallery view | Switches between the table grid and the card gallery |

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
