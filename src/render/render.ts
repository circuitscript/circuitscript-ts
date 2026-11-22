/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { SVG, registerWindow, Svg, G, Path, Circle } from '@svgdotjs/svg.js';

import {
    ExtractDrawingRects,
    MergedWire, RenderComponent, RenderFrame,
    RenderFrameType, RenderJunction, RenderText, RenderWire, SheetFrame, getBounds
} from "./layout.js";
import { applyFontsToSVG } from '../sizing.js';
import {
    ColorScheme, ComponentTypes, FrameType, MMToPt, MMToPx, MilsToMM,ParamKeys, 
    RenderFlags, defaultFont, defaultGridSizeUnits,
    defaultPageSpacingMM,
    fontDisplayScale} from '../globals.js';
import { NumericValue, numeric, roundValue } from '../objects/NumericValue.js';
import { BoundBox, combineMaps, getBoundsSize, sanitizeDomId, assertDefined, netHighlightKey } from '../utils.js';
import { milsToMM } from '../helpers.js';
import { getPaperSize } from "./PaperSizes.js";
import { NodeScriptEnvironment } from "../environment/environment.js";
import SVGtoPDF from 'svg-to-pdfkit';
import { FrameParamKeys } from '../objects/Frame.js';
import { SymbolPlaceholder } from './draw_symbols.js';
import './svgPatches.js';
import { ClassComponent } from '../objects/ClassComponent.js';
import { Logger } from '../logger.js';
import { DocumentVariable } from 'src/objects/types.js';
import { Styles } from 'src/styles.js';
import { addDefaultStyleClasses, applyClassWithOverrides, CustomColorVarRegistry,
    expandStyleOverridesForPdf, resolvePdfSafeColors, StyleOverrideClass } from './svgClasses.js';

/* Key used to stash the per-document CustomColorVarRegistry on the rendered
* canvas via svg.js's remember()/remembered() - the simplest way to carry it
* from renderSheetsToSVG() through to generatePdfOutput() without changing
* the signature of every call site in between (svgCanvas is reused for both
* SVG and PDF output from a single render pass, see pipeline.ts).
*/
const ColorRegistryMemoryKey = 'cs-color-registry';

/* Stroke width (mm) of the transparent highlight layer drawn for every net
* when interactive attributes are enabled - wide enough to read as a halo
* behind the wire once the viewer's CSS colours it in. */
const interactiveHighlightWidth = 15 * MilsToMM;

function componentTooltip(component: ClassComponent): string | null {
    const creation = component.ctxReferences.find(r => r.creationFlag)
                  ?? component.getFirstCtxReference(true);
    if (!creation) return null;
    const line = creation.ctx.start?.line ?? '?';
    const col  = (creation.ctx.start?.column ?? 0) + 1;
    // const file = creation.filePath;

    let extraText = '';
    if (component.assignedRefDes){
        extraText = `Component ${component.assignedRefDes}: `;
    }

    if (component.isNetLabel){
        extraText = `Net label ${component.parameters.get('net_name')}: `;
    }
    
    return `${extraText}line ${line}:${col}`;
}

function createSvgCanvas(): Svg {
    const env = NodeScriptEnvironment.getInstance();
    const window = env.createSVGWindow();
    const document = window.document;

    registerWindow(window, document);

    const canvas:Svg = SVG(document.documentElement);
    applyFontsToSVG(canvas);
    
    return canvas;
}

