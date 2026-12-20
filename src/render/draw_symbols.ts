/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { G } from "@svgdotjs/svg.js";
import "./svgPatches.js";

import { milsToMM } from "../helpers.js";
import { ColorScheme, CustomSymbolParamTextSize, CustomSymbolPinIdSize, CustomSymbolPinTextSize, 
    CustomSymbolRefDesSize, Defaults, ParamKeys, PortArrowSize, PortPaddingHorizontal,
    PortPaddingVertical, RenderFlags, SymbolPinSide, 
    defaultPinIdTextSize, defaultPinNameTextSize, defaultSymbolLineWidth,
    fontDisplayScale} from "../globals.js";
import Flatten from '@flatten-js/core';
import { Feature, Geometry, GeometryProp, HorizontalAlign, HorizontalAlignProp, LabelStyle,
    Textbox, VerticalAlign,
    VerticalAlignProp,
    isHorizontalAlign,
    isRightAngle,
    resolveDominantBaseline} from "./geometry.js";
import { Logger } from "../logger.js";
import { PinTypes } from "../objects/PinTypes.js";
import { RuntimeExecutionError, throwWithContext } from "../errors.js";
import { DeclaredReference, ParamMap, UndeclaredReference } from "../objects/types.js";
import { ParserRuleContext } from "antlr4ng";
import { NumericValue, numeric, roundValue } from "../objects/NumericValue.js";
import { PinId } from "../objects/PinDefinition.js";
import { Styles } from "src/styles.js";
import { applyClassWithOverrides, CustomColorVarRegistry, DefaultStyleClassName,
    resolveThemedColor, ThemedColor } from "./svgClasses.js";


export type PathDrawItem = {
    kind: 'path';
    path: string;
    fillColor: ThemedColor;
    lineColor: ThemedColor;
    lineWidth: NumericValue;
    isClosedPolygon: boolean;
};

export type CircleDrawItem = {
    kind: 'circle';
    cx: number;
    cy: number;
    radius: number;
    lineWidth: NumericValue;
    lineColor: ThemedColor;
    fillColor: ThemedColor;
};

export type DrawItem = PathDrawItem | CircleDrawItem;

/**
 * Base class for a graphical object on the schematic. Defines the position
 * and stores a reference to the drawing object that provides the actual
 * drawing instructions for the symbol.
 */
export abstract class SymbolGraphic {

    drawPortsName = true;

    displayBounds = false;

    /** Instructions on how to draw the symbol */
    drawing: SymbolDrawing;

    _angle = 0;

    _flipX = 0;
    _flipY = 0;

    width: NumericValue = numeric(-1);
    height: NumericValue = numeric(-1);
    
    // Stores a reference of <labelID> to the label value
    labelTexts = new Map<string, string>();

    styles?: Styles;

    // Collects `var=`-named custom colors used while drawing this symbol,
    // shared across all symbols in a single render pass. Set by the render
    // pipeline right before draw(), alongside setStyles(). Defaults to a
    // private, empty registry so resolveThemedColor() always has a map to
    // read/write - if setColorVarRegistry() is never called, `var=` colors used
    // by this symbol just won't be shared with the rest of the document.
    colorVarRegistry: CustomColorVarRegistry = new Map();

    // Set true for components representing net/wire labels (component.isNetLabel),
    // so drawLabels() can tell their label/text apart from decorative custom-symbol
    // text drawn via the same graphics primitives.
    isNetLabel = false;

    constructor(){
        this.drawing = new SymbolDrawing();
    }

    get angle(): number {
        return (this._angle % 360);
    }

    set angle(value: number) {
        this._angle = value;
    }

    get flipX(): number {
        return this._flipX;
    }

    set flipX(value: number) {
        this._flipX = value;
    }

    get flipY(): number {
        return this._flipY;
    }

    set flipY(value: number) {
        this._flipY = value;
    }

    refreshDrawing(calculateSize = true): void {
        this.generateDrawing();
        calculateSize && this.calculateSize();
    }

    calculateSize(): {
        bodyWidth: NumericValue, 
        bodyHeight: NumericValue,
        width: NumericValue,
        height: NumericValue
    } {
        const { width, height } = this.drawing.getBoundingBox();
        this.width = numeric(width); 
        this.height = numeric(height);

        return {
            bodyWidth: numeric(-1),
            bodyHeight: numeric(-1),
            width: this.width,
            height: this.height
        }
    }

    setStyles(styles: Styles): void {
        this.styles = styles;
    }

    setColorVarRegistry(colorRegistry: CustomColorVarRegistry): void {
        this.colorVarRegistry = colorRegistry;
    }

    // Subclasses should implement this
    abstract generateDrawing(): void;

    size(): { width: number; height: number; } {
        return {
            width: this.width.toNumber(),
            height: this.height.toNumber(),
        }
    }

    draw(group: G, extra?: unknown): void {
        // Assume that the symbol is vertical

        this.drawBody(group);

        this.drawPins(group);

        this.drawLabels(group);

        this.drawPlaceRemove(group, extra);

        this.displayBounds && this.drawBounds(group);
    }

    drawPlaceRemove(group: G, extra?: { place?: boolean }): void {
        if (extra && extra.place === false) {
            // Do not place this component!
            // Draw the x
            const { start, end } = this.drawing.getBoundingBox(true);

            const path = Geometry.roundPathValues([
                "M", start[0], start[1], "L", end[0], end[1],
                "M", end[0], start[1], "L", start[0], end[1]
            ]);

            group.path(path)
                .stroke({
                    width: defaultSymbolLineWidth,
                    color: 'red'
                });
        }
    }

    // Returns the port position, relative to the symbol origin
    pinPosition(id: PinId): { x: NumericValue; y: NumericValue; angle: NumericValue; } {
        const pin = this.drawing.getPinPosition(id);

        if (pin === null){
            throw new RuntimeExecutionError(`Could not determine pin ${id} position`);
        }

        // Allow pin position values to be rounded to 4 d.p
        const [x, y] = pin.start;
        const useX = roundValue(x);
        const useY = roundValue(y);

        return {
            x: useX,
            y: useY,
            angle: pin.angle,
        } 
    }

    protected drawBounds(group: G): void {
        const bbox = this.drawing.getBoundingBox();

        const originSize = milsToMM(10)
        group.circle(originSize.toNumber())
            .translate(
                originSize.neg().half().toNumber(), 
                originSize.neg().half().toNumber())
            .fill('red')
            .stroke('none');

        group.rect(bbox.width, bbox.height)
            .translate(bbox.start[0], bbox.start[1])
            .fill('none')
            .stroke({
                width: milsToMM(2).toNumber(),
                color: '#ccc',
            })
    }

    protected drawBody(group: G): void {
        // Draws the symbol body

        const items = this.drawing.getPaths();
        const resolvedLineColor = this.styles?.lineColor ?? ColorScheme.PinLineColor;
        const resolvedLineWidth = milsToMM(this.styles?.lineWidth ?? Defaults.LineWidth).toNumber();
        const registry = this.colorVarRegistry;

        items.forEach(item => {
            if (item.kind === 'circle') {
                const { cx, cy, radius, lineColor, fillColor, lineWidth } = item;
                group.circle(radius * 2)
                    .cx(cx)
                    .cy(cy)
                    .stroke({
                        width: lineWidth.toNumber(),
                        color: resolveThemedColor(lineColor, registry),
                    })
                    .fill(resolveThemedColor(fillColor, registry));
            } else {
                const { path, lineColor, fillColor,
                    lineWidth, isClosedPolygon } = item;

                // Open paths (hline/vline/line/path/arc/etc.) always draw with
                // fillColor 'none' (see getPaths()); closed polygons always have
                // an actual fill, which always diverges from the class's fixed
                // 'fill: none'.
                const overrides: Record<string, string> = {};
                if (lineColor !== resolvedLineColor) {
                    overrides['stroke'] = resolveThemedColor(lineColor, registry);
                }
                if (lineWidth.toNumber() !== resolvedLineWidth) {
                    overrides['stroke-width'] = lineWidth.toNumber().toString();
                }

                // By default fill is "none";
                if (fillColor !== 'none') {
                    overrides['fill'] = resolveThemedColor(fillColor, registry);
                }

                let extraClass = "";

                // If closed polygon, then add the additional class and
                // also check the fill override again.
                if (isClosedPolygon) {
                    extraClass = " graphicPolygon";

                    if (fillColor !== ColorScheme.BodyColor) {
                        overrides['fill'] = resolveThemedColor(fillColor, registry);
                    } else {
                        delete overrides['fill'];
                    }
                }

                applyClassWithOverrides(group.path(path),
                    `graphicLine${extraClass}`, overrides);
            }
        });
    }

    protected drawPins(group: G): void {
        // Draw pins
        const pinPaths = this.drawing.getPinsPath();
        const resolvedLineColor = this.styles?.lineColor ?? ColorScheme.PinLineColor;
        const registry = this.colorVarRegistry;

        pinPaths.forEach(({ path, lineColor }) => {
            const overrides: Record<string, string> = {};
            if (lineColor !== resolvedLineColor) {
                overrides['stroke'] = resolveThemedColor(lineColor, registry);
            }

            applyClassWithOverrides(group.path(path), 'pin', overrides);
        });
    }

