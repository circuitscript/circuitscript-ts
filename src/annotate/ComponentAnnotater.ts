/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { ParserRuleContext } from 'antlr4ng';
import { ClassComponent } from './../objects/ClassComponent.js';
import { CtxReference } from './../objects/types.js';
import { ComponentRefDesPrefixes } from './../visitor.js';
import { ParamKeys, RefdesAssignmentMode } from '../globals.js';
import { assertDefined, getOrThrow } from "../utils.js";
import { Logger } from '../logger.js';
import { RefDes } from '../objects/RefDes.js';
import { RuntimeExecutionError } from '../errors.js';
import { WarningCode, WarningStage } from '../objects/warnings.js';
import type { PipelineWarning } from '../objects/warnings.js';
import { WarnLogger } from '../objects/WarnLogger.js';

// Stands in for the new placeholder until annotation assigns the final refdes
const PlaceholderToken = '%PLACEHOLDER%';

// Replaces PlaceholderToken when the instance never got a refdes
const UnassignedPlaceholderText = '(not assigned)';

/** Tracks annotations already assigned and determines refdes for components */

const defaultFormatPath = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath;

export class ComponentAnnotater {

    private counter: { [key: string]: number; } = {};

    // Stores the loop-related context (while, for, etc.) to the refdes prefix 
    // that will be used for instances within the loop.
    private indexedContextPrefix = new Map<ParserRuleContext, RefDes>();

    // Max candidate names tried when picking the next free refdes. Fixed for now.
    private maxRefdesAttempts = 1000;

    // Stores full/final refdes.
    private assignedRefdes = new Set<string>();

    // Base/full refdes -> "file:line" of the instance that claimed it.
    private claimedBy = new Map<string, string>();

    // Placeholder base (e.g. R5) -> ctx that owns it.
    private placeholderCtx = new Map<string, ParserRuleContext>();

    // Base prefix (e.g. R5) -> indexed refdes generated under it (R5_1, R5_2, ...).
    // Used by getIndexedRefdesSimplifications to collapse single-member groups
    // back to the base name.
    private indexedRefdesGroups = new Map<string, RefDes[]>();

    // Group key -> base RefDes of the group.
    private indexedRefdesBases = new Map<string, RefDes>();

    // Maps contexts to base refdes (no component namespaces, no indexes)
    private ctxBaseRefdesMap = new Map<ParserRuleContext, RefDes>();

    private baseRefdesInstanceUsageMap = new Map<string, ClassComponent>();

    private refdesPrefixIndexCounters = new Map<string, number>();
    private refdesPrefixMap = new Map<string, RefDes>();

    // Stores last counter of base refdes. 
    private baseRefdesCounters = new Map<string, number>();
   
    // Stores base refdes created
    private baseRefdesSet = new Set<string>();

    // Reserve-failed warnings whose message still holds PlaceholderToken
    private pendingPlaceholderWarnings = new Map<PipelineWarning, ClassComponent>();

    constructor(private formatPath: (filePath: string) => string = defaultFormatPath,
        private refdesMode: RefdesAssignmentMode = RefdesAssignmentMode.IndexedFlat,
        private logger: Logger = new Logger(),
        private warnLogger: WarnLogger = new WarnLogger()) {
        // Refdes counting should all start at 1. e.g. R1, C1, etc.
        for (const key in ComponentRefDesPrefixes) {
            this.counter[key] = 1;
        }
    }

    private log(...args: (string | number)[]): void {
        this.logger.add('[annotate]', ...args);
    }

    /* Rewrites pending reserve-failed warnings with the refdes each instance was
       given, or '(not assigned)' if it got none. Call after getAnnotation() has
       run for every instance and after refdes simplification, so the message
       names the final refdes. */
    resolvePlaceholderWarnings(): void {
        for (const [warning, instance] of this.pendingPlaceholderWarnings) {
            const refdes = instance.assignedRefDes;
            if (refdes === null) {
                warning.message = warning.message.replace(PlaceholderToken,
                    UnassignedPlaceholderText);
            } else {
                warning.message = warning.message.replace(PlaceholderToken,
                    refdes.toPlaceholder().toString());
                warning.metadata = { ...warning.metadata, refdes: refdes.toString() };
            }
            this.log(`  warning: ${warning.message}`);
        }

        this.pendingPlaceholderWarnings.clear();
    }