export function renderSheetsToSVG(sheetFrames: SheetFrame[], logger: Logger,
    documentVariable: DocumentVariable, styles: Styles): { canvas: Svg; metadata: InteractiveRenderMetadata } {

    const canvas = createSvgCanvas();
    const colorRegistry: CustomColorVarRegistry = new Map();
    const metadata: InteractiveRenderMetadata = {
        components: [], netTaggedElements: [], highlightAdditions: [], frameTitles: [],
    };

    // Set the default font family
    const canvasGroup = canvas.group();
    canvasGroup.font({
        family: defaultFont
    }).css('color-scheme', 'light dark');

    sheetFrames.forEach((sheet, index) => {
        const sheetGroup = canvasGroup.group();
        sheetGroup.id('sheet-' + index).addClass('sheet');

        logger.add('rendering sheet: sheet-' + index);

        const { components, wires, junctions,
            mergedWires, frames, textObjects } = sheet;

        // Draw the original sheet frame as well
        const allFrames = [sheet.frame, ...frames];

        let gridBounds: BoundBox | null = null;
        let extendGrid = true;

        let xOffset = 0;
        let yOffset = 0;

        let sheetYOffset = numeric(0);

        if (sheet.frame.frame) {
            logger.add('drawing frame');

            // Get the frame component
            const frameComponent = sheet.frame.frame.parameters
                .get(FrameParamKeys.SheetType) as ClassComponent;

            if (frameComponent) {

                const frameComponentUnit = frameComponent.getUnit();

                if (frameComponentUnit.displayProp === null) {
                    throw 'Invalid graphic object for sheet frame';
                }

                // First rect in the component is the paper size, 2nd rect
                // is the drawable area size
                const frameRects = ExtractDrawingRects(frameComponentUnit.displayProp) ?? [];

                let originalWidthMM = numeric(0);
                let originalHeightMM = numeric(0);
                let widthMM = numeric(0);
                let heightMM = numeric(0);

                const paperRect = frameRects.find(
                    item => item.className === 'paper-area');

                const plotRect = frameRects.find(
                    item => item.className === 'plot-area');

                if (paperRect) {
                    originalWidthMM = milsToMM(paperRect.width);
                    originalHeightMM = milsToMM(paperRect.height);

                    logger.add('first frame size: ' + originalWidthMM.toNumber()
                        + ' ' + originalHeightMM.toNumber());
                }

                if (plotRect) {
                    widthMM = milsToMM(plotRect.width);
                    heightMM = milsToMM(plotRect.height);
                    logger.add('second frame size: ' + widthMM.toNumber()
                        + ' ' + heightMM.toNumber());
                }

                xOffset = (originalWidthMM.sub(widthMM)).half().toNumber();
                yOffset = (originalHeightMM.sub(heightMM)).half().toNumber();
                logger.add('offset', xOffset, yOffset);

                // Space out sheets with a fixed space
                sheetYOffset =  originalHeightMM.add(defaultPageSpacingMM).mul(index);

                gridBounds = {
                    xmin: 0,
                    ymin: 0,
                    xmax: widthMM.toNumber(),
                    ymax: heightMM.toNumber()
                };

                extendGrid = false;
            }
        }

        logger.add('sheet contents offset: ' + xOffset + ' ' + yOffset);

        logger.add('generating svg children in sheet');
        const sheetElements = sheetGroup.group().addClass('sheet-elements');

        const gridProperties: GridProperties = {
            gridBounds,
            extendGrid,
            style: documentVariable[FrameParamKeys.GridStyle] as string | undefined,
            color: documentVariable[FrameParamKeys.GridColor] as string | undefined,

            backgroundColor: documentVariable[FrameParamKeys.BackgroundColor] as string | undefined,
        }

        // Draw all SVG children within the grid bounds only
        generateSVGChild(sheetElements, components, wires, junctions,
            mergedWires, allFrames, textObjects, gridProperties, styles,
            logger, colorRegistry, index, metadata);

        sheetElements.translate(xOffset, yOffset);
        sheetGroup.translate(0, sheetYOffset.toNumber());
    });

    // Added after all sheets are drawn, so only the default-style classes
    // actually used somewhere in the document get emitted as `<style>` rules.
    // theme: true makes colors follow prefers-color-scheme: dark - safe here
    // since this <style> tag only ends up in SVG output (PDF export rebuilds
    // its own per-sheet <style> tag below, without theme support).
    addDefaultStyleClasses(canvas, styles, { theme: true, colorRegistry });

    // Stashed so generatePdfOutput() (called separately, later, on this same
    // canvas - see pipeline.ts) can resolve away the light-dark()/var()
    // values baked into element attributes during this render pass.
    canvas.remember(ColorRegistryMemoryKey, colorRegistry);

    return { canvas, metadata };
}

