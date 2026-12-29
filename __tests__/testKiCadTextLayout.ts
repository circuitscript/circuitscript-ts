import { runScript } from './helpers';
import { DocumentVariable } from '../src/objects/types.js';
import { defaultZoomScale, GlobalDocumentName } from '../src/globals.js';
import { getStylesFromDocument } from '../src/styles.js';
import { Logger } from '../src/logger.js';
import { NetGraph } from '../src/render/graph.js';
import { LayoutEngine } from '../src/render/layout.js';
import { generateSvgOutput, renderSheetsToSVG } from '../src/render/render.js';
import { KiCadSchGenerator, KiCadVersion } from '../src/render/KiCadSchGenerator.js';

/*
 * Compares where the SVG and the kicad_sch draw each label: position of the
 * anchor point, side of it that the text is on, and text direction.
 * The KiCad side models how KiCad 10 draws text (checked with kicad-cli):
 *   - field: position is absolute, justification and angle follow the symbol
 *   - text in a lib_symbol: position, horizontal justification and angle follow
 *     the symbol, vertical justification does not, so it must be centered
 *   - sheet text and net labels: used as written
 */

type Vec = [number, number];
type Placement = { x: number; y: number; dx: number; dy: number; vertical: boolean };
type Matrix = [number, number, number, number, number, number];

const angles = [0, 90, 180, 270];
const flips = ['', 'x', 'y', 'xy'];
const orientations = angles.flatMap(angle => flips.map(flip => ({ angle, flip })));
const orientationText = (o: { angle: number, flip: string }) =>
    `angle:${o.angle}${o.flip ? ` flip:"${o.flip}"` : ''}`;

const HalfTextHeight = 1.27 / 2;

async function exportBoth(script: string): Promise<{ svg: string, kicad: string }> {
    const { hasError, visitor } = await runScript(script);
    expect(hasError).toBe(false);
    visitor.applySheetFrameComponent();
    const { sequence, nets } = visitor.getGraph();
    const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
    const styles = getStylesFromDocument(documentVariable);
    const logger = new Logger();
    const graphEngine = new NetGraph(logger);
    graphEngine.setStyles(styles);
    const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
    const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

    // The KiCad generator moves the sheet, so render the SVG first
    const { canvas } = renderSheetsToSVG(sheetFrames, logger, documentVariable, styles);
    const svg = generateSvgOutput(canvas, defaultZoomScale);
    const kicad = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0')
        .generate(visitor, sheetFrames, 'layout')[0].output;
    return { svg, kicad };
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

const sign = (value: number) => Math.abs(value) < 1e-6 ? 0 : Math.sign(value);

/** Label placements in the SVG by text, relative to the component origin. */
function svgPlacements(svg: string): Map<string, Placement> {
    const result = new Map<string, Placement>();
    const stack: Matrix[] = [];
    let attributes = '';

    for (const [, close, tag, attrs, selfClose, content] of
        svg.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>([^<]*)/g)) {

        if (close) {
            stack.pop();
            continue;
        }
        const transform = /\stransform="matrix\(([^)]*)\)"/.exec(attrs);
        stack.push((transform ? transform[1].split(',').map(Number) : [1, 0, 0, 1, 0, 0]) as Matrix);
        if (tag === 'text') attributes = attrs;

        if (tag === 'tspan' && /^[TR]\d+/.test(content)) {
            // stack: ..., component, label, text, tspan
            const group = stack[stack.length - 3];
            const m = multiply(group, stack[stack.length - 2]);
            const along = { start: 1, middle: 0, end: -1 }[/text-anchor="(\w+)"/.exec(attributes)![1]]!;
            const baseline = /dominant-baseline="([\w-]+)"/.exec(attributes)?.[1];
            const across = baseline === 'hanging' ? 1 : baseline === 'central' ? 0 : -1;
            result.set(content, {
                // Undo the 0.1 upward nudge of drawLabels, which rotates with the label
                x: m[4] + 0.1 * group[2], y: m[5] + 0.1 * group[3],
                dx: sign(m[0] * along + m[2] * across),
                dy: sign(m[1] * along + m[3] * across),
                vertical: Math.abs(m[1]) > 0.5,
            });
        }
        if (selfClose) stack.pop();
    }
    return result;
}

const textPattern = /^"([^"]*)"\s*(?:\(exclude_from_sim no\)\s*)?\(at (\S+) (\S+) ([^)\s]+)\)/;

/** Text node content, with the direction from the anchor point to the text (Y-down). */
function parseText(rest: string) {
    // Keep only this node, so a later node's justify is not picked up
    const node = rest.split(/\((?:property|pin|symbol|text|label|polyline|rectangle|circle|arc|wire|junction) /)[0];
    const [, text, x, y, angle] = textPattern.exec(node)!;
    const justify = /\(justify ([^)]*)\)/.exec(node)?.[1] ?? '';
    const along = justify.includes('left') ? 1 : justify.includes('right') ? -1 : 0;
    const across = justify.includes('top') ? 1 : justify.includes('bottom') ? -1 : 0;
    const vertical = Number(angle) % 180 !== 0;
    const direction: Vec = vertical ? [across, -along] : [along, across];
    return { text, x: Number(x), y: Number(y), angle: Number(angle), across, vertical, direction };
}

