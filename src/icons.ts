import { addIcon } from 'obsidian';

/**
 * Custom Linear-inspired geometric duotone icon set for CSV Deck.
 *
 * Every icon is drawn on Obsidian's native `100×100` `addIcon` coordinate grid
 * with a uniform crisp optical stroke (`7.2` ≈ `1.45px` at 20px) and subtle
 * theme-adaptive duotone fills (`currentColor` at low opacity via `.cd-duo`),
 * so icons seamlessly follow light/dark modes and any user accent colour.
 */

export const ICONS = {
	brand: 'csv-deck-i-brand',
	csvFile: 'csv-deck-i-csv-file',
	table: 'csv-deck-i-table',
	gallery: 'csv-deck-i-gallery',
	board: 'csv-deck-i-board',
	chart: 'csv-deck-i-chart',
	chartLine: 'csv-deck-i-chart-line',
	chartPie: 'csv-deck-i-chart-pie',
	source: 'csv-deck-i-source',
	markdown: 'csv-deck-i-markdown',
	search: 'csv-deck-i-search',
	sliders: 'csv-deck-i-sliders',
	panel: 'csv-deck-i-panel',
	inspect: 'csv-deck-i-inspect',
	fields: 'csv-deck-i-fields',
	eye: 'csv-deck-i-eye',
	eyeOff: 'csv-deck-i-eye-off',
	filter: 'csv-deck-i-filter',
	group: 'csv-deck-i-group',
	sort: 'csv-deck-i-sort',
	density: 'csv-deck-i-density',
	plus: 'csv-deck-i-plus',
	minus: 'csv-deck-i-minus',
	addCol: 'csv-deck-i-add-col',
	formula: 'csv-deck-i-formula',
	sigma: 'csv-deck-i-sigma',
	writeSort: 'csv-deck-i-write-sort',
	alert: 'csv-deck-i-alert',
	arrowLeft: 'csv-deck-i-arrow-left',
	arrowUp: 'csv-deck-i-arrow-up',
	arrowDown: 'csv-deck-i-arrow-down',
	chevronUp: 'csv-deck-i-chevron-up',
	chevronDown: 'csv-deck-i-chevron-down',
	chevronLeft: 'csv-deck-i-chevron-left',
	chevronRight: 'csv-deck-i-chevron-right',
	external: 'csv-deck-i-external',
	subSort: 'csv-deck-i-sub-sort',
	close: 'csv-deck-i-close',
	type: 'csv-deck-i-type',
	pin: 'csv-deck-i-pin',
	pill: 'csv-deck-i-pill',
	fitWidth: 'csv-deck-i-fit-width',
	reset: 'csv-deck-i-reset',
	trash: 'csv-deck-i-trash',
	edit: 'csv-deck-i-edit',
	colLeft: 'csv-deck-i-col-left',
	colRight: 'csv-deck-i-col-right',
	rowAbove: 'csv-deck-i-row-above',
	rowBelow: 'csv-deck-i-row-below',
	copy: 'csv-deck-i-copy',
	check: 'csv-deck-i-check',
	collapse: 'csv-deck-i-collapse',
	expand: 'csv-deck-i-expand',
	more: 'csv-deck-i-more',
	maximize: 'csv-deck-i-maximize',
	minimize: 'csv-deck-i-minimize',
	note: 'csv-deck-i-note',
	palette: 'csv-deck-i-palette',
	star: 'csv-deck-i-star',
} as const;

export type CsvDeckIcon = (typeof ICONS)[keyof typeof ICONS];

const S = 'fill="none" stroke="currentColor" stroke-width="7.6" stroke-linecap="round" stroke-linejoin="round"';
const D = 'class="cd-duo" fill="currentColor" fill-opacity="0.18" stroke="none"';