/** Mutates the canvas in place, adding the ids/classes/data-net attributes/highlight elements the interactive HTML/data-svg viewer needs. */
export function applyInteractiveMarkup(metadata: InteractiveRenderMetadata): void {
    metadata.components.forEach(({ element, sheetIndex, instanceName }) => {
        element.id(sanitizeDomId(`comp-${sheetIndex}-${instanceName}`));
        element.addClass('cs-component');
    });

    metadata.netTaggedElements.forEach(({ element, netKey }) => {
        element.attr('data-net', netKey);
    });

    metadata.frameTitles.forEach(({ element, sheetIndex, frameId }) => {
        element.id(sanitizeDomId(`frame-${sheetIndex}-${frameId}`));
        element.addClass('cs-frame-title');
    });

    metadata.highlightAdditions.forEach(({
        highlightGroup, netKey, pathItems, useLineWidth, intersectPoints, useJunctionSize,
    }) => {
        const highlightEl = highlightGroup.path(pathItems)
            .stroke({
                width: useLineWidth + interactiveHighlightWidth,
                color: 'transparent',
                opacity: 0.3,
                linecap: 'butt',
            })
            .fill('none');
        highlightEl.attr('data-net', netKey);

        const highlightJunctionSize = numeric(useJunctionSize.toNumber() + interactiveHighlightWidth);
        const tmpHighlightExtraSize = highlightJunctionSize.half();

        intersectPoints.forEach(point => {
            const [x, y] = point;

            const tmpTranslateX = numeric(x).sub(tmpHighlightExtraSize);
            const tmpTranslateY = numeric(y).sub(tmpHighlightExtraSize);

            const highlightCircleEl = highlightGroup
                .circle(highlightJunctionSize.toNumber())
                .translate(tmpTranslateX.toNumber(), tmpTranslateY.toNumber())
                .fill('transparent')
                .opacity(0.3)
                .stroke('none');
            highlightCircleEl.attr('data-net', netKey);
        });
    });
}

export function clonePlainCanvas(canvas: Svg): Svg {
    /*
     * clone(deep, assignNewIds) - assignNewIds must be false: the sheet
     * groups already carry meaningful ids (`sheet-0`, ...)
     */
    const cloned = canvas.clone(true, false) as Svg;
    cloned.remember(ColorRegistryMemoryKey, canvas.remember(ColorRegistryMemoryKey));
    return cloned;
}

export function generateSvgOutput(canvas: Svg, zoomScale = 1): string {
    // The final output document is in metric dimensions - mm.
    const scale = MMToPx * zoomScale; // 1mil = 0.0254mm

    //  Dimensions of bbox is in mm
    const { x, y, width, height } = canvas.bbox();

    // draw a rect around the bounds
    const scaledWidth = width * scale;
    const scaledHeight = height * scale;

    canvas.size(scaledWidth, scaledHeight);
    canvas.viewbox(x, y, width, height);

    return canvas.svg();
}

export function generatePdfOutput(doc: PDFKit.PDFDocument, canvas: Svg,
    sheetSize: string, sheetSizeDefined: boolean, styles: Styles, zoomScale = 1): void {

    // Split the canvas up into different canvases. Sheet groups are nested in
    // a wrapper group that carries the document font; find them by class so the
    // wrapper and the <style> element are excluded from pagination.
    const children = canvas.find('g[id^="sheet-"]') as G[];
    const numChildren = children.length;

    // Registry stashed by renderSheetsToSVG() on this same canvas - needed to
    // resolve `var(--cs-<name>)` values baked into element attributes during
    // the single shared render pass back to their light literal.
    const colorRegistry: CustomColorVarRegistry = canvas.remember(ColorRegistryMemoryKey) ?? new Map();

    // 1 mil = 0.0254mm
    // 10 mils = 0.254mm
    // 100 mils = 2.54mm
    // Formula: mm = 25.4 * (px / 96)
    const scale = MMToPx * zoomScale; // 1mil = 0.0254mm

    const { originalWidthMM, originalHeightMM } = getPaperSize(sheetSize);

    children.forEach((child, index) => {
        const sheetCanvas = createSvgCanvas();
        // Keep the wrapper group's font settings on the per-sheet canvas
        const wrapper = child.parent() as G;
        const sheetWrapper = sheetCanvas.group();
        for (const attr of ['font-family', 'font-size', 'style']) {
            const value = wrapper.attr(attr);
            if (value !== undefined && value !== null) {
                sheetWrapper.attr(attr, value);
            }
        }
        sheetWrapper.add(child);

        convertGridToPdfDots(sheetCanvas);

        // svg-to-pdfkit doesn't follow standard CSS precedence (a class rule
        // beats even a `style=` override there), so elements whose actual
        // attributes diverge from their default-style class need those fully
        // resolved as explicit presentation attributes instead.
        expandStyleOverridesForPdf(sheetCanvas, styles);

        // Re-inject the style rules after the child is added (and overrides
        // expanded), since each sheet is rendered in a fresh canvas that
        // doesn't otherwise carry the document's <style> tag along - and only
        // classes still actually used on this sheet should be emitted.
        addDefaultStyleClasses(sheetCanvas, styles);

        // svg-to-pdfkit understands neither `light-dark()` nor `var()` -
        // resolve every remaining occurrence (default-class attributes stay
        // literal already; this catches the override-merged stroke/fill
        // attributes expandStyleOverridesForPdf() just wrote) down to a
        // literal light color.
        resolvePdfSafeColors(sheetCanvas, colorRegistry);

        const { x, y, width, height } = sheetCanvas.bbox();

        // Remove the border rect
        const sheetBorder = child.find('#sheet-border');
        if (sheetBorder.length > 0) {
            sheetBorder[0].remove();
        }

        // draw a rect around the bounds
        const scaledWidth = width * scale;
        const scaledHeight = height * scale;

        sheetCanvas.size(scaledWidth, scaledHeight);
        sheetCanvas.viewbox(x, y, width, height);

        let xOffset = 0;
        let yOffset = 0;
        if (!sheetSizeDefined) {
            // Center the svg
            xOffset = (originalWidthMM - width) / 2;
            yOffset = (originalHeightMM - height) / 2;
        }

        SVGtoPDF(doc, sheetCanvas.svg(), xOffset * MMToPt, yOffset * MMToPt);

        if (index + 1 < numChildren) {
            doc.addPage();
        }
    });
}

