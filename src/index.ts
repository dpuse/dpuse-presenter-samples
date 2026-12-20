// ── DPUse Framework
import type { BarChartVisualiserInterface, ChordDiagramVisualiserInterface, ComponentReferenceConfig } from '@dpuse/dpuse-shared';
import type { HighlightingMarkdownParserInterface, LocalisedReference, NetworkTopologyVisualiserInterface } from '@dpuse/dpuse-shared';
import { loadTool, type ToolConfig, type VisualiserView } from '@dpuse/dpuse-shared';
import type { PresentationConfig, PresenterConfig, PresenterInterface, SankeyDiagramVisualiserInterface } from '@dpuse/dpuse-shared';

// ── Data
import config from '~/config.json';
import configPresentations from '~/configPresentations.json';
import { networkTopologySampleData } from '@/sampleData/phoria2SampleData';
import { barChartSampleData, chordDiagramSampleData, sankeyDiagramSampleData } from '@/sampleData/d3SampleData';

// ── Types ────────────────────────────────────────────────────────────────────────────────────────────────────────────

// What the presenter asks of the d3 tool: each kind of sample it draws with it.
type D3Tool = BarChartVisualiserInterface & ChordDiagramVisualiserInterface & SankeyDiagramVisualiserInterface;

// ── Presenters ───────────────────────────────────────────────────────────────────────────────────────────────────────

export class Presenter implements PresenterInterface {
    readonly config: PresenterConfig;
    colorModeId: string;
    readonly sanitizeHTML; // The app's sanitiser, so the presenter does not bundle a second DOMPurify.
    readonly toolConfigs;

    d3Tool?: D3Tool;
    micromarkTool?: HighlightingMarkdownParserInterface;
    phoria2Tool?: NetworkTopologyVisualiserInterface;
    phoria2View?: VisualiserView | undefined; // The phoria2 sample on screen, which holds a WebGL context until it is destroyed.

    constructor(toolConfigs: ToolConfig[], colorModeId: string, sanitizeHTML: (html: string) => string) {
        this.config = config as PresenterConfig;
        this.toolConfigs = toolConfigs;
        this.colorModeId = colorModeId;
        this.sanitizeHTML = sanitizeHTML;
    }

    // ── Actions ──────────────────────────────────────────────────────────────────────────────────────────────────────

    list(): ComponentReferenceConfig[] {
        return this.config.presentations;
    }

    async render(presentationReference: LocalisedReference<ComponentReferenceConfig>, renderTo: HTMLElement): Promise<void> {
        // The app gives each presentation a new container and drops the old one, but nothing tells the presenter.
        // Browsers allow only about 16 WebGL contexts per page, so the previous phoria2 sample is freed here.
        this.phoria2View?.destroy();
        this.phoria2View = undefined;

        // Use presentation path to retrieve presentation.
        const presentationPath = presentationReference.path as keyof typeof configPresentations;
        const presentationLabel = presentationReference.label;

        const presentation = configPresentations[presentationPath] as PresentationConfig;

        // Substitute values for label placeholders in content.
        const processedMarkdown = presentation.content.replaceAll('{{label}}', () => presentationLabel);

        // Render markdown to HTML.
        this.micromarkTool ??= await loadTool<HighlightingMarkdownParserInterface>(this.toolConfigs, 'micromark-markdown-parser');
        const html = this.micromarkTool.render(processedMarkdown, { directives: true, tables: true });
        renderTo.innerHTML = this.sanitizeHTML(html);
        // colorModeId is passed explicitly (rather than relying on the tool's own state) because micromarkTool is
        // lazily created above: any setColorMode() call received before this instance existed never reached it, so
        // its internal state could still be the 'light' default even if this.colorModeId is 'dark'.
        await this.micromarkTool.highlight(renderTo, this.colorModeId);

        // Render the sample chart for this presentation.
        this.d3Tool ??= await loadTool<D3Tool>(this.toolConfigs, 'd3-visualiser');

        const chartContainer = document.createElement('div');
        chartContainer.className = 'h-80 w-full';
        renderTo.append(chartContainer);

        await this.renderSample(presentationPath, chartContainer);
    }

    setColorMode(id: string) {
        this.colorModeId = id;
        // Guarded because micromarkTool may not be loaded yet (it's created lazily in render()); if not loaded,
        // there's nothing rendered yet to update, and the next render() will pick up this.colorModeId anyway.
        if (this.micromarkTool) this.micromarkTool.setColorMode(this.colorModeId);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────

    private async renderSample(presentationPath: string, renderTo: HTMLElement): Promise<void> {
        if (!this.d3Tool) return;

        switch (presentationPath) {
            case 'd3/chordDiagram':
                await this.d3Tool.renderChordDiagram(chordDiagramSampleData, renderTo);
                break;
            case 'd3/sankeyDiagram':
                await this.d3Tool.renderSankeyDiagram(sankeyDiagramSampleData, renderTo);
                break;
            case 'd3/barChartTanStack':
                await this.d3Tool.renderBarChart(barChartSampleData, renderTo);
                break;
            case 'phoria2/networkTopology':
                this.phoria2Tool ??= await loadTool<NetworkTopologyVisualiserInterface>(this.toolConfigs, 'phoria2-visualiser');
                this.phoria2View = await this.phoria2Tool.renderNetworkTopology(networkTopologySampleData, renderTo);
                break;
        }
    }
}
