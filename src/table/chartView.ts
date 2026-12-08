import type { Component } from 'obsidian';
import { Notice, loadMermaid, setIcon, setTooltip } from 'obsidian';

import { t } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import type { ChartConfig, ChartMetric, ChartSort, ChartSummary, ChartType } from './chartModel.ts';
import {
	buildChartSummary,
	buildMermaidChartSource,
	pickDefaultChartGroup,
	wrapMermaidCodeFence,
} from './chartModel.ts';
import { resolveOptionTone } from './richFields.ts';
import type { Column, TableModel, ViewState } from './viewModel.ts';
import { isFiltering } from './viewModel.ts';

/**
 * Interactive Chart & Pivot Summary view powered by Obsidian's built-in Pele
 * engine (`loadMermaid()` -> `window.pele` on Obsidian 1.15+, with seamless
 * fallback to `mermaid.render()` on older versions).
 *
 * Zero bundled charting dependencies: diagrams inherit Obsidian's native CSS
 * variables, can be copied as standard Mermaid blocks straight into any note,
 * and pair with a clickable breakdown table below for 1-click drill-down
 * filtering back into the CSV table.
 */

export interface ChartHost {
	readonly component: Component;
	onFilterByBucket(columnKey: string, value: string, isEmpty: boolean): void;
	onChartConfigChange?(config: ChartConfig): void;
	onClearFilters?(): void;
}

interface PeleRuntime {
	mount?(el: HTMLElement, source: string, options?: Record<string, unknown>): unknown;
	render?(source: string, options?: Record<string, unknown>): { svg: string } | string;
}

interface MermaidRuntime {
	render?(id: string, source: string): Promise<{ svg: string } | string> | { svg: string } | string;
}

type WindowWithPele = Window & {
	pele?: PeleRuntime;
};

let diagramCounter = 0;

export class ChartView {
	private readonly containerEl: HTMLElement;
	private readonly host: ChartHost;
	private barEl!: HTMLElement;
	private bodyEl!: HTMLElement;

	private groupKey: string | null = null;
	private metric: ChartMetric = 'count';
	private valueKey: string | null = null;
	private chartType: ChartType = 'bar';
	private sort: ChartSort = 'value-desc';

	private lastModel: TableModel | null = null;
	private lastState: ViewState | null = null;
	private lastMermaidSource: string | null = null;
	private renderSeq = 0;
	private mermaidLoader: Promise<MermaidRuntime | null> | null = null;

	constructor(workspaceEl: HTMLElement, host: ChartHost) {
		this.host = host;
		this.containerEl = workspaceEl.createDiv({ cls: 'csv-deck-chart is-hidden' });
		this.barEl = this.containerEl.createDiv({ cls: 'csv-deck-chart-bar' });
		this.bodyEl = this.containerEl.createDiv({ cls: 'csv-deck-chart-body' });
	}