function generateSVGChild(canvas: Svg | G,
    components: RenderComponent[], wires: RenderWire[],
    junctions: RenderJunction[], mergedWires:MergedWire[],
    frameObjects:RenderFrame[], textObjects: RenderText[],
    gridProperties: GridProperties,
    styles: Styles,
    logger: Logger,
    colorRegistry: CustomColorVarRegistry,
    sheetIndex: number,
    metadata: InteractiveRenderMetadata): void {

    const displayWireId = false;
    
    // Draw the display grid
    
    // The bounds will be in mm, since all the items are drawn in mm
    if (gridProperties.gridBounds === null) {
        logger.add('get grid bounds');
        gridProperties.gridBounds = getBounds(components, wires, junctions, frameObjects);
    }

    const { gridBounds } = gridProperties;

    logger.add('grid bounds',
        gridBounds.xmin, gridBounds.ymin, gridBounds.xmax, gridBounds.ymax);

    drawGrid(
        canvas.group().translate(0, 0),
        gridProperties, logger);

    if (displayWireId) {
        // Debugging method to draw the wire id next to the wires.
        const wiresGroup = canvas.group().translate(0, 0);

        wires.forEach(wire => {
            // Draw the wire id at the start of the wire
            wiresGroup.text(wire.id.toString())
                .font({
                    family: 'Arial',
                    size: 50 * fontDisplayScale,
                })
                .translate(
                    wire.x.add(5).toNumber(), 
                    wire.y.add(5).toNumber())
        });
    }

    // Create group first so that the highlight graphics are below the wires.
    const mergedWireHighlightGroup = canvas.group().addClass('wires-highlight');

    const mergedWireGroup = canvas.group().addClass('wires');

    styles = styles ?? {};
    const defaultWireColor = styles.wireColor;
    const defaultWireLineWidth = milsToMM(assertDefined(styles.wireWidth, "styles.wireWidth")).toNumber();
    const defaultJunctionSize = milsToMM(assertDefined(styles.junctionSize, "styles.junctionSize"));

    const defaultBusWireLineWidth = milsToMM(assertDefined(styles.busWireWidth, "styles.busWireWidth"));
    const defaultBusJunctionSize = milsToMM(assertDefined(styles.busJunctionSize, "styles.busJunctionSize"));
    logger.add(`merged wires, len: ${mergedWires.length}`);

    // draw the merged wires
    mergedWires.forEach(tmpItem => {
        const { intersectPoints, net = null, lines = null } = tmpItem;

        // Not sheet-scoped, so the same net highlights across all sheets.
        const netKey = net !== null ? netHighlightKey(net.net) : null;

        let useJunctionColor = ColorScheme.JunctionColor;
        let useColor = defaultWireColor;
        let useLineWidth = defaultWireLineWidth;
        let displayHighlight = false;
        let displayHighlightColor: string | null = null;
        let displayHighlightOpacity = 0.3;
        let displayHighlightWidth = 5 * MilsToMM;

        let isBusNet = false;

        if (net !== null) {

            // Apply net parameters if exists.
            useColor = net.color ?? defaultWireColor;
            useJunctionColor = net.color ?? ColorScheme.JunctionColor;
            useLineWidth = net.lineWidth ?? defaultWireLineWidth;

            if (net.net.busNet){
                isBusNet = true;
                useLineWidth = defaultBusWireLineWidth.toNumber();
                useColor = ColorScheme.BusWireColor;
                useJunctionColor = ColorScheme.BusJunctionColor;
            }

            if (net.highlight !== null) {
                displayHighlight = true;
                displayHighlightColor = net.highlight ?? null;

                if (net.highlightOpacity !== undefined){
                    displayHighlightOpacity = net.highlightOpacity;
                }

                if (net.highlightWidth !== undefined){
                    displayHighlightWidth = net.highlightWidth;
                }
            }
        }

        const pathItems:(string|number)[] = [];

        const useLines = lines ?? [];
        useLines.forEach(line => {
            line.forEach((point, index) => {
                const commandType = (index === 0) ? 'M' : 'L';
                pathItems.push(...[commandType, point[0], point[1]]);
            });
        });

        // Only if display highlight and color is set.
        if (displayHighlight && displayHighlightColor !== null) {
            const highlightEl = mergedWireHighlightGroup.path(pathItems)
                .stroke({
                    width: useLineWidth + displayHighlightWidth,
                    color: displayHighlightColor,
                    opacity: displayHighlightOpacity,
                    linecap: 'butt'
                })
                .fill('none');
                
            if (netKey !== null) {
                metadata.netTaggedElements.push({ element: highlightEl, netKey });
            }
        }

        const defaultColorForNetType = isBusNet ? ColorScheme.BusWireColor : defaultWireColor;
        const defaultWidthForNetType = isBusNet ? defaultBusWireLineWidth.toNumber() : defaultWireLineWidth;

        const wireOverrides: Record<string, string> = {};
        if (useColor !== defaultColorForNetType) {
            wireOverrides['stroke'] = assertDefined(useColor, 'wire color');
        }
        if (useLineWidth !== defaultWidthForNetType) {
            wireOverrides['stroke-width'] = useLineWidth.toString();
        }

        const wireEl = mergedWireGroup.path(pathItems);
        applyClassWithOverrides(wireEl, isBusNet ? 'busWire' : 'wire', wireOverrides);
        if (netKey !== null) {
            metadata.netTaggedElements.push({ element: wireEl, netKey });
        }

        const useJunctionSize = isBusNet ? defaultBusJunctionSize: defaultJunctionSize;
        const halfJunctionSize = useJunctionSize.half();

        if (net !== null && netKey !== null && (!displayHighlight || displayHighlightColor === null)) {
            metadata.highlightAdditions.push({
                highlightGroup: mergedWireHighlightGroup,
                netKey,
                pathItems,
                useLineWidth,
                intersectPoints,
                useJunctionSize,
            });
        }

        const highlightJunctionSize = numeric(useJunctionSize.toNumber() + displayHighlightWidth);
        const tmpHighlightExtraSize = highlightJunctionSize.half();

        intersectPoints.forEach(point => {
            const [x, y, ] = point;

            const translateX = numeric(x).sub(halfJunctionSize);
            const translateY = numeric(y).sub(halfJunctionSize);

            if (displayHighlight && displayHighlightColor !== null){
                const tmpTranslateX = numeric(x).sub(tmpHighlightExtraSize);
                const tmpTranslateY = numeric(y).sub(tmpHighlightExtraSize);

                const highlightCircleEl = mergedWireHighlightGroup
                    .circle(highlightJunctionSize.toNumber())
                    .translate(tmpTranslateX.toNumber(), tmpTranslateY.toNumber())
                    .fill(displayHighlightColor)
                    .opacity(0.3)
                    .stroke('none');
                if (netKey !== null) {
                    metadata.netTaggedElements.push({ element: highlightCircleEl, netKey });
                }
            }

            const defaultJunctionColorForNetType = isBusNet ? ColorScheme.BusJunctionColor : ColorScheme.JunctionColor;

            const junctionOverrides: Record<string, string> = {};
            if (useJunctionColor !== defaultJunctionColorForNetType) {
                junctionOverrides['fill'] = useJunctionColor;
            }

            const junctionEl = mergedWireGroup.circle(useJunctionSize.toNumber())
                .translate(translateX.toNumber(), translateY.toNumber());
            applyClassWithOverrides(junctionEl, isBusNet ? 'busJunction' : 'junction', junctionOverrides);
            if (netKey !== null) {
                metadata.netTaggedElements.push({ element: junctionEl, netKey });
            }

            // mergedWireGroup.text(count.toString())
            //                 .translate(x + 2, y + 2)
            //                 .font({
            //                     family: 'Inter',
            //                     size: 10,
            //                 })
        });
    });

    // Components are drawn after wires so they paint on top, but before frames.
    components.forEach(item => {
        const { x, y, width, height } = item;
        const symbolGroup = canvas.group();
        metadata.components.push({
            element: symbolGroup,
            sheetIndex,
            instanceName: item.component.instanceName,
        });
        symbolGroup.translate(x.toNumber(), y.toNumber());

        const tooltip = componentTooltip(item.component);
        if (tooltip) {
            symbolGroup.element('title').words(tooltip);
        }

        const { symbol = null } = item;

        if (symbol !== null && symbol) {
            const extra: SymbolExtras = {};

            if (item.component.typeProp === ComponentTypes.net) {
                extra.net_name = item.component.parameters.get(ParamKeys.net_name) as string;

            } else if (item.component.parameters.has('value')) {
                let tmpValue = item.component.parameters.get('value') as unknown;
                if (tmpValue instanceof NumericValue){
                    // Prepare value for display
                    tmpValue = (tmpValue as NumericValue).value;
                }
                
                extra.value = tmpValue as (string | number);
            }

            extra.instance_name = item.component.instanceName;
            
            if (item.component.parameters.has('place')){
                extra.place = (item.component.parameters.get('place') as unknown) as boolean;
            } else {
                extra.place = true; // Default is to place the item
            }

            symbol.setColorVarRegistry(colorRegistry);
            symbol.draw(symbolGroup, extra);

        } else {
            // draw default shape
            symbolGroup.rect(width, height)
                .fill(ColorScheme.BodyColor)
                .stroke({ width: 1, color: '#333' });
        }
    });

    // const debugRectsGroup = canvas.group();
    // debugRects.forEach(box => {
    //     // Draw a rect
    //     const width = box.xmax - box.xmin;
    //     const height = box.ymax - box.ymin;
    //     const tmpRect = debugRectsGroup.rect(width, height)
    //                         .fill('none')
    //                         .stroke({ width: 1, color: '#000'});
    //     tmpRect.translate(box.xmin, box.ymin);
    // });

    const frameGroup = canvas.group().addClass('frames');

    frameObjects.forEach(item => {
        const { bounds, borderWidth } = item;
        const useBorderWidth = roundValue(borderWidth).toNumber();

        let strokeColor = item.borderColor ?? ColorScheme.FrameBorderColor;

        if (item.frame.frameType === FrameType.Sheet) {
            drawSheetFrameBorder(frameGroup, item, colorRegistry);
        } else {
            if (useBorderWidth > 0) {
                if (item.renderType === RenderFrameType.Elements) {
                    strokeColor = '#aaa';
                    if (!RenderFlags.ShowElementFrames) {
                        return;
                    }
                }

                const frameOverrides: Record<string, string> = {};
                if (strokeColor !== ColorScheme.FrameBorderColor) {
                    frameOverrides.stroke = strokeColor;
                }

                const { x, y, width, height } = boundBoxToRect(bounds,
                    { x: item.x.toNumber(), y: item.y.toNumber() });

                const tmpRect = frameGroup.rect(width, height)
                    .attr({ 'stroke-width': `${milsToMM(useBorderWidth).toNumber()}px` });
                applyClassWithOverrides(tmpRect, 'frame', frameOverrides);

                tmpRect.translate(x, y);
            }
        }
    });

    textObjects.forEach(item => {
        const {x, y, symbol} = item;
        const innerGroup = canvas.group();
        innerGroup.translate(x.toNumber(), y.toNumber());
        symbol.setColorVarRegistry(colorRegistry);
        symbol.draw(innerGroup);

        if (item.frameTitleFor !== undefined) {
            metadata.frameTitles.push({
                element: innerGroup,
                sheetIndex,
                frameId: item.frameTitleFor,
            });
        }
    });

    // Draw origin
    const originSize = milsToMM(10).toNumber();

    RenderFlags.ShowOrigin && canvas.group().translate(0,0)
        .circle(originSize)
        .translate(-originSize/2, -originSize/2)
        .stroke('none').fill('red');
}

