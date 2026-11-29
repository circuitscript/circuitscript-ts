import { Svg } from "@svgdotjs/svg.js";
import { ColorScheme, defaultGridSizeUnits } from "../../globals.js";
import { milsToMM } from "../../helpers.js";
import { StyleOverrideClass } from "../svgClasses.js";

/**
 * The grid is drawn as dashed vertical lines (dash = dot size, gap = rest of
 * the grid pitch). PDF viewers can't resolve dashes far below one device
 * pixel and smear them into faint continuous lines. For PDF, rewrite each
 * grid path as zero-length segments with round caps instead: still a single
 * path element, no dash pattern, and the dots stay crisp.
 */

/*
 * svgdom's bbox spreads every segment of a path's `d` into one call, which
 * overflows the stack somewhere past ~10k segments. Large sheets can exceed
 * that, so the dots are split across several paths.
 */
const MaxDotsPerPath = 2000;

export function convertGridToPdfDots(sheetCanvas: Svg): void {
    const dotSize = milsToMM(3).toNumber();
    const pitch = defaultGridSizeUnits;
    const size = +dotSize.toFixed(4);
    const half = dotSize / 2;

    sheetCanvas.find('path.grid').forEach(el => {
        const d = el.attr('d') as string | undefined;
        if (!d) {
            return;
        }

        const segs: string[] = [];
        const re = /M\s*(\S+)\s+(\S+)\s*L\s*\S+\s+(\S+)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(d)) !== null) {
            const x = Number(m[1]);
            const y0 = Number(m[2]);
            const y1 = Number(m[3]);
            // Dash k covers [y0 + k*pitch, y0 + k*pitch + dotSize]
            for (let k = 0; y0 + k * pitch < y1; k++) {
                const cy = y0 + k * pitch + half;
                segs.push(`M${+(x - half).toFixed(4)} ${+cy.toFixed(4)}h${size}`);
            }
        }

        const styleAttr = (el.attr('style') as string | undefined) ?? '';
        const color = /stroke:\s*([^;]+);?/.exec(styleAttr)?.[1]?.trim()
            ?? ColorScheme.GridColor;

        el.removeClass('grid');
        el.removeClass(StyleOverrideClass);
        el.attr('style', null);
        el.attr({
            d: segs.slice(0, MaxDotsPerPath).join(''),
            stroke: color,
            'stroke-width': size,
            'stroke-linecap': 'butt',
            'stroke-dasharray': null,
            fill: 'none',
        });

        let prev = el;
        for (let i = MaxDotsPerPath; i < segs.length; i += MaxDotsPerPath) {
            const extra = el.clone();
            extra.attr('d', segs.slice(i, i + MaxDotsPerPath).join(''));
            extra.insertAfter(prev);
            prev = extra;
        }
    });
}