	render(model: TableModel, state: ViewState, visible: boolean): void {
		this.lastModel = model;
		this.lastState = state;
		this.containerEl.toggleClass('is-hidden', !visible);
		if (!visible) {
			this.renderSeq++;
			return;
		}

		if (model.columns.length === 0) {
			this.barEl.empty();
			this.bodyEl.empty();
			this.lastMermaidSource = null;
			this.bodyEl.createDiv({ cls: 'csv-deck-gallery-empty', text: t('noColumnsYet') });
			return;
		}

		const pillSet = new Set(state.pills);
		const groupCol = pickDefaultChartGroup(model, pillSet, this.groupKey ?? state.groupBy);
		if (!groupCol) return;
		this.groupKey = groupCol.key;

		const numericCols = model.columns.filter((col) => col.type === 'number');
		let valueCol =
			this.valueKey !== null ? model.columns.find((col) => col.key === this.valueKey) ?? null : null;
		if (!valueCol) valueCol = numericCols[0] ?? null;
		this.valueKey = valueCol?.key ?? null;
		if (!valueCol && this.metric !== 'count') this.metric = 'count';

		this.bodyEl.empty();
		if (model.visible.length === 0) {
			this.lastMermaidSource = null;
			this.renderControls(model.columns, numericCols, groupCol, valueCol);
			const empty = this.bodyEl.createDiv({ cls: 'csv-deck-gallery-empty' });
			const filtering = isFiltering(state);
			empty.createDiv({ text: filtering ? t('noRowsMatch') : t('headerOnly') });
			if (filtering && this.host.onClearFilters) {
				const btn = empty.createEl('button', {
					cls: 'csv-deck-gallery-empty-action',
					text: t('clearFilters'),
					attr: { type: 'button' },
				});
				btn.addEventListener('click', () => this.host.onClearFilters?.());
			}
			return;
		}

		const isMultiSelect = state.fieldFormats[groupCol.key]?.kind === 'multiSelect';
		const summary = buildChartSummary(model, {
			groupColumn: groupCol,
			metric: this.metric,
			valueColumn: valueCol,
			sort: this.sort,
			isMultiSelect,
			emptyLabel: t('chartEmpty'),
			otherLabel: t('chartOther'),
		});

		const groupTitle = groupCol.name || `Column ${groupCol.index + 1}`;
		const yLabel = this.metricAxisLabel(valueCol);
		const diagramTitle = `${yLabel} · ${groupTitle}`;
		this.lastMermaidSource = buildMermaidChartSource(summary, {
			chartType: this.chartType,
			title: diagramTitle,
			yAxisLabel: yLabel,
		});

		this.renderControls(model.columns, numericCols, groupCol, valueCol);
		this.renderKpis(summary, valueCol);
		this.renderDiagramPanel(groupTitle, this.lastMermaidSource);
		this.renderBreakdown(summary, groupCol, state);
	}

	destroy(): void {
		this.renderSeq++;
		this.containerEl.remove();
	}

	resetState(config: ChartConfig | null): void {
		this.groupKey = config?.groupKey ?? null;
		this.metric = config?.metric ?? 'count';
		this.valueKey = config?.valueKey ?? null;
		this.chartType = config?.chartType ?? 'bar';
		this.sort = config?.sort ?? 'value-desc';
	}

	private notifyConfigChange(): void {
		this.host.onChartConfigChange?.({
			groupKey: this.groupKey,
			metric: this.metric,
			valueKey: this.valueKey,
			chartType: this.chartType,
			sort: this.sort,
		});
	}

	private rerender(): void {
		if (this.lastModel && this.lastState) {
			this.render(this.lastModel, this.lastState, true);
		}
	}

	private metricAxisLabel(valueCol: Column | null): string {
		const colName = valueCol?.name || (valueCol ? `Col ${valueCol.index + 1}` : '');
		switch (this.metric) {
			case 'count':
				return t('chartMetricCount');
			case 'sum':
				return colName ? `${t('chartMetricSum')} (${colName})` : t('chartMetricSum');
			case 'average':
				return colName ? `${t('chartMetricAvg')} (${colName})` : t('chartMetricAvg');
			case 'min':
				return colName ? `${t('chartMetricMin')} (${colName})` : t('chartMetricMin');
			case 'max':
				return colName ? `${t('chartMetricMax')} (${colName})` : t('chartMetricMax');
		}
	}