    /**
     * Symbol geometry is oriented as angle then flipx/y. Label transforms
     * are laid out as flipx/y then the equivalent pre-flip angle.
     * @param group
     */
    protected drawLabels(group: G): void {
        const labels = this.drawing.getLabels();

        for (const label of labels) {
            const tmpLabel = label as Textbox;

            const {
                fontSize = numeric(50),
                
                anchor = HorizontalAlign.Left,
                vanchor = VerticalAlign.Bottom,
                angle: tmpLabelAngle = numeric(0),

                fontWeight = 'regular',
                fontStyle = 'normal',

                textColor = "#333",
            } = tmpLabel.style ?? {};
  
            let anchorStyle = HorizontalAlignProp.Start;
            let dominantBaseline = VerticalAlignProp.Alphabetic;
            
            let useAnchor = anchor;
            let useDominantBaseline = vanchor;

            const labelAngle = tmpLabelAngle.toNumber();
            // Symbol transform is: rotate by angle, then mirror. Text layout
            // below is expressed as mirror-then-rotate, so use the
            // equivalent pre-flip angle (identical final result).
            const symbolAngle = Geometry.preFlipAngle(
                this.angle, this.flipX, this.flipY);
            const finalLabelAngle = labelAngle + symbolAngle;

            // If this is true, it means the text is upside-down. For 
            // readability, flip it around again.
            const isRotation180 = Math.abs(finalLabelAngle) === 180;

            if (isRotation180) {
                // Special case to flip the text instead of rotating
                useAnchor = this.flipTextAnchor(anchor);
                useDominantBaseline = this.flipDominantBaseline(vanchor);
            }

            // If the label is a horizontal label, then it is NOT a vertical label.
            const isHorizontalLabel = labelAngle === 0 || labelAngle == 180;
            const isVerticalLabel = !isHorizontalLabel;

            if (useAnchor === HorizontalAlign.Center) {
                anchorStyle = HorizontalAlignProp.Middle;
            } else if (useAnchor === HorizontalAlign.Left) {
                anchorStyle = HorizontalAlignProp.Start
            } else if (useAnchor === HorizontalAlign.Right) {
                anchorStyle = HorizontalAlignProp.End;
            }

            // If horizontal label and flipX is performed, then invert the anchorStyle.
            // For vertical label, the x-axis still remains the same (vertical 
            // axis), so invert anchorStyle (not the dominant baseline). 
            if ((isHorizontalLabel && this.flipX) || (isVerticalLabel && this.flipY)){
                // invert the anchor
                if (useAnchor === HorizontalAlign.Left){
                    anchorStyle = HorizontalAlignProp.End;
                } else if (useAnchor === HorizontalAlign.Right){
                    anchorStyle = HorizontalAlignProp.Start;
                }
            }
            
            dominantBaseline = resolveDominantBaseline(useDominantBaseline);
            
            // Similar logic as above.
            if ((isHorizontalLabel && this.flipY) || (isVerticalLabel && this.flipX)){
                if (useDominantBaseline === VerticalAlign.Top){
                    dominantBaseline = VerticalAlignProp.Alphabetic;
                } else if (useDominantBaseline === VerticalAlign.Bottom){
                    dominantBaseline = VerticalAlignProp.Hanging;
                }
            }
                        
            // Copy: getLabelPosition() returns the Textbox's own anchorPoint
            // array by reference, and the label objects are shared across
            // render passes (SVG and the interactive HTML viewer each run a
            // full pass) - negating in place would flip them again each time.
            const labelPosition = tmpLabel.getLabelPosition();
            const position: [NumericValue, NumericValue] =
                [labelPosition[0], labelPosition[1]];

            if (this.flipX !== 0) {
                position[0] = position[0].neg();
            }

            if (this.flipY !== 0){
                position[1] = position[1].neg();
            }

            const textContainer = group.group();

            let translateX: NumericValue, translateY: NumericValue;
            let useRotateAngle = 0;

            translateX = position[0];
            translateY = position[1];
            useRotateAngle = symbolAngle;

            translateX = roundValue(translateX);
            translateY = roundValue(translateY);

            // The port type will add some padding to the component
            const { portType = null } = tmpLabel.style;

            const box = tmpLabel.box;
            const debugLabelBounds = [
                [box.xmin, box.ymin],
                [box.xmax, box.ymax],
            ];

            if (portType !== null) {
                // Use the text measurement bounds.
                const { y: boundsY, width: measurementWidth}
                    = tmpLabel.textMeasurementBounds;

                const paddingHorizontal = PortPaddingHorizontal;
                const paddingVert = PortPaddingVertical;

                const boundsWidth = tmpLabel.textMeasurementBounds.width
                                        + paddingHorizontal * 2;
                const boundsHeight = tmpLabel.textMeasurementBounds.height 
                                        + paddingVert * 2;

                let path: (string | number)[] = [];
                let boundsTranslateX = -paddingHorizontal;
               
                switch (portType) {
                    case PinTypes.Input:
                        /*
                            [0]-------[1]
                            /          |
                         [4]           |
                            \          |
                            [3]-------[2]
                        */
                        path = ['M', 0, 0,
                            'L', boundsWidth, 0,
                            'L', boundsWidth, boundsHeight,
                            'L', 0, boundsHeight,
                            'L', -PortArrowSize, boundsHeight / 2,
                            'Z',
                        ];
                        break;

                    case PinTypes.Output:
                        path = ['M', 0, 0,
                            'L', boundsWidth, 0,
                            'L', boundsWidth + PortArrowSize, 
                                boundsHeight/2,
                            'L', boundsWidth, boundsHeight,
                            'L', 0, boundsHeight,
                            'Z',
                        ];
                        break;

                    case PinTypes.IO:
                        /*
                            [0]-------[1]
                            /           \
                         [5]             [2]
                            \           /
                            [4]-------[3]
                        */
                        path = ['M', 0, 0,
                            'L', boundsWidth, 0,
                            'L', boundsWidth + PortArrowSize, 
                                boundsHeight/2,
                            'L', boundsWidth, boundsHeight,
                            'L', 0, boundsHeight,
                            'L', -PortArrowSize, boundsHeight / 2,
                            'Z',
                        ];
                        break;

                    case PinTypes.Any:
                    case PinTypes.Passive:
                        /*
                            [0]-------[1]
                             |         |
                             |         |
                             |         |
                            [3]-------[2]
                        */
                        path = ['M', 0, 0,
                            'L', boundsWidth, 0,
                            'L', boundsWidth, boundsHeight,
                            'L', 0, boundsHeight,
                            'Z',
                        ];
                        break;
                }

                if (path.length > 0) {
                    let flip = 1;
                    if (this.flipX !== 0) {
                        flip = -1;
                        boundsTranslateX = paddingHorizontal;
                    }

                    /**
                     * translate y by:
                     *      boundsY: because port text is usually vertically 
                     *      aligned to center, so boundsY will be ymin, usually 
                     *      top half of the text
                     * 
                     *      paddingVert: each side of the port will have
                     *      vertical padding.
                     */

                    // Port symbol should also have background fill and is
                    // also consider a polygon.
                    textContainer.path(path)
                        .addClass('graphicLine graphicPolygon')
                        .stroke({
                            width: milsToMM(5).toNumber(),
                            color: '#333'
                        })
                        .translate(boundsTranslateX, boundsY - paddingVert)
                        .scale(flip, 1, 0, 0)
                        ;

                    // Update debug bounds for the port
                    const width = box.xmax - box.xmin;
                    const height = box.ymax - box.ymin;

                    let xmin = - paddingHorizontal - PortArrowSize;
                    if (this.flipX !== 0) {
                        xmin = - paddingHorizontal - measurementWidth;
                    }

                    debugLabelBounds[0] = [xmin, boundsY - paddingVert];
                    debugLabelBounds[1] = [xmin + width, boundsY - paddingVert + height];
                }
            }

            if (RenderFlags.ShowLabelBoxBounds) {
                const [[xmin, ymin], [xmax, ymax]] = debugLabelBounds;
                const width = xmax - xmin;
                const height = ymax - ymin;

                textContainer.rect(
                    width,
                    height
                )
                    .fill('none')
                    .stroke({
                        width: 0.1,
                        color: 'blue',
                    })
                    .translate(xmin, ymin)
                    .rotate(labelAngle, -xmin, -ymin);

                // textContainer.line([-2, 0, 2, 0])
                //     .stroke({
                //         width: 0.1,
                //         color: 'red'
                //     });
            }

            const containerX = translateX.toNumber();
            const containerY = translateY.toNumber() - 0.1;

            textContainer.translate(
                containerX, containerY)
                .rotate(useRotateAngle,
                    -containerX, -containerY);

            let useLabelAngle = labelAngle;
            if (isRotation180) {
                useLabelAngle = (labelAngle + 180) % 360;
            }

            // Display text bounds, still not working properly.
            if (RenderFlags.ShowLabelBounds) {
                const textBounds = tmpLabel.textMeasurementBounds;

                // Mirror the box to match the actual rendered position.
                // The axis that each flip affects depends on label orientation
                // (matches the anchor/baseline inversion logic above):
                //   Horizontal: flipX → anchor (X), flipY → baseline (Y)
                //   Vertical:   flipX → baseline (Y), flipY → anchor (X)
                const flipHAnchor = (isHorizontalLabel && this.flipX) || (isVerticalLabel && this.flipY);
                const flipVAnchor = (isHorizontalLabel && this.flipY) || (isVerticalLabel && this.flipX);

                const boundsX = flipHAnchor ? textBounds.x2 : textBounds.x;
                const boundsY = flipVAnchor ? textBounds.y2 : textBounds.y;

                textContainer.rect(
                    textBounds.width, textBounds.height
                )
                    .fill('none')
                    .stroke({
                        width: 0.05,
                        color: 'red',
                    })
                    .translate(boundsX, boundsY)
                    // .rotate(useLabelAngle, -boundsX, -boundsY);
            }

            // Font family, size and weight must be set as presentation
            // attributes, because values from the class are not used
            // during the bbox calculation.
            const fontProperties: {
                anchor: string,
                'dominant-baseline': string,
                size?: number,
                weight?: string,
                style?: string,
                family?: string,
            } = {
                anchor: anchorStyle,
                'dominant-baseline': dominantBaseline,
                size: fontSize.toNumber() * fontDisplayScale,
                weight: fontWeight,
            }

            if (fontStyle !== 'normal'){
                // Asume that default is normal.
                fontProperties.style = fontStyle;
            }

            const labelClassDefault = this.getLabelClassDefault(tmpLabel);
            const overrides: Record<string, string> = {};
            if (textColor !== labelClassDefault.fill) {
                overrides['fill'] = resolveThemedColor(textColor, this.colorVarRegistry);
            }
            // The class rule beats presentation attributes in browsers, so
            // size and weight that differ from the class need inline style.
            const scaledSize = fontSize.toNumber() * fontDisplayScale;
            if (labelClassDefault.fontSize !== undefined &&
                Math.abs(scaledSize - labelClassDefault.fontSize * fontDisplayScale) > 1e-6) {
                overrides['font-size'] = `${scaledSize}px`;
            }
            if (labelClassDefault.fontWeight !== undefined &&
                fontWeight !== labelClassDefault.fontWeight) {
                overrides['font-weight'] = fontWeight;
            }

            const textElement = textContainer.text(tmpLabel.text);
            applyClassWithOverrides(textElement, labelClassDefault.className, overrides);
            textElement
                .font(fontProperties)
                .rotate(useLabelAngle, 0, 0);

            const { a, b, c, d, e, f } = textContainer.matrix();
            const newMatrix = {
                a: roundValue(numeric(a)).toNumber(),
                b: roundValue(numeric(b)).toNumber(),
                c: roundValue(numeric(c)).toNumber(),
                d: roundValue(numeric(d)).toNumber(),
                e: roundValue(numeric(e)).toNumber(),
                f: roundValue(numeric(f)).toNumber(),
            };

            textContainer.transform(newMatrix);
            
            // For debug, show the origin of the text container
            if (RenderFlags.ShowLabelOrigin){
                const originSize = milsToMM(10).toNumber();
                textContainer.circle(originSize)
                    .translate(
                        -originSize/2, 
                        -originSize/2)
                    .fill('green');
            }
        }
    }

