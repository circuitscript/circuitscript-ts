/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ParserRuleContext } from "antlr4ng";
import { finalizeWarnings, WarningCode } from "./warnings.js";
import type { PipelineWarning, WarningMetadata, WarningStage } from "./warnings.js";

export type WarningOptions = {
    ctx?: ParserRuleContext;
    fileName?: string;
    metadata?: WarningMetadata;
};

/* What add() does with a warning: Report stores it, Silence drops it. */
export enum WarningHandling {
    Report = 'report',
    Silence = 'silence',
}

export type WarningHandlingMap = Partial<Record<WarningCode, WarningHandling>>;

export type WarnLoggerOptions = {
    // Per-code handling, merged over DefaultWarningHandling; unlisted codes are reported
    handling?: WarningHandlingMap;
};

export const DefaultWarningHandling: Readonly<WarningHandlingMap> = {
    [WarningCode.NodalFloatingNets]: WarningHandling.Silence,
};

/* Collects warnings raised during a pipeline run. One instance is shared by
   the visitor, its execution contexts, layout and output handlers. */
export class WarnLogger {

    private readonly warnings: PipelineWarning[] = [];
    private readonly handling: WarningHandlingMap;

    constructor(options: WarnLoggerOptions = {}) {
        this.handling = { ...DefaultWarningHandling, ...options.handling };
    }

    getHandling(code: WarningCode): WarningHandling {
        return this.handling[code] ?? WarningHandling.Report;
    }

    /* Returns the entry so a caller can amend its message/metadata later
       (e.g. once annotation has assigned the final refdes). A silenced
       entry is still returned, but is not stored. */
    add(stage: WarningStage, code: WarningCode, message: string,
        options: WarningOptions = {}): PipelineWarning {

        const { ctx, fileName, metadata } = options;
        const warning: PipelineWarning = { stage, code, message };

        if (ctx) warning.ctx = ctx;
        if (fileName) warning.fileName = fileName;
        if (metadata) warning.metadata = metadata;

        if (this.getHandling(code) === WarningHandling.Report) {
            this.warnings.push(warning);
        }
        return warning;
    }

    /* Raw entries in the order they were added (not deduplicated, ctx kept). */
    getWarnings(): readonly PipelineWarning[] {
        return this.warnings;
    }

    get count(): number {
        return this.warnings.length;
    }

    /* Sorted, deduplicated, serialisable copy for returning to callers. */
    finalize(): PipelineWarning[] {
        return finalizeWarnings(this.warnings);
    }
}
