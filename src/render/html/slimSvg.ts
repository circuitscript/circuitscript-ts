/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Size reductions for the interactive SVG string. Both rewrite attributes
 * inside start tags only; text content and `<style>` content are left alone.
 */

// Comments, CDATA and <style> blocks are matched first, so their contents are
// never mistaken for start tags. Quoted attribute values may contain `>`.
const MarkupPattern =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<style(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/style>|<[A-Za-z_](?:[^<>"']|"[^"]*"|'[^']*')*>/g;
const AttributePattern = /\s+([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'))?/g;

const SvgStartTagPattern = /^<svg[\s>]/;
const TextStartTagPattern = /^<text[\s/>]/;
const UnitlessNumberPattern = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

const IdentityTransform = 'matrix(1,0,0,1,0,0)';

const TextStyleAttributes = ['font-size', 'font-weight', 'text-anchor', 'dominant-baseline'];

// Values that render the same as leaving the property unset. `regular` is not
// valid CSS, and no ancestor of a <text> sets text-anchor.
const NoEffectTextStyles: Record<string, string> = {
    'font-weight': 'regular',
    'text-anchor': 'start',
};

function mapStartTags(svg: string, replaceTag: (tag: string) => string): string {
    return svg.replace(MarkupPattern, match =>
        match.startsWith('<!') || match.endsWith('</style>') ? match : replaceTag(match));
}

/** `replaceAttribute` returns the replacement for the whole attribute, including its leading space. */
function mapAttributes(tag: string,
    replaceAttribute: (name: string, value: string, attribute: string) => string): string {

    return tag.replace(AttributePattern, (attribute: string, name: string, quoted?: string) =>
        replaceAttribute(name, quoted?.slice(1, -1) ?? '', attribute));
}

/** Removes svg.js bookkeeping attributes and identity transforms. */
export function slimInteractiveSvg(svg: string): string {
    let hasOtherSvgjsAttribute = false;

    const slimmed = mapStartTags(svg, tag => mapAttributes(tag, (name, value, attribute) => {
        if (name === 'svgjs:data' || (name === 'transform' && value === IdentityTransform)) {
            return '';
        }
        if (name.startsWith('svgjs:')) {
            hasOtherSvgjsAttribute = true;
        }
        return attribute;
    }));

    if (hasOtherSvgjsAttribute) {
        return slimmed;
    }

    return mapStartTags(slimmed, tag => mapAttributes(tag,
        (name, _value, attribute) => name === 'xmlns:svgjs' ? '' : attribute));
}

/** 32-bit FNV-1a, in base 36. */
function hashString(value: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) {
        hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
    }
    return (hash >>> 0).toString(36);
}

function addClass(textTag: string, className: string): string {
    let hasClass = false;
    const tagWithClass = mapAttributes(textTag, (name, value, attribute) => {
        if (name !== 'class') {
            return attribute;
        }
        hasClass = true;
        return ` class="${value} ${className}"`;
    });

    return hasClass ? tagWithClass : `<text class="${className}"${textTag.slice('<text'.length)}`;
}

/**
 * Replaces the repeated presentation attributes on `<text>` with generated
 * classes. The rules use `:where()`, so their zero specificity keeps the
 * precedence presentation attributes have: any other rule or inline style
 * still wins. Only browsers are guaranteed to support `:where()`.
 */
export function moveTextAttributesToCss(svg: string): string {
    // Class names are derived from the rule body, so two SVGs
    // inlined in one document cannot give a name two meanings.
    const ruleBodiesByClassName = new Map<string, string>();

    const rewrittenSvg = mapStartTags(svg, tag => {
        if (!TextStartTagPattern.test(tag)) {
            return tag;
        }

        const textStyles = new Map<string, string>();
        const strippedTag = mapAttributes(tag, (name, value, attribute) => {
            if (!TextStyleAttributes.includes(name)) {
                return attribute;
            }
            textStyles.set(name, value);
            return '';
        });

        // Fixed property order, so one combination always has one class.
        const declarations: string[] = [];
        for (const name of TextStyleAttributes) {
            const value = textStyles.get(name);
            if (value === undefined || value === NoEffectTextStyles[name]) {
                continue;
            }
            const unit = name === 'font-size' && UnitlessNumberPattern.test(value) ? 'px' : '';
            declarations.push(`${name}:${value}${unit}`);
        }

        if (declarations.length === 0) {
            return strippedTag;
        }

        const ruleBody = declarations.join(';');
        const className = `cs-t${hashString(ruleBody)}`;
        ruleBodiesByClassName.set(className, ruleBody);
        return addClass(strippedTag, className);
    });

    if (ruleBodiesByClassName.size === 0) {
        return rewrittenSvg;
    }

    const css = Array.from(ruleBodiesByClassName,
        ([className, ruleBody]) => `:where(.${className}){${ruleBody}}`).join('');

    let isStyleInserted = false;
    return mapStartTags(rewrittenSvg, tag => {
        if (isStyleInserted || !SvgStartTagPattern.test(tag)) {
            return tag;
        }
        isStyleInserted = true;
        return `${tag}<style>${css}</style>`;
    });
}