    /**
     * Resolves which default-style CSS class applies to a given label, based
     * on its role: pin name, pin id, net/wire label text, or (falling through)
     * generic text - which only has a default color, since font-size/weight
     * always vary per instance for decorative custom-symbol text.
     */
    private getLabelClassDefault(label: Textbox):
        { className: DefaultStyleClassName, fill: string, fontSize?: number, fontWeight?: string } {

        if (label.id === 'pin-name_*') {
            return {
                className: 'pinName',
                fill: this.styles?.textColor ?? ColorScheme.PinNameColor,
                fontSize: defaultPinNameTextSize,
                fontWeight: 'regular',
            };
        }

        if (label.id === 'pin-id_*') {
            return {
                className: 'pinId',
                fill: this.styles?.lineColor ?? ColorScheme.PinLineColor,
                fontSize: defaultPinIdTextSize,
                fontWeight: 'regular',
            };
        }

        if (this.isNetLabel) {
            return {
                className: 'label',
                fill: this.styles?.textColor ?? ColorScheme.PinNameColor,
                fontSize: 50, // matches Textbox fallback default, see fontSize destructure above
                fontWeight: 'regular',
            };
        }

        return {
            className: 'text',
            fill: this.styles?.textColor ?? ColorScheme.PinNameColor,
        };
    }

    flipTextAnchor(value: HorizontalAlign): HorizontalAlign {
        if (value === HorizontalAlign.Left) {
            return HorizontalAlign.Right
        } else if (value === HorizontalAlign.Right) {
            return HorizontalAlign.Left;
        } else {
            return HorizontalAlign.Center;
        }
    }

    flipDominantBaseline(value: VerticalAlign): VerticalAlign {
        if (value === VerticalAlign.Top) {
            return VerticalAlign.Bottom;
        } else if (value === VerticalAlign.Bottom) {
            return VerticalAlign.Top;
        } else {
            return VerticalAlign.Center;
        }
    }
}

export class SymbolText extends SymbolGraphic {

    text: string;
    fontSize = numeric(40);
    fontWeight = 'regular';
    fontStyle = 'normal';
    color: string | undefined = undefined;

    constructor(text: string){
        super();
        this.text = text;
    }

    generateDrawing(): void {
        const drawing = this.drawing;
        drawing.clear();

        drawing.addTextbox(numeric(0), numeric(0), this.text, {
            fontSize: this.fontSize,
            anchor: HorizontalAlign.Center,
            fontWeight: this.fontWeight,
            fontStyle: this.fontStyle,
            textColor: this.color
        });

        this.drawing = drawing;
    }
}

/** Extends the base graphic object and stores drawing instructions
 *  that are provided through circuitscript code itself. Drawing instructions
 *  are stored as an array of commands.
 */
export class SymbolPlaceholder extends SymbolGraphic {
    // This is used if the drawing object is defined within
    // circuitscript code itself.

    styles!: Styles;

    generateDrawing(): void {
        const drawing = this.drawing as SymbolDrawingCommands;

        drawing.log("=== start generate drawing ===");
        
        drawing.clear();

        // Store the transform properties to the drawing itself too.
        drawing.angle = this._angle;
        drawing.flipX = this._flipX;
        drawing.flipY = this._flipY;

        // Styles might not be set before rendering stage.
        const styles = this.styles ?? {
            lineColor: ColorScheme.PinLineColor,
            textColor: ColorScheme.PinNameColor,
            lineWidth: Defaults.LineWidth,
        };

        const defaultLineColor = styles.lineColor ?? ColorScheme.PinLineColor;
        const defaultLineWidth = styles.lineWidth;
        const defaultTextColor = styles.textColor ?? ColorScheme.PinNameColor;

        // Add default commands at the start to provide consistent style
        const commands = [
            [PlaceHolderCommands.units, ['mils'], {}],
            [PlaceHolderCommands.lineColor, [defaultLineColor], {}],
            [PlaceHolderCommands.textColor, [defaultTextColor], {}],
            [PlaceHolderCommands.lineWidth, [defaultLineWidth], {}],

            // Set as transparent, so that the mouseover/hitarea will include
            // the component background.
            [PlaceHolderCommands.fill, [ColorScheme.BodyColor]],  
            ...drawing.getCommands()
            ];

        drawing.log('id: ', drawing.id, 'angle: ', this._angle, "commands:", commands.length);

        let lineColor: ThemedColor = defaultLineColor;
        let textColor: ThemedColor = defaultTextColor;

        commands.forEach(([commandName, positionParams, keywordParams, ctx]) => {

            // evaluate any declared references in the position and keywork params
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- command args are dynamic script values spread into typed draw methods (see @ts-expect-error below)
            positionParams = (positionParams as any[]).map(param => {
                return this.resolveReference(param);
            });

            if (keywordParams instanceof Map) {
                const tmpKeywordParams = new Map(keywordParams);
                tmpKeywordParams.forEach((value, key) => {
                    tmpKeywordParams.set(key,
                        this.resolveReference(value));
                });

                keywordParams = tmpKeywordParams;
            }

            try {
                switch (commandName) {
                    case PlaceHolderCommands.rect:
                        drawing.log('add rect', ...positionParams);
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addRect(...positionParams);
                        break;

                    case PlaceHolderCommands.hline:
                        drawing.log('add hline', ...positionParams);
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addHLine(...positionParams);
                        break;

                    case PlaceHolderCommands.vline:
                        drawing.log('add vline', ...positionParams);
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addVLine(...positionParams);
                        break;

                    case PlaceHolderCommands.line:
                        drawing.log('add line', ...positionParams);
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addLine(...positionParams);
                        break;

                    case PlaceHolderCommands.path:
                        if (Array.isArray(positionParams) && positionParams.length === 1) {
                            drawing.addPath(...positionParams[0]);
                        } else {
                            drawing.addPath(...positionParams);
                        }
                        break;

                    case PlaceHolderCommands.lineWidth:
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addSetLineWidth(...positionParams);
                        break;

                    case PlaceHolderCommands.fill: {
                        const useColor = this.parseThemedColorArgs(commandName, positionParams, keywordParams);
                        drawing.addSetFillColor(useColor);
                        break;
                    }

                    case PlaceHolderCommands.lineColor:
                        lineColor = this.parseThemedColorArgs(commandName, positionParams, keywordParams);
                        drawing.addSetLineColor(lineColor);
                        break;

                    case PlaceHolderCommands.textColor:
                        textColor = this.parseThemedColorArgs(commandName, positionParams, keywordParams);
                        drawing.addSetTextColor(textColor);
                        break;

                    case PlaceHolderCommands.arc:
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addArc(...positionParams);
                        break;

                    case PlaceHolderCommands.circle:
                        // circle params: center x, center y, radius
                        // Circle consists of drawing two arcs of 180 degrees each
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addCircle(...positionParams);
                        break;

                    case PlaceHolderCommands.triangle:
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addTriangle(...positionParams);
                        break;

                    case PlaceHolderCommands.arrow:
                        // @ts-expect-error positionParams is a loosely typed spread argument list
                        drawing.addArrow(...positionParams);
                        break;

                    case PlaceHolderCommands.pin:
                    case PlaceHolderCommands.hpin:
                    case PlaceHolderCommands.vpin:
                        {
                            this.drawPinParams(drawing, commandName,
                                keywordParams, positionParams, lineColor, textColor);
                            break;
                        }

                    case PlaceHolderCommands.label: {
                        // Extract name property if it is defined.
                        let labelName = undefined;

                        const useParams = new Map(keywordParams as Map<string, string>);
                        if (useParams.has('name')){
                            labelName = useParams.get('name');
                            useParams.delete('name');
                        }

                        const style = this.parseLabelStyle(useParams);

                        if (style['textColor'] === undefined) {
                            style['textColor'] = textColor;
                        }

                        const tmpPositionParams: unknown[] = [
                            positionParams[1], positionParams[2],
                            positionParams[0], style
                        ];

                        if (labelName){
                            tmpPositionParams.push(labelName);
                        }

                        drawing.log('add label', JSON.stringify(tmpPositionParams));

                        try {
                            drawing.addLabelMils(...tmpPositionParams);
                        } catch (err) {
                            throwWithContext(ctx, err);
                        }
                        break;
                    }

                    case PlaceHolderCommands.text: {
                        const style = this.parseLabelStyle(keywordParams);

                        // TODO: also support positional parameters
                        const content = keywordParams.get('content');

                        let offsetX = numeric(0);
                        let offsetY = numeric(0);

                        if (keywordParams.has('offset')){
                            const offset = keywordParams.get('offset');
                            offsetX = offset[0];
                            offsetY = offset[1];
                        }

                        drawing.addTextbox(offsetX, offsetY, content, style);
                        break;
                    }

                    case PlaceHolderCommands.units: {
                        drawing.addSetUnits(...positionParams);
                        break;
                    }

                    case PlaceHolderCommands.subtype:
                    case PlaceHolderCommands.params: {
                        // Consumed by the visitor when a graphic is converted to a component
                        break;
                    }
                }
            } catch (err){
                throwWithContext(ctx, "Error while parsing graphic expressions: " + err);
            }
        });

        drawing.log("=== end generate drawing ===");
    }