/** Converts a RenderFrame's bounds + absolute position into the drawn
 * `{x, y, width, height}` rect. Shared with generateOutputMetadata.ts so the
 * drawn rectangle and metadata bbox never disagree. */
export function boundBoxToRect(bounds: BoundBox,
    position: { x: number; y: number }): { x: number; y: number; width: number; height: number } {

    const { width, height } = getBoundsSize(bounds);

    return {
        x: position.x,
        y: position.y,
        width: roundValue(width).toNumber(),
        height: roundValue(height).toNumber(),
    };
}

/**
 * The grid is drawn as dashed vertical lines (dash = dot size, gap = rest of
 * the grid pitch). PDF viewers can't resolve dashes far below one device
 * pixel and smear them into faint continuous lines. For PDF, rewrite each
 * grid path as zero-length segments with round caps instead: still a single
 * path element, no dash pattern, and the dots stay crisp.
 */
function convertGridToPdfDots(sheetCanvas: Svg): void {
    const dotSize = milsToMM(3).toNumber();
    const pitch = defaultGridSizeUnits;
    const size = +dotSize.toFixed(4);
    const half = dotSize / 2;

    sheetCanvas.find('path.grid').forEach(el => {
        const d = el.attr('d') as string | undefined;
        if (!d) {
            return;
        }

        const segs: string[] = [];
        const re = /M\s*(\S+)\s+(\S+)\s*L\s*\S+\s+(\S+)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(d)) !== null) {
            const x = Number(m[1]);
            const y0 = Number(m[2]);
            const y1 = Number(m[3]);
            // Dash k covers [y0 + k*pitch, y0 + k*pitch + dotSize]
            for (let k = 0; y0 + k * pitch < y1; k++) {
                const cy = y0 + k * pitch + half;
                segs.push(`M${+(x - half).toFixed(4)} ${+cy.toFixed(4)}h${size}`);
            }
        }

        const styleAttr = (el.attr('style') as string | undefined) ?? '';
        const color = /stroke:\s*([^;]+);?/.exec(styleAttr)?.[1]?.trim()
            ?? ColorScheme.GridColor;

        el.removeClass('grid');
        el.removeClass(StyleOverrideClass);
        el.attr('style', null);
        el.attr({
            d: segs.join(''),
            stroke: color,
            'stroke-width': size,
            'stroke-linecap': 'butt',
            'stroke-dasharray': null,
            fill: 'none',
        });
    });
}