    getAnnotation(instance: ClassComponent): RefDes | null {
        this.log(`annotating '${instance.instanceName}' (${this.describeLocation(instance)})`);
        this.log(`componentNamespace: ${instance.getComponentNamespace()}`);
        // If instance has a refdesPrefix parameter, then use this instead.

        let usePrefix: string;
        let useCounterKey: string;
        let useComponentType: string | null = null;

        if (instance.hasParam(ParamKeys.RefdesPrefix)) {
            const prefix = assertDefined(instance.getParam(ParamKeys.RefdesPrefix), "Missing refdes prefix param") as string;
            if (this.counter[prefix] === undefined) {
                this.counter[prefix] = 1;
            }

            usePrefix = prefix;
            useCounterKey = prefix;
            useComponentType = instance.typeProp ?? null;
            this.log(`  prefix '${usePrefix}' from refdes_prefix param`);

        } else {
            // If type is null, then assume it is connector.
            const type = instance.typeProp ?? 'conn';

            // If type is unknown, then allow it to define a new range
            if (this.counter[type] === undefined && type.length <= 2) {
                // Define new type and start counting
                ComponentRefDesPrefixes[type] = type;
                this.counter[type] = 1;
            }

            // If the type is undefined,then set it as a conn
            let useType = type;
            if (ComponentRefDesPrefixes[type] === undefined) {
                useType = 'conn';
            }

            usePrefix = ComponentRefDesPrefixes[useType];
            useCounterKey = useType;
            useComponentType = useType;
            this.log(`  prefix '${usePrefix}' from type '${type}'` +
                (useType !== type ? ` (unknown, using '${useType}')` : ''));
        }

        let baseRefdes: RefDes;
        let resultRefdes: RefDes;

        // Assume that the first usage of the component should determine
        // whether the refdes is unique or indexed. The graphOnly is true,
        // so only graph related ctx references are returned. 
        const firstReference = instance.getFirstCtxReference(true) as CtxReference;

        if (firstReference) {
            // If the creationFlag is true, it means that the component was
            // created during that ctxReference.

            // The context of the firstReference is used as the replication point.
            const { ctx: useCtx, indexedStack } = firstReference;
            this.log(`  first reference at line ${useCtx?.start?.line}, indexedStack depth ${indexedStack.length}`);

            if (this.refdesMode === RefdesAssignmentMode.IndexedFlat && indexedStack.length > 0) {
                this.log('  strategy: indexed-flat');
                resultRefdes = this.getIndexedFlatRefdes2(useCtx, instance, 
                    usePrefix, useComponentType);

            } else if (this.refdesMode !== RefdesAssignmentMode.Flat && indexedStack.length > 0) {
                // If indexedStack is defined, then the instance was created within
                // a indexing structure (loops or functions).

                this.log('  strategy: indexed');
                // Collect the indexes from the indexedStack.
                const indexes = indexedStack.map(item => {
                    return item[1] + 1; // Change from 0-indexed to 1-indexed.
                });

                // If the indexed prefix has not been created before, then create it.
                if (!this.indexedContextPrefix.has(useCtx)) {

                    // Use the placeholder refdes if it was already defined.
                    if (instance.placeHolderRefDes) {
                        // Remove the '_' to get the main refdes.
                        // It was reserved up front by reservePlaceholder.
                        baseRefdes = instance.placeHolderRefDes.base();
                        this.log(`  base '${baseRefdes}' from placeholder '${instance.placeHolderRefDes}'`);
                        if (!this.placeholderCtx.has(baseRefdes.toString())) {
                            this.reservePlaceholder(baseRefdes, instance);
                        }
                    } else {
                        // Otherwise, generate the main refdes based on the type.
                        const { index: nextIndex } =
                            this.getNextRefdesCounter(usePrefix, this.counter[useCounterKey]);
                        this.counter[useCounterKey] = nextIndex;
                        baseRefdes = new RefDes(useComponentType, usePrefix, nextIndex - 1);
                        this.log(`  base '${baseRefdes}' from counter '${useCounterKey}', next=${nextIndex}`);
                    }

                    // Store the prefix so it should not be used further. This
                    // is a normal refdes, not indexed.
                    if (!instance.placeHolderRefDes) {
                        this.markBaseRefdes(baseRefdes, instance, useCtx);
                    }
                    this.indexedContextPrefix.set(useCtx, baseRefdes);
                } else {
                    this.log(`  reusing base '${this.indexedContextPrefix.get(useCtx)}' for this context`);
                }

                // Generate the indexed refdes based on the prefix and the indexes
                const basePrefix = getOrThrow(this.indexedContextPrefix, useCtx, "indexed context prefix");
                const componentNamespace = instance.getComponentNamespace();
                resultRefdes = basePrefix.withIndexes(indexes).withNamespace(
                    `${componentNamespace}${basePrefix.componentNamespace}`);
                this.log(`  indexes [${indexes.join(',')}], namespace '${componentNamespace}' -> '${resultRefdes}'`);

                const resultKey = resultRefdes.toString();
                if (this.assignedRefdes.has(resultKey)) {
                    throw new Error(`Refdes '${resultKey}' already used (${this.claimedBy.get(resultKey) ?? 'unknown'}), again at ${this.describeLocation(instance)}`);
                }

                const groupKey = basePrefix.toString();
                if (!this.indexedRefdesGroups.has(groupKey)) {
                    this.indexedRefdesGroups.set(groupKey, []);
                    this.indexedRefdesBases.set(groupKey, basePrefix);
                }
                getOrThrow(this.indexedRefdesGroups, groupKey, "refdes group").push(resultRefdes);

            } else {
                this.log('  strategy: unique (not in an indexed structure, or flat mode)');
                const refdesCounter = this.getNextRefdesCounter(
                    usePrefix, this.counter[useCounterKey]);
                this.counter[useCounterKey] = refdesCounter.index;
                resultRefdes = new RefDes(useComponentType, usePrefix, refdesCounter.index - 1);
            }

            // Track the refdes used.
            this.trackRefDes(resultRefdes, instance, useCtx);
            this.log(`  result: '${instance.instanceName}' -> '${resultRefdes}'`);

            return resultRefdes;
        }

        this.log(`  no graph reference, '${instance.instanceName}' not annotated`);
        return null;
    }