    /**
     * Parses the color argument to `fill`/`line_color`/`text_color`: a
     * single literal color, or (via `dark=`/`var=` keyword args) a
     * light/dark themed color, optionally named. The old bare two-positional
     * form (`line_color: "#ccc", "#333"`) is no longer supported - it's
     * ambiguous with a genuine light/dark pair and silently drops dark
     * theming if left unhandled, so it's rejected outright instead.
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- positional args are untyped script values (callers pass loosely narrowed unions)
    private parseThemedColorArgs(commandName: unknown, positionParams: any,
        keywordParams: unknown): ThemedColor {

        if (positionParams.length > 1) {
            throw new RuntimeExecutionError(
                `${commandName}: only one positional color value is supported - `
                + `use \`dark=\`/\`var=\` keyword args for a light/dark pair, `
                + `e.g. ${commandName}: "${positionParams[0]}", dark="${positionParams[1]}"`);
        }

        const light = positionParams[0];

        if (!(keywordParams instanceof Map)) {
            return light;
        }

        const dark = keywordParams.get('dark');
        const varName = keywordParams.get('var');

        if (dark === undefined && varName === undefined) {
            return light;
        }

        return { light, dark: dark ?? light, varName };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- reference values are arbitrary script values passed through untouched to typed draw methods
    private resolveReference(param: any): any {
        if (param instanceof DeclaredReference) {
            return param.value;
        } else if (param instanceof UndeclaredReference) {
            throw "Undefined symbol: " + param.nameString();
        }

        return param;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- keyword values are arbitrary script values assigned into LabelStyle fields by key
    parseLabelStyle(keywordParams: Map<string, any>): LabelStyle {
        // Script-facing keyword name -> internal LabelStyle property name.
        // The script surface is snake_case, the style object stays camelCase.
        const keywords: [string, string][] = [
            ['font_size', 'fontSize'],
            ['anchor', 'anchor'],
            ['vanchor', 'vanchor'],
            ['angle', 'angle'],
            ['text_color', 'textColor'],
            ['port_type', 'portType'],
            ['bold', 'bold'],
            ['italic', 'italic'],
        ];

        // Create the style object
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- keyed assignment of arbitrary script values into LabelStyle
        const style: { [key: string]: any } = {};
        keywords.forEach(([keyword, styleKey]) => {
            if (keywordParams.has(keyword)) {
                style[styleKey] = keywordParams.get(keyword);

                if (keyword === 'bold'){
                    style.fontWeight = keywordParams.get(keyword) === true ? 'bold' : 'regular';
                } else if (keyword === 'italic'){
                    style.fontStyle = keywordParams.get(keyword) === true ? 'italic' : 'normal';
                }

            }
        });

        return style;
    }
    
    drawPinParams(drawing: SymbolDrawingCommands,
        commandName: string,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- keyword args are untyped script values
        keywordParams: Map<string, any>,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- positional args are untyped script values spread into draw methods
        positionParams: any[], lineColor: ThemedColor, pinNameColor: ThemedColor): void {

        drawing.log('add pin', ...positionParams);

        positionParams = [...positionParams]; // Shallow copy

        const keywordDisplayPinId = 'display_id';
        const keywordDisplayPinName = 'display_name';

        let displayPinId = true;
        let displayPinName = true;

        if (keywordParams.has('pin_only')) {
            const pinOnlyVal = keywordParams.get('pin_only');
            const pinOnly = !(
                (pinOnlyVal instanceof NumericValue && pinOnlyVal.toNumber() === 0)
                || (pinOnlyVal === 0)
                || (pinOnlyVal === false)
            );
            if (pinOnly) {
                displayPinId = false;
                displayPinName = false;
            }
        }

        if (keywordParams.has(keywordDisplayPinId)) {
            const value = keywordParams.get(keywordDisplayPinId);
            displayPinId = (
                (value instanceof NumericValue && value.toNumber() === 0)
                || (value === 0)
                || (value === false)
            ) ? false: true;
        }

        if (keywordParams.has(keywordDisplayPinName)) {
            const value = keywordParams.get(keywordDisplayPinName);
            displayPinName = (
                (value instanceof NumericValue && value.toNumber() === 0)
                || (value === 0)
                || (value === false)
            ) ? false: true;
        }

        let pinNameParam: string | null = null;

        if (typeof positionParams[1] === "string") {
            // First string should be the pin name
            pinNameParam = positionParams[1] as PinTypes;

            // If this position is a string, then it must be the pin name.
            if (typeof positionParams[2] === "string") {
                positionParams = [positionParams[0], ...positionParams.slice(3)];
            } else {
                positionParams = [positionParams[0], ...positionParams.slice(2)];
            }
        }

        // create the next point
        const startX = milsToMM(positionParams[1]);
        const startY = milsToMM(positionParams[2]);
        
        if (commandName === PlaceHolderCommands.vpin) {
            const magnitude = milsToMM(positionParams[3]);
            positionParams = [
                positionParams[0],
                startX,
                startY,
                startX,
                startY.add(magnitude)
            ];
        } else if (commandName === PlaceHolderCommands.hpin) {
            const magnitude = milsToMM(positionParams[3]);
            positionParams = [
                positionParams[0],
                startX,
                startY,
                startX.add(magnitude),
                startY
            ];
        } else {
            // Convert to mils
            const [, , , endX, endY] = positionParams;
            positionParams = [
                positionParams[0],
                startX,
                startY,
                milsToMM(endX),
                milsToMM(endY)
            ]
        }

        if (positionParams[0] instanceof NumericValue){
            positionParams[0] = new PinId(positionParams[0].toNumber());
        } else if (typeof positionParams[0] === 'number' || typeof positionParams[0] === 'string') {
            positionParams[0] = new PinId(positionParams[0]);
        }

        // Use the name expanded from "{}" when the visitor recorded one
        if (positionParams[0] instanceof PinId) {
            pinNameParam = drawing.pinNameOverrides.get(
                positionParams[0].getHashValue()) ?? pinNameParam;
        }

        drawing.addPinMM(...positionParams, lineColor, displayPinId, displayPinName, pinNameParam);

        // Add a label for the pinId and pinName
        const lastAddedPin = this.drawing.pins[this.drawing.pins.length - 1];
        const [pinId, , angle] = lastAddedPin;
        const [, , , endX, endY] = positionParams;

        let pinNameAlignment = HorizontalAlign.Left;
        const offset1 = 15;
        const offset2 = 15;

        let pinNameOffsetX = milsToMM(0);
        let pinNameOffsetY = milsToMM(0);

        let pinIdOffsetX = numeric(0);
        let pinIdAlignment = HorizontalAlign.Left;

        let pinIdVAlignment = VerticalAlign.Bottom;
        let pinIdOffsetY = milsToMM(-offset2);

        const angleValue = angle.toNumber();

        let usePinIdAngle = 0;

        switch (angleValue) {
            case 0:
                pinNameAlignment = HorizontalAlign.Left;
                pinNameOffsetX = milsToMM(offset1);
                pinIdAlignment = HorizontalAlign.Right;
                pinIdOffsetX = milsToMM(-offset2);
                break;

            case 90:
                pinNameAlignment = HorizontalAlign.Right;
                pinNameOffsetX = milsToMM(0);
                pinNameOffsetY = milsToMM(offset1);

                pinIdAlignment = HorizontalAlign.Left;
                pinIdOffsetX = milsToMM(-offset2);
                pinIdOffsetY = milsToMM(-offset2);
                pinIdVAlignment = VerticalAlign.Bottom;
                usePinIdAngle = -90;
                break;

            case 180:
                pinNameAlignment = HorizontalAlign.Right;
                pinNameOffsetX = milsToMM(-offset1);
                pinIdAlignment = HorizontalAlign.Left;
                pinIdOffsetX = milsToMM(offset2);
                break;

            case 270:
                pinNameAlignment = HorizontalAlign.Left;
                pinNameOffsetX = milsToMM(0);
                pinNameOffsetY = milsToMM(-offset1);

                pinIdAlignment = HorizontalAlign.Right;
                pinIdOffsetX = milsToMM(-offset2);
                pinIdOffsetY = milsToMM(offset2);
                pinIdVAlignment = VerticalAlign.Bottom;
                usePinIdAngle = -90;
                break;
        }

        if (angleValue === 0 || angleValue === 90 || angleValue === 180 || angleValue === 270) {
            const usePinName = pinNameParam ?? "";

            // Draw the pinName
            displayPinName && usePinName !== "" && drawing.addLabel(
                endX.add(pinNameOffsetX), endY.add(pinNameOffsetY), 
                usePinName, {
                fontSize: numeric(defaultPinNameTextSize),
                anchor: pinNameAlignment,
                vanchor: VerticalAlign.Center,
                textColor: pinNameColor,
                angle: numeric(usePinIdAngle)
            }, "pin-name_*");

            const pinDisplayText = pinId.toString();

            // Draw pin Id
            displayPinId && drawing.addLabel(
                endX.add(pinIdOffsetX), endY.add(pinIdOffsetY), 
                pinDisplayText, {
                fontSize: numeric(defaultPinIdTextSize),
                anchor: pinIdAlignment,
                vanchor: pinIdVAlignment,
                textColor: lineColor,
                angle: numeric(usePinIdAngle)
            }, "pin-id_*");
        }
    }

    constructor(drawing: SymbolDrawing) {
        super();
        this.drawing = drawing;
    }

    setStyles(styles: Styles): void {
        this.styles = styles;
    }
}

export enum PlaceHolderCommands { 
    arc = 'arc',
    circle = 'circle',
    rect = 'rect',          // (x, y) with width and height
    crect = 'crect',        // Rect defined from center (x, y)
    triangle = 'triangle',

    arrow = 'arrow',

    pin = 'pin',
    hpin = 'hpin',
    vpin = 'vpin',
    hline = 'hline',
    vline = 'vline',
    line = 'line',
    label = 'label',
    path = 'path',
    lineWidth = 'line_width',
    fill = 'fill',
    lineColor = 'line_color',
    textColor = 'text_color',
    text = 'text',

    units = 'units',
    subtype = 'subtype',
    params = 'params',

    for = 'for',
    if = 'if',
    pre = 'pre',
    table = 'table',
}

/** Params drawn as the MPN label of a SymbolCustom; also used as the label id */
export const MpnLabelKeys = ['MPN', 'mpn', 'manufacturer_pn'];

/** Symbol that is generated only from pin definitions and does not have a 
 *  custom graphic to draw. */
export class SymbolCustom extends SymbolGraphic {