function drawGrid(group: G,
    gridProperties: GridProperties, _logger: Logger): void {

    const { gridBounds: canvasSize,
        extendGrid,
        style: gridStyle = "dots",
        color: gridColor = ColorScheme.GridColor,

        backgroundColor = "",
    } = gridProperties;

    const gridSize = defaultGridSizeUnits;

    // If extend grid is true, then draw outside of the canvas size
    const extraValue = extendGrid ? 1 : 0;

    const canvasSizeChecked = assertDefined(canvasSize, 'Missing grid bounds');
    const xmin = roundValue(canvasSizeChecked.xmin);
    const ymin = roundValue(canvasSizeChecked.ymin);
    const xmax = roundValue(canvasSizeChecked.xmax);
    const ymax = roundValue(canvasSizeChecked.ymax);

    const gridStartX = xmin.div(gridSize).floor().sub(extraValue).mul(gridSize);
    const gridStartY = ymin.div(gridSize).floor().sub(extraValue).mul(gridSize);

    const gridEndX = extendGrid
        ?   xmax.div(gridSize).ceil().add(extraValue).mul(gridSize) 
        : xmax;

    const gridEndY = extendGrid
        ? ymax.div(gridSize).ceil().add(extraValue).mul(gridSize)
        : ymax;

    const numCols = gridEndX.sub(gridStartX).div(gridSize).floor().toNumber()
        + (extendGrid ? 1 : 0);
    // const numRows = Math.ceil((gridEndY - gridStartY) / gridSize);

    // Draws (0, 0) point
    const originSize = milsToMM(10).toNumber();
    RenderFlags.ShowGridOrigin && group.circle(originSize)
        .translate(-originSize/2, -originSize/2)
        .stroke('none').fill('blue');

    const useGridColor = gridColor;

    const lines = [];
    const smallOffset = milsToMM(3);

    const startY = gridStartY.sub(smallOffset.half());
    const endY = gridEndY.add(smallOffset);

    const numericGridSize = numeric(gridSize);

    for (let i = 0; i < numCols; i++) {
        const startX = gridStartX.add(numericGridSize.mul(i)).toNumber();
        lines.push(`M ${startX} ${startY.toNumber()} L ${startX} ${endY.toNumber()}`);
    }

    if (backgroundColor !== ""){
        const width = gridEndX.sub(gridStartX).roundDp().toNumber();
        const height = gridEndY.sub(gridStartY).roundDp().toNumber();
        group
            .rect(width, height).fill(backgroundColor)
            .translate(gridStartX.toNumber(), gridStartY.toNumber());
    }
    
    if (gridStyle === "none") {
        // A single invisible rect keeps the bounds without drawing lines,
        // which some PDF readers render even when fully transparent.
        group.addClass('grid')
            .rect(gridEndX.sub(gridStartX).roundDp().toNumber(),
                endY.sub(startY).roundDp().toNumber())
            .fill('none').stroke('none')
            .translate(gridStartX.toNumber(), startY.toNumber());
        return;
    }

    const gridPath = group.addClass('grid').path(lines.join(" "));

    const gridOverrides: Record<string, string> = {};
    if (useGridColor !== ColorScheme.GridColor) {
        gridOverrides['stroke'] = useGridColor;
    }

    applyClassWithOverrides(gridPath, 'grid', gridOverrides);
}

