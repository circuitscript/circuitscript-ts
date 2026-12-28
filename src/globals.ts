/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { numeric } from "./objects/NumericValue.js";

// Delimiter should not include chars that can be in instance name 
// or in variable names.
export const Delimiter1 = '-';
export const DoubleDelimiter1 = `${Delimiter1}${Delimiter1}`;

// Root/starting namespace
export const BaseNamespace = `${DoubleDelimiter1}.`;

export const RefdesFileSuffix = '.refdes.json';

export enum GlobalNames {
    __root = `${DoubleDelimiter1}root`,
    symbol = 'symbol',
}

export const NoNetText = 'NO_NET';

// Prefix for auto-generated net names (e.g. NET-1)
export const GeneratedNetPrefix = `NET${Delimiter1}`;

// Max attempts to find an unused name when renaming a colliding generated net
export const DefaultMaxNetRenameAttempts = 5000;

export enum ParamKeys {
    priority = 'priority',
    net_name = 'net_name',

    /** @deprecated */
    net_type = 'net_type',

    flip = 'flip',
    flipX = 'flipx',
    flipY = 'flipy',
    angle = 'angle',

    FollowWireOrientation = 'follow_wire_orientation',
    SkipDefaultPin = 'skip_default_pin',
    RefdesPrefix = 'refdes_prefix',

    RefdesOffsetX = 'refdes_offsetx',
    RefdesOffsetY = 'refdes_offsety',
    RefdesAnchor = 'refdes_anchor',
    RefdesAngle = 'refdes_angle',
    MpnOffsetX = 'mpn_offsetx',
    MpnOffsetY = 'mpn_offsety',
    MpnAnchor = 'mpn_anchor',
    MpnAngle = 'mpn_angle',
}

/** Params that only place the refdes and MPN labels within a symbol */
export const LabelPlacementParams: string[] = [
    ParamKeys.RefdesOffsetX, ParamKeys.RefdesOffsetY, ParamKeys.RefdesAnchor,
    ParamKeys.RefdesAngle,
    ParamKeys.MpnOffsetX, ParamKeys.MpnOffsetY, ParamKeys.MpnAnchor,
    ParamKeys.MpnAngle,
];

export enum LayoutDirection {
    RIGHT = "RIGHT",     // A --> B
    LEFT = "LEFT",       // B <-- A
}

export enum SymbolPinSide {
    Left = "left",
    Right = "right",

    Top = "top",

    Bottom = "bottom"
}

// Validate side key
export const ValidPinSides: string[] = [
    SymbolPinSide.Left, SymbolPinSide.Right, SymbolPinSide.Top, SymbolPinSide.Bottom];

export enum LengthUnit {
    mm = 'mm',
    mils = 'mils',
    px = 'px',
}

export enum WireAutoDirection {
    Auto = 'auto',
    Auto_ = 'auto_',
}

export const MilsToMM = 0.0254;
export const MMToPx = 3.779276;

export const MMToPt = 2.8346456693;
export const PxToMM = 0.2645833;

export const portWidth = 20;
export const portHeight = 2;

export const defaultGridSizeUnits = numeric(MilsToMM).mul(100).toNumber();

export const defaultZoomScale = 2.5; // Convert language units into output units

// Re-size fonts based on a custom defined scale.
// A font size of 10 (before applying scale), should fit around 50 mils
export const fontDisplayScale = 0.032;

// Values are in Mils.
export const Defaults = {
    WireLineWidth:  numeric(6),
    JunctionSize: numeric(20),
    
    BusWireLineWidth:  numeric(18),
    BusJunctionSize: numeric(40),

    LineWidth:      numeric(5),
}

export const defaultSymbolLineWidth = numeric(MilsToMM).mul(6).toNumber();

export const defaultPinNameTextSize = 40;
export const defaultPinIdTextSize = 30;

export const defaultPageMarginMM = 10;

export const defaultPageSpacingMM = 10;

export const CustomSymbolPinTextSize = defaultPinNameTextSize;
export const CustomSymbolPinIdSize = defaultPinIdTextSize;
export const CustomSymbolRefDesSize = 50;
export const CustomSymbolParamTextSize = 40;