    pinDefinition: SymbolPinDefintion[] = [];

    bodyWidth = milsToMM(400);
    bodyHeight = milsToMM(100);

    pinLength = milsToMM(100);

    width = milsToMM(100);
    height = milsToMM(100);

    pinSpacing = milsToMM(100);

    pinTextPadding = milsToMM(5);

    pins: SymbolPinLayout[] = [];

    _cacheLeftPins: SymbolPinDefintion[] = [];
    _cacheRightPins: SymbolPinDefintion[] = [];
    _cacheTopPins: SymbolPinDefintion[] = [];
    _cacheBottomPins: SymbolPinDefintion[] = [];

    pinMaxPositions: Map<string, number>;

    constructor(pinDefinition: SymbolPinDefintion[], pinMaxPositions: Map<string, number>) {
        super();

        // define the left and right pins only for now
        this.pinDefinition = pinDefinition;

        this.pinMaxPositions = pinMaxPositions;
    }

    generateDrawing(): void {
        // Determine the size based on the definition

        const leftPins = this.getPins(SymbolPinSide.Left);
        const rightPins = this.getPins(SymbolPinSide.Right);
        const topPins = this.getPins(SymbolPinSide.Top);
        const bottomPins = this.getPins(SymbolPinSide.Bottom);

        this.drawing.clear();

        const drawing = this.drawing;
        drawing.angle = this._angle;
        drawing.flipX = this._flipX;
        drawing.flipY = this._flipY;

        const { bodyWidth, bodyHeight } = this.calculateSize();

        const defaultLineColor = this.styles?.lineColor ?? ColorScheme.PinLineColor;
        const defaultTextColor = this.styles?.textColor ?? ColorScheme.PinNameColor;
        drawing.addSetLineColor(defaultLineColor);
        drawing.addSetFillColor(ColorScheme.BodyColor);

        drawing.addSetLineWidth(numeric(5));

        const xBody = bodyWidth.half().neg();
        const yBody = bodyHeight.half().neg();

        drawing.addRectMM(xBody, yBody, bodyWidth, bodyHeight);
        this.generateDrawingPins(drawing, bodyWidth, bodyHeight,
            {
                left: leftPins, right: rightPins, top: topPins, bottom: bottomPins
            }, defaultLineColor, defaultTextColor);

        this.drawing = drawing;

        this._cacheLeftPins = leftPins;
        this._cacheRightPins = rightPins;
        this._cacheTopPins = topPins;
        this._cacheBottomPins = bottomPins;
    }

    private getPins(side: SymbolPinSide): SymbolPinDefintion[] {
        const pins = this.pinDefinition.filter(item => {
            return item.side === side;
        });

        return pins;
    }

    generateDrawingPins(drawing: SymbolDrawing,
        bodyWidthMM: NumericValue, bodyHeightMM: NumericValue,
        pins: {
            left: SymbolPinDefintion[],
            right: SymbolPinDefintion[],
            top: SymbolPinDefintion[],
            bottom: SymbolPinDefintion[],
        }, 
        defaultLineColor: string, 
        defaultPinNameColor: string = ColorScheme.PinNameColor): void {

        const {left: leftPins, right: rightPins,
            top: topPins, bottom: bottomPins} = pins;

        // Setup the pins
        const leftPinStart = bodyWidthMM.neg().half();
        const rightPinStart = bodyWidthMM.half();

        const topPinStart = bodyHeightMM.neg().half();
        const bottomPinStart = bodyHeightMM.half();

        const pinStartY = bodyHeightMM.neg().half();
        const pinStartX = bodyWidthMM.neg().half();

        const tmpPinSpacing = this.pinSpacing.toNumber();

        for (const pin of leftPins) {
            const position = pin.position;
            const pinY = pinStartY.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId, leftPinStart.sub(this.pinLength), pinY,
                leftPinStart, pinY, defaultLineColor, true, true, pin.text);

            drawing.addLabel(leftPinStart.add(milsToMM(20)),
                pinY, pin.text, {

                fontSize: numeric(CustomSymbolPinTextSize),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
            }, "pin-name_*");

            // Add the pin number
            drawing.addLabel(leftPinStart.sub(milsToMM(10)), pinY.sub(milsToMM(10)), pin.pinId.toString(), {
                fontSize: numeric(CustomSymbolPinIdSize),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Bottom,
                textColor: defaultLineColor
            }, "pin-id_*");
        }

        for (const pin of rightPins) {
            const position = pin.position;
            const pinY = pinStartY.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId, rightPinStart.add(this.pinLength), pinY,
                rightPinStart, pinY, defaultLineColor, true, true, pin.text);

            drawing.addLabel(rightPinStart.sub(milsToMM(20)), pinY, pin.text, {
                fontSize: numeric(CustomSymbolPinTextSize),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
            }, "pin-name_*");

            // Add the pin number
            drawing.addLabel(rightPinStart.add(milsToMM(10)), pinY.sub(milsToMM(10)), pin.pinId.toString(), {
                fontSize: numeric(CustomSymbolPinIdSize),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Bottom,
                textColor: defaultLineColor
            }, "pin-id_*");
        }

        for (const pin of topPins) {
            const position = pin.position;
            const pinX = pinStartX.add((position + 1) * tmpPinSpacing) // Includes the offset too

            drawing.addPinMM(pin.pinId,
                pinX, topPinStart.sub(this.pinLength),
                pinX, topPinStart, defaultLineColor, true, true, pin.text);

            drawing.addLabel(pinX, topPinStart.add(milsToMM(20)), pin.text, {
                fontSize: numeric(CustomSymbolPinTextSize),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
                angle: numeric(-90),
            }, "pin-name_*");

            // Add the pin number
            drawing.addLabel(pinX.sub(milsToMM(10)), topPinStart.sub(milsToMM(10)), pin.pinId.toString(), {
                fontSize: numeric(CustomSymbolPinIdSize),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Bottom,
                textColor: defaultLineColor,
                angle: numeric(-90),
            }, "pin-id_*");
        }

        for (const pin of bottomPins) {
            const position = pin.position;
            const pinX = pinStartX.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId,
                pinX, bottomPinStart.add(this.pinLength),
                pinX, bottomPinStart, defaultLineColor, true, true, pin.text);

            drawing.addLabel(pinX, bottomPinStart.sub(milsToMM(20)), pin.text, {
                fontSize: numeric(CustomSymbolPinTextSize),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
                angle: numeric(-90),
            }, "pin-name_*");