const SVG_LIBRARY: Record<CsvDeckIcon, string> = {
	// Open Comma, with a wider opening for small tabs and note embeds.
	[ICONS.brand]: '<path fill="currentColor" stroke="none" d="M8 17Q8 8 17 8H48C75 8 92 24 92 50S75 92 48 92H41C60 77 68 60 68 43C68 32 60 25 49 25H38Q28 25 28 35V49Q28 59 38 59H48C43 72 34 83 22 92H17Q8 92 8 83Z"/>',

	// Flat table with 2px gaps between cells at the picker's 24px icon size.
	[ICONS.csvFile]: '<path fill="currentColor" stroke="none" d="M12.5 29.2Q12.5 16.7 25 16.7H75Q87.5 16.7 87.5 29.2V33.3H12.5ZM12.5 41.7H37.5V58.3H12.5ZM45.8 41.7H87.5V58.3H45.8ZM12.5 66.7H37.5V83.3H25Q12.5 83.3 12.5 70.8ZM45.8 66.7H87.5V70.8Q87.5 83.3 75 83.3H45.8Z"/>',

	// Views
	[ICONS.table]: `<rect ${D} x="13" y="16" width="74" height="21" rx="8"/><g ${S}><rect x="13" y="16" width="74" height="68" rx="12"/><line x1="13" y1="37" x2="87" y2="37"/><line x1="13" y1="60" x2="87" y2="60"/><line x1="40" y1="37" x2="40" y2="84"/></g>`,
	[ICONS.gallery]: `<rect ${D} x="13" y="13" width="31" height="31" rx="8"/><rect ${D} x="56" y="56" width="31" height="31" rx="8"/><g ${S}><rect x="13" y="13" width="31" height="31" rx="8"/><rect x="56" y="13" width="31" height="31" rx="8"/><rect x="13" y="56" width="31" height="31" rx="8"/><rect x="56" y="56" width="31" height="31" rx="8"/></g>`,
	[ICONS.board]: `<rect ${D} x="13" y="15" width="20" height="58" rx="6"/><rect ${D} x="40" y="15" width="20" height="38" rx="6"/><rect ${D} x="67" y="15" width="20" height="68" rx="6"/><g ${S}><rect x="13" y="15" width="20" height="58" rx="6"/><rect x="40" y="15" width="20" height="38" rx="6"/><rect x="67" y="15" width="20" height="68" rx="6"/></g>`,
	[ICONS.chart]: `<rect ${D} x="16" y="48" width="16" height="36" rx="5"/><rect ${D} x="42" y="22" width="16" height="62" rx="5"/><rect ${D} x="68" y="36" width="16" height="48" rx="5"/><g ${S}><rect x="16" y="48" width="16" height="36" rx="5"/><rect x="42" y="22" width="16" height="62" rx="5"/><rect x="68" y="36" width="16" height="48" rx="5"/></g>`,
	[ICONS.chartLine]: `<polygon ${D} points="18,68 40,42 62,55 84,24 84,82 18,82"/><g ${S}><path d="M14 82h72"/><path d="M18 68l22-26 22 13 22-31"/></g>`,
	[ICONS.chartPie]: `<path ${D} d="M50 50V16a34 34 0 0 1 34 34z"/><g ${S}><circle cx="50" cy="50" r="34"/><path d="M50 16v34h34"/></g>`,
	[ICONS.source]: `<path ${D} d="M22 14h38l18 18v54a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8z"/><g ${S}><path d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><path d="M58 14v20h20"/><path d="M40 54l-9 9 9 9"/><path d="M56 54l9 9-9 9"/></g>`,
	[ICONS.markdown]: `<rect ${D} x="22" y="20" width="56" height="66" rx="9"/><g ${S}><rect x="34" y="12" width="32" height="14" rx="5"/><path d="M34 19H24a6 6 0 0 0-6 6v57a6 6 0 0 0 6 6h52a6 6 0 0 0 6-6V25a6 6 0 0 0-6-6H66"/><line x1="34" y1="48" x2="66" y2="48"/><line x1="34" y1="65" x2="58" y2="65"/></g>`,

	// Search & chrome
	[ICONS.search]: `<circle ${D} cx="45" cy="45" r="27"/><g ${S}><circle cx="45" cy="45" r="27"/><line x1="65" y1="65" x2="86" y2="86"/></g>`,
	[ICONS.sliders]: `<circle ${D} cx="34" cy="28" r="9"/><circle ${D} cx="66" cy="52" r="9"/><circle ${D} cx="42" cy="76" r="9"/><g ${S}><line x1="14" y1="28" x2="25" y2="28"/><line x1="43" y1="28" x2="86" y2="28"/><circle cx="34" cy="28" r="9"/><line x1="14" y1="52" x2="57" y2="52"/><line x1="75" y1="52" x2="86" y2="52"/><circle cx="66" cy="52" r="9"/><line x1="14" y1="76" x2="33" y2="76"/><line x1="51" y1="76" x2="86" y2="76"/><circle cx="42" cy="76" r="9"/></g>`,
	[ICONS.panel]: `<rect ${D} x="59" y="16" width="28" height="68" rx="8"/><g ${S}><rect x="13" y="16" width="74" height="68" rx="12"/><line x1="59" y1="16" x2="59" y2="84"/></g>`,
	[ICONS.inspect]: `<rect ${D} x="58" y="16" width="29" height="68" rx="8"/><g ${S}><rect x="13" y="16" width="74" height="68" rx="12"/><line x1="58" y1="16" x2="58" y2="84"/><path d="M40 39l-11 11 11 11"/></g>`,

	// View controls
	[ICONS.fields]: `<rect ${D} x="14" y="18" width="29" height="64" rx="8"/><g ${S}><rect x="14" y="18" width="72" height="64" rx="12"/><line x1="50" y1="18" x2="50" y2="82"/></g>`,
	[ICONS.eye]: `<path ${D} d="M12 50c10-18 24-26 38-26s28 8 38 26c-10 18-24 26-38 26S22 68 12 50z"/><g ${S}><path d="M12 50c10-18 24-26 38-26s28 8 38 26c-10 18-24 26-38 26S22 68 12 50z"/><circle cx="50" cy="50" r="12"/></g>`,
	[ICONS.eyeOff]: `<g ${S}><path d="M16 16l68 68"/><path d="M42 43a12 12 0 0 0 15 15"/><path d="M35 27a46 46 0 0 1 15-3c14 0 28 8 38 26a58 58 0 0 1-14 16"/><path d="M62 72a42 42 0 0 1-12 2c-14 0-28-8-38-24a59 59 0 0 1 15-17"/></g>`,
	[ICONS.filter]: `<polygon ${D} points="14,22 86,22 59,54 59,78 41,84 41,54"/><g ${S}><path d="M16 24h68"/><path d="M26 48h48"/><path d="M38 72h24"/></g>`,
	[ICONS.group]: `<polygon ${D} points="50,14 86,33 50,52 14,33"/><g ${S}><polygon points="50,14 86,33 50,52 14,33"/><path d="M14 53l36 19 36-19"/><path d="M14 71l36 18 36-18"/></g>`,
	[ICONS.sort]: `<g ${S}><path d="M33 78V22"/><path d="M20 35l13-13 13 13"/><path d="M67 22v56"/><path d="M54 65l13 13 13-13"/></g>`,
	[ICONS.density]: `<rect ${D} x="15" y="18" width="70" height="16" rx="5"/><rect ${D} x="15" y="66" width="70" height="16" rx="5"/><g ${S}><rect x="15" y="18" width="70" height="16" rx="5"/><line x1="15" y1="50" x2="85" y2="50"/><rect x="15" y="66" width="70" height="16" rx="5"/></g>`,

	// Actions
	[ICONS.plus]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><line x1="50" y1="22" x2="50" y2="78"/><line x1="22" y1="50" x2="78" y2="50"/></g>`,
	[ICONS.minus]: `<g ${S}><line x1="22" y1="50" x2="78" y2="50"/></g>`,
	[ICONS.addCol]: `<rect ${D} x="62" y="18" width="24" height="64" rx="7"/><g ${S}><rect x="14" y="18" width="72" height="64" rx="11"/><line x1="38" y1="18" x2="38" y2="82"/><line x1="62" y1="18" x2="62" y2="82"/></g>`,
	[ICONS.formula]: `<rect ${D} x="20" y="14" width="60" height="22" rx="7"/><g ${S}><rect x="20" y="14" width="60" height="72" rx="11"/><line x1="34" y1="31" x2="66" y2="31"/><circle cx="35" cy="52" r="2.5"/><circle cx="50" cy="52" r="2.5"/><circle cx="65" cy="52" r="2.5"/><circle cx="35" cy="69" r="2.5"/><line x1="50" y1="69" x2="66" y2="69"/></g>`,
	[ICONS.sigma]: `<path ${D} d="M76 20H24l26 30-26 30h52z"/><g ${S}><path d="M76 24v-6H24l27 32-27 32h52v-6"/></g>`,
	[ICONS.writeSort]: `<g ${S}><path d="M28 20v60"/><path d="M16 68l12 12 12-12"/><line x1="50" y1="26" x2="84" y2="26"/><line x1="50" y1="50" x2="74" y2="50"/><line x1="50" y1="74" x2="64" y2="74"/></g>`,
	[ICONS.alert]: `<path ${D} d="M50 16L86 82H14z"/><g ${S}><path d="M44 20L15 74a7 7 0 0 0 6 10h58a7 7 0 0 0 6-10L56 20a7 7 0 0 0-12 0z"/><line x1="50" y1="42" x2="50" y2="59"/><circle cx="50" cy="72" r="2"/></g>`,

	// Arrows & chevrons
	[ICONS.arrowLeft]: `<g ${S}><line x1="80" y1="50" x2="22" y2="50"/><path d="M43 29L22 50l21 21"/></g>`,
	[ICONS.arrowUp]: `<g ${S}><line x1="50" y1="80" x2="50" y2="22"/><path d="M29 43l21-21 21 21"/></g>`,
	[ICONS.arrowDown]: `<g ${S}><line x1="50" y1="20" x2="50" y2="78"/><path d="M29 57l21 21 21-21"/></g>`,
	[ICONS.chevronUp]: `<g ${S}><path d="M24 62l26-26 26 26"/></g>`,
	[ICONS.chevronDown]: `<g ${S}><path d="M24 38l26 26 26-26"/></g>`,
	[ICONS.chevronLeft]: `<g ${S}><path d="M62 24L36 50l26 26"/></g>`,
	[ICONS.chevronRight]: `<g ${S}><path d="M38 24l26 26-26 26"/></g>`,
	[ICONS.external]: `<rect ${D} x="18" y="34" width="48" height="48" rx="9"/><g ${S}><path d="M58 18h24v24"/><line x1="46" y1="54" x2="82" y2="18"/><path d="M74 56v18a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8V34a8 8 0 0 1 8-8h18"/></g>`,
	[ICONS.subSort]: `<g ${S}><path d="M24 20v30a12 12 0 0 0 12 12h42"/><path d="M62 46l16 16-16 16"/></g>`,
	[ICONS.close]: `<g ${S}><line x1="25" y1="25" x2="75" y2="75"/><line x1="75" y1="25" x2="25" y2="75"/></g>`,

	// Column & row menu icons
	[ICONS.type]: `<circle ${D} cx="32" cy="68" r="15"/><rect ${D} x="54" y="54" width="28" height="28" rx="6"/><g ${S}><polygon points="50,16 68,44 32,44"/><circle cx="32" cy="68" r="14"/><rect x="55" y="54" width="27" height="27" rx="6"/></g>`,
	[ICONS.pin]: `<path ${D} d="M34 18h32l-4 24 14 14H24l14-14z"/><g ${S}><path d="M34 18h32l-4 24 14 14H24l14-14-4-24z"/><line x1="50" y1="56" x2="50" y2="86"/></g>`,
	[ICONS.pill]: `<rect ${D} x="14" y="31" width="72" height="38" rx="19"/><g ${S}><rect x="14" y="31" width="72" height="38" rx="19"/><circle cx="33" cy="50" r="5" fill="currentColor" stroke="none"/></g>`,
	[ICONS.fitWidth]: `<g ${S}><line x1="16" y1="22" x2="16" y2="78"/><line x1="84" y1="22" x2="84" y2="78"/><line x1="30" y1="50" x2="70" y2="50"/><path d="M40 40L30 50l10 10"/><path d="M60 40l10 10-10 10"/></g>`,
	[ICONS.reset]: `<g ${S}><path d="M22 48a28 28 0 1 0 8-20L18 40"/><path d="M18 20v20h20"/></g>`,
	[ICONS.trash]: `<path ${D} d="M28 30h44l-4 52a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6z"/><g ${S}><line x1="16" y1="30" x2="84" y2="30"/><path d="M38 30V20a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v10"/><path d="M28 30l4 52a6 6 0 0 0 6 6h24a6 6 0 0 0 6-6l4-52"/></g>`,
	[ICONS.edit]: `<path ${D} d="M20 80l4-18 44-44 14 14-44 44z"/><g ${S}><path d="M18 82l5-20L65 20a8 8 0 0 1 11 0l4 4a8 8 0 0 1 0 11L38 77z"/></g>`,
	[ICONS.colLeft]: `<g ${S}><line x1="18" y1="20" x2="18" y2="80"/><line x1="82" y1="50" x2="36" y2="50"/><path d="M52 34L36 50l16 16"/></g>`,
	[ICONS.colRight]: `<g ${S}><line x1="82" y1="20" x2="82" y2="80"/><line x1="18" y1="50" x2="64" y2="50"/><path d="M48 34l16 16-16 16"/></g>`,
	[ICONS.rowAbove]: `<g ${S}><line x1="20" y1="18" x2="80" y2="18"/><line x1="50" y1="82" x2="50" y2="36"/><path d="M34 52l16-16 16 16"/></g>`,
	[ICONS.rowBelow]: `<g ${S}><line x1="20" y1="82" x2="80" y2="82"/><line x1="50" y1="18" x2="50" y2="64"/><path d="M34 48l16 16 16-16"/></g>`,
	[ICONS.copy]: `<rect ${D} x="34" y="34" width="50" height="50" rx="9"/><g ${S}><rect x="34" y="34" width="50" height="50" rx="9"/><path d="M66 34V24a8 8 0 0 0-8-8H24a8 8 0 0 0-8 8v34a8 8 0 0 0 8 8h10"/></g>`,
	[ICONS.check]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><path d="M24 52l18 18 34-38"/></g>`,
	[ICONS.collapse]: `<g ${S}><path d="M32 24l18 16 18-16"/><path d="M32 76l18-16 18 16"/></g>`,
	[ICONS.expand]: `<g ${S}><path d="M32 38l18-16 18 16"/><path d="M32 62l18 16 18-16"/></g>`,
	[ICONS.more]: `<g fill="currentColor" stroke="none"><circle cx="24" cy="50" r="7.5"/><circle cx="50" cy="50" r="7.5"/><circle cx="76" cy="50" r="7.5"/></g>`,
	[ICONS.maximize]: `<g ${S}><path d="M58 18h24v24"/><line x1="56" y1="44" x2="82" y2="18"/><path d="M42 82H18V58"/><line x1="44" y1="56" x2="18" y2="82"/></g>`,
	[ICONS.minimize]: `<g ${S}><path d="M56 20v24h24"/><line x1="82" y1="18" x2="56" y2="44"/><path d="M44 80V56H20"/><line x1="18" y1="82" x2="44" y2="56"/></g>`,
	[ICONS.note]: `<path ${D} d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><g ${S}><path d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><path d="M58 14v20h20"/><line x1="32" y1="52" x2="68" y2="52"/><line x1="32" y1="68" x2="56" y2="68"/></g>`,
	[ICONS.palette]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><path d="M50 16a34 34 0 1 0 0 68c5 0 8-3 8-7 0-2-1-4-2-5s-2-3-2-5c0-4 3-7 7-7h8a15 15 0 0 0 15-15c0-16-15-29-34-29z"/><circle cx="33" cy="43" r="3" fill="currentColor" stroke="none"/><circle cx="48" cy="32" r="3" fill="currentColor" stroke="none"/><circle cx="65" cy="41" r="3" fill="currentColor" stroke="none"/></g>`,
	[ICONS.star]: `<polygon ${D} points="50,14 61,37 86,40 68,58 72,83 50,71 28,83 32,58 14,40 39,37"/><g ${S}><polygon points="50,14 61,37 86,40 68,58 72,83 50,71 28,83 32,58 14,40 39,37"/></g>`,
};

let registered = false;

/** Registers every CSV Deck icon with Obsidian once per session. */
export function registerIcons(): void {
	if (registered) return;
	registered = true;
	for (const [id, svg] of Object.entries(SVG_LIBRARY)) {
		addIcon(id, svg);
	}
}
