/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import path from 'path';
import { ComponentTypes } from '../src/globals.js';
import type { ComponentMeta, ComponentPinMeta, FrameMeta } from '../src/render/generateOutputMetadata.js';
import { encodeHtmlPayload } from '../src/render/html/htmlPayload.js';
import { expandShortKeys, htmlKeyDictionary, stringifyWithShortKeys } from '../src/render/html/htmlKeys.js';
import { slimInteractiveSvg, moveTextAttributesToCss } from '../src/render/html/slimSvg.js';
import { decodeHtmlPayload } from '../viewer/decodePayload';

describe('HTML component payload', () => {
    const testProjectDir = path.resolve('some-project');

    function makePin(overrides: Partial<ComponentPinMeta> = {}): ComponentPinMeta {
        return {
            id: '1',
            name: '1',
            type: 'passive',
            side: 'left',
            position: 3,
            netName: '5VA',
            netKey: '-5VA',
            netNamespace: '/',
            ...overrides,
        };
    }

    function makeComponent(domId: string, overrides: Partial<ComponentMeta> = {}): ComponentMeta {
        return {
            domId,
            type: 'res' as unknown as ComponentTypes,
            refDes: null,
            instanceName: domId,
            sourceLine: 1,
            sourceFile: path.join(testProjectDir, 'main.cst'),
            params: [],
            pins: [],
            ...overrides,
        };
    }

    function makeFrame(frameId: number, sourceFile: string | null): FrameMeta {
        return {
            domId: `frame-0-${frameId}`,
            frameId,
            sheetIndex: 0,
            title: `Frame ${frameId}`,
            sourceLine: 2,
            sourceFile,
            bounds: { x: 0, y: 0, width: 10, height: 20 },
        };
    }

    function makeComponents(): ComponentMeta[] {
        return [
            makeComponent('resistor', {
                refDes: 'R1',
                sourceFile: path.join(testProjectDir, 'lib', 'parts.cst'),
                params: [
                    { key: 'refdes', value: 'R1' },
                    { key: 'refdes_offsetx', value: '10' },
                    { key: 'refdes_offsety', value: '20' },
                    { key: 'refdes_anchor', value: 'center' },
                    { key: 'refdes_angle', value: '90' },
                    { key: 'mpn_offsetx', value: '30' },
                    { key: 'mpn_offsety', value: '40' },
                    { key: 'mpn_anchor', value: 'right' },
                    { key: 'mpn_angle', value: '90' },
                    { key: 'erc_net_bridge', value: 'false' },
                    { key: 'place', value: 'true' },
                    { key: 'mpn', value: '' },
                    { key: 'value', value: '10k' },
                    { key: 'my_param', value: 'mine' },
                ],
                pins: [makePin(), makePin({ id: '2', name: '2' })],
            }),
            makeComponent('unplaced', {
                refDes: 'R2',
                params: [{ key: 'place', value: 'false' }],
            }),
            makeComponent('bus', {
                type: ComponentTypes.bus,
                params: [{ key: 'refdes', value: 'B' }],
            }),
            makeComponent('net', {
                type: ComponentTypes.net,
                sourceLine: 7,
                params: [
                    { key: 'net_name', value: '5VA' },
                    { key: 'net', value: '/5VA' },
                    { key: 'class', value: 'power' },
                    { key: 'priority', value: '100' },
                ],
                pins: [
                    makePin(),
                    makePin({ id: '2', name: 'A', netKey: '-sub-SIG', netName: 'SIG', netNamespace: '/sub/' }),
                ],
            }),
            makeComponent('point', {
                type: ComponentTypes.net,
                sourceFile: null,
                params: [],
                pins: [makePin({ netName: null, netKey: null, netNamespace: null })],
            }),
            makeComponent('graphic', { type: ComponentTypes.graphic }),
        ];
    }

    function roundTrip(components: ComponentMeta[], frames: FrameMeta[] = [],
        projectDir: string | null = testProjectDir) {

        const encoded = encodeHtmlPayload(components, frames, projectDir);
        // Same serialization as the .html output
        const payload = JSON.parse(JSON.stringify(encoded.payload));
        const decoded = decodeHtmlPayload(payload);
        const componentsById = new Map(decoded.map(component => [component.domId, component]));

        return { ...encoded, decoded, componentsById };
    }

    test('net stubs keep the net name, class and pin net keys', () => {
        const { componentsById } = roundTrip(makeComponents());

        expect(componentsById.get('net')).toStrictEqual({
            domId: 'net',
            type: 'net',
            kind: 'net',
            refDes: null,
            instanceName: 'net',
            sourceLine: 7,
            sourceFile: 'main.cst',
            params: [
                { key: 'net_name', value: '5VA' },
                { key: 'class', value: 'power' },
            ],
            pins: [
                {
                    id: '1', name: '1', type: 'passive', side: '', position: 0,
                    netName: '5VA', netKey: '-5VA', netNamespace: '/',
                },
                {
                    id: '2', name: 'A', type: 'passive', side: '', position: 0,
                    netName: 'SIG', netKey: '-sub-SIG', netNamespace: '/sub/',
                },
            ],
        });
    });

    test('a net with no params decodes to an empty params list', () => {
        const { componentsById } = roundTrip(makeComponents());
        const point = componentsById.get('point')!;

        expect(point.params).toStrictEqual([]);
        expect(point.kind).toBe('net');
        expect(point.sourceFile).toBeNull();
        expect(point.pins[0].netKey).toBeNull();
        expect(point.pins[0].netNamespace).toBeNull();
    });

    test('sets kind on decoded entries and drops graphic entries', () => {
        const { decoded, droppedDomIds } = roundTrip(makeComponents());

        expect(decoded.map(({ domId, kind }) => [domId, kind])).toEqual([
            ['resistor', 'component'],
            ['unplaced', 'component'],
            ['bus', 'component'],
            ['net', 'net'],
            ['point', 'net'],
        ]);
        expect(droppedDomIds).toEqual(['graphic']);
    });

    test('drops only the denylisted and empty params', () => {
        const components = makeComponents();
        const { componentsById } = roundTrip(components);

        expect(componentsById.get('resistor')!.params).toEqual([
            { key: 'value', value: '10k' },
            { key: 'my_param', value: 'mine' },
        ]);
        expect(componentsById.get('resistor')!.pins).toEqual(components[0].pins);
        // place=false marks an unplaced part
        expect(componentsById.get('unplaced')!.params).toEqual([{ key: 'place', value: 'false' }]);
        // bus entries have a refdes param with no refDes
        expect(componentsById.get('bus')!.params).toEqual([{ key: 'refdes', value: 'B' }]);
    });

    test('makes component and frame source paths relative to projectDir', () => {
        const components = [
            ...makeComponents(),
            // sourceFile of an imported file is relative to process.cwd()
            makeComponent('imported', { sourceFile: 'some-project/lib/imported.cst' }),
            makeComponent('dotted', { sourceFile: path.join(testProjectDir, '..foo', 'part.cst') }),
        ];
        const frames = [
            makeFrame(1, path.join(testProjectDir, 'sheets', 'power.cst')),
            makeFrame(2, null),
        ];
        const result = roundTrip(components, frames);

        expect(result.componentsById.get('resistor')!.sourceFile).toBe('lib/parts.cst');
        expect(result.componentsById.get('unplaced')!.sourceFile).toBe('main.cst');
        expect(result.componentsById.get('imported')!.sourceFile).toBe('lib/imported.cst');
        expect(result.componentsById.get('dotted')!.sourceFile).toBe('..foo/part.cst');
        expect(result.frames).toEqual([
            { ...frames[0], sourceFile: 'sheets/power.cst' },
            frames[1],
        ]);
        // each path is listed once
        expect(new Set(result.payload.sourceFiles).size).toBe(result.payload.sourceFiles.length);
    });

    test('reduces files outside projectDir to the file name', () => {
        const outsidePath = path.resolve('other-user', 'private', 'outside.cst');
        const components = [makeComponent('outside', { sourceFile: outsidePath })];
        const frames = [makeFrame(1, outsidePath)];

        const result = roundTrip(components, frames);
        expect(result.componentsById.get('outside')!.sourceFile).toBe('outside.cst');
        expect(result.frames[0].sourceFile).toBe('outside.cst');
        expect(result.payload.sourceFiles).toEqual(['outside.cst']);

        const resultWithoutProjectDir = roundTrip(components, frames, null);
        expect(resultWithoutProjectDir.componentsById.get('outside')!.sourceFile).toBe('outside.cst');
        expect(resultWithoutProjectDir.frames[0].sourceFile).toBe('outside.cst');
    });

    test('does not mutate its inputs', () => {
        const components = makeComponents();
        const frames = [makeFrame(1, path.join(testProjectDir, 'main.cst'))];
        const componentsBefore = JSON.stringify(components);
        const framesBefore = JSON.stringify(frames);

        roundTrip(components, frames);

        expect(JSON.stringify(components)).toBe(componentsBefore);
        expect(JSON.stringify(frames)).toBe(framesBefore);
    });
});