            // Add the pin number
            drawing.addLabel(pinX.sub(milsToMM(10)), bottomPinStart.add(milsToMM(10)), pin.pinId.toString(), {
                fontSize: numeric(CustomSymbolPinIdSize),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Bottom,
                textColor: defaultLineColor,
                angle: numeric(-90)
            }, "pin-id_*");
        } 

        const refdesPlacement = this.getLabelPlacement(drawing,
            ParamKeys.RefdesOffsetX, ParamKeys.RefdesOffsetY,
            ParamKeys.RefdesAnchor, ParamKeys.RefdesAngle);

        const instanceName = drawing.variables.get('refdes');
        instanceName && this.addPlacedLabel(drawing,
            bodyWidthMM.neg().half().add(refdesPlacement.offsetX),
            bodyHeightMM.neg().half().sub(milsToMM(20)).add(refdesPlacement.offsetY),
            instanceName, {
            fontSize: numeric(CustomSymbolRefDesSize),
            anchor: refdesPlacement.anchor,
            angle: refdesPlacement.angle,
        }, "refdes");

        const mpnPlacement = this.getLabelPlacement(drawing,
            ParamKeys.MpnOffsetX, ParamKeys.MpnOffsetY,
            ParamKeys.MpnAnchor, ParamKeys.MpnAngle);

        MpnLabelKeys.some(key => {
            const labelValue = drawing.variables.get(key);
            if (labelValue !== undefined){
                this.addPlacedLabel(drawing,
                    bodyWidthMM.neg().half().add(mpnPlacement.offsetX),
                    bodyHeightMM.half().add(milsToMM(20)).add(mpnPlacement.offsetY),
                    labelValue, {
                    fontSize: numeric(CustomSymbolParamTextSize),
                    anchor: mpnPlacement.anchor,
                    angle: mpnPlacement.angle,
                    vanchor: VerticalAlign.Top,
                }, key);
            }
        });
    }

    /** Adds a label whose bounds follow its angle. */
    private addPlacedLabel(drawing: SymbolDrawing, x: NumericValue, y: NumericValue,
        text: string, style: LabelStyle, name: string): void {
        const { angle = numeric(0) } = style;
        const label = Geometry.label(name, x, y, text, style);
        drawing.items.push(label.rotateBounds(angle.toNumber()));
    }

    /** Reads the offset (mils, returned in mm), anchor and angle params of a label. */
    private getLabelPlacement(drawing: SymbolDrawing, offsetXKey: ParamKeys,
        offsetYKey: ParamKeys, anchorKey: ParamKeys, angleKey: ParamKeys):
        { offsetX: NumericValue, offsetY: NumericValue, anchor: HorizontalAlign,
            angle: NumericValue } {

        const { variables } = drawing;

        const getOffset = (key: ParamKeys): NumericValue => {
            const value = variables.get(key) ?? numeric(0);
            if (!(value instanceof NumericValue)) {
                throw new RuntimeExecutionError(`Invalid ${key}, expected a numeric value`);
            }
            return milsToMM(value);
        };

        const anchor = variables.get(anchorKey) ?? HorizontalAlign.Left;
        if (!isHorizontalAlign(anchor)) {
            throw new RuntimeExecutionError(
                `Invalid ${anchorKey}, expected "left", "center" or "right"`);
        }

        const angleParam = variables.get(angleKey) ?? numeric(0);
        if (!isRightAngle(angleParam)) {
            throw new RuntimeExecutionError(
                `Invalid ${angleKey}, expected a multiple of 90`);
        }

        // Use -90, 0, 90 or 180, so that drawLabels detects upside-down text
        const turn = ((angleParam.toNumber() % 360) + 360) % 360;
        const angle = numeric(turn === 270 ? -90 : turn);

        return { offsetX: getOffset(offsetXKey), offsetY: getOffset(offsetYKey), anchor, angle };
    }

    calculateSize(): {
        bodyWidth: NumericValue,
        bodyHeight: NumericValue,
        width: NumericValue,
        height: NumericValue
    } {
        // This width also includes the pin length
        const tmpPinSpacing = this.pinSpacing.toNumber();
        const tmpPinLength = this.pinLength.toNumber();

        const maxTopPins = this.pinMaxPositions.get(SymbolPinSide.Top) as number;
        const maxBottomPins = this.pinMaxPositions.get(SymbolPinSide.Bottom) as number;
        const maxLeftPins = this.pinMaxPositions.get(SymbolPinSide.Left) as number;
        const maxRightPins = this.pinMaxPositions.get(SymbolPinSide.Right) as number;

        const bodyWidthFromPins = numeric(
            (1 + Math.max(maxTopPins, maxBottomPins)) * tmpPinSpacing
        );

        const bodyWidth = Math.max(bodyWidthFromPins.toNumber(),
            this.bodyWidth.toNumber());

        let tmpBodyHeight = 0;

        if (maxLeftPins === 0 && maxRightPins === 0){
            tmpBodyHeight = 3;
        } else {
            tmpBodyHeight = (1 + Math.max(maxLeftPins, maxRightPins));
        }

        const bodyHeight = Math.max(
            tmpBodyHeight * tmpPinSpacing,
            this.bodyHeight.toNumber()
        );

        const useHeight = bodyHeight
            + ((this._cacheTopPins.length > 0) ? tmpPinLength : 0)
            + ((this._cacheBottomPins.length > 0) ? tmpPinLength : 0);

        const useWidth = bodyWidth
            + ((this._cacheLeftPins.length > 0) ? tmpPinLength : 0)
            + ((this._cacheRightPins.length > 0) ? tmpPinLength : 0);

        this.width = numeric(useWidth);
        this.height = numeric(useHeight);
        
        return {
            bodyWidth: numeric(bodyWidth), 
            bodyHeight: numeric(bodyHeight),
            width: this.width, 
            height: this.height
        }
    }

}

export class SymbolCustomModule extends SymbolCustom {

    pinLength = milsToMM(0);

    portWidth = milsToMM(100);
    portHeight = milsToMM(50);

    generateDrawingPins(drawing: SymbolDrawing,
        bodyWidthMM: NumericValue, bodyHeightMM: NumericValue,
        pins: {
            left: SymbolPinDefintion[],
            right: SymbolPinDefintion[],
            top: SymbolPinDefintion[],
            bottom: SymbolPinDefintion[],
        }, 
        defaultLineColor: string, 
        defaultPinNameColor: string = ColorScheme.PinNameColor): void {

        // Values should already be in mm

        // Setup the pins
        const leftPinStart = bodyWidthMM.neg().half();
        const rightPinStart = bodyWidthMM.half();

        const topPinStart = bodyHeightMM.neg().half();
        const bottomPinStart = bodyHeightMM.half();

        const pinStartY = bodyHeightMM.neg().half();
        const pinStartX = bodyWidthMM.neg().half();

        const tmpPinSpacing = this.pinSpacing.toNumber();

        const {left: leftPins, right: rightPins, 
            top: topPins, bottom: bottomPins} = pins;
        
        leftPins.forEach(pin => {
            const position = pin.position;
            const pinY = pinStartY.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId, leftPinStart.sub(this.pinLength), pinY,
                leftPinStart, pinY, defaultLineColor, true, true, pin.text);

            drawing.addModulePort(leftPinStart, pinY, this.portWidth, this.portHeight, pin.pinType);

            drawing.addLabel(leftPinStart.add(this.portWidth).add(milsToMM(20)), pinY, pin.text, {
                fontSize: numeric(40),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
            }, "pin-name_*");
        });

        rightPins.forEach(pin => {
            const position = pin.position;
            const pinY = pinStartY.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId, rightPinStart.add(this.pinLength), pinY,
                rightPinStart, pinY, defaultLineColor, true, true, pin.text);

            drawing.addModulePort(rightPinStart, pinY, this.portWidth, this.portHeight, pin.pinType, -1);

            drawing.addLabel(rightPinStart.sub(this.portWidth).sub(milsToMM(20)), pinY, pin.text, {
                fontSize: numeric(40),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
            }, "pin-name_*");
        });

        topPins.forEach(pin => {
            const position = pin.position;
            const pinX = pinStartX.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId,
                pinX, topPinStart.sub(this.pinLength),
                pinX, topPinStart, defaultLineColor, true, true, pin.text);

            drawing.addModulePort(pinX, topPinStart, this.portWidth, this.portHeight, pin.pinType, 1, 90);

            drawing.addLabel(pinX, topPinStart.add(this.portWidth).add(milsToMM(20)), pin.text, {
                fontSize: numeric(40),
                anchor: HorizontalAlign.Right,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
                angle: numeric(-90),
            }, "pin-name_*");
        });

        bottomPins.forEach(pin => {
            const position = pin.position;
            const pinX = pinStartX.add((position + 1) * tmpPinSpacing) // Includes the offset too
            drawing.addPinMM(pin.pinId,
                pinX, bottomPinStart,
                pinX, bottomPinStart.sub(this.pinLength), defaultLineColor, true, true, pin.text);

            drawing.addModulePort(pinX, bottomPinStart, this.portWidth, this.portHeight, pin.pinType, 1, -90);

            drawing.addLabel(pinX, bottomPinStart.sub(this.portWidth).sub(milsToMM(20)), pin.text, {
                fontSize: numeric(40),
                anchor: HorizontalAlign.Left,
                vanchor: VerticalAlign.Center,
                textColor: defaultPinNameColor,
                angle: numeric(-90),
            }, "pin-name_*");
        });

    }

}

/** Base class for that provides methods to draw the graphical symbol
 *  on the canvas.
 */
export class SymbolDrawing {

    items: (Feature | GeometryProp)[] = [];

    // pinId, feature, angle
    pins: PinRenderInfo[] = [];

    angle = 0;

    flipX = 0;
    flipY = 0;

    mainOrigin:[x: NumericValue, y:NumericValue] = [numeric(0), numeric(0)];

    logger: Logger = null;

    // Stores values that will be used to populate/fill up fields
    // in the graphic object.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- values are filled from arbitrary script expressions and read as strings/numbers/colors by command callbacks
    variables: Map<string, any> = new Map();

    clear(): void {
        this.items = [];
        this.pins = [];
    }

    log(...params: unknown[]): void {
        this.logger && this.logger.add(params.join(' '));
    }

    addLine(startX: NumericValue, startY: NumericValue, 
        endX: NumericValue, endY: NumericValue): SymbolDrawing {
        
        startX = milsToMM(startX);
        startY = milsToMM(startY);
        endX = milsToMM(endX);
        endY = milsToMM(endY);
        
        this.items.push(
            Geometry.segment([startX, startY], [endX, endY])
        );

        return this;
    }