export const defaultFrameTitleTextSize = 60;

// For now default is in mm?
export const displayUnits = LengthUnit.mils;

export const defaultFont = 'Arial';
export const defaultFontBold = 'Arial';

export const defaultFontSize = 10;

export const junctionSize = numeric(MilsToMM).mul(20);

export const busJunctionSize = numeric(MilsToMM).mul(40);

export const PortArrowSize = MilsToMM * 50;
export const PortPaddingHorizontal = MilsToMM * 10;
export const PortPaddingVertical = MilsToMM * 10;

export const ColorScheme = {
    BodyColor: 'rgb(255, 255, 255)',
    JunctionColor: 'rgb(0, 132, 0)',
    WireColor: 'rgb(0, 132, 0)',
    BusWireColor: 'rgb(0,0,250)',
    BusJunctionColor: 'rgb(0,0,250)',

    PinLineColor: '#333',
    PinNameColor: '#333',

    GridColor: '#000',
    FrameBorderColor: '#111',
}

// Equivalents of ColorScheme used under `prefers-color-scheme: dark` - only
// applied to colors still at their ColorScheme default (see svgClasses.ts),
// so a document that explicitly customizes a color keeps it in both themes.
export const DarkColorScheme = {
    BodyColor: 'rgb(0, 0, 0)',
    JunctionColor: 'rgb(0, 200, 0)',
    WireColor: 'rgb(0, 200, 0)',
    BusWireColor: 'rgb(110,110,255)',
    BusJunctionColor: 'rgb(110,110,255)',

    PinLineColor: '#ccc',
    PinNameColor: '#ccc',

    GridColor: '#888',
    FrameBorderColor: '#444',
}


export enum ComponentTypes {
    /** For net related components (power supplies, gnd, labels, ports) */
    net = 'net',

    /** For components that are purely graphical (sheet frames, text) */
    graphic = 'graphic',

    /** Component is a module and contains an internal circuit */
    module = 'module',

    bus = 'bus',

    resistor = 'res',
}

export enum NetSubtypes {
    label = 'label',

    /** Ports are used to connect different circuits together across
     *  module boundaries. */
    port = 'port',
}

export enum GraphicSubtypes {
    text = 'text',
    table = 'table',
    noConnect = 'no_connect',
}

/** Closed set of valid subtypes per component type. Other types accept any. */
export const ValidSubtypes: Partial<Record<string, string[]>> = {
    [ComponentTypes.net]: Object.values(NetSubtypes),
    [ComponentTypes.graphic]: Object.values(GraphicSubtypes),
};

export enum ReferenceTypes {
    function = 'function',
    value = 'value',
    variable = 'variable',
    instance = 'instance',
    library = 'library',
    
    unknown = 'unknown',
}

export enum NetGraphicsParams {
    Color = 'color',
    LineWidth = 'line_width',
    Highlight = 'highlight',
    HighlightWidth = 'highlight_width',
    HighlightOpacity = 'highlight_opacity',
}

export enum FrameType {
    Frame = 1,
    Sheet = 2
}

// The keyword for module contains
export const ModuleContainsKeyword = 'contains';

export const GlobalDocumentName = 'document';

// Name of the builtin function that checks if a reference exists
export const DefinedFunctionName = 'defined';

export const RenderFlags = {
    ShowElementFrames:      false,
    ShowOrigin:             false,
    ShowGridOrigin:         false,
    
    ShowLabelBoxBounds:     false,
    ShowLabelOrigin:        false,
    ShowLabelBounds:        false,
}


// Used to differentiate between the main execution context and
// validation context (only used in editors)
export const SymbolValidatorContext = '_sym';

export const TrailerArrayIndex = 'index';

export const DefaultComponentUnit = '__default';

export const BusMainPinName = '__BUS';
export enum RefdesAssignmentMode {
    Flat = 'flat',
    Indexed = 'indexed',
    IndexedFlat = 'indexed-flat',
}

export const RefdesModes: RefdesAssignmentMode[] = Object.values(RefdesAssignmentMode);

export const PythonImportAllVariable = '__all__';
export const PythonNameVariable = '__name__';