describe('HTML key dictionary', () => {
    // property names that are written as they are
    const unlistedKeys = ['x', 'y'];

    test('short forms are unique and do not clash with property names', () => {
        const fullKeys = [...Object.keys(htmlKeyDictionary), ...unlistedKeys];
        const shortForms = Object.values(htmlKeyDictionary);

        expect(new Set(shortForms).size).toBe(shortForms.length);
        expect(shortForms.filter(shortForm => fullKeys.includes(shortForm))).toEqual([]);
    });

    test('shortens property names only, and expands them back', () => {
        const data = {
            components: [{
                domId: 'a', sourceLine: null, fileIndex: undefined,
                params: [{ key: 'value', value: 'name' }],
            }],
            bounds: { x: 1, y: 2, width: 3, height: 4 },
        };
        const shortened = JSON.parse(stringifyWithShortKeys(data));
        const { components, domId, sourceLine, params, key, value, bounds, width, height }
            = htmlKeyDictionary;

        expect(shortened).toStrictEqual({
            [components]: [{
                [domId]: 'a',
                [sourceLine]: null,
                [params]: [{ [key]: 'value', [value]: 'name' }],
            }],
            [bounds]: { x: 1, y: 2, [width]: 3, [height]: 4 },
        });
        expect(expandShortKeys(shortened)).toStrictEqual(JSON.parse(JSON.stringify(data)));
        // data with full names, as in viewer/preview.html, is not changed
        expect(expandShortKeys(data)).toEqual(data);
    });
});