    addPinMM(pinId: PinId, startXMM: NumericValue, startYMM: NumericValue,
        endXMM: NumericValue, endYMM: NumericValue, lineColor: ThemedColor,
        displayId = true, displayName = true, pinName: string | null = null): SymbolDrawing {
        // Values should be in mm

        // Determine the pin angle based on vector with start point 
        // going to end point. The angle is relative to the x-axis. 
        //             270 
        //     180 -- start --> 0
        //             90

        let angle = 0;

        const tmpStartXMM = startXMM.toNumber();
        const tmpEndXMM = endXMM.toNumber();

        const tmpStartYMM = startYMM.toNumber();
        const tmpEndYMM = endYMM.toNumber();

        if (tmpStartXMM === tmpEndXMM) {
            if (tmpStartYMM > tmpEndYMM) {
                angle = 270;
            } else if (tmpStartYMM < tmpEndYMM) {
                angle = 90;
            }
        } else {
            if (tmpStartXMM < tmpEndXMM) {
                angle = 0;
            } else if (tmpStartXMM > tmpEndXMM) {
                angle = 180;
            }
        }

        this.pins.push([
            pinId,
            Geometry.segment([startXMM, startYMM], [endXMM, endYMM]),
            numeric(angle),
            lineColor,
            displayId,
            displayName,
            pinName
        ]);

        return this;
    }

    addVLine(startX: NumericValue, startY: NumericValue, value: NumericValue): SymbolDrawing {
        startX = milsToMM(startX);
        startY = milsToMM(startY);
        value = milsToMM(value);

        this.items.push(
            Geometry.segment([startX, startY], [startX, startY.add(value)])
        );
        return this;
    }

    addHLine(startX: NumericValue, startY: NumericValue, value: NumericValue): SymbolDrawing {
        startX = milsToMM(startX);
        startY = milsToMM(startY);
        value = milsToMM(value);

        this.items.push(
            Geometry.segment([startX, startY], [startX.add(value), startY])
        );
        return this;
    }

    addRect(x: NumericValue, y: NumericValue,
        width: NumericValue, height: NumericValue): SymbolDrawing {

        return this.addRectMM(
            milsToMM(x), milsToMM(y),
            milsToMM(width), milsToMM(height)
        );
    }

    addRectMM(x: NumericValue, y: NumericValue,
        width: NumericValue, height: NumericValue): SymbolDrawing {

        const x2 = x.add(width);
        const y2 = y.add(height);

        this.items.push(
            Geometry.polygon([
                [x, y],
                [x2, y],
                [x2, y2],
                [x, y2],
                [x, y]
            ])
        );

        return this;
    }

    addTriangle(startX: NumericValue, startY: NumericValue,
        endX: NumericValue, endY: NumericValue, width: NumericValue): SymbolDrawing {

        startX = milsToMM(startX);
        startY = milsToMM(startY);
        endX = milsToMM(endX);
        endY = milsToMM(endY);

        width = milsToMM(width);

        const line = Geometry.line(
            startX, startY,
            endX, endY);

        const normLine = line.norm;
        const dx1 = numeric(normLine.x).mul(width).half();
        const dy1 = numeric(normLine.y).mul(width).half();
        const dx2 = numeric(normLine.x).mul(width.neg()).half();
        const dy2 = numeric(normLine.y).mul(width.neg()).half();

        this.items.push(
            Geometry.polygon([
                [dx1.add(startX), dy1.add(startY)],
                [dx2.add(startX), dy2.add(startY)],
                [endX, endY],
                [dx1.add(startX), dy1.add(startY)],
            ])
        );

        return this;
    }

    addArrow(startX: NumericValue, startY: NumericValue, endX: NumericValue, endY: NumericValue, 
        arrowLength = numeric(25), arrowWidth = numeric(25)): SymbolDrawing {
        startX = milsToMM(startX);
        startY = milsToMM(startY);
        endX = milsToMM(endX);
        endY = milsToMM(endY);
        arrowLength = milsToMM(arrowLength);
        arrowWidth = milsToMM(arrowWidth);

        // Compute unit direction vector from start to end
        const dxNum = endX.sub(startX).toNumber();
        const dyNum = endY.sub(startY).toNumber();
        const len = Math.sqrt(dxNum * dxNum + dyNum * dyNum);
        const unitDx = numeric(dxNum / len);
        const unitDy = numeric(dyNum / len);

        // Base of arrowhead: end point moved back by arrowLength along direction
        const arrowBaseX = endX.sub(unitDx.mul(arrowLength));
        const arrowBaseY = endY.sub(unitDy.mul(arrowLength));

        // Draw shaft line from start to arrowhead base
        this.items.push(
            Geometry.segment([startX, startY], [arrowBaseX, arrowBaseY])
        );

        // Perpendicular unit vector for spreading the arrowhead base
        const perpX = numeric(-unitDy.toNumber());
        const perpY = numeric(unitDx.toNumber());

        const dx1 = perpX.mul(arrowWidth).half();
        const dy1 = perpY.mul(arrowWidth).half();
        const dx2 = perpX.mul(arrowWidth.neg()).half();
        const dy2 = perpY.mul(arrowWidth.neg()).half();

        this.items.push(
            Geometry.polygon([
                [dx1.add(arrowBaseX), dy1.add(arrowBaseY)],
                [dx2.add(arrowBaseX), dy2.add(arrowBaseY)],
                [endX, endY],
                [dx1.add(arrowBaseX), dy1.add(arrowBaseY)],
            ])
        );

        return this;
    }

    // addRect2(x: NumericValue, y: NumericValue, x2: NumericValue, y2: NumericValue): SymbolDrawing {
    //     this.items.push(
    //         Geometry.polygon([
    //             [x, y],
    //             [x2, y],
    //             [x2, y2],
    //             [x, y2],
    //             [x, y]
    //         ])
    //     );

    //     return this;
    // }

    addLabel(x: NumericValue, y: NumericValue, textValue: string, 
        style: LabelStyle, name: string | null = null): SymbolDrawing {
        
        this.items.push(
            Geometry.label(name, x, y, textValue, style)
        );
        return this;
    }

    // Takes x and y in mils.
    addLabelMils(x: NumericValue, y: NumericValue, textValue: string,
        style: LabelStyle, name: string | null = null): SymbolDrawing {
        return this.addLabel(milsToMM(x), milsToMM(y), textValue, style, name);
    }

    addTextbox(x: NumericValue, y: NumericValue, textValue: string, style: LabelStyle): SymbolDrawing {
        x = milsToMM(x);
        y = milsToMM(y);

        this.items.push(
            Geometry.textbox(null, x, y, textValue, style)
        );

        return this;
    }

