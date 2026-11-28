/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
// Only types may be imported from htmlPayload, which depends on Node modules
// that must stay out of the browser bundle.
import type { HtmlComponentPayload } from '../src/render/html/htmlPayload';
import type { ComponentMeta } from '../viewer-ui/src/types';

/** Expands the compact payload of the .html output into viewer metadata. */
export function decodeHtmlPayload(payload: HtmlComponentPayload): ComponentMeta[] {
  const getSourceFile = (fileIndex: number | undefined): string | null =>
    fileIndex === undefined ? null : payload.sourceFiles[fileIndex];

  const components = payload.components.map(({ fileIndex, ...entry }): ComponentMeta => ({
    ...entry,
    sourceFile: getSourceFile(fileIndex),
    kind: 'component',
  }));

  const nets = payload.nets.map((stub): ComponentMeta => {
    // Absent values are left out entirely, since the inspector cannot display
    // an undefined param value.
    const params: ComponentMeta['params'] = [];
    if (stub.netName !== undefined) {
      params.push({ key: 'net_name', value: stub.netName });
    }
    if (stub.netClass !== undefined) {
      params.push({ key: 'class', value: stub.netClass });
    }

    return {
      domId: stub.domId,
      type: 'net',
      kind: 'net',
      refDes: null,
      instanceName: stub.instanceName,
      sourceLine: stub.sourceLine,
      sourceFile: getSourceFile(stub.fileIndex),
      params,
      pins: stub.pins.map((pin) => ({
        id: pin.id ?? '1',
        name: pin.name ?? '1',
        type: pin.type,
        side: '',
        position: 0,
        netName: pin.netName,
        netKey: pin.netKey,
        netNamespace: pin.netNamespace,
      })),
    };
  });

  return [...components, ...nets];
}
