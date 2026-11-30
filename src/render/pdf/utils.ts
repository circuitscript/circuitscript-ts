/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { Element, Svg } from "@svgdotjs/svg.js";
import { ColorScheme, defaultGridSizeUnits } from "../../globals.js";
import { milsToMM } from "../../helpers.js";
import { StyleOverrideClass } from "../svgClasses.js";

/*
 * The grid is drawn as dashed vertical lines (dash = dot size, gap = rest of
 * the grid pitch). PDF viewers can't resolve dashes far below one device
 * pixel and smear them into faint continuous lines. For PDF, each dot is
 * rewritten as a short segment, as long as the stroke is wide, with butt
 * caps, which gives a square dot.
 */

/*
 * Columns with the same y range differ only in x. The first one is written
 * as a <path> holding its dots, and each later one as a <use> of that path,
 * which keeps the PDF small. The offset is written as a transform because
 * svgdom ignores x/y on <use> when computing bounds.
 */
export function convertGridToPdfDots(sheetCanvas: Svg): void {
    const dotSize = milsToMM(3).toNumber();
    const pitch = defaultGridSizeUnits;
    const size = +dotSize.toFixed(4);
    const half = dotSize / 2;
    let idCount = 0;

    sheetCanvas.find('path.grid').forEach(el => {
        const d = el.attr('d') as string | undefined;
        if (!d) {
            return;
        }

        const styleAttr = (el.attr('style') as string | undefined) ?? '';
        const color = /stroke:\s*([^;]+);?/.exec(styleAttr)?.[1]?.trim()
            ?? ColorScheme.GridColor;

        el.removeClass('grid');
        el.removeClass(StyleOverrideClass);
        el.attr('style', null);
        el.attr({
            d: '',
            stroke: color,
            'stroke-width': size,
            'stroke-linecap': 'butt',
            'stroke-dasharray': null,
            fill: 'none',
        });

        // Keyed by (y0, y1): the <path> id and the grid x it was drawn at
        const columns = new Map<string, { id: string, x: number }>();
        let prev: Element = el;

        const re = /M\s*(\S+)\s+(\S+)\s*L\s*\S+\s+(\S+)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(d)) !== null) {
            const x = Number(m[1]);
            const y0 = Number(m[2]);
            const y1 = Number(m[3]);
            // A column shorter than zero length has no dots to draw
            if (!(y0 < y1)) {
                continue;
            }

            const key = `${y0},${y1}`;
            const column = columns.get(key);
            if (column) {
                const use = el.root().element('use');
                use.attr({
                    href: `#${column.id}`,
                    transform: `translate(${+(x - column.x).toFixed(4)} 0)`,
                });
                use.insertAfter(prev);
                prev = use;
                continue;
            }

            const segs: string[] = [];
            // Dash k covers [y0 + k*pitch, y0 + k*pitch + dotSize]
            for (let k = 0; y0 + k * pitch < y1; k++) {
                const cy = y0 + k * pitch + half;
                segs.push(`M${+(x - half).toFixed(4)} ${+cy.toFixed(4)}h${size}`);
            }

            // The first column reuses el; other y ranges get a copy of it
            const path = columns.size === 0 ? el : el.clone();
            const id = `cs-pdf-grid-col-${idCount++}`;
            path.attr({ d: segs.join(''), id });
            if (path !== el) {
                path.insertAfter(prev);
                prev = path;
            }
            columns.set(key, { id, x });
        }
    });
}