    addModulePort(x: NumericValue, y: NumericValue, width: NumericValue, height: NumericValue,
        portType = PinTypes.Passive, scaleX=1, angle=0): SymbolDrawing {

        // y will be the vertical center of the port
        const height2 = height.half();

        let path: [x: NumericValue, y: NumericValue][] = [];
        const arrowSize = milsToMM(30);

        if (portType === PinTypes.Passive || portType === PinTypes.Any) {
            path = [
                [numeric(0),    height2.neg()],
                [width,         height2.neg()],
                [width,         height2],
                [numeric(0),    height2],
                [numeric(0),    height2.neg()]
            ];
        } else if (portType === PinTypes.Output) {
            path = [
                [arrowSize,     height2.neg()],
                [width,         height2.neg()],
                [width,         height2],
                [arrowSize,     height2],
                [numeric(0),    numeric(0)],
                [arrowSize,     height2.neg()]
            ];
        } else if (portType === PinTypes.Input) {
            path = [
                [numeric(0),            height2.neg()],
                [width.sub(arrowSize),  height2.neg()],
                [width,                 numeric(0)],
                [width.sub(arrowSize),  height2],
                [numeric(0),            height2],
                [numeric(0),            height2.neg()],
            ];
        } else if (portType === PinTypes.IO) {
            path = [
                [arrowSize,             height2.neg()],
                [width.sub(arrowSize),  height2.neg()],
                [width,                 numeric(0)],
                [width.sub(arrowSize),  height2],
                [arrowSize,             height2],
                [numeric(0),            numeric(0)],
                [arrowSize,             height2.neg()],
            ];
        }

        path = path.map(point => {
            return [
                x.add(point[0].mul(scaleX)),
                y.add(point[1])
            ];
        });

        const polygon = Geometry.polygon(path)
            .rotate(angle * Math.PI / 180, Geometry.point(x, y))

        this.items.push(polygon);
        return this;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- path parts are mixed strings/numbers/references reduced at runtime
    addPath(...pathParts: any): SymbolDrawing {
        const parts = pathParts.reduce((accum, tmp) => {
            if (typeof tmp === "string") {
                accum = accum.concat(tmp.split(" "));
            } else if (typeof tmp === "number") {
                accum.push(numeric(tmp));
            } else {
                if (tmp === undefined){
                    throw "Invalid path parameters";
                }
                accum.push(tmp);
            }
            return accum;
        }, [] as (NumericValue | string)[]);

        const geomObjects = [];
        let currentObj: [x: NumericValue, y: NumericValue][] = null;

        let currentX = numeric(0);
        let currentY = numeric(0);

        for (let i = 0; i < parts.length; i++) {
            const command = parts[i];
            if (command === 'M') {
                // Start a new object
                if (currentObj !== null) {
                    geomObjects.push(currentObj);
                }

                const x = milsToMM(parts[i + 1]);
                const y = milsToMM(parts[i + 2]);

                currentObj = [[x, y]];

                i += 2;

                currentX = x;
                currentY = y;

            } else if (command === 'L') {
                const x = milsToMM(parts[i + 1]);
                const y = milsToMM(parts[i + 2]);
                currentObj.push([x, y]);

                i += 2;

                currentX = x;
                currentY = y;

            } else if (command === 'Z'){
                // Return back to first point in path
                const firstPoint = currentObj[0];
                currentObj.push(firstPoint);

                currentX = firstPoint[0];
                currentY = firstPoint[1];
            
            } else if (command === 'm'){
                // Close previous
                if (currentObj !== null) {
                    geomObjects.push(currentObj);
                }

                // Move relative to current point
                currentX = currentX.add(milsToMM(parts[i+1]));
                currentY = currentY.add(milsToMM(parts[i+2]));

                currentObj = [[currentX, currentY]];
                i += 2;
            
            } else if (command === 'l'){
                currentX = currentX.add(milsToMM(parts[i + 1]));
                currentY = currentY.add(milsToMM(parts[i + 2]));
                currentObj.push([currentX, currentY]);

                i += 2;
            } else {
                throw `Unsupported path command: ${command}`;
            }
        }

        if (currentObj !== null){
            geomObjects.push(currentObj);
            currentObj = null;
        }

        geomObjects.forEach(coords => {
            const [first] = coords;
            const last = coords[coords.length - 1];

            if (coords.length > 1){
                if (first[0] === last[0] && first[1] === last[1]){
                    // If both are the same, then this is a polygon
                    this.items.push(Geometry.polygon(coords));
                } else {
                    this.items.push(Geometry.multiline(coords));
                }
            }
        });

        return this;
    }

    addSetLineWidth(value: NumericValue): SymbolDrawing {
        value = milsToMM(value);
        this.items.push(new GeometryProp('lineWidth', value));
        return this;
    }

    addSetLineColor(value: ThemedColor): SymbolDrawing {
        this.items.push(new GeometryProp('lineColor', value));
        return this;
    }

    addSetTextColor(value: ThemedColor): SymbolDrawing {
        this.items.push(new GeometryProp('textColor', value));
        return this;
    }

    addSetFillColor(value: ThemedColor): SymbolDrawing {
        this.items.push(new GeometryProp('fillColor', value));
        return this;
    }

    addArc(x: NumericValue, y: NumericValue, radius: NumericValue, 
        startAngle: NumericValue, endAngle: NumericValue): SymbolDrawing {

        x = milsToMM(x);
        y = milsToMM(y);
        radius = milsToMM(radius);

        // Angles in degrees, convert to radians
        startAngle = startAngle.mul(Math.PI).div(180);
        endAngle = endAngle.mul(Math.PI).div(180);

        const sweep = startAngle < endAngle;
        
        this.items.push(
            Geometry.arc([x, y], radius, startAngle, endAngle, sweep));

        return this;
    }

    addCircle(x: NumericValue, y: NumericValue, radius: NumericValue): SymbolDrawing {
        x = milsToMM(x);
        y = milsToMM(y);
        radius = milsToMM(radius);

        this.items.push(Geometry.circle([x,y], radius));
        return this;
    }

    addSetUnits(value: string): SymbolDrawing {
        this.items.push(new GeometryProp('units', value));
        return this;
    }

    getPaths(): DrawItem[] {

        let currentFill: ThemedColor = "#fff";
        let currentLineWidth = numeric(1);
        let currentLineColor: ThemedColor = '#333';

        const pathItems: DrawItem[] = [];

        this.items.forEach(item => {
            if (!(item instanceof Textbox)){
                if (item instanceof GeometryProp){
                    if (item.name === 'lineWidth'){
                        currentLineWidth = item.value as NumericValue;
                    } else if (item.name === 'lineColor'){
                        currentLineColor = item.value as ThemedColor;
                    } else if (item.name === 'fillColor'){
                        currentFill = item.value as ThemedColor;
                    }
                } else {
                    const tmpResult = Geometry.groupOrient([item], this.angle,
                        this.flipX, this.flipY, this.mainOrigin);

                    const transformed = tmpResult[0];

                    if (transformed instanceof Flatten.Circle) {
                        pathItems.push({
                            kind: 'circle',
                            cx: transformed.center.x,
                            cy: transformed.center.y,
                            radius: transformed.r,
                            lineWidth: currentLineWidth,
                            lineColor: currentLineColor,
                            fillColor: currentFill,
                        });
                    } else {
                        const { path, isClosedPolygon } =
                            this.featuresToPath(tmpResult, this.flipX, this.flipY);

                        pathItems.push({
                            kind: 'path',
                            path: path,
                            lineWidth: currentLineWidth,
                            lineColor: currentLineColor,
                            fillColor: isClosedPolygon ? currentFill : 'none',
                            isClosedPolygon,
                        });
                    }
                }
            }
        });

        return pathItems;
    }

    getPinsPath(): { path: string, lineColor: ThemedColor }[] {
        return this.pins.map(item => {
            const features = Geometry.groupOrient([item[1]], this.angle,
                this.flipX, this.flipY, this.mainOrigin);
            const { path } = this.featuresToPath(features, this.flipX, this.flipY);
            return {
                path,
                lineColor: item[3],
            }
        });
    }

    getLabels(): Textbox[] {
        return this.items.filter(item => item instanceof Textbox) as Textbox[];
    }

    private featuresToPath(items: Feature[], flipX: number, flipY: number): 
        {path: string, isClosedPolygon: boolean} {
        return Geometry.featuresToPath(items, flipX, flipY);
    }

    getBoundingBox(excludeLabels = false): {
        width: number, height: number,
        start: SimplePoint, end: SimplePoint
    } {
        // If excludeLabels is true, then do not add labels to the list
        // of items to measure the boundaries.

        const pinFeatures = this.pins.map(pin => {
            return pin[1];
        });

        const drawingFeatures = this.items.reduce((accum, item) => {
            if (!excludeLabels || (excludeLabels && !(item instanceof Textbox && item.label))) {
                if (!(item instanceof GeometryProp)) {
                    accum.push(item);
                }
            }

            return accum;

        }, [] as Feature[]);

        let features = [...drawingFeatures, ...pinFeatures];
        features = Geometry.groupOrient(features, this.angle,
            this.flipX, this.flipY, this.mainOrigin);

        return Geometry.groupBounds(features);
    }

    getPinPosition(pinId: PinId): 
        { 
            start: [x: NumericValue, y: NumericValue], 
            end: [x: NumericValue, y: NumericValue], 
            angle: NumericValue 
        } {
        const pin = this.pins.find(item => {
            return item[0].equals(pinId);
        });

        if (pin) {
            const [, feature, angle] = pin;

            // Apply angle, then flip to feature
            const tmpFeature = Geometry.orient(feature, this.angle,
                this.flipX, this.flipY, this.mainOrigin);
            const coords = Geometry.getCoords(tmpFeature);

            return {
                start: coords[0],
                end: coords[1],
                angle,
            }
        }

        return null;
    }
}

export type GraphicExprCommand = [commandName: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- positional args are untyped script values spread into draw methods
    positionParams: any[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- keyword args are untyped script values
    keywordParams: Map<string, any>,
    ctx: ParserRuleContext
];

/** Stores a list of instructions/commands that will call the drawing 
 *  methods in the base symbol drawing class.
 */
export class SymbolDrawingCommands extends SymbolDrawing {

    id = "";
    protected commands: GraphicExprCommand[] = [];

    paramIds: string[] = [];    // For component reference when executing
                                // graphic commands
    
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- variable values are untyped script values (see SymbolDrawing.variables)
    callback: (variables: Map<string, any>, dataKeys: boolean) => GraphicExprCommand[];

    postCallback: null | ((commands: GraphicExprCommand[], variables: Map<string, any>) => GraphicExprCommand[]) = null;

    // Pin names expanded from "{}", keyed by PinId hash value
    pinNameOverrides: Map<string, string> = new Map();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- variable values are untyped script values (see SymbolDrawing.variables)
    constructor(callback: (variables: Map<string, any>, dataKeys:boolean) => GraphicExprCommand[]){
        super();
        this.callback = callback;

        // this.commands = commands;
        this.id = Math.random().toString().slice(2);
    }

    private runCommands(dataKeysOnly: boolean): void {
        this.commands = this.callback(this.variables, dataKeysOnly);

        if (this.postCallback !== null) {
            this.commands = this.postCallback(this.commands, this.variables);
        }
    }

    // If dataKeysOnly is true, only data related graphic exprs are parsed (i.e.
    // subtype, params, etc.)
    getCommands(dataKeysOnly = false): GraphicExprCommand[] {
        this.runCommands(dataKeysOnly);
        return this.commands;
    }

    /** Returns the value of the last `subtype` command, or null if none is set. */
    getGraphicSubtype(): string | null {
        const result = this.getGraphicCommandValue(PlaceHolderCommands.subtype);
        if (result !== null) {
            const value = result[1][0];
            if (typeof value !== 'string') {
                throw new RuntimeExecutionError(
                    "Graphic subtype must be a string");
            }
            return value;
        }

        return null;
    }

    getGraphicParamsCommand(): ParamMap | null {
        const result = this.getGraphicCommandValue(PlaceHolderCommands.params);
        if (result !== null) {
            const value = result[2];
            if (value instanceof Map) {
                return value;
            }

            throw new RuntimeExecutionError(
                "Graphic params not properly defined");
        }

        return result;
    }

    getGraphicCommandValue(key: string): GraphicExprCommand | null {
        let result: GraphicExprCommand | null = null;
        for (const item of this.getCommands(true)) {
            if (item[0] === key) {
                result = item;
            }
        }
        return result;
    }

    clone(): SymbolDrawingCommands {
        const cloned = new SymbolDrawingCommands(this.callback);
        cloned.variables = this.variables;
        // Shared by reference so component copies keep the expanded labels
        cloned.pinNameOverrides = this.pinNameOverrides;
        return cloned;
    }

    /** Returns true if both symbol drawing commands are equivalent */
    eq(other: SymbolDrawingCommands): boolean {
        return this.callback === other.callback;
    }
}

export type SimplePoint = [x: number, y: number];

type SymbolPinLayout = {
    pinId: number,
    angle: number,
    text: string,
    start: {
        x: number, y: number
    },
    end: {
        x: number, y: number
    }
}

export type SymbolPinDefintion = {
    side: string,
    pinId: PinId,
    text: string, // Display value at the pin
    position: number,
    pinType: PinTypes,
}

export type PinRenderInfo =
    [PinId, Feature, angle: NumericValue, lineColor: ThemedColor, 
        displayId: boolean, displayName: boolean, pinName: string | null];