/** Symbol transform of KiCad: rotate counterclockwise, then mirror. */
function symbolTransform(symbol: string) {
    const [, libId, x, y, angle] = /^"([^"]*)"\)\s*\(at (\S+) (\S+) ([^)\s]+)\)/.exec(symbol)!;
    const mirror = /^[^]*?\(unit/.exec(symbol)![0].match(/\(mirror (\w)\)/)?.[1];
    const cos = Math.round(Math.cos(Number(angle) * Math.PI / 180));
    const sin = Math.round(Math.sin(Number(angle) * Math.PI / 180));
    const apply = ([a, b]: Vec): Vec => [
        (a * cos + b * sin) * (mirror === 'y' ? -1 : 1),
        (-a * sin + b * cos) * (mirror === 'x' ? -1 : 1),
    ];
    return { libId, x: Number(x), y: Number(y), apply, rotated: sin !== 0 };
}

const placedSymbols = (kicad: string) => kicad.split('(lib_id ').slice(1);

/** Fields of the placed symbols by text, relative to the symbol origin. */
function fieldPlacements(kicad: string, name: string): Map<string, Placement> {
    return new Map(placedSymbols(kicad).map(symbol => {
        const { x, y, apply, rotated } = symbolTransform(symbol);
        const field = parseText(symbol.split(`(property "${name}" `)[1]);
        const [dx, dy] = apply(field.direction);
        return [field.text, {
            x: field.x - x, y: field.y - y, dx: sign(dx), dy: sign(dy),
            vertical: field.vertical !== rotated,
        }];
    }));
}

/** Text drawn by the lib_symbol of each placed symbol, in placement order. */
function libTextPlacements(kicad: string): { text: string, centered: boolean, center: Vec, along: Vec, vertical: boolean }[] {
    const lib = kicad.slice(0, kicad.indexOf('(lib_id '));
    return placedSymbols(kicad).map(symbol => {
        const { libId, apply, rotated } = symbolTransform(symbol);
        const node = parseText(lib.split(`(symbol "${libId}"`)[1].split('(text ')[1]);
        return {
            text: node.text,
            centered: node.across === 0,
            // Lib symbols are Y-up
            center: apply([node.x, -node.y]),
            along: apply(node.direction),
            vertical: node.vertical !== rotated,
        };
    });
}

function expectSamePlacement(actual: Placement | undefined, expected: Placement | undefined) {
    expect(expected).toBeDefined();
    expect(actual).toEqual({
        ...expected,
        x: expect.closeTo(expected!.x, 2),
        y: expect.closeTo(expected!.y, 2),
    });
}

describe('KiCad text layout matches the SVG', () => {
    const anchors = ['left', 'center', 'right'];
    const vanchors = ['top', 'center', 'bottom'];
    const labelStyles = angles.flatMap(labelAngle => anchors.flatMap(anchor =>
        vanchors.map(vanchor => ({ labelAngle, anchor, vanchor }))));

    // One part per anchor, vanchor and label angle, all placed in the same orientation
    const labelScript = (labelName: string, orientation: string) => `
def part(txt, a, v, la):
    return create component:
        pins: 2
        display: create graphic (params):
            hline: -60, 20, 120
            vpin: 1, "1", "passive", 0, -100, 80, pin_only=true
            vpin: 2, "2", "passive", 0, 100, -80, pin_only=true
            label: params.txt, 150, -70, ${labelName}anchor=a, vanchor=v, angle=la
        type: "cap"
        params:
            txt: txt
` + labelStyles.map(({ labelAngle, anchor, vanchor }, i) =>
        `\nat part("T${i}", "${anchor}", "${vanchor}", ${labelAngle}) ${orientation}\n`).join('');

    describe.each(orientations.map(o => [orientationText(o)]))('%s', orientation => {
        test('fields', async () => {
            const { svg, kicad } = await exportBoth(labelScript('name="value", ', orientation));
            const expected = svgPlacements(svg);
            const actual = fieldPlacements(kicad, 'Value');
            expect(actual.size).toBe(labelStyles.length);
            for (const [text, placement] of actual) {
                expectSamePlacement(placement, expected.get(text));
            }
        });

        test('text objects of symbols', async () => {
            const { svg, kicad } = await exportBoth(labelScript('', orientation));
            const expected = svgPlacements(svg);
            const actual = libTextPlacements(kicad);
            expect(actual).toHaveLength(labelStyles.length);
            for (const { text, centered, center, along, vertical } of actual) {
                const { x, y, dx, dy, vertical: svgVertical } = expected.get(text)!;
                expect(centered).toBe(true);
                expect(vertical).toBe(svgVertical);

                // Across the text the offset is in the position, along it in the justification
                expect(center[0]).toBeCloseTo(vertical ? x + dx * HalfTextHeight : x, 2);
                expect(center[1]).toBeCloseTo(vertical ? y : y + dy * HalfTextHeight, 2);
                expect(sign(along[0])).toBe(vertical ? 0 : dx);
                expect(sign(along[1])).toBe(vertical ? dy : 0);
            }
        });

        test.each(['label', 'text'])('%s() from std', async name => {
            const { svg, kicad } = await exportBoth(`from "std" import *
${anchors.map((anchor, i) => `\nat ${name}("T${i}", anchor="${anchor}") ${orientation}\n`).join('')}`);
            const expected = svgPlacements(svg);
            const nodes = kicad.split(`(${name} `).slice(1).map(parseText);
            expect(nodes).toHaveLength(anchors.length);
            for (const { text, direction, vertical } of nodes) {
                const { dx, dy, vertical: svgVertical } = expected.get(text)!;
                expect({ dx: sign(direction[0]), dy: sign(direction[1]), vertical })
                    .toEqual({ dx, dy, vertical: svgVertical });
            }
        });

        test('cap() from std', async () => {
            const { svg, kicad } = await exportBoth(`from "std" import *

at cap("T0") ${orientation}
`);
            const expected = svgPlacements(svg);
            expectSamePlacement(fieldPlacements(kicad, 'Value').get('T0'), expected.get('T0'));
        });
    });
});