function drawSheetFrameBorder(frameGroup: G, frame: RenderFrame, colorRegistry: CustomColorVarRegistry): void {
    const frameParams = frame.frame.parameters;
    if (frameParams.has(FrameParamKeys.SheetType)) {
        const frameComponent: ClassComponent = frameParams.get(FrameParamKeys.SheetType);

        // Get default unit in frame.
        const frameComponentUnit = frameComponent.getUnit();

        const { displayProp = null } = frameComponentUnit ?? {}

        if (displayProp) {
            const sheetFrameGroup = frameGroup.group();
            sheetFrameGroup.addClass('sheet');

            const symbol = new SymbolPlaceholder(displayProp);

            // Merge frame params into frame component params
            symbol.drawing.variables = combineMaps(frameComponent.parameters, 
                frameParams);

            symbol.refreshDrawing();
            symbol.setColorVarRegistry(colorRegistry);
            symbol.draw(sheetFrameGroup);

            const offsetX = milsToMM(frameComponent.getParam('offset_x'));
            const offsetY = milsToMM(frameComponent.getParam('offset_y'));

            sheetFrameGroup.translate(
                -offsetX.toNumber(), -offsetY.toNumber());
        }
    }
}

interface SymbolExtras {
    net_name?: string;
    value?: string | number;
    instance_name?: string;
    place?: boolean;
}