    private getIndexedFlatRefdes2(ctx: ParserRuleContext, 
        instance: ClassComponent, usePrefix: string,
        useComponentType: string | null): RefDes {

        if (!this.ctxBaseRefdesMap.has(ctx) && instance.placeHolderRefDes) {
            // Use the placeholder base (U3_ -> U3), as indexed mode does.
            const base = instance.placeHolderRefDes.base();
            if (!this.placeholderCtx.has(base.toString())) {
                this.reservePlaceholder(base, instance);
            }
            this.ctxBaseRefdesMap.set(ctx, base);
            this.log(`base refdes from placeholder: ${base.toString()}`);

        } else if (!this.ctxBaseRefdesMap.has(ctx)){
            // Generate base refdes
            // If this context has not been assigned a refdes base yet. (R11, etc.)

            this.log(`creating base refdes for ctx`);

            if (!this.baseRefdesCounters.has(usePrefix)){
                this.baseRefdesCounters.set(usePrefix, 1);
                this.log(`setup base refdes counter`);
            }

            let index = this.baseRefdesCounters.get(usePrefix) as number;
            this.log(`base refdes counter: ${index}`);

            const endIndex = index + this.maxRefdesAttempts;

            while (index < endIndex) {
                const tmpRefdes = new RefDes(useComponentType, usePrefix, index);
                if (this.baseRefdesSet.has(tmpRefdes.toString())) {
                    index++;
                } else {
                    // Found available slot
                    this.baseRefdesCounters.set(usePrefix, index);
                    this.baseRefdesSet.add(tmpRefdes.toString());

                    this.log(`base refdes assigned: ${tmpRefdes.toString()}`);
                    break;
                }
            }

            // Failed to find an available slot.
            if (index === endIndex) {
                throw new RuntimeExecutionError("Failed to find index for refdes base");
            }

            this.ctxBaseRefdesMap.set(ctx, new RefDes(
                useComponentType, usePrefix, index));
        }

        const ctxRefdes = this.ctxBaseRefdesMap.get(ctx) as RefDes;
        let useRefdes = ctxRefdes.base();

        const componentNamespace = instance.getComponentNamespace();
        if (componentNamespace) {
            useRefdes = ctxRefdes.withNamespace(componentNamespace);
        }

        const refdesPrefixStr = useRefdes.toString();
        this.log(`refdes prefix: ${refdesPrefixStr}`);

        // Start tracking the refdes prefix as a counter. This includes 
        // component namespace with the base.
        if (!this.refdesPrefixIndexCounters.has(refdesPrefixStr)) {
            this.refdesPrefixIndexCounters.set(refdesPrefixStr, 1);
            this.refdesPrefixMap.set(refdesPrefixStr, useRefdes);

            this.log(`setup refdes prefix counter`);
        }

        let index = this.refdesPrefixIndexCounters.get(refdesPrefixStr) as number;
        this.log(`refdes prefix counter: ${index}`);

        const endIndex = index + this.maxRefdesAttempts;

        let tmpRefdes!: RefDes;

        while (index < endIndex) {
            tmpRefdes = useRefdes.withIndexes([index]);

            if (this.assignedRefdes.has(tmpRefdes.toString())) {
                index++;
            } else {
                // Found usable index, so break.

                // Update the counter
                this.refdesPrefixIndexCounters.set(refdesPrefixStr, index);
                this.log(`refdes prefix counter assigned: ${tmpRefdes.toString()}`);

                // Refdes assignment is done elsewhere.
                break;
            }
        }

        if (index === endIndex) {
            // assume not found, throw an error
            throw new RuntimeExecutionError("Failed to find index for namespaced refdes");
        }

        return tmpRefdes;
    }