describe('slimInteractiveSvg', () => {
    test('removes svgjs:data and identity transforms, keeping text attributes and content', () => {
        const identityTransform = 'transform="matrix(1,0,0,1,0,0)"';
        const textAttributes = 'font-size="50" font-weight="bold" text-anchor="middle" dominant-baseline="middle"';

        const input = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:svgjs="http://svgjs.dev/svgjs">'
            + `<g ${identityTransform} svgjs:data="{&quot;a&quot;:1}">`
            + `<text ${textAttributes} ${identityTransform} svgjs:data="x">`
            + `<tspan svgjs:data="y">${identityTransform}</tspan></text>`
            + '<rect transform="matrix(1,0,0,1,5,5)"/></g></svg>';

        expect(slimInteractiveSvg(input)).toBe(
            '<svg xmlns="http://www.w3.org/2000/svg">'
            + '<g>'
            + `<text ${textAttributes}>`
            + `<tspan>${identityTransform}</tspan></text>`
            + '<rect transform="matrix(1,0,0,1,5,5)"/></g></svg>');
    });
});

describe('moveTextAttributesToCss', () => {
    test('replaces text attributes with a generated class, merged with an existing class', () => {
        const input = '<svg xmlns="http://www.w3.org/2000/svg">'
            + '<text class="label" x="1" font-size="50" font-weight="bold" '
            + 'text-anchor="middle" dominant-baseline="middle">a</text>'
            + '<text x="2" font-size="50" font-weight="bold" '
            + 'text-anchor="middle" dominant-baseline="middle">b</text>'
            + '</svg>';

        const output = moveTextAttributesToCss(input);

        expect(output).not.toMatch(/\s(font-size|font-weight|text-anchor|dominant-baseline)="/);

        const mergedMatch = output.match(/<text class="label (cs-t[0-9a-z]+)" x="1">a<\/text>/);
        expect(mergedMatch).not.toBeNull();
        const className = mergedMatch![1];
        expect(output).toContain(`<text class="${className}" x="2">b</text>`);

        expect(output).toContain('<svg xmlns="http://www.w3.org/2000/svg">'
            + `<style>:where(.${className}){font-size:50px;font-weight:bold;`
            + 'text-anchor:middle;dominant-baseline:middle}</style><text');
    });
});
