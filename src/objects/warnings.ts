/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ParserRuleContext } from "antlr4ng";
import { getLinePositionAsString } from "../utils.js";

/* Presentation order for printing (source problems first, BOM summary last).
   This is not runtime order: scenario/nodal warnings are raised during
   execution, and BOM runs before layout. */
export enum WarningStage {
    Parse = 'parse',
    Execution = 'execution',
    Annotation = 'annotation',
    Scenario = 'scenario',
    NodalAnalysis = 'nodal-analysis',
    Layout = 'layout',
    Render = 'render',
    Export = 'export',
    Bom = 'bom',
}

// Display labels for CLI output; Record makes a new stage fail to compile without one
export const WarningStageLabels: Record<WarningStage, string> = {
    [WarningStage.Parse]: 'Parse',
    [WarningStage.Execution]: 'Execution',
    [WarningStage.Annotation]: 'Annotation',
    [WarningStage.Scenario]: 'Scenario',
    [WarningStage.NodalAnalysis]: 'Nodal analysis',
    [WarningStage.Layout]: 'Layout',
    [WarningStage.Render]: 'Render',
    [WarningStage.Export]: 'Export',
    [WarningStage.Bom]: 'BOM',
};

/* Values are the stable, serialised contract seen by consumers; don't change them. */
export enum WarningCode {
    // execution
    ArrangePinDuplicate = 'arrange-pin-duplicate',
    ArrangePinMissing = 'arrange-pin-missing',
    ArrangePinUnknown = 'arrange-pin-unknown',
    FrameUnknownProperty = 'frame-unknown-property',
    ComponentNamespaceAnnotationIgnored = 'component-namespace-annotation-ignored',
    ComponentNamespaceAnnotationInvalid = 'component-namespace-annotation-invalid',
    // No longer emitted: a later def replaces the earlier one. Kept for consumers.
    FunctionRedefined = 'function-redefined',
    CopyIgnored = 'copy-ignored',
    PartConditionUnsupportedKey = 'part-condition-unsupported-key',
    ComponentPinLengthOffGrid = 'component-pin-length-off-grid',
    // annotation
    RefdesPlaceholderNotIndexed = 'refdes-placeholder-not-indexed',
    RefdesReserveFailed = 'refdes-reserve-failed',
    RefdesIndexedNotAnnotated = 'refdes-indexed-not-annotated',
    // scenario / nodal-analysis
    ScenarioVoltageAlreadySet = 'scenario-voltage-already-set',
    NodalGndNotSet = 'nodal-gnd-not-set',
    NodalFloatingNets = 'nodal-floating-nets',
    NodalSolveFailed = 'nodal-solve-failed',
    // layout
    LayoutUnplacedPins = 'layout-unplaced-pins',
    LayoutPinMisaligned = 'layout-pin-misaligned',
    // export
    ExportMissingFootprint = 'export-missing-footprint',
    // bom
    BomMissingValues = 'bom-missing-values',
    BomNotPlaced = 'bom-not-placed',
}

/* Same numbers getLinePositionAsString derives from ctx.start/ctx.stop,
   so formatting a position gives the same text as formatting the ctx. */
export type WarningPosition = {
    line: number;
    column: number;
    endLine: number;
    endColumn: number;
};

/* Extra details for consumers (IDE/Bench), e.g. the instance a warning is about.
   JSON-safe values only; never object references (ClassComponent, ctx, …). */
export type WarningMetadata = Record<string, string | number | boolean | null | string[]>;

/* Internal form: emitters set ctx. Returned form (finalizeWarnings): ctx
   removed, position set from it. */
export type PipelineWarning = {
    stage: WarningStage;
    code: WarningCode;
    message: string;
    fileName?: string;
    ctx?: ParserRuleContext;
    position?: WarningPosition;
    metadata?: WarningMetadata;
};

