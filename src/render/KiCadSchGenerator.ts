/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from 'crypto';
import { Geometry, GeometryProp, Feature, Textbox, HorizontalAlign, VerticalAlign } from './geometry.js';
import { SymbolDrawing, PinRenderInfo, SimplePoint, SymbolCustom, MpnLabelKeys } from './draw_symbols.js';
import { SheetFrame, RenderComponent, RenderText, MergedWire } from './layout.js';
import { ParserVisitor } from '../visitor.js';
import { Id, RawAtom, raw, printTree } from './s_expressions.js';
import { FrameParamKeys } from '../objects/Frame.js';
import { ClassComponent } from '../objects/ClassComponent.js';
import Flatten from '@flatten-js/core';
import { ComponentTypes, LabelPlacementParams, NoNetText } from '../globals.js';
import { PinId } from '../objects/PinDefinition.js';
import { PinTypes } from '../objects/PinTypes.js';
import { Net } from '../objects/Net.js';
import { resolveValuesInTemplate } from '../objects/paramTemplate.js';
import { NumericValue } from '../objects/NumericValue.js';
import { RenderError } from '../errors.js';
import { resolveToLiteralColor, ThemedColor } from './svgClasses.js';

export enum KiCadVersion {
    V9 = 9,
    V10 = 10
}

/* Parameters that are CircuitScript-internal or already exported another way. */
const KicadExcludedParams = new Set([
    'place', 'bom_exclude',
    'erc_net_bridge', 'copy', 'priority',
    'net', 'net_name', 'net_type',
    'angle', 'flip', 'flipx', 'flipy',
    ...LabelPlacementParams,
]);

function kicadPropertyName(key: string): string {
    if (key === 'mpn') return 'MPN';
    return key.charAt(0).toUpperCase() + key.slice(1);
}

function formatParamValue(v: unknown): string | null {
    if (typeof v === 'string') return v;
    if (v instanceof NumericValue) return v.toDisplayString();
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return null;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/*
 * Justify for bus pin labels by KiCad label angle. 0 and 90 are
 * left-justified, 180 and 270 right-justified; all add "bottom".
 *   angle   justify
 *   0       left bottom
 *   90      left bottom
 *   180     right bottom
 *   270     right bottom
 */
const BUS_LABEL_JUSTIFY: Record<number, string[]> = {
    0: ['left', 'bottom'],
    90: ['left', 'bottom'],
    180: ['right', 'bottom'],
    270: ['right', 'bottom'],
};

/** Distance between text lines in KiCad, as a multiple of the font size. */
const KiCadLinePitch = 1.62;

/** Pin name and pin number font sizes in kicad_sch output, in mils. */
const KiCadPinNameFontSizeMils = 50;
const KiCadPinNumberFontSizeMils = 30;

/** Format a number for KiCad output: up to 4 decimal places, no trailing zeros */
function mm(v: number): string {
    return parseFloat(v.toFixed(4)).toString();
}

/** Deterministic UUID from a seed string using MD5 hash */
function deterministicUUID(seed: string): string {
    const h = createHash('md5').update(seed).digest('hex');
    return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16),
        h.slice(16, 20), h.slice(20, 32)].join('-');
}

// ---------------------------------------------------------------------------
// S-expression node builder helpers
// ---------------------------------------------------------------------------

/** A KiCad s-expression node: [IdObject, ...children] */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any[];

