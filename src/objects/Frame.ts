/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FrameType } from "../globals.js";

/** Frame class to hold frame parameters */
export class Frame {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- frame parameters are read as typed values (NumericValue, FramePlotDirection, ClassComponent, strings) by render/KiCad code outside this file; unknown breaks those consumers
    parameters: Map<string, any> = new Map();
    frameId: number;
    frameType: FrameType;
    sourceLine: number | null = null;
    sourceFile: string | null = null;

    _parentPlaceDefault = true;

    constructor(frameId: number, frameType = FrameType.Frame) {
        this.frameId = frameId;
        this.frameType = frameType;
    }
}

export enum FixedFrameIds {
    BaseFrame = -1,
    FrameIdNotUsed = -2
}

export enum FrameParamKeys {
    Title = 'title',
    Direction = 'direction',
    Padding = 'padding',
    Border = 'border',

    Width = 'width',
    Height = 'height',

    PaperSize = 'paper_size',

    // Same parameter is used in 'document' and 'sheet(frame)' objects
    SheetType = 'sheet_type',

    // Document level only: see RefdesMode
    RefdesAssignment = 'refdes_assignment',

    // Grid that is displayed
    GridStyle = "grid_style",  // "none", "dots"
    GridColor = "grid_color",

    BackgroundColor = 'background_color',
    LineColor = 'line_color',
    LineWidth = 'line_width',
    
    FillColor = 'fill_color',

    TextColor = 'text_color',

    WireColor = 'wire_color',
    WireWidth = 'wire_width',
    JunctionSize = 'junction_size',

    BusWireWidth = 'bus_wire_width',
    BusJunctionSize = 'bus_junction_size',

    TitleAlign = 'title_align',

    HorizontalAlign = 'align',
    VerticalAlign = 'valign',
    FontSize = 'font_size',
    Bold = 'bold',
    Italic = 'italic',
    Color = 'color',

    SheetNumber = 'sheet_number',   // Current sheet number
    SheetTotal = 'sheet_total',     // Total number of sheets

    PlaceDefault = 'place_default', // Default `place` state for components in the frame

    Revision = 'revision',
    Date = 'date',
}

/** Identifiers accepted after the optional title in a frame header. */
export const FrameModifiers = ['row', 'column', 'layout'];

export enum FramePlotDirection {
    Row = 'row',
    Column = 'column',
}