	private renderControls(
		columns: readonly Column[],
		numericCols: readonly Column[],
		groupCol: Column,
		valueCol: Column | null,
	): void {
		this.barEl.empty();
		const inner = this.barEl.createDiv({ cls: 'csv-deck-chart-bar-inner' });

		const addSelect = (
			label: string,
			options: { value: string; text: string }[],
			current: string,
			onChange: (value: string) => void,
		) => {
			const group = inner.createDiv({ cls: 'csv-deck-chart-control' });
			group.createSpan({ cls: 'csv-deck-chart-control-label', text: label });
			const select = group.createEl('select', { cls: 'dropdown csv-deck-chart-select' });
			for (const opt of options) {
				const el = select.createEl('option', { value: opt.value, text: opt.text });
				if (opt.value === current) el.selected = true;
			}
			select.addEventListener('change', () => onChange(select.value));
		};

		addSelect(
			t('chartGroupBy'),
			columns.map((col) => ({ value: col.key, text: col.name || `Column ${col.index + 1}` })),
			groupCol.key,
			(value) => {
				this.groupKey = value;
				this.notifyConfigChange();
				this.rerender();
			},
		);

		const metricOpts: { value: ChartMetric; text: string }[] = [
			{ value: 'count', text: t('chartMetricCount') },
		];
		if (numericCols.length > 0) {
			metricOpts.push(
				{ value: 'sum', text: t('chartMetricSum') },
				{ value: 'average', text: t('chartMetricAvg') },
				{ value: 'max', text: t('chartMetricMax') },
				{ value: 'min', text: t('chartMetricMin') },
			);
		}

		addSelect(t('chartMetric'), metricOpts, this.metric, (value) => {
			const matched = metricOpts.find((opt) => opt.value === value);
			if (!matched) return;
			this.metric = matched.value;
			this.notifyConfigChange();
			this.rerender();
		});

		if (this.metric !== 'count' && numericCols.length > 0 && valueCol) {
			addSelect(
				t('chartValueCol'),
				numericCols.map((col) => ({ value: col.key, text: col.name || `Column ${col.index + 1}` })),
				valueCol.key,
				(value) => {
					this.valueKey = value;
					this.notifyConfigChange();
					this.rerender();
				},
			);
		}

		const rightGroup = inner.createDiv({ cls: 'csv-deck-chart-toggles' });

		const typeSpecs: { kind: ChartType; icon: string; label: string }[] = [
			{ kind: 'bar', icon: ICONS.chart, label: t('chartTypeBar') },
			{ kind: 'line', icon: ICONS.chartLine, label: t('chartTypeLine') },
			{ kind: 'pie', icon: ICONS.chartPie, label: t('chartTypePie') },
		];
		const typeSwitch = rightGroup.createDiv({ cls: 'csv-deck-view-switch csv-deck-chart-type-switch' });
		for (const spec of typeSpecs) {
			const btn = typeSwitch.createEl('button', {
				cls:
					this.chartType === spec.kind
						? 'clickable-icon csv-deck-action is-active'
						: 'clickable-icon csv-deck-action',
				attr: { type: 'button', 'aria-label': spec.label },
			});
			setIcon(btn, spec.icon);
			setTooltip(btn, spec.label);
			btn.addEventListener('click', () => {
				if (this.chartType === spec.kind) return;
				this.chartType = spec.kind;
				this.notifyConfigChange();
				this.rerender();
			});
		}

		const actionsGroup = rightGroup.createDiv({ cls: 'csv-deck-chart-actions' });

		const sortBtn = actionsGroup.createEl('button', {
			cls: 'csv-deck-chart-sort-btn',
			attr: { type: 'button', 'aria-label': this.sort === 'value-desc' ? t('chartSortValue') : t('chartSortLabel') },
		});
		const sortIcon = sortBtn.createSpan({ cls: 'csv-deck-pill-btn-icon' });
		setIcon(sortIcon, ICONS.sort);
		sortBtn.createSpan({
			cls: 'csv-deck-chart-btn-label',
			text: this.sort === 'value-desc' ? t('chartSortValue') : t('chartSortLabel'),
		});
		setTooltip(sortBtn, this.sort === 'value-desc' ? t('chartSortValue') : t('chartSortLabel'));
		sortBtn.addEventListener('click', () => {
			this.sort = this.sort === 'value-desc' ? 'label-asc' : 'value-desc';
			this.notifyConfigChange();
			this.rerender();
		});

		const copyBtn = actionsGroup.createEl('button', {
			cls: 'csv-deck-chart-copy-btn',
			attr: { type: 'button', 'aria-label': t('copyMermaid') },
		});
		copyBtn.disabled = !this.lastMermaidSource;
		setIcon(copyBtn.createSpan({ cls: 'csv-deck-pill-btn-icon' }), ICONS.copy);
		copyBtn.createSpan({ cls: 'csv-deck-chart-btn-label', text: t('copyMermaid') });
		setTooltip(copyBtn, t('copyMermaid'));
		copyBtn.addEventListener('click', () => {
			if (!this.lastMermaidSource) return;
			void navigator.clipboard.writeText(wrapMermaidCodeFence(this.lastMermaidSource)).then(() => {
				new Notice(t('copiedMermaidNotice'));
			});
		});
	}