    private getNextRefdesCounter(prefix: string, startingIndex: number): { index: number, proposedName: string } {
        let index = startingIndex;
        const limit = startingIndex + this.maxRefdesAttempts;

        // Check both assigned full refdes, or the base refdes set.
        let checkRefdes = `${prefix}${index}`;

        while (this.assignedRefdes.has(checkRefdes) || this.baseRefdesSet.has(checkRefdes)) {
            index++;
            if (index >= limit) {
                throw new Error(`No free refdes for '${prefix}' after ${this.maxRefdesAttempts} attempts`);
            }

            checkRefdes = `${prefix}${index}`;
        }

        if (index !== startingIndex) {
            this.log(`  '${prefix}${startingIndex}'..'${prefix}${index - 1}' already taken, picked '${prefix}${index}'`);
        }
        return { index: index + 1, proposedName: prefix + index };
    }

    getIndexedRefdesSimplifications(): Map<string, RefDes> {
        const simplifications = new Map<string, RefDes>();

        if (this.refdesMode === RefdesAssignmentMode.IndexedFlat){
            for (const [refdesPrefixStr, counter] of this.refdesPrefixIndexCounters) {
                if (counter === 1) {
                    const refdes = this.refdesPrefixMap.get(refdesPrefixStr) as RefDes;
                    // Remove the indexes
                    simplifications.set(refdes.withIndexes([1]).toString(), refdes.withIndexes([]));
                }
            }
        } else {
            for (const [baseKey, indexedList] of this.indexedRefdesGroups) {
                if (indexedList.length === 1) {
                    const base = getOrThrow(this.indexedRefdesBases, baseKey, "refdes group base");
                    simplifications.set(indexedList[0].toString(), base);
                    this.log(`simplify '${indexedList[0]}' -> '${base}' (only member of group)`);
                }
            }
        }
        return simplifications;
    }

