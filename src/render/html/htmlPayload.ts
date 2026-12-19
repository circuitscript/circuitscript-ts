/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import path from "path";

import { ComponentTypes, LabelPlacementParams, ParamKeys } from '../../globals.js';
import type { ComponentMeta, ComponentPinMeta, FrameMeta } from '../generateOutputMetadata.js';

/* Compact encoding of the component metadata embedded in the .html output.
 * It is decoded again by viewer/decodePayload.ts, which must only import
 * types from this file. */

export type HtmlComponentEntry = Omit<ComponentMeta, 'sourceFile' | 'sourceFileLabel'> & { fileIndex?: number };

export type HtmlNetStub = {
    domId: string;
    instanceName: string;
    sourceLine: number | null;
    fileIndex?: number;     // index into files
    netName?: string;
    netClass?: string;
    // id and name are omitted when they are '1'
    pins: (Pick<ComponentPinMeta, 'type' | 'netName' | 'netKey' | 'netNamespace'>
        & { id?: string; name?: string })[];
};

export type HtmlComponentPayload = {
    sourceFiles: string[];              // relative paths
    components: HtmlComponentEntry[];   // sourceFile replaced by fileIndex
    nets: HtmlNetStub[];
};

const defaultNetPinValue = '1';

// Params the inspector does not need. A param is dropped if its predicate
// returns true. Params with an empty value are always dropped.
const paramDropRules = new Map<string, (value: string, refDes: string | null) => boolean>([
    // bus entries have a refdes param but no refDes, so those are kept
    ['refdes', (value, refDes) => value === refDes],
    ...LabelPlacementParams.map((key): [string, () => boolean] => [key, () => true]),
    ['erc_net_bridge', () => true],
    // place=false marks an unplaced part, so it is kept
    ['place', value => value === 'true'],
]);

/** Path of a source file relative to the project directory. Files outside the
 * project are reduced to the file name, so that directory and user names are
 * not exposed. */
function toProjectPath(file: string, projectDir: string | null): string {
    if (projectDir === null) {
        return path.basename(file);
    }

    const relativePath = path.relative(projectDir, file);
    if (path.isAbsolute(relativePath) || relativePath.split(path.sep)[0] === '..') {
        return path.basename(file);
    }

    return relativePath.split(path.sep).join('/');
}

function toNetStub(component: ComponentMeta, fileIndex: number | undefined): HtmlNetStub {
    const { domId, instanceName, sourceLine, params, pins } = component;
    const netNameParam = params.find(param => param.key === ParamKeys.net_name);
    const netClassParam = params.find(param => param.key === 'class');

    return {
        domId,
        instanceName,
        sourceLine,
        fileIndex,
        netName: netNameParam?.value,
        netClass: netClassParam?.value,
        pins: pins.map(({ id, name, type, netName, netKey, netNamespace }) => ({
            id: id === defaultNetPinValue ? undefined : id,
            name: name === defaultNetPinValue ? undefined : name,
            type,
            netName,
            netKey,
            netNamespace,
        })),
    };
}

/** Builds the payload for the .html output. The inputs are not modified. */
export function encodeHtmlPayload(
    components: ComponentMeta[],
    frames: FrameMeta[],
    projectDir: string | null,
): { payload: HtmlComponentPayload; frames: FrameMeta[]; droppedDomIds: string[] } {
    const payload: HtmlComponentPayload = { sourceFiles: [], components: [], nets: [] };
    const droppedDomIds: string[] = [];
    const fileIndexes = new Map<string, number>();

    function getFileIndex(file: string | null): number | undefined {
        if (file === null) {
            return undefined;
        }

        const projectPath = toProjectPath(file, projectDir);
        let index = fileIndexes.get(projectPath);
        if (index === undefined) {
            index = payload.sourceFiles.push(projectPath) - 1;
            fileIndexes.set(projectPath, index);
        }
        return index;
    }

    for (const component of components) {
        if (component.type === ComponentTypes.graphic) {
            droppedDomIds.push(component.domId);
        } else if (component.type === ComponentTypes.net) {
            payload.nets.push(toNetStub(component, getFileIndex(component.sourceFile)));
        } else {
            const { domId, type, refDes, instanceName, sourceLine, sourceFile, params, pins } = component;
            payload.components.push({
                domId,
                type,
                refDes,
                instanceName,
                sourceLine,
                fileIndex: getFileIndex(sourceFile),
                params: params.filter(({ key, value }) =>
                    value !== '' && !paramDropRules.get(key)?.(value, refDes)),
                pins,
            });
        }
    }

    const payloadFrames = frames.map(frame => ({
        ...frame,
        sourceFile: frame.sourceFile === null
            ? null
            : toProjectPath(frame.sourceFile, projectDir),
    }));

    return { payload, frames: payloadFrames, droppedDomIds };
}
