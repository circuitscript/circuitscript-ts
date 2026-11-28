/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/* Short forms of the property names in the data embedded in the .html output.
 * The viewer expands them again in the browser. This file must not import
 * anything, as it is bundled into the viewer. */

// Property name -> short form. A short form must be unique and must not be a
// property name that occurs in the data. Names missing here (such as x and y)
// are written as they are.
export const htmlKeyDictionary: Readonly<Record<string, string>> = {
    // payload
    sourceFiles: 'S',
    components: 'C',
    nets: 'N',
    // component entries and net stubs
    domId: 'd',
    type: 't',
    refDes: 'r',
    instanceName: 'i',
    sourceLine: 'l',
    fileIndex: 'f',
    params: 'p',
    pins: 'P',
    netClass: 'c',
    // params
    key: 'k',
    value: 'v',
    // pins
    id: 'I',
    name: 'n',
    side: 's',
    position: 'o',
    netName: 'm',
    netKey: 'e',
    netNamespace: 'E',
    // frames
    frameId: 'F',
    sheetIndex: 'H',
    title: 'T',
    sourceFile: 'g',
    sourceFileLabel: 'G',
    bounds: 'b',
    width: 'w',
    height: 'h',
};

const shortKeys = new Map(Object.entries(htmlKeyDictionary));
const fullKeys = new Map(Array.from(shortKeys, ([fullKey, shortKey]) => [shortKey, fullKey]));

/** Renames the object's own properties, leaving their values as they are. */
function renameKeys(object: object, newKeys: Map<string, string>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(object)
        .map(([key, value]) => [newKeys.get(key) ?? key, value]));
}

function isPlainObject(data: unknown): data is object {
    return typeof data === 'object' && data !== null && !Array.isArray(data);
}

/** JSON of the data, with every property name replaced by its short form. */
export function stringifyWithShortKeys(data: unknown): string {
    return JSON.stringify(data, (_key, value: unknown) =>
        isPlainObject(value) ? renameKeys(value, shortKeys) : value);
}

/** Restores the full property names in parsed data written by
 * stringifyWithShortKeys. Full property names are left unchanged. */
export function expandShortKeys<T>(data: unknown): T {
    if (Array.isArray(data)) {
        return data.map(item => expandShortKeys(item)) as T;
    }
    if (!isPlainObject(data)) {
        return data as T;
    }

    return Object.fromEntries(Object.entries(renameKeys(data, fullKeys))
        .map(([key, value]) => [key, expandShortKeys(value)])) as T;
}
