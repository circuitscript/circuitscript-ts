/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { ComponentMeta, FrameMeta } from '../generateOutputMetadata.js';
import { NodeScriptEnvironment } from '../../environment/environment.js';
import { encodeHtmlPayload } from './htmlPayload.js';
import { stringifyWithShortKeys } from './htmlKeys.js';

// Both patterns consume quoted values whole, so that '<', '>' or text that
// looks like an attribute inside a value is not matched.
const startTagPattern = /<[A-Za-z][^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*>/g;
const attributePattern = /(\s)([^\s=<>/"']+)(\s*=\s*)("[^"]*"|'[^']*')/g;

/** Removes the cs-component class from the elements with the given ids, in a
 * single pass over the SVG. */
function removeComponentClass(svg: string, domIds: Set<string>): string {
    if (domIds.size === 0) {
        return svg;
    }

    return svg.replace(startTagPattern, tag => {
        if (!tag.includes('cs-component')) {
            return tag;
        }

        const hasListedId = Array.from(tag.matchAll(attributePattern)).some(
            ([, , name, , quotedValue]) => name === 'id' && domIds.has(quotedValue.slice(1, -1)));
        if (!hasListedId) {
            return tag;
        }

        return tag.replace(attributePattern,
            (attribute: string, leadingSpace: string, name: string, equalsSign: string, quotedValue: string) => {
                if (name !== 'class') {
                    return attribute;
                }
                const quote = quotedValue[0];
                const classes = quotedValue.slice(1, -1).split(/\s+/)
                    .filter(className => className !== '' && className !== 'cs-component')
                    .join(' ');
                return `${leadingSpace}${name}${equalsSign}${quote}${classes}${quote}`;
            });
    });
}

export function generateHtmlOutput(
    svgOutput: string,
    components: ComponentMeta[],
    frames: FrameMeta[],
    environment: NodeScriptEnvironment,
    // Project directory that source file paths are made relative to
    projectDir: string | null = null,
): string {
    let viewerJs: string;
    try {
        viewerJs = environment.readFileSync(
            environment.getRelativeToViewerAssets('generated/viewer.js'), 'utf8');
    } catch (err) {
        throw new Error(
            `Failed to load viewer assets from ${environment.getViewerAssetsPath()}: ${err}`);
    }

    const { payload, frames: payloadFrames, droppedDomIds } =
        encodeHtmlPayload(components, frames, projectDir);

    // Dropped entries must not be hoverable, unless the id is shared with an
    // entry that is kept.
    const domIdsWithoutEntry = new Set(droppedDomIds);
    for (const { domId } of [...payload.components, ...payload.nets]) {
        domIdsWithoutEntry.delete(domId);
    }

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>CircuitScript Viewer</title>
</head>
<body>
  <div id="root"></div>
  <template id="cs-svg-source">${removeComponentClass(svgOutput, domIdsWithoutEntry)}</template>
  <script>
    window.__CS_COMPONENTS__ = ${stringifyWithShortKeys(payload).replace(/<\/script/gi, '<\\/script')};
    window.__CS_FRAMES__ = ${stringifyWithShortKeys(payloadFrames).replace(/<\/script/gi, '<\\/script')};
  </script>
  <script>${viewerJs}</script>
</body>
</html>`;
}