/* ctx -> WarningPosition, or undefined when ctx has no start token. */
export function ctxToWarningPosition(ctx: ParserRuleContext): WarningPosition | undefined {
    const { start: startToken, stop: stopToken } = ctx;
    if (!startToken) {
        return undefined;
    }

    const { line, column } = startToken;
    let stopLine: number;
    let stopCol: number;

    if (stopToken && (stopToken.line !== startToken.line || stopToken.column !== startToken.column)) {
        stopLine = stopToken.line;
        stopCol = stopToken.column + (stopToken.stop - stopToken.start);
    } else {
        stopLine = line;
        stopCol = column + 1 + (startToken.stop - startToken.start);
    }

    return {
        line,
        column: column + 1,
        endLine: stopLine,
        endColumn: stopCol + 1,
    };
}

/* Formats a position exactly as getLinePositionAsString formats the ctx it came from. */
export function formatWarningPosition(position: WarningPosition): string {
    const { line, column, endLine, endColumn } = position;
    return `${line}:${column}-${endLine}:${endColumn}`;
}

function warningPositionString(warning: PipelineWarning): string | null {
    if (warning.position) {
        return formatWarningPosition(warning.position);
    }
    if (warning.ctx) {
        return getLinePositionAsString(warning.ctx);
    }
    return null;
}

/* Removes duplicates and orders by stage, keeping occurrence order within a stage.
   Dedupe uses token positions, never ctx object identity. */
export function sortAndDedupeWarnings(warnings: PipelineWarning[]): PipelineWarning[] {
    const seen = new Set<string>();
    const unique: PipelineWarning[] = [];

    for (const warning of warnings) {
        const pos = warningPositionString(warning) ?? '';
        const key = `${warning.stage}|${warning.code}|${warning.message}|${warning.fileName ?? ''}|${pos}`;
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(warning);
        }
    }

    const stageOrder: string[] = Object.values(WarningStage);
    // Array.prototype.sort is stable, so occurrence order within a stage is kept
    return unique.sort((a, b) => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage));
}

/* sortAndDedupeWarnings, then copy each entry with ctx replaced by position.
   Does not mutate the input entries. The result is JSON-safe. */
export function finalizeWarnings(warnings: PipelineWarning[]): PipelineWarning[] {
    return sortAndDedupeWarnings(warnings).map(warning => {
        const { ctx, ...rest } = warning;
        const result: PipelineWarning = { ...rest };
        delete result.position;

        if (ctx) {
            const position = ctxToWarningPosition(ctx);
            if (position) {
                result.position = position;
            }
        } else if (warning.position) {
            result.position = warning.position;
        }

        return result;
    });
}

/* `<message>`, then ` at <fileName>:<pos>` or ` at <pos>` when a position is
   known. The stage is not included; formatWarnings prints it once per group. */
export function formatWarning(warning: PipelineWarning): string {
    let text = warning.message;
    const pos = warningPositionString(warning);
    if (pos !== null) {
        text += warning.fileName ? ` at ${warning.fileName}:${pos}` : ` at ${pos}`;
    }
    return text;
}

/* Groups warnings by stage, in first-seen order, labelled via WarningStageLabels:
   one warning   -> `<Label>: <message>`
   several       -> `<Label>:` followed by `- <message>` lines
   Returns '' when there are no warnings. */
export function formatWarnings(warnings: PipelineWarning[]): string {
    const byStage = new Map<WarningStage, PipelineWarning[]>();
    for (const warning of warnings) {
        const group = byStage.get(warning.stage);
        if (group) {
            group.push(warning);
        } else {
            byStage.set(warning.stage, [warning]);
        }
    }

    const lines: string[] = [];
    for (const [stage, group] of byStage) {
        const label = WarningStageLabels[stage];
        if (group.length === 1) {
            lines.push(`${label}: ${formatWarning(group[0])}`);
        } else {
            lines.push(`${label}:`);
            group.forEach(warning => lines.push(`- ${formatWarning(warning)}`));
        }
    }

    return lines.join('\n');
}

/* console.warn the grouped warnings. Input is assumed already finalized. */
export function printWarnings(warnings: PipelineWarning[]): void {
    const text = formatWarnings(warnings);
    if (text !== '') {
        const warningsTitle = warnings.length > 1 ? 'Warnings' : 'Warning';
        console.warn(`${warningsTitle}:\n${text}`);
    }
}