	private renderKpis(summary: ChartSummary, valueCol: Column | null): void {
		const row = this.bodyEl.createDiv({ cls: 'csv-deck-chart-kpis' });

		this.kpiCard(row, t('chartKpiRows'), summary.totalRows.toLocaleString());
		this.kpiCard(row, t('chartKpiGroups'), summary.groupCount.toLocaleString());

		if (this.metric !== 'count' && valueCol) {
			const label = `${valueCol.name || `Col ${valueCol.index + 1}`} (${t('chartKpiTotal')})`;
			const avgSub =
				summary.metricAverage !== null
					? `${t('avgLabel')} ${formatCompact(summary.metricAverage)}`
					: undefined;
			this.kpiCard(row, label, formatCompact(summary.metricTotal), avgSub);
		} else {
			const topShare = summary.topBucket ? `${Math.round(summary.topBucket.share * 100)}%` : '—';
			this.kpiCard(row, t('chartKpiTop'), summary.topBucket?.label ?? '—', topShare);
		}

		if (this.metric !== 'count' && summary.topBucket) {
			this.kpiCard(row, t('chartKpiTop'), summary.topBucket.label, formatCompact(summary.topBucket.value));
		}
	}

	private kpiCard(parent: HTMLElement, label: string, value: string, sub?: string): void {
		const card = parent.createDiv({ cls: 'csv-deck-chart-kpi' });
		card.createDiv({ cls: 'csv-deck-chart-kpi-label', text: label });
		const valRow = card.createDiv({ cls: 'csv-deck-chart-kpi-value-row' });
		valRow.createSpan({ cls: 'csv-deck-chart-kpi-value', text: value });
		if (sub) valRow.createSpan({ cls: 'csv-deck-chart-kpi-sub', text: sub });
	}

	private renderDiagramPanel(groupTitle: string, source: string | null): void {
		const panel = this.bodyEl.createDiv({ cls: 'csv-deck-chart-panel' });
		const head = panel.createDiv({ cls: 'csv-deck-chart-panel-head' });
		head.createSpan({ cls: 'csv-deck-chart-panel-title', text: groupTitle });
		head.createSpan({ cls: 'csv-deck-chart-panel-hint', text: 'Obsidian Pele / Mermaid' });

		const stage = panel.createDiv({ cls: 'csv-deck-chart-stage' });
		if (!source) {
			stage.createDiv({
				cls: 'csv-deck-chart-stage-msg',
				text: this.chartType === 'pie' ? t('chartPieNoPositive') : t('noRowsMatch'),
			});
			return;
		}

		const seq = ++this.renderSeq;
		void this.mountDiagram(stage, source, seq);
	}