type GridProperties = {
    gridBounds: BoundBox | null,
    extendGrid: boolean,
    style?: 'dots' | 'none',
    color?: string,

    backgroundColor?: string,
    textColor?: string,
}

/** A component group needing the `id`/`cs-component` class applied by applyInteractiveMarkup. */
export interface InteractiveComponentMeta {
    element: G;
    sheetIndex: number;
    instanceName: string;
}

/** A frame-title text group needing the `id`/`cs-frame-title` class applied by applyInteractiveMarkup. */
export interface InteractiveFrameTitleMeta {
    element: G;
    sheetIndex: number;
    frameId: number;
}

/** An already-drawn element needing a `data-net` attribute applied by applyInteractiveMarkup. */
export interface InteractiveNetTagMeta {
    element: Path | Circle; // wireEl/highlightEl are Path, junctionEl/highlightCircleEl are Circle - no call site tags a G
    netKey: string;
}

/** A net with no explicit `net.highlight`, needing a synthetic transparent highlight path + junction circles drawn by applyInteractiveMarkup. */
export interface InteractiveHighlightAdditionMeta {
    highlightGroup: G;           // the sheet's mergedWireHighlightGroup
    netKey: string;
    pathItems: (string | number)[];
    useLineWidth: number;
    intersectPoints: [number, number, ...unknown[]][]; // same tuples already iterated in the merged-wire loop
    useJunctionSize: NumericValue; // NOT number - assigned from defaultJunctionSize/defaultBusJunctionSize, both milsToMM(...) results (NumericValue)
}

/** Everything the interactive HTML/data-svg layer needs added on top of a plain render pass; collected by generateSVGChild/renderSheetsToSVG and consumed by applyInteractiveMarkup. */
export interface InteractiveRenderMetadata {
    components: InteractiveComponentMeta[];
    netTaggedElements: InteractiveNetTagMeta[];
    highlightAdditions: InteractiveHighlightAdditionMeta[];
    frameTitles: InteractiveFrameTitleMeta[];
}