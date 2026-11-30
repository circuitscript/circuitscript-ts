/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { registerWindow, SVG, Svg } from '@svgdotjs/svg.js';

import { defaultGridSizeUnits } from '../src/globals.js';
import { milsToMM } from '../src/helpers.js';
import { convertGridToPdfDots } from '../src/render/pdf/utils.js';
import { getTestEnvironment } from './helpers.js';

type Column = { x: number, y0: number, y1: number };

const pitch = defaultGridSizeUnits;
const halfDot = milsToMM(3).toNumber() / 2;

async function createCanvas(): Promise<Svg> {
    const env = getTestEnvironment();
    await env.prepareSVGEnvironment();
    const window = env.createSVGWindow();
    registerWindow(window, window.document);
    return SVG(window.document.documentElement) as Svg;
}

function makeColumns(count: number, rows: number, startX = 10, y0 = 5): Column[] {
    // y1 sits half a pitch past the last dot, so each column has `rows` dots
    return Array.from({ length: count }, (_, i) => ({
        x: startX + i * pitch,
        y0,
        y1: y0 + (rows - 0.5) * pitch,
    }));
}

function convertColumns(canvas: Svg, columns: Column[]): void {
    const d = columns
        .map(({ x, y0, y1 }) => `M ${x} ${y0} L ${x} ${y1}`)
        .join(' ');
    canvas.path(d).addClass('grid');
    convertGridToPdfDots(canvas);
}

function findPaths(canvas: Svg) {
    return Array.from(canvas.find('path'));
}

function findUses(canvas: Svg) {
    return Array.from(canvas.find('use'));
}

function countDots(d: string): number {
    return d.split('M').length - 1;
}

describe('PDF dot grid', () => {
    test('draws one column path and references it for the other columns', async () => {
        const canvas = await createCanvas();
        const columns = makeColumns(5, 4);
        convertColumns(canvas, columns);

        const paths = findPaths(canvas);
        const uses = findUses(canvas);
        expect(paths).toHaveLength(1);
        expect(uses).toHaveLength(columns.length - 1);
        expect(countDots(paths[0].attr('d'))).toBe(4);

        const id = paths[0].attr('id');
        expect(id).toBeTruthy();
        uses.forEach(use => expect(use.attr('href')).toBe(`#${id}`));
    });

    test('bounds span the first to the last column', async () => {
        const canvas = await createCanvas();
        const columns = makeColumns(5, 4);
        convertColumns(canvas, columns);

        const bbox = canvas.bbox();
        expect(bbox.x).toBeCloseTo(columns[0].x - halfDot, 3);
        expect(bbox.x2).toBeCloseTo(columns[columns.length - 1].x + halfDot, 3);
    });

    test('columns with a different y range get their own path', async () => {
        const canvas = await createCanvas();
        const tall = makeColumns(3, 6);
        const short = makeColumns(2, 4, 10 + 3 * pitch);
        // Same dot count as `short`, but starting lower down
        const shifted = makeColumns(2, 4, 10 + 5 * pitch, 5 + pitch);
        convertColumns(canvas, [...tall, ...short, ...shifted]);

        const paths = findPaths(canvas);
        expect(paths.map(path => countDots(path.attr('d')))).toEqual([6, 4, 4]);

        const ids = paths.map(path => path.attr('id'));
        expect(new Set(ids).size).toBe(3);

        expect(findUses(canvas).map(use => use.attr('href'))).toEqual(
            [ids[0], ids[0], ids[1], ids[2]].map(id => `#${id}`));
    });

    test('computes bounds for a grid of 40,000 dots', async () => {
        const canvas = await createCanvas();
        const columns = makeColumns(200, 200);
        convertColumns(canvas, columns);

        const paths = findPaths(canvas);
        expect(paths).toHaveLength(1);
        expect(countDots(paths[0].attr('d'))).toBe(200);
        expect(findUses(canvas)).toHaveLength(199);

        expect(() => canvas.bbox()).not.toThrow();
        expect(canvas.bbox().x2)
            .toBeCloseTo(columns[columns.length - 1].x + halfDot, 3);
    });
});