/** Shorthand to create a named s-expression node. */
function n(id: string, ...children: unknown[]): N {
    return [Id(id), ...children];
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

export class KiCadSchGenerator {

    constructor(private version: KiCadVersion, private circuitscriptVersion: string) {}

    // -----------------------------------------------------------------------
    // Version helpers
    // -----------------------------------------------------------------------

    private fileVersion(): number {
        return this.version >= KiCadVersion.V10 ? 20250513 : 20250114;
    }

    /**
     * Return the hide attribute as an s-expression node.
     * Both V9 and V10 use `(hide yes)`.
     */
    private hideAttrNode(): N {
        return n('hide', raw('yes'));
    }

    powerComponentIndexes = new Map<RenderComponent, number>();
    private currentProjectName = '';
    /** Maps definitionName → set of distinct numPins values seen across all components */
    private definitionPinCounts = new Map<string, Set<number>>();

    // -----------------------------------------------------------------------
    // Public entry point
    // -----------------------------------------------------------------------

    generate(visitor: ParserVisitor, sheetFrames: SheetFrame[], projectName: string): { fileName: string, output: string }[] {
        this.currentProjectName = projectName;

        // Resolve paper size from the sheet_type component's paper_size parameter
        let paperSize = 'A4';
        if (sheetFrames.length > 0) {
            const frameParams = sheetFrames[0].frame.frame.parameters;
            const frameComponent = frameParams.get(FrameParamKeys.SheetType) as ClassComponent | undefined;
            if (frameComponent) {
                const ps = frameComponent.getParam(FrameParamKeys.PaperSize);
                if (ps) paperSize = String(ps);
            }
        }

        const singleSheet = sheetFrames.length === 1;
        const names = singleSheet
            ? [{
                sheetName: projectName,
                fileName: sheetFrames[0].frame.frame.parameters.has('name')
                    ? sheetFrames[0].frame.frame.parameters.get('name') : projectName,
            }]
            : this.resolveSheetNames(sheetFrames, projectName);

        const sheetEntries = sheetFrames.map((sheet, index) => {
            const useSheetName = names[index].fileName;
            const schematicUuid = deterministicUUID(`${projectName}-${useSheetName}`);
            const kicadOutput = this.generateSheet(visitor, sheet, schematicUuid,
                paperSize, this.currentProjectName);

            return {
                fileName: useSheetName,
                output: kicadOutput,
            }
        });

        if (singleSheet) return sheetEntries;

        const rootUuid = deterministicUUID(`${projectName}-root`);
        const rootSheetType = (sheetFrames[0]?.frame.frame.parameters
            .get(FrameParamKeys.SheetType) ?? null) as ClassComponent | null;
        const rootOutput = this.generateRootSheet(names, projectName, paperSize, rootUuid,
            rootSheetType);
        return [{ fileName: projectName, output: rootOutput }, ...sheetEntries];
    }

    /** Resolve the displayed sheet name and file name of each sheet (multi-sheet only). */
    private resolveSheetNames(sheetFrames: SheetFrame[], projectName: string):
        { sheetName: string, fileName: string }[] {
        const cleanFileName = (t: string): string => t.trim().replace(/\s+/g, '_').toLowerCase();

        const resolved = sheetFrames.map((sheet, index) => {
            const params = sheet.frame.frame.parameters;
            const title = params.get(FrameParamKeys.Title);
            const hasTitle = title !== undefined && title !== null && String(title) !== '';
            const hasName = params.has('name');
            const sheetName = hasTitle ? String(title) : `Sheet ${index + 1}`;
            let fileName: string;
            if (hasName) fileName = String(params.get('name'));
            else if (hasTitle) fileName = cleanFileName(String(title));
            else fileName = `${projectName}-${index}`;
            return { sheetName, fileName, hasName };
        });

        const groups = new Map<string, typeof resolved>();
        resolved.forEach(item => {
            const key = item.fileName.toLowerCase();
            groups.set(key, [...(groups.get(key) ?? []), item]);
        });
        const describe = (r: typeof resolved[number]): string =>
            `"${r.sheetName}"` + (r.hasName ? ` (name "${r.fileName}")` : '');
        for (const [key, items] of groups) {
            const clashesRoot = key === projectName.toLowerCase();
            if (items.length > 1 || clashesRoot) {
                const list = items.map(describe).join(', ');
                throw new RenderError(
                    `KiCad export: file name "${items[0].fileName}" is used by ` +
                    (clashesRoot ? `the root sheet and by ${list}` : list) +
                    '. Give these sheets distinct titles or set a distinct `name`.',
                    'output_generation');
            }
        }

        return resolved.map(({ sheetName, fileName }) => ({ sheetName, fileName }));
    }

    /** Root page with one hierarchical sheet block per child sheet. */
    generateRootSheet(sheets: { sheetName: string, fileName: string }[],
        projectName: string, paperSize: string, rootUuid: string,
        sheetType: ClassComponent | null = null): string {
        const snap = (v: number): number => Math.round(v / 1.27) * 1.27;
        const w = 50.8, h = 25.4, gap = 12.7, cols = 2, x0 = 25.4, y0 = 25.4;

        const blocks = sheets.map((sheet, i) => {
            const x = snap(x0 + (i % cols) * (w + gap));
            const y = snap(y0 + Math.floor(i / cols) * (h + gap + 5.08));
            const hide = (): N => n('effects', n('font', n('size', raw(1.27), raw(1.27))),
                n('justify', raw('left'), raw('bottom')));
            return n('sheet',
                n('at', raw(mm(x)), raw(mm(y))),
                n('size', raw(mm(w)), raw(mm(h))),
                n('exclude_from_sim', raw('no')),
                n('in_bom', raw('yes')),
                n('on_board', raw('yes')),
                n('dnp', raw('no')),
                n('fields_autoplaced', raw('yes')),
                n('stroke', n('width', raw(0.1524)), n('type', raw('solid'))),
                n('fill', n('color', raw(0), raw(0), raw(0), raw(0))),
                n('uuid', deterministicUUID(`sheet_block_${projectName}_${sheet.fileName}`)),
                n('property', 'Sheetname', sheet.sheetName,
                    n('at', raw(mm(x)), raw(mm(y - 0.7366)), raw(0)), hide()),
                n('property', 'Sheetfile', `${sheet.fileName}.kicad_sch`,
                    n('at', raw(mm(x)), raw(mm(y + h + 0.5846)), raw(0)),
                    n('effects', n('font', n('size', raw(1.27), raw(1.27)), n('italic', raw('yes'))),
                        n('justify', raw('left'), raw('top')))),
                n('instances',
                    n('project', projectName,
                        n('path', `/${rootUuid}`, n('page', String(i + 2))))
                )
            );
        });

        const root = n('kicad_sch',
            n('version', raw(this.fileVersion())),
            n('generator', 'circuitscript'),
            n('generator_version', this.circuitscriptVersion),
            n('uuid', rootUuid),
            n('paper', paperSize),
            // Root title is fixed; the revision and date come from the sheet type.
            ...this.buildTitleBlock(new Map([[FrameParamKeys.Title, 'Overview']]), sheetType),
            n('lib_symbols'),
            ...blocks,
            n('sheet_instances', n('path', '/', n('page', '1')))
        );
        return printTree(root);
    }

    generateSheet(visitor: ParserVisitor, sheetFrame: SheetFrame, 
        schematicUuid: string, paperSize: string, projectName: string): string {

        const allComponents = sheetFrame.components;

        // Skip components that are internal to circuitscript (branches, points, etc.)
        const keepComponents = allComponents.filter(item =>
            !item.component._isInternalPathObject
        );

        // Components with isNetLabel are rendered as KiCad (label ...) tokens, not symbols.
        const labelComponents = keepComponents.filter(rc => rc.component.isNetLabel);
        const noConnectComponents = keepComponents.filter(rc => this.isNoConnectMarker(rc));
        // text() components become KiCad (text ...) objects, not symbols.
        const textComponents = keepComponents.filter(rc => this.isTextObject(rc));

        // Buses are exported as per-pin net labels, not as symbols.
        const busComponents = keepComponents.filter(rc =>
            rc.component.typeProp === ComponentTypes.bus);
        // table() graphics become sheet-level lines and text, not symbols.
        const tableComponents = keepComponents.filter(rc => this.isTableObject(rc));
        const regularComponents = keepComponents.filter(rc =>
            !rc.component.isNetLabel && !this.isNoConnectMarker(rc) &&
            !this.isTextObject(rc) && !this.isTableObject(rc) &&
            rc.component.typeProp !== ComponentTypes.bus);

        // Nets that touch a real (non-bus) component pin. Wires and labels
        // on bus-marked nets outside this set are bus wiring and are dropped.
        const signalNetNames = this.buildSignalNetNames(visitor);
        const keepLabelComponents = labelComponents.filter(rc =>
            !this.isBusOnlyLabel(visitor, rc, signalNetNames));

        // Build definitionName → numPins map to determine whether numPins needs
        // to be included in the library symbol id (only needed when the same
        // definitionName is used with different pin counts).
        this.definitionPinCounts.clear();
        for (const rc of regularComponents) {
            const { definitionName } = rc.component;
            if (definitionName) {
                const numPins = rc.component.numPins;
                let pinCounts = this.definitionPinCounts.get(definitionName);
                if (pinCounts === undefined) {
                    pinCounts = new Set();
                    this.definitionPinCounts.set(definitionName, pinCounts);
                }
                pinCounts.add(numPins);
            }
        }

        this.powerComponentIndexes.clear();
        let counter = 1;
        for (const rc of regularComponents) {
            if (rc.component.parameters.has('net_name')) {
                this.powerComponentIndexes.set(rc, counter++);
            }
        }

        // Deduplicate lib_symbols: components sharing a definitionName and
        // orientation (transforms are baked into the lib_symbol geometry) only
        // emit one entry.
        const seenSymbolIds = new Set<string>();
        const libSymbolComponents: RenderComponent[] = [];
        for (const rc of regularComponents) {
            const { symbolId } = this.librarySymbolId(rc);
            if (!seenSymbolIds.has(symbolId)) {
                seenSymbolIds.add(symbolId);
                libSymbolComponents.push(rc);
            }
        }

        // Labels already emitted are tracked by (x, y, text) so a bus pin
        // label that duplicates an existing label is skipped.
        const seenLabels = new Set<string>();
        const netLabels = keepLabelComponents.map(rc => this.buildNetLabel(rc));
        netLabels.forEach(node => seenLabels.add(this.labelKey(node)));

        const pinNetMap = this.buildPinNetMap(visitor);
        const busLabels: N[] = [];
        const busWires: N[] = [];
        for (const rc of busComponents) {
            const target = this.findBusLabelPosition(
                visitor, rc, labelComponents, sheetFrame.mergedWires);
            for (const { label, wire } of this.buildBusPinLabels(rc, pinNetMap, target)) {
                // The wire is kept even if its label is a duplicate, otherwise
                // the pin would be left unconnected.
                busWires.push(wire);
                const key = this.labelKey(label);
                if (seenLabels.has(key)) continue;
                seenLabels.add(key);
                busLabels.push(label);
            }
        }

        const root = n('kicad_sch',
            n('version', raw(this.fileVersion())),
            n('generator', 'circuitscript'),
            n('generator_version', this.circuitscriptVersion),
            n('uuid', schematicUuid),
            n('paper', paperSize),
            ...this.buildTitleBlock(sheetFrame.frame.frame.parameters,
                sheetFrame.frame.frame.parameters.get(FrameParamKeys.SheetType) ?? null),

            // lib_symbols
            n('lib_symbols',
                ...libSymbolComponents.map(rc => this.buildLibrarySymbol(rc))
            ),

            // Wires and junctions
            ...this.buildWires(sheetFrame, signalNetNames),
            ...this.buildJunctions(sheetFrame, signalNetNames),
            ...this.buildFrameRectangles(sheetFrame),
            ...this.buildFrameTitles(sheetFrame),

            // Wires from bus pin starts to their labels
            ...busWires,

            // Net labels (isNetLabel components → KiCad label tokens)
            ...netLabels,

            // Bus signal pins → labels carrying the pin's net name
            ...busLabels,

            // no_connect() components become KiCad no_connect markers
            ...noConnectComponents.map(rc => this.buildNoConnect(rc)),

            // text() components become KiCad text objects
            ...textComponents.flatMap(rc =>
                this.buildTextObject(rc, `text_${rc.component.instanceName}`)),

            // Components marked subtype table become sheet-level lines and text
            ...tableComponents.flatMap(rc => this.buildTableObject(rc)),

            // Component instance placements
            ...regularComponents.map(rc =>
                this.buildSymbolPlacement(rc, schematicUuid, projectName)
            ),

            // Sheet instances
            n('sheet_instances',
                n('path', '/', n('page', '1'))
            )
        );

        return printTree(root);
    }

    /*
     * Title block with the sheet's title, date and revision. Frame params
     * (..title, ..date, ..revision) override the sheet type's defaults, as in
     * the SVG output. Emits nothing when no value is set.
     */
    private buildTitleBlock(frameParams: Map<string, unknown> | null,
        sheetType: ClassComponent | null): N[] {
        const resolve = (key: string): string | null => {
            const value = frameParams?.get(key) ?? sheetType?.parameters.get(key);
            const text = formatParamValue(value);
            return text !== null && text !== '' ? text : null;
        };

        const title = resolve(FrameParamKeys.Title);
        const date = resolve(FrameParamKeys.Date);
        const rev = resolve(FrameParamKeys.Revision);
        if (title === null && date === null && rev === null) return [];

        return [n('title_block',
            ...(title !== null ? [n('title', title)] : []),
            ...(date !== null ? [n('date', date)] : []),
            ...(rev !== null ? [n('rev', rev)] : []),
        )];
    }

    // -----------------------------------------------------------------------
    // Build pin → net name map from the visitor net list
    // -----------------------------------------------------------------------

    private buildPinNetMap(visitor: ParserVisitor): Map<string, Map<string, string>> {
        const result = new Map<string, Map<string, string>>();
        for (const item of visitor.getNetList()) {
            const pinMap = new Map<string, string>();
            for (const [pinKey, netInfo] of Object.entries(item.pins)) {
                const netName = netInfo.netName ?? netInfo;
                pinMap.set(String(pinKey), String(netName));
            }
            result.set(item.instanceName, pinMap);
        }
        return result;
    }

    // -----------------------------------------------------------------------
    // lib_symbol generation
    // -----------------------------------------------------------------------

    /**
     * Each RenderComponent gets its own lib_symbol entry (named by refdes).
     * The symbol geometry is canonical (no angle, no flip); transforms are
     * applied in the instance placement via angle and mirror tokens.
     */
    private buildLibrarySymbol(rc: RenderComponent): N {
        const {symbolId:symbolId, symbolPart} = this.librarySymbolId(rc);
        const drawing = rc.symbol.drawing;
        const isCustomSymbol = rc.symbol instanceof SymbolCustom;

        const children: Array<string | number | RawAtom | N> = [];

        let componentInBom = true;
        let componentOnBoard = true;

        // Components with the 'net_name' parameter are power/net components.
        const isNetComponent = rc.component.parameters.has('net_name');

        if (isNetComponent) {
            children.push(n('power'));
            children.push(
                n('property', 'Reference', '#PWR',
                    n('at', raw(0), raw(0), raw(0)),
                    n('effects', n('font', n('size', raw(1.27), raw(1.27))), n('hide', raw('yes')))
                )
            );

            componentInBom = false;
            componentOnBoard = false;
        }

        if (this.isGraphic(rc)) {
            componentInBom = false;
            componentOnBoard = false;
        }

        children.push(n('exclude_from_sim', raw('no')));
        children.push(n('in_bom', raw(componentInBom ? 'yes': 'no')));
        children.push(n('on_board', raw(componentOnBoard ? 'yes': 'no')));
        
        // The value at position 4 is whether pin id/number is displayed.
        const showPinNumbers = isCustomSymbol || drawing.pins.some(pin => pin[4] === true);

        // The value at position 5 is whether pin name is displayed.
        const showPinNames = isCustomSymbol || drawing.pins.some(pin => pin[5] === true);

        const pinNameOffset = isCustomSymbol ? 0.002 : 0;

        if (showPinNumbers) {
            children.push(n('pin_numbers'));
        } else {
            children.push(n('pin_numbers', n('hide', raw('yes'))));
        }
        if (showPinNames) {
            children.push(n('pin_names', n('offset', raw(pinNameOffset))));
        } else {
            children.push(n('pin_names', n('offset', raw(pinNameOffset)), n('hide', raw('yes'))));
        }

        // Body geometry and pins (inside sub-symbol _1_1)
        let fillType = 'none';
        let lineWidth = 0;

        const subSymChildren: N[] = [];

        // First pass: extract style properties and build geometry nodes with
        // the current selected style properties.
        for (const item of drawing.items) {
            if (item.name === 'fillColor') {
                // KiCad schematic symbols have no light/dark theming concept
                // - a themed color (dark=/var=) always resolves to its light
                // value here.
                const fc = resolveToLiteralColor(item.value as string | ThemedColor);
                fillType = fc === 'none' ? 'none'
                    : 'background';
            } else if (item.name === 'lineWidth') {
                const lw: unknown = item.value;
                lineWidth = (typeof lw === 'object' && lw !== null
                    && typeof (lw as { toNumber?: unknown }).toNumber === 'function')
                    ? (lw as { toNumber: () => number }).toNumber()
                    : Number(lw);
            } else {
                if (item instanceof GeometryProp || (item instanceof Textbox)){
                    continue;
                }

                subSymChildren.push(this.buildFeature(item as Feature, fillType, lineWidth));
            }
        }

        // Pins inside _1_1
        for (const pin of drawing.pins) {
            const pinNode = this.buildLibraryPin(pin, 0, 0, 0, drawing, isNetComponent);
            if (pinNode !== null) subSymChildren.push(pinNode);
        }

        // Non-field labels become text objects in the symbol body.
        subSymChildren.push(...this.buildLibraryTextNodes(rc));

        if (subSymChildren.length > 0) {
            children.push(n('symbol', `${symbolPart}_1_1`, ...subSymChildren));
        }

        // Field labels (Reference / Value) as KiCad property tokens
        children.push(...this.buildLibraryProperties(rc));

        return n('symbol', symbolId, ...children);
    }

    /**
     * Compute transformed label data for all Textbox items in the drawing.
     * Returns position in CircuitScript Y-down local coordinates (before placement offset).
     * When canonical=true, all transforms are identity (for lib_symbol entries).
     */
    private transformedProperties(rc: Pick<RenderComponent, 'symbol'>, canonical = false): {
        index: number;
        name: string;
        text: string;
        x: number; y: number;
        kicadAngle: number; fontSizeMM: number;
        anchor: HorizontalAlign; vanchor: VerticalAlign;
    }[] {
        const drawing = rc.symbol.drawing;
        const angle = canonical ? 0 : drawing.angle;
        const flipX = canonical ? 0 : drawing.flipX;
        const flipY = canonical ? 0 : drawing.flipY;

        return drawing.getLabels().filter(label => {
            // Ignore/skip certain label names.
            const { id: name } = label;
            if (name) {
                return !name.startsWith('pin-id_') && !name.startsWith('pin-name_');
            } else {
                return true;
            }
        }).map((label, index) => {
            const feat = Geometry.orient(label, angle, flipX, flipY, drawing.mainOrigin);

            const transformed = feat as Textbox;
            const [ax, ay] = transformed.getLabelPosition();

            const fontSizeMils = label.style?.fontSize?.toNumber() ?? 50;
            const fontSizeMM = fontSizeMils * 0.0254;

            const { anchor, vanchor, kicadAngle } = this.textLayoutOf(label, angle, flipX, flipY);

            return { index, name: label.id, text: label.text,
                x: ax.toNumber(), y: ay.toNumber(),
                kicadAngle, fontSizeMM, anchor, vanchor };
        });
    }

    /**
     * KiCad angle and justification that put a label on the same side of its
     * anchor point as the SVG output. KiCad text is only horizontal (0) or
     * vertical reading upwards (90), so the direction the text extends in is
     * worked out on screen and expressed for one of these two angles.
     */
    private textLayoutOf(label: Textbox, angle: number, flipX: number, flipY: number):
        { anchor: HorizontalAlign, vanchor: VerticalAlign, kicadAngle: number } {

        const { anchor = HorizontalAlign.Left, vanchor = VerticalAlign.Bottom } = label.style ?? {};
        const labelAngle = label.style?.angle?.toNumber() ?? 0;

        // Direction from the anchor point to the text, Y-down
        const along = anchor === HorizontalAlign.Left ? 1 : anchor === HorizontalAlign.Right ? -1 : 0;
        const across = vanchor === VerticalAlign.Top ? 1 : vanchor === VerticalAlign.Bottom ? -1 : 0;

        // Rotate by both angles (to the nearest 90), then mirror
        const radians = Math.round((labelAngle + angle) / 90) * Math.PI / 2;
        const cos = Math.round(Math.cos(radians));
        const sin = Math.round(Math.sin(radians));
        const dx = (along * cos - across * sin) * (flipX !== 0 ? -1 : 1);
        const dy = (along * sin + across * cos) * (flipY !== 0 ? -1 : 1);

        const isVertical = sin !== 0;
        const [alongText, acrossText] = isVertical ? [-dy, dx] : [dx, dy];

        return {
            anchor: alongText > 0 ? HorizontalAlign.Left
                : alongText < 0 ? HorizontalAlign.Right : HorizontalAlign.Center,
            vanchor: acrossText > 0 ? VerticalAlign.Top
                : acrossText < 0 ? VerticalAlign.Bottom : VerticalAlign.Center,
            kicadAngle: isVertical ? 90 : 0,
        };
    }

    /** KiCad field name of a label, or null if it is emitted as a text object. */
    private fieldNameOf(rc: RenderComponent, labelName: string | undefined): string | null {
        if (labelName === 'refdes') return 'Reference';
        if (labelName === 'value') return 'Value';
        if (labelName && rc.symbol instanceof SymbolCustom && MpnLabelKeys.includes(labelName)) {
            return kicadPropertyName(labelName);
        }
        return null;
    }

    /** Field text of a param value with {name} templates expanded, or null if it has none. */
    private paramFieldText(rc: RenderComponent, value: unknown): string | null {
        return formatParamValue(typeof value === 'string'
            ? resolveValuesInTemplate(rc.component, value) : value);
    }

    /** Non-field labels (canonical transform) that are emitted as symbol text objects. */
    private textLabelsOf(rc: RenderComponent): ReturnType<KiCadSchGenerator['transformedProperties']> {
        return this.transformedProperties(rc, true)
            .filter(l => this.fieldNameOf(rc, l.name) === null);
    }

    /**
     * Build KiCad (text ...) nodes for non-field labels, for the lib_symbol body.
     */
    private buildLibraryTextNodes(rc: RenderComponent): N[] {
        return this.textLabelsOf(rc).map(label => {
            const { text, x, y, fontSizeMM, anchor, vanchor, kicadAngle: angle } = label;

            /*
             * KiCad does not apply the symbol orientation to the vertical
             * justification of this text, so center it and move the position.
             */
            const lines = text.split('\n').length;
            const height = fontSizeMM * (1 + (lines - 1) * KiCadLinePitch);
            const shift = vanchor === VerticalAlign.Top ? height / 2
                : vanchor === VerticalAlign.Bottom ? -height / 2 : 0;
            const textX = angle === 90 ? x + shift : x;
            const textY = angle === 90 ? y : y + shift;

            const effectsChildren: N[] = [
                n('font', n('size', raw(mm(fontSizeMM)), raw(mm(fontSizeMM))))
            ];
            const justify = this.justifyParts(anchor, VerticalAlign.Center);
            if (justify.length > 0) {
                effectsChildren.push(n('justify', ...justify.map(p => raw(p))));
            }

            // Lib symbol body is Y-up; negate y.
            return n('text', text,
                n('at', raw(mm(textX)), raw(mm(-textY)), raw(angle)),
                n('effects', ...effectsChildren)
            );
        });
    }

    /**
     * Build KiCad (property ...) nodes for field labels in the drawing,
     * for use inside a lib_symbol (no placement offset, canonical transforms).
     */
    private buildLibraryProperties(rc: RenderComponent): N[] {
        return this.buildProperties(rc, false, true);
    }

    /**
     * Build KiCad (property ...) nodes for all Textbox items in the drawing,
     * for use inside a symbol instance placement (with component origin added).
     */
    private buildPlacementProperties(rc: RenderComponent): N[] {
        return this.buildProperties(rc, true);
    }

    private buildProperties(rc: RenderComponent, useComponentOrigin: boolean, canonical = false): N[] {
        const offsetX = useComponentOrigin ? rc.x.toNumber() : 0;
        const offsetY = useComponentOrigin ? rc.y.toNumber() : 0;

        // KiCad orients fields with the symbol, so store justification and angle untransformed
        const fieldLayouts = this.transformedProperties(rc, true);
        const seenMpnFields = new Set<string>();

        return this.transformedProperties(rc, canonical)
            .flatMap(label => {
                const propName = this.fieldNameOf(rc, label.name);
                if (propName === null) return [];
                if (!MpnLabelKeys.includes(label.name)) return [{ ...label, propName }];

                // Same text as the hidden field; MPN and mpn share one field name
                const text = this.paramFieldText(rc, label.text);
                if (!text || seenMpnFields.has(propName)) return [];
                seenMpnFields.add(propName);
                return [{ ...label, propName, text }];
            })
            .map(label => {
                const { propName, text, x, y, fontSizeMM } = label;
                const { anchor, vanchor, kicadAngle: angle } = fieldLayouts[label.index];

                // Map CircuitScript anchor/vanchor to KiCad justify terms.
                const justifyH = anchor === HorizontalAlign.Left ? 'left'
                    : anchor === HorizontalAlign.Right ? 'right'
                        : null;
                const justifyV = vanchor === VerticalAlign.Top ? 'top'
                    : vanchor === VerticalAlign.Bottom ? 'bottom'
                        : null;
                const justifyParts = [justifyH, justifyV].filter(Boolean) as string[];;

                const effectsChildren: Array<N | RawAtom> = [
                    n('font', n('size', raw(mm(fontSizeMM)), raw(mm(fontSizeMM))))
                ];
                if (justifyParts.length > 0) {
                    effectsChildren.push(n('justify', ...justifyParts.map(p => raw(p))));
                }

                // Schematic space = CircuitScript Y-down; add placement origin, no Y negation
                return n('property', propName, text,
                    n('at', raw(mm(offsetX + x)), raw(mm(offsetY + y)), raw(angle)),
                    n('effects', ...effectsChildren)
                );
            });
    }

    /**
     * Build a single geometry feature as a KiCad polyline or arc node.
     */
    private buildFeature(feat: Feature, fillType: string, lineWidth: number,
        sheet?: { x: number, y: number, uuid: string }): N {
        const f: Feature = feat;

        // Lib symbols are Y-up and local. Sheet objects are Y-down and offset
        // by the placement, and carry a uuid.
        const tx = (x: number) => raw(mm(sheet ? sheet.x + x : x));
        const ty = (y: number) => raw(mm(sheet ? sheet.y + y : -y));
        const extra: N[] = sheet ? [n('uuid', sheet.uuid)] : [];
        const stroke = n('stroke', n('width', raw(mm(lineWidth))), n('type', raw('default')));
        const fill = n('fill', n('type', raw(fillType)));

        // Circle: Flatten.Circle has center and r but no startAngle
        if (f instanceof Flatten.Circle) {
            return n('circle',
                n('center', tx(f.center.x), ty(f.center.y)),
                n('radius', raw(mm(f.r))),
                stroke,
                fill,
                ...extra
            );
        } else if (f instanceof Flatten.Arc) {
            const start = f.start;
            const end = f.end;
            // KiCad lib symbols use Y-up; negate all y coordinates and mid-angle sin term.
            const midAngle = f.counterClockwise
                ? f.startAngle + (f.endAngle - f.startAngle) / 2
                : (f.startAngle + f.endAngle) / 2 + Math.PI;
            const midX = f.center.x + f.r * Math.cos(midAngle);
            const midY = f.center.y + f.r * Math.sin(midAngle);

            return n('arc',
                n('start', tx(start.x), ty(start.y)),
                n('mid', tx(midX), ty(midY)),
                n('end', tx(end.x), ty(end.y)),
                stroke,
                fill,
                ...extra
            );
        }

        // Segment, Polygon, Multiline – all expose vertices
        // KiCad lib symbols use Y-up; negate all y coordinates
        const vertices = Array.from(f.vertices) as { x: number; y: number }[];
        const ptsChildren: N[] = vertices.map(v => n('xy', tx(v.x), ty(v.y)));

        let useFill:N;

        // Close polygon if 3+ vertices and last vertex differs from first
        if (f instanceof Flatten.Polygon) {
            const first = vertices[0];
            const last = vertices[vertices.length - 1];
            if (first.x !== last.x || first.y !== last.y) {
                ptsChildren.push(n('xy', tx(first.x), ty(first.y)));
            }
            useFill = fill;
        } else {
            useFill = n('fill', n('type', raw('none')));
        }

        return n('polyline', n('pts', ...ptsChildren), stroke, useFill, ...extra);
    }

    /**
     * Build a single pin definition node for inside a lib_symbol.
     * Returns null if the pin segment has fewer than 2 coordinates.
     */
    private buildLibraryPin(pin: PinRenderInfo, flipX: number, flipY: number,
        drawingAngle: number, drawing: SymbolDrawing, isPower = false): N | null {

        const [pinId, feature,, , displayId, displayName, pinName] = pin;

        // Apply transforms to pin segment
        const feat = Geometry.orient(feature, drawingAngle, flipX, flipY, drawing.mainOrigin);

        const coords = Geometry.getCoords(feat);
        if (coords.length < 2) return null;

        const [startPt, endPt] = coords;
        const sx = startPt[0].toNumber();
        const sy = startPt[1].toNumber();
        const ex = endPt[0].toNumber();
        const ey = endPt[1].toNumber();

        const dx = ex - sx;
        const dy = ey - sy;
        const length = Math.sqrt(dx * dx + dy * dy);

        // KiCad lib symbols use Y-up; negate y coordinates.
        const nsy = -sy;
        const ney = -ey;
        const ndy = ney - nsy; // = -dy

        // Determine the KiCad pin angle from the direction (start → end = connection → body)
        // In KiCad lib Y-up: 0=right, 90=up, 180=left, 270=down
        let kicadAngle: number;
        if (Math.abs(dx) >= Math.abs(ndy)) {
            kicadAngle = dx >= 0 ? 0 : 180;
        } else {
            kicadAngle = ndy >= 0 ? 90 : 270;
        }

        const pinNum = pinId.getValue().toString();

        let usePinName: string | null = "";
        if (typeof pinName === "string"){
            usePinName = pinName;
        } else if (pinName instanceof NumericValue){
            usePinName = (pinName as NumericValue).toDisplayString();
        } else {
            usePinName = null;
        }

        const nameStr = usePinName ?? '~';

        const nameFontSize = raw(mm(KiCadPinNameFontSizeMils * 0.0254));
        const nameEffectsChildren: Array<N | RawAtom> = [
            n('font', n('size', nameFontSize, nameFontSize))
        ];
        if (usePinName !== null && usePinName !== '' && displayName === false) {
            nameEffectsChildren.push(this.hideAttrNode());
        }

        const numFontSize = raw(mm(KiCadPinNumberFontSizeMils * 0.0254));
        const numEffectsChildren: Array<N | RawAtom> = [
            n('font', n('size', numFontSize, numFontSize))
        ];
        if (displayId === false) {
            numEffectsChildren.push(this.hideAttrNode());
        }

        // For power symbols, have to use power_in, otherwise KiCad will have
        // a weird error of "Pin not connected".
        return n('pin', raw(isPower ? 'power_in' : 'passive'), raw('line'),
            n('at', raw(mm(sx)), raw(mm(nsy)), raw(kicadAngle)),
            n('length', raw(mm(length))),
            n('name', nameStr, n('effects', ...nameEffectsChildren)),
            n('number', pinNum, n('effects', ...numEffectsChildren))
        );
    }

    // -----------------------------------------------------------------------
    // Symbol instance placement
    // -----------------------------------------------------------------------

    private buildSymbolPlacement(rc: RenderComponent,
        schematicUuid: string, projectName: string): N {

        const {symbolId: symName} = this.librarySymbolId(rc);
        const x = rc.x.toNumber();
        const y = rc.y.toNumber();
        const drawing = rc.symbol.drawing;
        const placementAngle = drawing.angle;
        let flipX = drawing.flipX;
        let flipY = drawing.flipY;
        const refdes = rc.component.assignedRefDes ?? rc.component.instanceName;
        const instanceUuid = deterministicUUID(`sym_${rc.component.instanceName}_${rc.unitId}`);

        const children: Array<N> = [
            n('uuid', instanceUuid)
        ];

        const params = rc.component.parameters;

        let setNotPlaced = false;
        if (params.has('place') && (params.get('place') as boolean) === false){
            setNotPlaced = true;
        }

        const excludeFromBom = params.has('bom_exclude') && params.get('bom_exclude') === true;
        const isGraphic = this.isGraphic(rc);

        const isNet = params.has('net_name');
        const labelProps = this.buildPlacementProperties(rc);
        const hasReferenceLabel = labelProps.some(prop =>
            prop[1] === 'Reference' && prop[2] !== '');
        const hideReference = isNet || isGraphic || !hasReferenceLabel;

        if (hideReference) {
            // Without this property KiCad draws the instance reference.
            children.push(
                n('property', 'Reference',
                    isNet ? this.getPowerComponentRef(rc) : String(refdes),
                    n('at', raw(isNet ? 0 : mm(x)), raw(isNet ? 0 : mm(y)), raw(0)),
                    n('effects', n('font', n('size', raw(1.27), raw(1.27))), this.hideAttrNode())
                )
            );
        }

        if (params.has('footprint')) {
            const fp = String(params.get('footprint') ?? '');
            children.push(
                n('property', 'Footprint', fp,
                    n('at', raw(mm(x)), raw(mm(y)), raw(0)),
                    n('effects', n('font', n('size', raw(1.27), raw(1.27))), this.hideAttrNode())
                )
            );
        }

        // Add properties (Reference / Value) as visible labels in kicad.
        children.push(...labelProps.filter(prop =>
            !(hideReference && prop[1] === 'Reference')));

        // Remaining parameters as hidden custom fields
        const emittedNames = new Set<string>(['Reference']);
        if (params.has('footprint')) emittedNames.add('Footprint');

        // Fields already emitted from labels.
        labelProps.forEach(prop => emittedNames.add(prop[1]));

        for (const [key, val] of params) {
            if (key.length === 0 || KicadExcludedParams.has(key)) continue;

            const name = kicadPropertyName(key);
            if (emittedNames.has(name)) continue;

            const text = this.paramFieldText(rc, val);
            if (text === null || text === '') continue;
            emittedNames.add(name);
            children.push(
                n('property', name, text,
                    n('at', raw(mm(x)), raw(mm(y)), raw(0)),
                    n('effects', n('font', n('size', raw(1.27), raw(1.27))), this.hideAttrNode())
                )
            );
        }

        // Kicad uses 
        let usePlacementAngle = placementAngle * -1;

        if (usePlacementAngle < 0){
            usePlacementAngle += 360;
        } else if (usePlacementAngle > 360){
            usePlacementAngle = usePlacementAngle % 360;
        }

        if (flipX && flipY){
            usePlacementAngle += 180;
            usePlacementAngle = usePlacementAngle % 360;

            flipX = 0;
            flipY = 0;
        }

        // Pin UUID entries
        const unit = rc.component.getUnit(rc.unitId);
        unit.pins.forEach((_pinDef, pinId) => {
            const pinUuid = deterministicUUID(`pin_${rc.component.instanceName}_${pinId.toString()}`);
            children.push(n('pin', pinId.getValue().toString(), n('uuid', pinUuid)));
        });

        // Instances block
        const instanceRef = params.has('net_name')
            ? this.getPowerComponentRef(rc)
            : (refdes ?? 'U?');

        children.push(
            n('instances',
                n('project', projectName,
                    n('path', `/${schematicUuid}`,
                        n('reference', instanceRef),
                        n('unit', raw(1))
                    )
                )
            )
        );

        const mirrorNodes: N[] = [];

        /**
         * Both CircuitScript and KiCad apply the rotation first and then the
         * mirror, so the flips map directly: flipX is a left-right mirror
         * (KiCad 'y') and flipY is an up-down mirror (KiCad 'x').
         */
        let useMirrorValue: string | null = null;

        if (flipX) {
            useMirrorValue = 'y';
        } else if (flipY) {
            useMirrorValue = 'x';
        }

        if (useMirrorValue !== null) {
            mirrorNodes.push(n('mirror', raw(useMirrorValue)));
        }

        return n('symbol',
            n('lib_id', symName),
            n('at', raw(mm(x)), raw(mm(y)), raw(usePlacementAngle)),
            ...mirrorNodes,
            n('unit', raw(1)),
            n('in_bom', raw(excludeFromBom || isGraphic ? 'no' : 'yes')),
            n('on_board', raw(isGraphic ? 'no' : 'yes')),
            n('dnp', raw(setNotPlaced ? 'yes' : 'no')),
            ...children
        );
    }

    private getPowerComponentRef(rc: RenderComponent): string {
        const index = this.powerComponentIndexes.get(rc) ?? 0;
        return '#PWR' + index.toString().padStart(2, '0');
    }

    // -----------------------------------------------------------------------
    // Frame rectangle generation
    // -----------------------------------------------------------------------

    /**
     * For each user-defined frame in the sheet (frameId > 0), emit a KiCad
     * rectangle graphic using the frame's bounding box.
     */
    private buildFrameRectangles(sf: SheetFrame): N[] {
        const rects: N[] = [];
        for (const rf of sf.frames) {
            // If frameId is <= 0, then it is not a user-defined frame (i.e.
            // not created by the user code)
            if (rf.frame.frameId <= 0) continue;
            if (!rf.bounds) continue;

            if (rf.frame.parameters.has('border')){
                const borderWidthValue = rf.frame.parameters.get('border').toNumber();
                if (borderWidthValue === 0){
                    continue;
                }
            }

            const xpos = rf.x.toNumber();
            const ypos = rf.y.toNumber();

            const xmax = xpos + rf.bounds.xmax;
            const ymax = ypos + rf.bounds.ymax;

            const rectUuid = deterministicUUID(`frame_rect_${rf.frame.frameId}_${xpos}_${ypos}`);
            rects.push(
                n('rectangle',
                    n('start', raw(mm(xpos)), raw(mm(ypos))),
                    n('end', raw(mm(xmax)), raw(mm(ymax))),
                    n('stroke', n('width', raw(0)), n('type', raw('default'))),
                    n('fill', n('type', raw('none'))),
                    n('uuid', rectUuid)
                )
            );
        }
        return rects;
    }

    /** Frame titles become sheet-level (text ...) nodes. */
    private buildFrameTitles(sf: SheetFrame): N[] {
        return sf.textObjects
            .filter(item => item.frameTitleFor !== undefined && item.symbol.text.trim() !== '')
            .flatMap(item => this.buildTextObject(item,
                `frame_title_${item.frameTitleFor}_${item.x.toNumber()}_${item.y.toNumber()}`));
    }

    // -----------------------------------------------------------------------
    // Net label generation
    // -----------------------------------------------------------------------

    private isNoConnectMarker(rc: RenderComponent): boolean {
        return rc.component.isNoConnect;
    }

    private isTextObject(rc: RenderComponent): boolean {
        return rc.component.isTextObject;
    }

    private isTableObject(rc: RenderComponent): boolean {
        return rc.component.isTableObject;
    }

    private isGraphic(rc: RenderComponent): boolean {
        return rc.component.typeProp === ComponentTypes.graphic;
    }

    /**
     * Build sheet-level nodes for a subtype table component: one polyline per
     * line in the drawing plus (text ...) nodes for the cells.
     */
    private buildTableObject(rc: RenderComponent): N[] {
        const drawing = rc.symbol.drawing;
        const offset = { x: rc.x.toNumber(), y: rc.y.toNumber() };
        const nodes: N[] = [];
        let lineWidth = 0;
        let index = 0;

        for (const item of drawing.items) {
            if (item instanceof Textbox) continue;
            if (item instanceof GeometryProp) {
                if (item.name === 'lineWidth') {
                    lineWidth = (item.value as NumericValue).toNumber();
                }
                continue;
            }
            const oriented = Geometry.groupOrient([item as Feature], drawing.angle,
                drawing.flipX, drawing.flipY, drawing.mainOrigin);
            for (const feat of oriented) {
                nodes.push(this.buildFeature(feat, 'none', lineWidth, {
                    ...offset,
                    uuid: deterministicUUID(`table_${rc.component.instanceName}_${index++}`)
                }));
            }
        }

        return [...nodes, ...this.buildTextObject(rc, `text_${rc.component.instanceName}`)];
    }

    /** Build sheet-level (text ...) nodes, one per non-pin textbox. */
    private buildTextObject(item: RenderComponent | RenderText, uuidSeed: string): N[] {
        const offsetX = item.x.toNumber();
        const offsetY = item.y.toNumber();
        const labels = item.symbol.drawing.getLabels().filter(l =>
            !l.id?.startsWith('pin-id_') && !l.id?.startsWith('pin-name_'));

        return this.transformedProperties(item).map((t, index) => {
            const style = labels[index]?.style;
            const effectsChildren: Array<N | RawAtom> = [
                n('font', n('size', raw(mm(t.fontSizeMM)), raw(mm(t.fontSizeMM))),
                    ...(style?.fontWeight === 'bold' ? [n('bold', raw('yes'))] : []),
                    ...(style?.fontStyle === 'italic' ? [n('italic', raw('yes'))] : []),
                    ...this.textColorNodes(style?.textColor))
            ];
            effectsChildren.push(n('justify', ...this.justifyParts(t.anchor, t.vanchor).map(p => raw(p))));

            // Sheet space is Y-down like CircuitScript: no y negation.
            return n('text', t.text,
                n('exclude_from_sim', raw('no')),
                n('at', raw(mm(offsetX + t.x)), raw(mm(offsetY + t.y)), raw(t.kicadAngle)),
                n('effects', ...effectsChildren),
                n('uuid', deterministicUUID(`${uuidSeed}_${index}`))
            );
        });
    }

    private justifyParts(anchor: HorizontalAlign, vanchor: VerticalAlign): string[] {
        const h = anchor === HorizontalAlign.Left ? 'left'
            : anchor === HorizontalAlign.Right ? 'right' : null;
        const v = vanchor === VerticalAlign.Top ? 'top'
            : vanchor === VerticalAlign.Bottom ? 'bottom' : null;
        return [h, v].filter(Boolean) as string[];
    }

    /** (color r g b a) node for a non-default text color, else empty. */
    private textColorNodes(color: ThemedColor | undefined): N[] {
        if (color === undefined) return [];
        const lit = resolveToLiteralColor(color).trim().toLowerCase();
        if (lit === '#333' || lit === '#333333' || lit === '') return [];
        const named: Record<string, string> = {
            red: '#ff0000', green: '#008000', blue: '#0000ff', black: '#000000',
            white: '#ffffff', orange: '#ffa500', yellow: '#ffff00', purple: '#800080',
            gray: '#808080', grey: '#808080',
        };
        let hex = named[lit] ?? lit;
        const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(hex);
        if (m3) hex = `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`;
        const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/.exec(hex);
        if (!m) return [];
        return [n('color', raw(parseInt(m[1], 16)), raw(parseInt(m[2], 16)),
            raw(parseInt(m[3], 16)), raw(1))];
    }

    private buildNoConnect(rc: RenderComponent): N {
        const x = rc.x.toNumber();
        const y = rc.y.toNumber();
        return n('no_connect',
            n('at', raw(mm(x)), raw(mm(y))),
            n('uuid', deterministicUUID(`nc_${rc.component.instanceName}`))
        );
    }

    /** Dedup key for a (label ...) node: x, y and text. */
    private labelKey(node: N): string {
        const at = node[2];
        return `${at[1]}|${at[2]}|${node[1]}`;
    }

    /**
     * Label text for a bus signal pin: the net name from the netlist with
     * the single leading '/' removed, since KiCad adds the root prefix to
     * local labels itself. Returns null for unconnected pins.
     */
    private busPinNetName(
        pinNetMap: Map<string, Map<string, string>>,
        rc: RenderComponent,
        pinId: PinId
    ): string | null {
        const name = pinNetMap.get(rc.component.instanceName)
            ?.get(pinId.toString());
        if (!name || name === NoNetText) return null;
        return name.startsWith('/') ? name.slice(1) : name;
    }

    /**
     * Label direction (KiCad degrees) for a bus signal pin. The text runs
     * from the pin start (where wires arrive) toward the pin end, taken
     * from the transformed pin geometry so flips are handled.
     */
    private busPinLabelAngle(
        start: [NumericValue, NumericValue],
        end: [NumericValue, NumericValue]
    ): number {
        const dx = end[0].toNumber() - start[0].toNumber();
        const dy = end[1].toNumber() - start[1].toNumber();
        // KiCad Y is down, so a positive angle is CCW on screen.
        const degs = Math.atan2(-dy, dx) * 180 / Math.PI;
        // Flipped 180 so the text extends away from the pin line.
        return (((Math.round(degs / 90) * 90 + 180) % 360) + 360) % 360;
    }

    /**
     * Position of the net label (the "bus label") wired to the bus's __BUS
     * pin, or null if there is none. Several buses can share a net through
     * separate labels of the same name, so the drawn wires are followed
     * instead of matching on the net alone.
     */
    private findBusLabelPosition(
        visitor: ParserVisitor,
        bus: RenderComponent,
        labelComponents: RenderComponent[],
        mergedWires: MergedWire[]
    ): { x: number; y: number } | null {
        const entries = [...visitor.getScope().netMap.getNets()];
        const busNets = new Set<string>();
        const reached: SimplePoint[] = [];
        for (const [component, pinId, net] of entries) {
            if (component === bus.component &&
                component.pins.get(pinId)?.pinType === PinTypes.Bus) {
                busNets.add(net.toString());
                const pos = bus.symbol.pinPosition(pinId);
                reached.push([
                    bus.x.toNumber() + pos.x.toNumber(),
                    bus.y.toNumber() + pos.y.toNumber(),
                ]);
            }
        }

        const samePoint = (a: SimplePoint, b: SimplePoint): boolean =>
            Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;

        const labels = labelComponents
            .filter(rc => entries.some(([component, , net]) =>
                component === rc.component && busNets.has(net.toString())))
            .map((rc): SimplePoint => [rc.x.toNumber(), rc.y.toNumber()]);

        // Merged segments only meet at their endpoints.
        let segments = mergedWires
            .filter(wire => busNets.has(wire.net?.net.toString()))
            .flatMap(wire => wire.segments);

        // Walk outwards from the bus pin; `reached` grows during the loop.
        for (const point of reached) {
            const label = labels.find(pt => samePoint(pt, point));
            if (label) return { x: label[0], y: label[1] };

            segments = segments.filter(segment => {
                if (!segment.some(pt => samePoint(pt, point))) return true;
                reached.push(...segment);
                return false;
            });
        }
        return null;
    }

    /**
     * Build a (label ...) per connected signal pin of a bus component. A
     * wire extends from the pin start (where circuit wires arrive) along the
     * pin axis to the label. The label sits at the bus label position when
     * it lies beyond the pin, otherwise at the pin's inner end.
     */
    private buildBusPinLabels(
        rc: RenderComponent,
        pinNetMap: Map<string, Map<string, string>>,
        target: { x: number; y: number } | null
    ): { label: N; wire: N }[] {
        const labels: { label: N; wire: N }[] = [];
        const unit = rc.component.getUnit(rc.unitId);

        unit.pins.forEach((pinDef, pinId) => {
            if (pinDef.pinType === PinTypes.Bus) return;

            const text = this.busPinNetName(pinNetMap, rc, pinId);
            if (text === null) return;

            // Gap pins have no geometry
            const geometry = rc.symbol.drawing.getPinPosition(pinId);
            if (geometry === null) return;

            const pos = rc.symbol.pinPosition(pinId);
            const x1 = rc.x.toNumber() + pos.x.toNumber();
            const y1 = rc.y.toNumber() + pos.y.toNumber();
            let x = rc.x.toNumber() + geometry.end[0].toNumber();
            let y = rc.y.toNumber() + geometry.end[1].toNumber();
            if (target) {
                const len = Math.hypot(x - x1, y - y1);
                const ux = (x - x1) / len;
                const uy = (y - y1) / len;
                const t = (target.x - x1) * ux + (target.y - y1) * uy;
                if (t > len) {
                    x = x1 + ux * t;
                    y = y1 + uy * t;
                }
            }
            const angle = this.busPinLabelAngle(geometry.start, geometry.end);

            const wire = n('wire',
                n('pts',
                    n('xy', raw(mm(x1)), raw(mm(y1))),
                    n('xy', raw(mm(x)), raw(mm(y)))
                ),
                n('stroke', n('width', raw(0)), n('type', raw('default'))),
                n('uuid', deterministicUUID(
                    `buswire_${rc.component.instanceName}_${pinId.toString()}`))
            );

            const label = n('label', text,
                n('at', raw(mm(x)), raw(mm(y)), raw(angle)),
                n('fields_autoplaced', raw('yes')),
                n('effects',
                    n('font', n('size', raw(1.27), raw(1.27))),
                    n('justify', ...BUS_LABEL_JUSTIFY[angle].map(p => raw(p)))
                ),
                n('uuid', deterministicUUID(
                    `buslabel_${rc.component.instanceName}_${pinId.toString()}`))
            );
            labels.push({ label, wire });
        });

        return labels;
    }

    /**
     * Names of nets that contain at least one pin on a real component:
     * not a bus, graphic, net label, or internal path object, and not a bus pin.
     */
    private buildSignalNetNames(visitor: ParserVisitor): Set<string> {
        const names = new Set<string>();
        for (const [component, pinId, net] of visitor.getScope().netMap.getNets()) {
            if (component.typeProp === ComponentTypes.bus ||
                component.typeProp === ComponentTypes.graphic ||
                component.isNetLabel ||
                component._isInternalPathObject) continue;
            if (component.pins.get(pinId)?.pinType === PinTypes.Bus) continue;
            names.add(net.toString());
        }
        return names;
    }

    /** True if a net is marked as a bus net and has no real component pin. */
    private isBusOnlyNet(net: Net | null | undefined, signalNetNames: Set<string>): boolean {
        return !!net && net.busNet && !signalNetNames.has(net.toString());
    }

    /** True if a net label component sits on a bus-only net. */
    private isBusOnlyLabel(
        visitor: ParserVisitor,
        rc: RenderComponent,
        signalNetNames: Set<string>
    ): boolean {
        for (const [component, , net] of visitor.getScope().netMap.getNets()) {
            if (component === rc.component &&
                this.isBusOnlyNet(net, signalNetNames)) return true;
        }
        return false;
    }

    /**
     * KiCad label angle for a drawing: negates the drawing angle (KiCad is
     * Y-down CCW) and adds 180 when both flips are set. A single flip is
     * ignored.
     */
    private labelAngleFor(drawing: SymbolDrawing): number {
        let angle = drawing.angle * -1;
        if (angle < 0) angle += 360;
        else if (angle > 360) angle = angle % 360;

        if (drawing.flipX && drawing.flipY) {
            angle = (angle + 180) % 360;
        }
        return angle;
    }

    /**
     * Build a KiCad (label ...) token for a component with isNetLabel = true.
     * The label's connection point is the component origin (rc.x, rc.y).
     */
    private buildNetLabel(rc: RenderComponent): N {
        const text = String(
            rc.component.parameters.get('value') ??
            rc.component.parameters.get('net_name') ?? ''
        );
        const x = rc.x.toNumber();
        const y = rc.y.toNumber();
        let usePlacementAngle = this.labelAngleFor(rc.symbol.drawing);

        // Derive anchor/vanchor from the transformed label properties (e.g. the "value" text).
        const props = this.transformedProperties(rc);
        const valueProp = props.find(p => p.name === 'value') ?? props[0];

        let justifyH: string | null;
        let justifyV: string | null;
        if (valueProp) {
            // KiCad pairs right justification with 180 and 270
            usePlacementAngle = valueProp.kicadAngle
                + (valueProp.anchor === HorizontalAlign.Right ? 180 : 0);
            justifyH = valueProp.anchor === HorizontalAlign.Left ? 'left'
                : valueProp.anchor === HorizontalAlign.Right ? 'right'
                : null; // center → omit (KiCad default)
            justifyV = valueProp.vanchor === VerticalAlign.Top ? 'top'
                : valueProp.vanchor === VerticalAlign.Bottom ? 'bottom'
                : null; // center → omit (KiCad default)
        } else {
            // Fallback: at 180° the stub is on the right, text extends left → justify right.
            justifyH = usePlacementAngle === 180 ? 'right' : 'left';
            justifyV = 'bottom';
        }

        const justifyParts = [justifyH, justifyV].filter(Boolean) as string[];

        const labelUuid = deterministicUUID(`netlabel_${rc.component.instanceName}`);

        return n('label', text,
            n('at', raw(mm(x)), raw(mm(y)), raw(usePlacementAngle)),
            n('fields_autoplaced', raw('yes')),
            n('effects',
                n('font', n('size', raw(1.27), raw(1.27))),
                n('justify', ...justifyParts.map(p => raw(p)))
            ),
            n('uuid', labelUuid)
        );
    }

    // -----------------------------------------------------------------------
    // Wire generation
    // -----------------------------------------------------------------------

    private buildWires(sf: SheetFrame, signalNetNames: Set<string>): N[] {
        const wires: N[] = [];
        for (const wire of sf.mergedWires) {
            if (this.isBusOnlyNet(wire.net?.net, signalNetNames)) continue;
            for (const segment of wire.segments) {
                for (let i = 0; i < segment.length - 1; i++) {
                    const [x1, y1] = segment[i];
                    const [x2, y2] = segment[i + 1];

                    // Skip zero-length segments
                    if (x1 === x2 && y1 === y2) continue;

                    const wireUuid = deterministicUUID(`wire_${x1}_${y1}_${x2}_${y2}`);
                    wires.push(
                        n('wire',
                            n('pts',
                                n('xy', raw(mm(x1)), raw(mm(y1))),
                                n('xy', raw(mm(x2)), raw(mm(y2)))
                            ),
                            n('stroke', n('width', raw(0)), n('type', raw('default'))),
                            n('uuid', wireUuid)
                        )
                    );
                }
            }
        }
        return wires;
    }

    // -----------------------------------------------------------------------
    // Junction generation
    // -----------------------------------------------------------------------

    private buildJunctions(sf: SheetFrame, signalNetNames: Set<string>): N[] {
        return sf.junctions
            .filter(junc => !this.isBusOnlyNet(junc.net?.net, signalNetNames))
            .map(junc => {
            const jx = junc.x.toNumber();
            const jy = junc.y.toNumber();
            const juncUuid = deterministicUUID(`junc_${jx}_${jy}`);
            return n('junction',
                n('at', raw(mm(jx)), raw(mm(jy))),
                n('diameter', raw(0)),
                n('color', raw(0), raw(0), raw(0), raw(0)),
                n('uuid', juncUuid)
            );
        });
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    /** Unique lib_symbol name for a component instance, prefixed with the project name as the library.
     *
     * Components with a `definitionName` (created from a named class definition) share a single
     * canonical lib_symbol entry. Orientation (angle + flip) is applied in the instance placement
     * via the `at` angle and `mirror` tokens, so no orientation suffix is needed.
     */
    private librarySymbolId(rc: RenderComponent): {
        projectName: string,
        symbolId: string,
        symbolPart: string,
    } {
        const { definitionName = null } = rc.component;

        if (definitionName) {
            const numPins = rc.component.numPins;
            const pinCounts = this.definitionPinCounts.get(definitionName);
            const needsPinSuffix = pinCounts !== undefined && pinCounts.size > 1;
            const baseName = needsPinSuffix
                ? `${definitionName}-${numPins}_sym`
                : `${definitionName}_sym`;
            // A custom pin length changes the symbol geometry
            const pinLengthText = (rc.symbol instanceof SymbolCustom
                && rc.symbol.pinLength.toNumber() !== 2.54)
                ? [`pin_length=${rc.symbol.pinLength.toNumber()}`] : [];
            // Includes the MPN, often the only text that differs between parts of a generic def
            const textSignature = [
                ...this.transformedProperties(rc, true)
                    .filter(l => l.name !== 'refdes' && l.name !== 'value')
                    .map(l => l.text),
                ...pinLengthText,
            ].join('\u0001');
            const hashSuffix = textSignature.length > 0
                ? `_${createHash('sha256').update(textSignature).digest('hex').slice(0, 8)}`
                : '';
            const symbolPart = (hashSuffix
                ? baseName.replace(/_sym$/, `_sym${hashSuffix}`)
                : baseName).replace(/:/g, '_');

            return {
                projectName: this.currentProjectName,
                symbolId: `${this.currentProjectName}:${symbolPart}`,
                symbolPart,
            };
        }

        const refdes = rc.component.assignedRefDes ?? rc.component.instanceName;
        const unit = rc.unitId !== '__default' ? `_${rc.unitId}` : '';
        // Sanitize the symbol part: replace colons with underscores since KiCad
        // parses colons as library:symbol separators and the symbol part must not
        // start with a digit.
        const symbolPart = `${refdes}${unit}_sym`.replace(/:/g, '_');
        return {
            projectName: this.currentProjectName,
            symbolId: `${this.currentProjectName}:${symbolPart}`,
            symbolPart,
        }
    }

}
