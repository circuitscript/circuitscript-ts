/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ParserRuleContext } from "antlr4ng";
import { finalizeWarnings } from "./warnings.js";
import type { PipelineWarning, WarningCode, WarningMetadata, WarningStage } from "./warnings.js";

export type WarningOptions = {
    ctx?: ParserRuleContext;
    fileName?: string;
    metadata?: WarningMetadata;
};

/* Collects warnings raised during a pipeline run. One instance is shared by
   the visitor, its execution contexts, layout and output handlers. */
export class WarnLogger {

    private readonly warnings: PipelineWarning[] = [];

    /* Returns the stored entry so a caller can amend its message/metadata
       later (e.g. once annotation has assigned the final refdes). */
    add(stage: WarningStage, code: WarningCode, message: string,
        options: WarningOptions = {}): PipelineWarning {

        const { ctx, fileName, metadata } = options;
        const warning: PipelineWarning = { stage, code, message };

        if (ctx) warning.ctx = ctx;
        if (fileName) warning.fileName = fileName;
        if (metadata) warning.metadata = metadata;

        this.warnings.push(warning);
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