    /** Marks a final/full refdes as used. */
    trackRefDes(fullRefdes: RefDes, instance: ClassComponent, ctx: ParserRuleContext): void {
        const name = fullRefdes.toString();
        if (this.assignedRefdes.has(name)) {
            throw new Error(`Duplicate refdes '${name}': first used at ${this.claimedBy.get(name) ?? 'unknown'}, again at ${this.describeLocation(instance)}`);
        }
        this.log(`explicit refdes '${name}' at ${this.describeLocation(instance)}`);
        
        this.assignedRefdes.add(name);
        this.markBaseRefdes(fullRefdes, instance, ctx);
    }

    /** 
     * Reserves the base name of an indexed placeholder (e.g. R5_ -> R5) 
     * Returns true if the base name was reserved.
    */
    reservePlaceholder(baseRefdes: RefDes, instance: ClassComponent): boolean {
        const baseRefdesStr = baseRefdes.toString();
        const firstReferenceCtx = instance.getFirstCtxReference(true) as CtxReference;
        const ctx = firstReferenceCtx.ctx;
        const loc = this.describeLocation(instance);

        if (!this.placeholderCtx.has(baseRefdesStr) && !this.baseRefdesSet.has(baseRefdesStr)) {
            this.log(`  reserved placeholder base '${baseRefdesStr}' at ${loc}`);
            this.placeholderCtx.set(baseRefdesStr, ctx);
            this.markBaseRefdes(baseRefdes, instance, ctx);
            return true;
        } else {
            const linkedCtx = this.placeholderCtx.get(baseRefdesStr) as ParserRuleContext;

            // Same context, so this is fine.
            if (linkedCtx === ctx) {
                return true;
            }
        }

        // Message embeds the location, so no ctx
        const warning = this.warnLogger.add(WarningStage.Annotation, WarningCode.RefdesReserveFailed,
            `Placeholder '${baseRefdesStr}_' is used at ${this.claimedBy.get(baseRefdesStr) ?? 'unknown'}, `
                + `new placeholder '${PlaceholderToken}' will be used for ${loc}`,
            { metadata: { instanceName: instance.instanceName } });
        this.pendingPlaceholderWarnings.set(warning, instance);
        return false;
    }

    private markBaseRefdes(refdes: RefDes, instance: ClassComponent, ctx: ParserRuleContext): void {
        // If context already has base refdes assigned, then do nothing further.
        if (this.ctxBaseRefdesMap.has(ctx)){
            return;
        }

        // Get the base refdes and mark it as used.
        const baseRefdes = refdes.base();
        const baseRefdesStr = baseRefdes.toString();

        if (this.baseRefdesSet.has(baseRefdesStr)) {
            throw new Error('Base refdes already assigned');
        }

        if (!this.baseRefdesCounters.has(baseRefdesStr)) {
            this.baseRefdesCounters.set(baseRefdesStr, 1);
        }
        this.baseRefdesSet.add(baseRefdesStr);
        this.ctxBaseRefdesMap.set(ctx, baseRefdes);
        this.baseRefdesInstanceUsageMap.set(baseRefdesStr, instance);

        this.claimedBy.set(baseRefdesStr, this.describeLocation(instance));
    }

    private describeLocation(instance: ClassComponent): string {
        const refs = instance.ctxReferences;
        const ref = refs.find(r => r.creationFlag) ?? refs[0];
        const line = ref?.ctx?.start?.line;
        if (line === undefined) {
            return instance.instanceName;
        }
        const file = ref.filePath ? this.formatPath(ref.filePath) : '';
        return `${file ? file + ':' : 'line '}${line}`;
    }
}