	private async mountDiagram(stage: HTMLElement, source: string, seq: number): Promise<void> {
		try {
			const mermaidRuntime = await this.ensureMermaidRuntime();
			if (seq !== this.renderSeq || !stage.isConnected) return;

			const win = stage.win as WindowWithPele;
			const pele = win.pele;

			stage.empty();
			if (pele && typeof pele.mount === 'function') {
				pele.mount(stage, source);
				return;
			}
			if (pele && typeof pele.render === 'function') {
				const out = pele.render(source);
				const svgText = typeof out === 'string' ? out : out.svg;
				if (insertSvgSafely(stage, svgText)) return;
			}
			if (mermaidRuntime && typeof mermaidRuntime.render === 'function') {
				const id = `csv-deck-mermaid-${++diagramCounter}`;
				const out = await mermaidRuntime.render(id, source);
				if (seq !== this.renderSeq || !stage.isConnected) return;
				const svgText = typeof out === 'string' ? out : out.svg;
				if (insertSvgSafely(stage, svgText)) return;
			}

			stage.createDiv({ cls: 'csv-deck-chart-stage-msg', text: t('chartRenderError') });
		} catch {
			if (seq !== this.renderSeq || !stage.isConnected) return;
			stage.empty();
			stage.createDiv({ cls: 'csv-deck-chart-stage-msg', text: t('chartRenderError') });
		}
	}

	private ensureMermaidRuntime(): Promise<MermaidRuntime | null> {
		if (!this.mermaidLoader) {
			this.mermaidLoader = loadMermaid()
				.then((mod: unknown) => (mod && typeof mod === 'object' ? (mod as MermaidRuntime) : null))
				.catch(() => null);
		}
		return this.mermaidLoader;
	}

	private renderBreakdown(summary: ChartSummary, groupCol: Column, state: ViewState): void {
		const panel = this.bodyEl.createDiv({ cls: 'csv-deck-chart-panel' });
		const head = panel.createDiv({ cls: 'csv-deck-chart-panel-head' });
		head.createSpan({ cls: 'csv-deck-chart-panel-title', text: t('chartBreakdownTitle') });
		head.createSpan({ cls: 'csv-deck-chart-panel-hint', text: t('chartClickToFilter') });

		const list = panel.createDiv({ cls: 'csv-deck-chart-bars' });
		const colColors = state.optionColors[groupCol.key];

		for (const bucket of summary.buckets) {
			const clickable = bucket.key !== '__other__';
			const toneClass = bucket.empty ? 'is-tone-empty' : `is-tone-${resolveOptionTone(bucket.label, colColors)}`;
			const pct = summary.maxValue > 0 ? Math.max(2, Math.round((Math.abs(bucket.value) / summary.maxValue) * 100)) : 0;
			const sharePct = Math.round(bucket.share * 100);

			const item = list.createEl('button', {
				cls: clickable ? 'csv-deck-chart-bar-row' : 'csv-deck-chart-bar-row is-static',
				attr: { type: 'button' },
			});
			if (clickable) {
				item.addEventListener('click', () => {
					this.host.onFilterByBucket(groupCol.key, bucket.empty ? '' : bucket.label, bucket.empty);
				});
			}

			const labelEl = item.createDiv({ cls: 'csv-deck-chart-bar-label' });
			labelEl.createSpan({ cls: `csv-deck-chart-dot ${toneClass}` });
			const nameSpan = labelEl.createSpan({ cls: 'csv-deck-chart-bar-name', text: bucket.label });
			if (bucket.empty) nameSpan.addClass('is-empty');

			const track = item.createDiv({ cls: 'csv-deck-chart-bar-track' });
			const fill = track.createDiv({ cls: `csv-deck-chart-bar-fill ${toneClass}` });
			fill.setCssProps({ '--csv-deck-bar-pct': `${pct}%` });

			const stats = item.createDiv({ cls: 'csv-deck-chart-bar-stats' });
			stats.createSpan({ cls: 'csv-deck-chart-bar-val', text: formatCompact(bucket.value) });
			stats.createSpan({ cls: 'csv-deck-chart-bar-share', text: `${sharePct}%` });
		}
	}
}

/** Parses SVG markup via DOMParser (avoiding raw innerHTML) and mounts the root <svg>. */
function insertSvgSafely(target: HTMLElement, svgText: string): boolean {
	if (!svgText || !svgText.includes('<svg')) return false;
	const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
	const root = parsed.documentElement;
	if (!root || root.tagName.toLowerCase() !== 'svg') return false;
	target.appendChild(target.doc.importNode(root, true));
	return true;
}

function formatCompact(n: number): string {
	return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
