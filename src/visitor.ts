/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
    Add_component_exprContext,
    AdditionExprContext,
    At_blockContext,
    At_block_pin_exprContext,
    At_component_exprContext,
    BinaryOperatorExprContext,
    Component_select_exprContext,
    CreateComponentExprContext,
    CreateGraphicExprContext,
    Data_expr_with_assignmentContext,
    Double_dot_property_set_exprContext,
    Frame_exprContext,
    Function_def_exprContext,
    MultiplyExprContext,
    Nested_propertiesContext,
    Decorator_namespace_exprContext,
    Pin_select_exprContext,
    Point_exprContext,
    Property_exprContext,
    Property_key_exprContext,
    Single_line_propertyContext,
    To_component_exprContext,
    Wire_exprContext,
    UnaryOperatorExprContext,
    If_exprContext,
    If_inner_exprContext,
    LogicalOperatorExprContext,
    Expressions_blockContext,
    CreateModuleExprContext,
    Property_block_exprContext,
    While_exprContext,
    For_exprContext,
    Data_exprContext,
    GraphicCommandExprContext,
    Graphic_expressions_blockContext,
    GraphicForExprContext,
    Graph_expressionsContext,
    Path_blockContext,
    Annotation_comment_exprContext,
    At_block_headerContext,
    Part_set_exprContext,
    Part_set_keyContext,
    Part_match_blockContext,
    Part_sub_exprContext,
    Part_value_exprContext,
    Part_condition_exprContext,
    CreateExprContext,
    Properties_blockContext,
    At_block_expressionsContext,
    WithBracketsPropertyContext,
    CreateNetClassExprContext,
    CreateBusExprContext,
    CreateBehaviorExprContext,
    Create_scenario_exprContext,
    Behavior_state_exprContext,
    Behavior_blockContext,
    GraphicIfExprContext,
    If_inner_graphic_exprContext,
    Else_graphic_exprContext,
    GraphicPreExprContext,
    GraphicTableExprContext,
    Graphics_data_expressions_blockContext
} from './antlr/CircuitScriptParser.js';

import { ExecutionContext } from './execute.js';
import { ClassComponent, ModuleComponent } from './objects/ClassComponent.js';
import {
    HighImpedanceValue,
    HIGH_IMPEDANCE,
    NumberOperator,
    NumberOperatorType,
    NumericValue} from './objects/NumericValue.js';
import { ParamDefinition } from "./objects/ParamDefinition.js";
import { numeric } from "./objects/NumericValue.js";
import { resolveValuesInTemplateWith } from "./objects/paramTemplate.js";
import { PinDefinition, PinId, PinIdType } from './objects/PinDefinition.js';
import { PinNameNumberer } from './objects/PinNameTemplate.js';
import { AllPinTypes, normalizePinType, PinTypes, resolvePinType } from './objects/PinTypes.js';
import { ExecutionScope, PropertyTreeKey, SequenceItem } from './objects/ExecutionScope.js';
import { AnyReference, CFunctionEntry, CFunctionOptions, CallableParameter, ComplexType, ComponentPin, 
    ComponentPinNet, ComponentPinNetPair, ComponentUnitDefinition, 
    CtxReference, DeclaredReference, Direction, FunctionDefinedParameter, 
    ImportFunctionHandling, 
    ImportedLibrary, 
    LibraryBinding,
    LibraryPlaceholder,
    ParseSymbolType,
    UndeclaredReference } from './objects/types.js';
import { BusMainPinName, ColorScheme, ComponentTypes, Defaults, ValidSubtypes, Delimiter1, FrameType, GlobalDocumentName, NetSubtypes,
    ModuleContainsKeyword, NoNetText, ParamKeys, RefdesFileSuffix, ReferenceTypes, SymbolPinSide,
    ValidPinSides,
    WireAutoDirection,
    defaultPinIdTextSize, RefdesAssignmentMode, RefdesModes, GeneratedNetPrefix,
    PythonImportAllVariable} from './globals.js';
import { isHorizontalAlign, isRightAngle } from './render/geometry.js';
import { BlockTypes } from "./objects/BlockTypes.js";
import { assertDefined, getOrThrow, getLinePositionAsString, unwrapValue } from "./utils.js";
import { WarningCode, WarningStage } from "./objects/warnings.js";
import type { PipelineWarning } from "./objects/warnings.js";
import { Net } from './objects/Net.js';
import { GraphicExprCommand, PlaceHolderCommands, SymbolDrawingCommands } from './render/draw_symbols.js';
import { BaseVisitor, OnErrorHandler } from './BaseVisitor.js';
import { ParserRuleContext } from 'antlr4ng';
import { getPortType } from './utils.js';
import { BaseError, RuntimeExecutionError, ScenarioRuntimeError } from './errors.js';
import { milsToMM, UnitDimension } from './helpers.js';
import { Frame, FrameModifiers, FrameParamKeys, FramePlotDirection } from './objects/Frame.js';
import { ComponentAnnotater } from './annotate/ComponentAnnotater.js';
import { Wire } from './objects/Wire.js';
import { applyPartConditions, ConditionNode, extractPartConditions, flattenConditionNodes } from './ComponentMatchConditions.js';
import { NodeScriptEnvironment } from './environment/environment.js';
import { NetClass } from './objects/NetClass.js';
import { ComponentBehavior } from './behavior.js';
import { MarkdownAlign, MarkdownTable, parseMarkdownTable } from './markdownTable.js';
import { Scenario, formatScenarioResults } from './objects/Scenario.js';
import { linkScenarioFunctions, unlinkScenarioFunctions } from './builtinMethods.js';
import { RefDes } from './objects/RefDes.js';
import { SymbolValidatorVisitor } from './validate/SymbolValidatorVisitor.js';

// Property trees (component/module/frame definitions) hold arbitrary runtime values
// that are indexed and narrowed per key by the visitor.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic property tree values
type PropertyValue = any;
type PropertyMap = Map<string, PropertyValue>;

export class ParserVisitor extends BaseVisitor {

    private refdesMode: RefdesAssignmentMode = RefdesAssignmentMode.Indexed;

    constructor(silent = false, 
            onErrorHandler: OnErrorHandler | null = null,
            environment: NodeScriptEnvironment){
        super(silent, onErrorHandler, environment);

        // Dump the environment information
        if (environment){
            this.log('-- Environment --');
            this.log('Module directory: ' + environment.getModuleDirectory());
            this.log('Default libs path: ' + environment.getDefaultLibsPath());
            this.log('Current file: ' + environment.getCurrentFile());
            this.log('-----------------');
        }
    }

    
    // TODO: this should be in the scope object?
    creationCtx = new Map<Wire | ClassComponent, ParserRuleContext>();
    wireCreationFile = new Map<Wire, string>();

    // Stores the scenarios that have been executed.
    scenarios: Scenario[] = [];


    visitPin_select_expr = (ctx: Pin_select_exprContext): void => {
        let pinId: PinId | null = null;

        const ctxData = ctx.data_expr();
        const result = this.visitResult(ctxData);

        let pinValue: number | string;

        if (result instanceof NumericValue) {
            pinValue = result.toNumber();
        } else if (typeof result === 'string') {
            pinValue = result;
        } else {
            throw new RuntimeExecutionError("Invalid select pin: " + result, ctx);
        }

        if (pinValue !== undefined) {
            pinId = new PinId(pinValue);
        }

        this.setResult(ctx, pinId);
    }

    visitAdd_component_expr = (ctx: Add_component_exprContext): void => {
        // Besides component, can also add graphic objects

        let refComponent!: ClassComponent;
        const creationFlag = this.trackNewComponentCreated(() => {
            // The component is always the last item
            const [component, pinValue] = 
                this.visitResult(ctx.data_expr_with_assignment());

            this.getExecutor().addComponentExisting(component, pinValue);
            refComponent = component;
        });

        this.linkComponentToCtx(ctx, refComponent, creationFlag);
    }

    visitAt_component_expr = (ctx: At_component_exprContext): ComponentPin => {
        let refComponent!: ClassComponent;

        const ctxComponentSelect = ctx.component_select_expr();
        if (ctxComponentSelect){
            const creationFlag = this.trackNewComponentCreated(() => {
                const [component, pin] = this.visitResult(ctx.component_select_expr());
                this.getExecutor().atComponent(component, pin, {
                    addSequence: true
                });
                
                refComponent = component;
            });
    
            this.linkComponentToCtx(ctx, refComponent, creationFlag);
        }
        return this.getExecutor().getCurrentPoint();
    }

    visitTo_component_expr = (ctx: To_component_exprContext): ComponentPin => {
        for (const item of ctx.component_select_expr()) {
            let refComponent!: ClassComponent;
            const creationFlag = this.trackNewComponentCreated(() => {
                const [component, pin] = this.visitResult(item);

                try {
                    this.getExecutor().toComponent(component, pin, {
                        addSequence: true
                    });

                    refComponent = component;
                } catch (err) {
                    if (typeof err === "string") {
                        throw new RuntimeExecutionError(err, ctx);
                    } else {
                        throw new RuntimeExecutionError(err.message, ctx);
                    }
                }
            });

            // Link each item within the 'to' component list
            this.linkComponentToCtx(item, refComponent, creationFlag);
        }

        return this.getExecutor().getCurrentPoint();
    }

    visitComponent_select_expr = (ctx: Component_select_exprContext): void => {
        const ctxDataExprWithAssigment = ctx.data_expr_with_assignment();
        let componentPin: ComponentPin | null = null;

        if (ctx.Point()) {
            const location = this.getExecutor().getPointBlockLocation();
            if (location === null) {
                this.throwWithContext(ctx, "Missing point name: 'point' without a name "
                    + "can only be used inside a 'point:' block");
                return;
            }
            const [component, pin,] = location;
            componentPin = [component, pin];

        } else if (ctxDataExprWithAssigment) {
            componentPin = this.visitResult(ctxDataExprWithAssigment);

        } else {
            let component = assertDefined(this.getScope().currentComponent, "Missing current component");

            if (component._pointLinkComponent){
                // If the point link component is defined, then use it instead.
                // The current component is a point generated for path blocks.
                component = component._pointLinkComponent;
            }
            
            let pinId: PinId | null = null;

            const ctxPinSelectExpr = ctx.pin_select_expr();
            if (ctxPinSelectExpr) {
                pinId = this.visitResult(ctxPinSelectExpr);
            }

            if (pinId === null) {
                this.throwWithContext(ctx, "Could not resolve pin");
            }

            componentPin = [component, pinId];
        }

        this.setResult(ctx, componentPin);
    }

    visitPath_block = (ctx: Path_blockContext): void => {
        // Check if currently in a block

        let blockType = BlockTypes.Branch; // default first

        if (ctx.Branch()) {
            blockType = BlockTypes.Branch;
        } else if (ctx.Join()) {
            blockType = BlockTypes.Join;
        } else if (ctx.Parallel()) {
            blockType = BlockTypes.Parallel;
        } else if (ctx.Point()) {
            blockType = BlockTypes.Point;
        }

        const scope = this.getScope();
        const executor = this.getExecutor();
        const scopeLevel = scope.scopeLevel;

        if (scope.blockStack.has(scopeLevel)) {
            const blockStackEntry = getOrThrow(scope.blockStack, scopeLevel, "block stack entry");
            if (blockStackEntry.type !== blockType) {
                // If the block type is not the same, then close the path blocks
                executor.exitBlocks();
            }
        }

        if (!scope.blockStack.has(scopeLevel)) {
            // If not exists, it means the block stack is currently not active,
            // so create it
            executor.enterBlocks(blockType);
        }

        const blockStackEntry = getOrThrow(scope.blockStack, scopeLevel, "block stack entry");
        const { current_index } = blockStackEntry;

        executor.enterBlock(current_index);

        const ctxNonNewlineExpressions = ctx.non_newline_expression();
        const ctxExpressionsBlock = ctx.expressions_block();
        const ctxAtBlockExpressions = ctx.at_block_expressions();

        if (ctxNonNewlineExpressions.length > 0){
            this.runExpressions(executor, ctxNonNewlineExpressions);
        } else if (ctxExpressionsBlock){
            this.visit(ctxExpressionsBlock);
        } else if (ctxAtBlockExpressions){
            this.visit(ctxAtBlockExpressions);
        }

        executor.exitBlock(current_index);

        blockStackEntry.current_index++;
    }

    visitGraph_expressions = (ctx: Graph_expressionsContext): void => {
        this.getExecutor().log('graph expressions', this.getScope().scopeLevel);
        if (ctx.path_block() === null){
            // If this is not a path block statement, then check if a block
            // is currently open
            this.getExecutor().closeOpenPathBlocks();
        }

        this.visitChildren(ctx);

        // For each graph expression, check if there is a refdes file annotation.
        if (ctx.start && ctx.stop) {
            const startToken = ctx.start;
            const stopToken = ctx.stop;

            if (this.filePathStack.length > 0) {
                const useFilePath = this.getCurrentFile();

                const annotationKey = this.getRefdesFileAnnotationKey(
                    useFilePath,
                    startToken.line, startToken.column,
                    stopToken.line, stopToken.column
                );

                if (this.refdesFileAnnotations.has(annotationKey)) {
                    this.log(`refdes annotation key matched: ${annotationKey}`);
                    let refdesValue = getOrThrow(this.refdesFileAnnotations, annotationKey, "refdes annotation");

                    // Only use the first value for now.
                    refdesValue = refdesValue.split(',')[0];

                    // Force the refdes value to be saved during annotation.
                    const currentComponent = assertDefined(this.getScope().currentComponent, "Missing current component");
                    this.setComponentRefdes(refdesValue, true, currentComponent);
                }
            }
        }
    }

    visitCreateComponentExpr = (ctx: CreateComponentExprContext): void => {
        const scope = this.getScope();

        // Perform validation of the properties first to catch parsing errors.
        scope.setOnPropertyHandler(this.createComponentPropertyValidator());

        scope.enterContext(ctx);

        const ctxPropertiesBlock = ctx.properties_block();
        const properties = this.visitResult(ctxPropertiesBlock);

        scope.exitContext();
        scope.popOnPropertyHandler();

        // Use a unique instance name in the context for now
        let instanceName = this.getExecutor().getUniqueInstanceName();

        const propParams = properties.get('params');
        const params: ParamDefinition[] =
            this.parseCreateComponentParams(propParams);

        if (params.length > 0) {
            // Append the first value of the parameter list to the generated 
            // name to add a bit more description/context.
            const firstParam = params[0];
            const paramValue = firstParam.paramValue;
            let appendValue = paramValue.toString();

            if (paramValue instanceof NumericValue) {
                appendValue = paramValue.value;
            }

            instanceName += `${Delimiter1}${appendValue}`;
        }

        const typeProp = properties.get('type') ?? null;
        const copy = this.resolveCopyProperty(ctxPropertiesBlock, typeProp,
            properties.get('copy'));

        let unitDefinitions: [string, ComponentUnitDefinition][] = [];
        try {
            unitDefinitions = this.extractComponentUnitProperties(properties,
                typeProp, ctx);
        } catch (err) {
            // Only add context to errors that have none
            if (err instanceof RuntimeExecutionError && err.startToken === undefined) {
                this.throwWithContext(ctx, err);
            }
            throw err;
        }

        const subtype = properties.get('subtype') ?? null;
        if (subtype !== null && typeof typeProp === 'string') {
            this.validateSubtype(ctx, typeProp, subtype as string);
        }

        const props = {
            type: typeProp,
            subtype,
            copy,

            units: unitDefinitions
        };

        if (properties.has('sim')){
            props.sim = properties.get('sim');
        }

        if (properties.has('behavior')){
            props.behavior = properties.get('behavior');
        }

        if (properties.has('erc_net_bridge')){
            props.erc_net_bridge = properties.get('erc_net_bridge');
        }

        try {
            const createdComponent = this.getExecutor().createComponent(instanceName,
                [], params, props);
                
            this.setResult(ctx, createdComponent);

            createdComponent._creationIndex = this.componentCreationIndex++;

            const ctxAnnotation = ctx.annotation_comment_expr();
            if (ctxAnnotation) {
                this.setResult(ctxAnnotation, { component: createdComponent });
                this.visit(ctxAnnotation);
            }

        } catch (error) {
            this.throwWithContext(ctx, (error as BaseError).message)
        }
    }

    /** Only net components may be copied, since a copy shares the net of the
     * original. For other types, `copy` is ignored with a warning. */
    private resolveCopyProperty(ctx: Properties_blockContext,
        typeProp: string | null, value: unknown): boolean {

        const copy = value instanceof NumericValue
            ? value.toNumber() !== 0
            : value === true;

        if (!copy || typeProp === ComponentTypes.net) {
            return copy;
        }

        const ctxCopy = ctx.property_expr().find(item =>
            item.property_key_expr().some(key => key.getText() === 'copy'));

        this.warnLogger.add(WarningStage.Execution, WarningCode.CopyIgnored,
            `'copy' is only supported for components with type "net" and will be ignored`,
            { ctx: ctxCopy ?? ctx, fileName: this.getCurrentFile() ?? undefined });

        return false;
    }

    private validateSubtype(ctx: ParserRuleContext, typeProp: string,
        subtype: string): void {
        const valid = ValidSubtypes[typeProp];
        if (valid && !valid.includes(subtype)) {
            this.throwWithContext(ctx,
                `Invalid ${typeProp} subtype '${subtype}'. Valid: ${valid.join(', ')}`);
        }
    }

    private extractComponentUnitDefinition(properties: Map<string, unknown>, 
        typeProp: string | null,
        lastNumericPinId: number,
        numberer: PinNameNumberer,
        ctx: ParserRuleContext): ComponentUnitDefinition {
        
        const width = (properties.get('width') as NumericValue)?? null;
        const height = (properties.get('height') as NumericValue) ?? null;

        const pinLength = (properties.get('pin_length') as NumericValue | undefined) ?? null;
        // Checked in mm: milsToMM rounds, so a tiny positive value would become 0
        if (pinLength !== null
            && !(pinLength instanceof NumericValue && milsToMM(pinLength).toNumber() > 0)) {
            throw new RuntimeExecutionError(
                "Invalid value for 'pin_length' property, expected a number greater than 0");
        }

        const angle = (properties.get(ParamKeys.angle) as NumericValue) ?? null;
        const followWireOrientation = (properties.get(ParamKeys.FollowWireOrientation) as boolean) ?? true;

        const arrange = properties.get('arrange') ?? null;
        let display = (properties.get('display') as SymbolDrawingCommands) ?? null;

        const suffix = (properties.get('suffix') as string) ?? null;

        let pins: PinDefinition[] = [];

        // Assume not a graphic component.
        if (display !== null && arrange === null && typeProp !== ComponentTypes.graphic) {
            // If the display prop is set, then extract the pin information 
            // from the graphic commands.
            // `pins` prop will be ignored.

            // Set initial variables, since some of the params might be
            // used during graphics creation.
            display.variables = properties.get('params') ?? new Map();

            // Expanded pin labels, keyed by PinId hash value
            const overrides = new Map<string, string>();

            const drawCommands = display.getCommands();
            drawCommands.forEach(command => {
                const [commandValue,] = command;
                if (commandValue === PlaceHolderCommands.vpin
                    || commandValue === PlaceHolderCommands.hpin
                    || commandValue === PlaceHolderCommands.pin) {

                    const id = PinId.from(command[1][0]);
                    let pinName = id.toString();

                    let pinType = PinTypes.Passive;
                    let rawPinName: string | null = null;

                    // If a string follows the pin ID, it is the pin name.
                    // An optional second string is the pin type.
                    if (typeof command[1][1] === 'string'){
                        rawPinName = command[1][1];
                        pinName = numberer.expand(rawPinName);
                        if (pinName !== rawPinName) {
                            overrides.set(id.getHashValue(), pinName);
                        }

                        if (typeof command[1][2] === 'string'){
                            const pinTypeString = normalizePinType(command[1][2]);
                            if (AllPinTypes.indexOf(pinTypeString) !== -1){
                                pinType = assertDefined(resolvePinType(pinTypeString), "Unknown pin type");
                            }
                        }
                    }

                    const pinDefinition = new PinDefinition(id, id.getType(),
                        pinName, pinType);
                    if (PinNameNumberer.isTemplate(rawPinName)) {
                        pinDefinition.templateName = rawPinName;
                    }
                    pins.push(pinDefinition);
                }
            });

            /* Clone so a shared graphic keeps separate labels per
               component/unit; graphics without "{}" pins stay as is. */
            if (overrides.size > 0) {
                display = display.clone();
                display.pinNameOverrides = overrides;
            }
        } else {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- pins may be absent; extractPinDefintion tolerates undefined at runtime
            pins = this.extractPinDefintion(properties.get('pins')!, lastNumericPinId,
                numberer);
        }

        // Off-grid pin ends also move wires and connected parts off the KiCad grid
        if (pinLength !== null && typeProp !== ComponentTypes.module && display === null
            && pinLength.mod(50).toNumber() !== 0) {
            this.warnLogger.add(WarningStage.Execution, WarningCode.ComponentPinLengthOffGrid,
                `'pin_length' of ${pinLength.toNumber()} mils is not a multiple of 50, `
                    + 'so pin ends and wires will be off the KiCad connection grid', { ctx });
        }

        return {
            width, 
            height,
            pinLength,
            angle,
            followWireOrientation,

            display, arrange,
            pins,
            suffix
        }
    }

    /**
     * Extracts component unit from the properties provided in `create component`
     * @param properties 
     * @param typeProp 
     * @returns 
     */
    private extractComponentUnitProperties(properties: PropertyMap,
        typeProp: string | null,
        ctx: ParserRuleContext): [string, ComponentUnitDefinition][] {

        let lastNumericPinId = 0;

        // One numberer per component, so numbering continues across units
        const numberer = new PinNameNumberer();
        
        const unitsProperties: [string, ComponentUnitDefinition][] = [];
        for (const [key, value] of properties) {
            if (key.split(':')[0] === 'unit') {
                const unitDef = this.extractComponentUnitDefinition(value, typeProp,
                    lastNumericPinId, numberer, ctx);

                // Find the largest value for pinId
                unitDef.pins.forEach(pin => {
                    if (pin.id.isNumeric()){
                        lastNumericPinId = Math.max(lastNumericPinId, 
                            pin.id.getValue() as number);
                    }
                });
                
                unitsProperties.push([key, unitDef]);
            }
        }

        // If no unit properties are found, then use the top level component
        // properties to extract the unit definition
        if (unitsProperties.length === 0) {
            unitsProperties.push(['unit',
                this.extractComponentUnitDefinition(properties, typeProp, 0,
                    numberer, ctx)]);
        }

        this.checkGeneratedPinNameCollisions(unitsProperties);

        return unitsProperties;
    }

    /* Errors if a name generated from "{}" equals another pin's name,
       alt name or string pin id in the same component. */
    private checkGeneratedPinNameCollisions(
        unitsProperties: [string, ComponentUnitDefinition][]): void {

        const allPins = unitsProperties.flatMap(([, unitDef]) => unitDef.pins);

        for (const pin of allPins) {
            if (pin.templateName === null) {
                continue;
            }

            for (const other of allPins) {
                // A pin whose generated name equals its own id is harmless
                if (other === pin) {
                    continue;
                }

                const collides = other.name === pin.name
                    || other.altNames.some(alt => typeof alt === 'string' && alt === pin.name)
                    || (other.id.getType() === PinIdType.Str && other.id.getValue() === pin.name);

                if (collides) {
                    throw new RuntimeExecutionError(
                        `Pin name '${pin.name}' generated from '${pin.templateName}' is already used by pin ${other.id.toString()}`);
                }
            }
        }
    }

    // Creates a validator for the component property definition.
    private createComponentPropertyValidator(): ((path: PropertyTreeKey[], value: PropertyValue, ctx: ParserRuleContext) => void) {
        const definedPinIds: (number | string)[] = [];     // Store pin IDs defined
        const pinNamesIdMap = new Map<string, number | string>();

        // Separate from the runtime numberer; both walk `pins:` in source order
        const numberer = new PinNameNumberer();

        const arrangedPinIds: (number | string)[] = []; //Store pin IDs defined in arrange props

        // Either `arrange` or `display` can be specified, but not both.
        let didDefineArrangeProp = false;
        let didDefineDisplayProp = false;

        const checkPinExistsAndNotDuplicated = (pinId: number | string, ctx: ParserRuleContext): void => {
            let usePinId = pinId;
            if (typeof pinId === 'string') {
                usePinId = pinNamesIdMap.get(pinId) ?? pinId;
            }

            if (definedPinIds.indexOf(usePinId) === -1) {
                this.throwWithContext(ctx, `Could not find pin ${pinId}`);
            }

            if (arrangedPinIds.indexOf(pinId) !== -1) {
                this.warnLogger.add(WarningStage.Execution, WarningCode.ArrangePinDuplicate,
                    `Pin ${pinId} specified more than once`, { ctx });
            }

            arrangedPinIds.push(pinId);
        }

        return (path: PropertyTreeKey[], value: PropertyValue, ctx: ParserRuleContext) => {
            // const pathText = path.map(item => item[1]);

            if (path.length === 1) {
                const [, keyName] = path[0];

                switch (keyName) {
                    case 'type':
                    case 'subtype':
                        this.validateString(value, ctx);
                        if (keyName === 'type' && value === NetSubtypes.port) {
                            throw new RuntimeExecutionError(
                                `type: "port" was replaced by type: "net" with subtype: "port"`, ctx);
                        }
                        break;
                    case 'is_label':
                        throw new RuntimeExecutionError(
                            `The 'is_label' property was replaced by type: "net" with subtype: "label"`, ctx);
                    case 'angle':
                    case 'width':
                    case 'height':
                    case 'pin_length':
                        this.validateNumeric(value, ctx);
                        break;

                    case 'display':
                        if (didDefineArrangeProp) {
                            throw new RuntimeExecutionError("arrange property has already been defined", ctx);
                        }
                        didDefineDisplayProp = true;
                        break;
                    case 'arrange':
                        if (didDefineDisplayProp) {
                            throw new RuntimeExecutionError("display property already defined", ctx);
                        }
                        didDefineArrangeProp = true;
                        break;

                    case 'pins':
                        if (!(value instanceof Map)) {
                            this.validateNumeric(value, ctx);

                            // If a number is defined for the pins property, then
                            // it indicates a running sequence of pins from 1-n.
                            // Populate the definedPinIds with this running
                            // sequence.
                            const numPins = (value as NumericValue).toNumber();
                            for (let i = 0; i < numPins; i++) {
                                definedPinIds.push(i + 1);
                            }
                        }
                        break;
                    case 'copy':
                        if (value instanceof NumericValue) {
                            this.validateNumeric(value, ctx);
                        } else if (typeof value === 'boolean') {
                            this.validateBoolean(value, ctx);
                        } else {
                            // All other types
                            throw new RuntimeExecutionError("Invalid value for 'copy' property", ctx);
                        }
                        break;
                    case 'erc_net_bridge':
                        if (typeof value === 'boolean') {
                            this.validateBoolean(value, ctx);
                        } else {
                            throw new RuntimeExecutionError("Invalid value for 'erc_net_bridge' property", ctx);
                        }
                        break;
                }
            } else {
                const [, keyName] = path[0] as [ParserRuleContext, string];
                if (keyName === 'arrange') {
                    const [sideKeyCtx, sideKeyName] = path[1] as [ParserRuleContext, string];
                    if (ValidPinSides.indexOf(sideKeyName) === -1) {
                        throw new RuntimeExecutionError(`Invalid side ${sideKeyName} in arrange`, sideKeyCtx);
                    } else {
                        if (path.length === 2
                            && (value instanceof NumericValue || typeof value === 'string')) {
                            // A single pin in arrange.<side>, given as a pin id or a pin name
                            value && checkPinExistsAndNotDuplicated(
                                value instanceof NumericValue ? value.toNumber() : value, ctx);

                        } else if (path.length > 2 && path[2][0] === 'index') {
                            // Checking each element
                            if (Array.isArray(value)) {
                                const goodBlank = value.length === 1 &&
                                    value[0] instanceof NumericValue;
                                if (!goodBlank) {
                                    throw new RuntimeExecutionError(`Invalid blank specifier`, ctx);
                                }
                            } else {
                                // Only allow numbers for now, next time will support ID names/strings
                                if (!(value instanceof NumericValue) && !(typeof value === 'string')) {
                                    throw new RuntimeExecutionError(`Invalid numeric value for arrange.${sideKeyName}`, ctx);
                                } else {
                                    value && checkPinExistsAndNotDuplicated(
                                        value instanceof NumericValue ? value.toNumber() : value, ctx);
                                }
                            }
                        }
                    }
                } else if (keyName === 'params') {
                    const [, subKeyName] = path[1] as [ParserRuleContext, string];
                    switch (subKeyName) {
                        case 'mpn':
                        case 'refdes':
                        case 'footprint':
                            this.validateString(value, ctx);
                            break;
                        case 'place':
                        case 'bom_exclude':
                            this.validateBoolean(value, ctx);
                            break;
                        case ParamKeys.RefdesOffsetX:
                        case ParamKeys.RefdesOffsetY:
                        case ParamKeys.MpnOffsetX:
                        case ParamKeys.MpnOffsetY:
                            this.validateNumeric(value, ctx);
                            break;
                        case ParamKeys.RefdesAnchor:
                        case ParamKeys.MpnAnchor:
                            this.validateType(value, ctx, isHorizontalAlign,
                                `${subKeyName}, expected "left", "center" or "right"`);
                            break;
                        case ParamKeys.RefdesAngle:
                        case ParamKeys.MpnAngle:
                            this.validateType(value, ctx, isRightAngle,
                                `${subKeyName}, expected a multiple of 90`);
                            break;
                        case 'text_object':
                        case 'table_object':
                        case 'no_connect': {
                            const replacement = subKeyName === 'text_object' ? 'text'
                                : subKeyName === 'table_object' ? 'table' : 'no_connect';
                            throw new RuntimeExecutionError(
                                `The '${subKeyName}' param was replaced by subtype: "${replacement}" ` +
                                `(with type: "graphic")`, ctx);
                        }

                    }
                } else if (keyName === 'pins') {
                    if (path.length === 2) {

                        const idName = path[1][1];  // The property key token
                        definedPinIds.push(idName);

                        if (Array.isArray(value) && value.length === 2) {
                            // Pin type is defined as the second item
                            const [, pinType] = value;
                            if (pinType instanceof UndeclaredReference) {
                                throw new RuntimeExecutionError(`Invalid pin type: ${pinType.reference.name}`, ctx);
                            }
                        }

                        // Expand once per pin so the counter stays in step
                        const rawPinName = Array.isArray(value) ? value[0] : value;
                        let pinName = rawPinName;
                        if (typeof rawPinName === 'string') {
                            try {
                                pinName = numberer.expand(rawPinName);
                            } catch (err) {
                                throw new RuntimeExecutionError((err as Error).message, ctx);
                            }
                        }

                        pinNamesIdMap.set(pinName, idName);
                    }
                }
            }
        }
    }

    // Params of the graphic currently being evaluated, used to expand
    // {name} templates in markdown tables.
    private graphicParams: Record<string, unknown> | undefined = undefined;

    visitCreateGraphicExpr = (ctx: CreateGraphicExprContext): void => {
        const ctxId = ctx.ID();
        const paramIds = [];
        if (ctxId !== null) {
            const varName = ctxId.getText();
            // assign this value to the component value
            paramIds.push(varName);

            // create blank object first, so that the reference exists
            this.getScope().setVariable(varName, {});
        }

        const executor = this.getExecutor();

        // Save stack structure to reference the variables
        const stack = [...this.executionStack];

        const drawing = new SymbolDrawingCommands((variables, dataKeysOnly) => {

            if (!variables.has('refdes')){
                variables.set('refdes', '?A');
            }

            if (variables && paramIds.length > 0) {
                // Evaluate into an object
                const obj = {};
                variables.forEach((value, key) => {
                    obj[key] = value;
                });

                executor.scope.setVariable(paramIds[0], obj);
                this.graphicParams = obj;
            }

            // Set to execution stack for running the callbacks, do not
            // override the reference!!
            const currentStack = this.executionStack.splice(0); // remove all elements
            this.executionStack.push(...stack);

            const graphicsExpressionsCtx = ctx.graphic_expressions_block();
            this.setResult(graphicsExpressionsCtx, {dataKeysOnly: dataKeysOnly});

            const commands = this.visitResult(graphicsExpressionsCtx);
            this.graphicParams = undefined;

            // Restore the stack
            this.executionStack.splice(0);
            this.executionStack.push(...currentStack);

            return commands;
        });

        drawing.source = ctx.getText();
        // drawing.paramIds = paramIds;

        this.setResult(ctx, drawing);
    }

    visitGraphic_expressions_block = (ctx: Graphic_expressions_blockContext): void => {
        const ctxParams = this.getResult(ctx) ?? {};
        const { dataKeysOnly = false } = ctxParams;

        const commands = ctx.graphic_expr().reduce((accum, item) => {
            try {
                // Only parse graphic expressions with keys that are considered
                // as data keys.
                if (dataKeysOnly) {
                    const parseExpression = item._command
                        && (
                            item._command.text === PlaceHolderCommands.params
                            || item._command.text === PlaceHolderCommands.subtype);
                    if (!parseExpression) {
                        return accum;
                    }
                }

                const [commandName, parameters] =
                    this.visitResult(item) as [string, CallableParameter[]];

                if (commandName === PlaceHolderCommands.for || commandName === PlaceHolderCommands.if
                    || commandName === PlaceHolderCommands.table) {
                    accum = accum.concat(parameters);
                } else {
                    const keywordParams = new Map<string, PropertyValue>();
                    const positionParams = parameters.reduce(
                        (accum, [argType, name, value]) => {
                            if (argType === 'position') {
                                accum.push(value);
                            } else {
                                keywordParams.set(name, value);
                            }
                            return accum;
                        }, [] as unknown[]);

                    let useCommandName = commandName;
                    let usePositionParams = positionParams;

                    // Replace center-rects with normal rects
                    if (commandName === PlaceHolderCommands.crect) {
                        useCommandName = PlaceHolderCommands.rect;
                        const [centerX, centerY, width, height] = positionParams as NumericValue[];

                        // Keep in original user-land units
                        const newX = centerX.sub(width.half());
                        const newY = centerY.sub(height.half());
                        usePositionParams = [newX, newY, width, height];
                    }

                    accum.push([useCommandName, usePositionParams, keywordParams, item]);
                }

                return accum;
            } catch (err){
                this.throwWithContext(item, err);
            }
        }, [] as GraphicExprCommand[]);

        this.setResult(ctx, commands);
    }

    visitGraphicCommandExpr = (ctx:GraphicCommandExprContext): void => {
        let commandName: string | null = null;
        const command = ctx._command;

        if (command) {
            commandName = assertDefined(command.text, "Missing command text");
        } else {
            throw "Invalid command!";
        }

        let parameters: CallableParameter[] = [];

        const ctxPropertiesBlock = ctx.properties_block();
        if (ctxPropertiesBlock) {
            const nestedKeyValues = this.visitResult(ctxPropertiesBlock);

            nestedKeyValues.forEach((value: PropertyValue, key: PropertyValue) => {
                // Values will be used by graphics command, so unwrap any
                // references.
                parameters.push(['keyword', key, unwrapValue(value)]);
            });

        } else {
            parameters = this.visitResult(assertDefined(ctx.parameters(), "Missing parameters"));
        }

        // For the `label` command, allow both 'in' and 'out' as shortform
        // values to port_type
        if (commandName === PlaceHolderCommands.label) {
            parameters.forEach(item => {
                if (item[0] == 'keyword' && item[1] === 'port_type') {
                    if (item[2] === 'in') {
                        item[2] = 'input';
                    } else if (item[2] === 'out') {
                        item[2] = 'output';
                    }
                }
            });
        }

        this.setResult(ctx, [commandName, parameters]);
    }

    visitGraphicForExpr = (ctx: GraphicForExprContext): void => {
        const forVariableNames = ctx.ID().map(item => item.getText());
        const listItems = unwrapValue(this.visitResult(ctx.data_expr()));

        let keepLooping = true;
        let counter = 0;
        let allCommands: CallableParameter[] = [];

        while (keepLooping) {
            if (counter < listItems.length) {
                let useValueArray: unknown[] = listItems[counter];
                if (!Array.isArray(useValueArray)) {
                    useValueArray = [useValueArray];
                }

                useValueArray.forEach((value, index) => {
                    this.getScope().setVariable(
                        forVariableNames[index], value);
                });

                const commands = 
                    this.visitResult(assertDefined(ctx.graphic_expressions_block(), "Missing graphic expressions block"));

                allCommands = allCommands.concat(commands);

                counter += 1;
            } else {
                keepLooping = false;
            }
        }

        this.setResult(ctx, [PlaceHolderCommands.for, allCommands]);
    }

    visitIf_inner_graphic_expr = (ctx: If_inner_graphic_exprContext): void => {
        const result = this.visitResult(ctx.data_expr());
        let resultValue;
        if (result instanceof UndeclaredReference) {
            resultValue = false;
        } else {
            resultValue = unwrapValue(result);
        }

        let commands: CallableParameter[] = [];
        if (resultValue) {
            commands = this.visitResult(ctx.graphic_expressions_block());
        }

        this.setResult(ctx, { matched: !!resultValue, commands });
    }

    visitElse_graphic_expr = (ctx: Else_graphic_exprContext): void => {
        this.setResult(ctx, this.visitResult(ctx.graphic_expressions_block()));
    }

    visitGraphicIfExpr = (ctx: GraphicIfExprContext): void => {
        const result = this.visitResult(ctx.data_expr());
        let resultValue = result;
        if (result instanceof UndeclaredReference) {
            resultValue = false;
        } else {
            resultValue = unwrapValue(result);
        }

        let commands: CallableParameter[] = [];

        if (resultValue) {
            commands = this.visitResult(ctx.graphic_expressions_block());
        } else {
            const ctxInnerIfExprs = ctx.if_inner_graphic_expr();
            let innerIfWasTrue = false;

            for (let i = 0; i < ctxInnerIfExprs.length; i++) {
                const innerResult = this.visitResult(ctxInnerIfExprs[i]) as
                    { matched: boolean, commands: CallableParameter[] };

                // If this was true, then ignore further states
                if (innerResult.matched === true) {
                    innerIfWasTrue = true;
                    commands = innerResult.commands;
                    break;
                }
            }

            if (!innerIfWasTrue) {
                // Run the else statement
                const elseCtx = ctx.else_graphic_expr();
                if (elseCtx) {
                    commands = this.visitResult(elseCtx);
                }
            }
        }

        this.setResult(ctx, [PlaceHolderCommands.if, commands]);
    }

    visitGraphicTableExpr = (ctx: GraphicTableExprContext): void => {
        const tableName = ctx.ID().getText();
        if (tableName !== PlaceHolderCommands.table) {
            this.throwWithContext(ctx,
                "Invalid graphic command with a block: " + tableName);
        }

        const textStyleKeys = ['font_size', 'bold', 'italic', 'anchor',
            'vanchor', 'text_color'];
        const tableKeys = ['col_widths', 'row_height', 'padding',
            ...textStyleKeys];

        const parameters = this.visitResult(ctx.parameters()) as unknown as CallableParameter[];
        const positionArgs: unknown[] = [];
        const tableKwargs = new Map<string, PropertyValue>();
        parameters.forEach(([argType, name, value]) => {
            if (argType === 'position') {
                positionArgs.push(value);
            } else {
                if (!tableKeys.includes(name as string)) {
                    this.throwWithContext(ctx,
                        `Unknown table parameter: ${name}`);
                }
                tableKwargs.set(name as string, value);
            }
        });

        if (positionArgs.length !== 2) {
            this.throwWithContext(ctx,
                "table: requires exactly two positional arguments (x, y)");
        }

        const [tableX, tableY] = positionArgs as NumericValue[];
        const colWidths = tableKwargs.get('col_widths') as NumericValue[] | undefined;
        if (!Array.isArray(colWidths) || colWidths.length === 0) {
            this.throwWithContext(ctx,
                "table: `col_widths` is required and must be a non-empty list");
        }

        const toNumeric = (value: unknown, name: string): NumericValue => {
            if (value instanceof NumericValue) {
                return value;
            }
            this.throwWithContext(ctx, `table: \`${name}\` must be a number`);
            throw new Error('unreachable');
        };

        const widths = assertDefined(colWidths, "Missing col_widths").map(w => toNumeric(w, 'col_widths'));
        const rowHeight = tableKwargs.has('row_height') ?
            toNumeric(tableKwargs.get('row_height'), 'row_height') : numeric(100);
        const padding = tableKwargs.has('padding') ?
            toNumeric(tableKwargs.get('padding'), 'padding') : numeric(20);

        const tableTextStyle = new Map<string, PropertyValue>();
        textStyleKeys.forEach(key => {
            if (tableKwargs.has(key)) {
                tableTextStyle.set(key, tableKwargs.get(key));
            }
        });
        if (!tableTextStyle.has('anchor')) {
            tableTextStyle.set('anchor', 'left');
        }
        if (!tableTextStyle.has('vanchor')) {
            tableTextStyle.set('vanchor', 'center');
        }

        const rawCommands = this.visitResult(
            ctx.graphic_expressions_block()) as GraphicExprCommand[];

        rawCommands.forEach(([name,,, item]) => {
            if (name !== 'row' && name !== 'header' && name !== 'markdown') {
                this.throwWithContext(item ?? ctx,
                    "Only `row`, `header` and `markdown` are allowed inside a table");
            }
        });

        // Expand markdown commands into header and row commands
        const columnAlign = new Map<GraphicExprCommand, MarkdownAlign[]>();
        const expanded: GraphicExprCommand[] = [];
        rawCommands.forEach(command => {
            const [name, cells, kwargs, item] = command;
            if (name !== 'markdown') {
                expanded.push(command);
                return;
            }

            if (cells.length !== 1 || typeof cells[0] !== 'string') {
                this.throwWithContext(item ?? ctx,
                    "`markdown` takes a single string argument");
            }
            kwargs.forEach((_value, key) => {
                if (!textStyleKeys.includes(key)) {
                    this.throwWithContext(item ?? ctx,
                        `Unknown markdown parameter: ${key}`);
                }
            });

            let parsed: MarkdownTable;
            try {
                parsed = parseMarkdownTable(cells[0] as string);
            } catch (error) {
                this.throwWithContext(item ?? ctx, (error as Error).message);
                throw error;
            }

            // Expand {name} using graphic params, then local variables, after
            // splitting so that a value containing '|' cannot change the
            // column layout.
            const params = this.graphicParams;
            const executor = this.getExecutor();
            const lookup = (name: string): unknown => {
                if (params && Object.prototype.hasOwnProperty.call(params, name)) {
                    return params[name];
                }
                const reference = executor.resolveVariable(this.executionStack, name);
                const value = reference.found ? reference.value : undefined;
                const isPlain = typeof value === 'string'
                    || typeof value === 'number'
                    || typeof value === 'boolean'
                    || value instanceof NumericValue;
                return isPlain ? value : undefined;
            };
            const expand = (cell: string): string =>
                resolveValuesInTemplateWith(lookup, cell);
            parsed.header = parsed.header.map(expand);
            parsed.rows = parsed.rows.map(row => row.map(expand));

            const headerCommand: GraphicExprCommand =
                ['header', parsed.header, kwargs, item];
            columnAlign.set(headerCommand, parsed.align);
            expanded.push(headerCommand);
            parsed.rows.forEach(row => {
                const rowCommand: GraphicExprCommand = ['row', row, kwargs, item];
                columnAlign.set(rowCommand, parsed.align);
                expanded.push(rowCommand);
            });
        });
        const rowCommands = expanded;

        // Column left edges
        const colX: NumericValue[] = [];
        let runningX = tableX;
        widths.forEach(w => {
            colX.push(runningX);
            runningX = runningX.add(w);
        });
        const totalWidth = runningX.sub(tableX);
        const nrows = rowCommands.length;
        const totalHeight = rowHeight.mul(nrows);

        const lowered: GraphicExprCommand[] = [];
        const noKw = (): PropertyMap => new Map<string, PropertyValue>();

        for (let i = 0; i <= nrows; i++) {
            lowered.push([PlaceHolderCommands.hline,
                [tableX, tableY.add(rowHeight.mul(i)), totalWidth], noKw(), ctx]);
        }
        for (let j = 0; j <= widths.length; j++) {
            const lineX = j < widths.length ? colX[j] : runningX;
            lowered.push([PlaceHolderCommands.vline,
                [lineX, tableY, totalHeight], noKw(), ctx]);
        }

        const cellToString = (value: unknown): string => {
            if (value instanceof NumericValue) {
                return value.toDisplayString();
            }
            return String(value);
        };

        rowCommands.forEach((command, rowIndex) => {
            const [name, cells, rowKwargs, item] = command;
            const rowAlign = columnAlign.get(command);
            rowKwargs.forEach((_value, key) => {
                if (!textStyleKeys.includes(key)) {
                    this.throwWithContext(item ?? ctx,
                        `Unknown ${name} parameter: ${key}`);
                }
            });

            if (cells.length > widths.length) {
                this.throwWithContext(item ?? ctx,
                    `Too many cells in ${name}: ${cells.length} cells but only ` +
                    `${widths.length} columns`);
            }

            const style = new Map(tableTextStyle);
            if (name === 'header') {
                style.set('bold', true);
            }
            rowKwargs.forEach((value, key) => style.set(key, value));

            const rowMiddle = tableY.add(rowHeight.mul(rowIndex)).add(rowHeight.half());

            cells.forEach((cell, colIndex) => {
                const content = cellToString(cell);
                if (content === '') {
                    return;
                }

                const cellAnchor = rowKwargs.has('anchor') ?
                    style.get('anchor') :
                    (rowAlign?.[colIndex] ?? style.get('anchor'));

                let cellX: NumericValue;
                if (cellAnchor === 'center') {
                    cellX = colX[colIndex].add(widths[colIndex].half());
                } else if (cellAnchor === 'right') {
                    cellX = colX[colIndex].add(widths[colIndex]).sub(padding);
                } else {
                    cellX = colX[colIndex].add(padding);
                }

                const kw = new Map<string, PropertyValue>(style);
                kw.set('content', content);
                kw.set('anchor', cellAnchor);
                kw.set('offset', [cellX, rowMiddle]);
                lowered.push([PlaceHolderCommands.text, [], kw, item]);
            });
        });

        this.setResult(ctx, [PlaceHolderCommands.table, lowered]);
    }

    visitGraphicPreExpr = (ctx: GraphicPreExprContext): void => {
        if(ctx.ID().getText() === "pre") {
            this.visit(ctx.graphics_data_expressions_block());
        } else {
            this.throwWithContext(ctx, "Invalid graphic command for pre expression")
        }
        this.setResult(ctx, [PlaceHolderCommands.pre, []]);
    }

    visitGraphics_data_expressions_block = (ctx: Graphics_data_expressions_blockContext): void => {
        ctx.graphics_data_expr().forEach(ctx => {
            this.visit(ctx);
        });
    }

    visitCreateModuleExpr = (ctx: CreateModuleExprContext): void => {
        const properties = this.getPropertyExprList(ctx.property_expr());

        // Provide blank ports first, module component can also have blank ports.
        let modulePorts: ModulePortsDefinition = {
            left: [],
            right: [],
            top: [],
            bottom: []
        };

        if (properties.has('ports')) {
            modulePorts = this.parseCreateModulePorts(properties.get('ports'));
        }

        const { 
            [SymbolPinSide.Left]: leftPorts, 
            [SymbolPinSide.Right]: rightPorts, 
            [SymbolPinSide.Top]: topPorts, 
            [SymbolPinSide.Bottom]: bottomPorts 
        } = modulePorts; 

        // Go through all ports in the list and skip items that are arrays. Arrays
        // are blank pin/port definition.
        const allPorts = [...leftPorts, ...rightPorts, 
            ...topPorts, ...bottomPorts].filter(item => {
            
            return !(Array.isArray(item));
        }) as string[];

        const nameToPinId = new Map<string, number>();

        // Assign pin Id
        const tmpPorts = allPorts.map((portName, index) => {
            nameToPinId.set(portName, index+1);
            
            return new PinDefinition(
                index + 1,
                PinIdType.Int,
                portName,
                PinTypes.Passive
            );
        });

        const arrange = this.getArrangePropFromModulePorts(
            modulePorts, nameToPinId
        );

        let unitProperties: [string, ComponentUnitDefinition][] = [];
        try {
            unitProperties = this.extractComponentUnitProperties(properties,
                ComponentTypes.module, ctx);
        } catch (err) {
            // Only add context to errors that have none
            if (err instanceof RuntimeExecutionError && err.startToken === undefined) {
                this.throwWithContext(ctx, err);
            }
            throw err;
        }

        const firstUnitDef = unitProperties[0][1];
        firstUnitDef.pins = tmpPorts;
        firstUnitDef.arrange = arrange;

        const blankParams: ParamDefinition[] = [];
        const props = {
            /** Should behave like a normal component (resistor, cap, etc.), 
             * do not duplicate the module if referenced. */
            copy: false,

            units: unitProperties,
        };

        const moduleInstanceName = this.getExecutor().getUniqueInstanceName();
        const moduleComponent = this.getExecutor().createComponent(
            moduleInstanceName, tmpPorts, blankParams, props, true) as ModuleComponent;

        moduleComponent.typeProp = ComponentTypes.module;

        const ctxPropertyBlock = ctx.property_block_expr();
        if (ctxPropertyBlock) {
            // Only parse the first one, ignore the others!
            const [firstBlock] = ctxPropertyBlock;
            const [keyName, expressionsBlock] = this.visitResult(firstBlock);

            if (keyName === ModuleContainsKeyword) {
                moduleComponent.moduleContainsExpressions = expressionsBlock;
                const executor = this.getExecutor();
                
                this.expandModuleContains(moduleComponent, 
                    executor.netNamespace,
                    executor.componentNamespace
                );
            }
        }

        if (moduleComponent.moduleContainsExpressions === undefined){
            this.throwWithContext(ctx, "Module has no `contains` block defined!");
        }

        // Use this as a placeholder.
        moduleComponent.setParam(ModuleContainsKeyword, true);

        this.setResult(ctx, moduleComponent);
    }

    visitCreateNetClassExpr = (ctx: CreateNetClassExprContext):void => {
        const ctxPropertiesBlock = ctx.properties_block();
        const properties = this.visitResult(ctxPropertiesBlock);

        if (!properties.has('name')){
            this.throwWithContext(ctx, "NetClass name not provided");
        }

        this.setResult(ctx, new NetClass(properties));
    }

    visitCreateBusExpr = (ctx: CreateBusExprContext): void => {
        const properties = this.visitResult(ctx.properties_block());
        const gridSize = 100;
        let style = "down"; // Default style

        // Create a custom component...
        if (!properties.get("pins")) {
            this.throwWithContext(ctx, "Bus pins not defined");
        }

        if (properties.has("style")){
            if (properties.get("style") === "up"){
                style = "up";
            }
        }
        const directionMultipler = (style === "down") ? 1 : -1;
        const typeProp = ComponentTypes.bus;

        const pins = properties.get("pins");
        let usePins = [];

        const pinsPosition: number[] = [];

        // Pins is a single number, then generate an increasing list starting from 1.
        if ((pins instanceof NumericValue)) {
            const numPins = pins.toNumber();
            for (let i = 0; i < numPins; i++) {
                usePins.push(i + 1);
                pinsPosition.push(i);
            }
        } else {
            usePins = pins;
        }
        
        let lastPinPosition = 0;
        const pinsDef: PinDefinition[] = [];

        for (let pinId of usePins) {
            if (Array.isArray(pinId)) {
                lastPinPosition += (pinId[0] as NumericValue).toNumber();
            } else {
                if (typeof pinId === "number" || (pinId instanceof NumericValue)) {
                    if (pinId instanceof NumericValue) {
                        pinId = pinId.toNumber();
                    }
                    pinsDef.push(new PinDefinition(pinId, PinIdType.Int, pinId.toString(), PinTypes.Passive));
                } else {
                    pinsDef.push(new PinDefinition(pinId, PinIdType.Str, pinId, PinTypes.Passive));
                }

                pinsPosition.push(lastPinPosition);
                lastPinPosition++;
            }
        }

        const numSignalPins = pinsDef.length;

        // Generate the drawing commands
        const drawingCommands = [];

         // Main pin used to generate the bus.
        // This needs to be unique.
        const mainBusPin = new PinDefinition(BusMainPinName, PinIdType.Str, 
            BusMainPinName, PinTypes.Bus);

        const busLineStart = directionMultipler * 0.5 * gridSize;
        const busLineEnd = busLineStart + gridSize * (lastPinPosition - 1);
        let useBusPinY = gridSize * (Math.floor(lastPinPosition/2)) + (directionMultipler === -1 ? -gridSize: 0);

        if (numSignalPins === 1){
            useBusPinY = 0;
        }

        // Draw main bus signal pin
        drawingCommands.push([
            PlaceHolderCommands.hpin,
            [mainBusPin.id, 
                numeric(0), numeric(useBusPinY), 
                numeric(-0.1)],
            new Map([["pin_only", true]]),
            null
        ]);

        // Draw each bus signal pin
        pinsDef.forEach((pinDef, index) => {
            drawingCommands.push([
                PlaceHolderCommands.hpin,
                [pinDef.id, 
                    numeric(-2 * gridSize), numeric(pinsPosition[index] * gridSize), 
                    numeric(1.5 * gridSize)],
                new Map([["display_name", true]]), null
            ]);
        });

        const usePinsDef = [mainBusPin, ...pinsDef];

        if (numSignalPins === 1) {
            drawingCommands.push([
                PlaceHolderCommands.line,
                [
                    numeric(-0.5 * gridSize), numeric(0),
                    numeric(0), numeric(0),
                ]
            ])
        } else {
            for (let i = 0; i < numSignalPins; i++) {
                drawingCommands.push([
                    PlaceHolderCommands.path,
                    [
                        'M', numeric(-0.7 * gridSize), numeric(pinsPosition[i] * gridSize),
                        'L', numeric(-0.5 * gridSize), numeric(pinsPosition[i] * gridSize),
                        'l', numeric(gridSize * 0.5), numeric(gridSize * 0.5 * directionMultipler),
                    ]
                ])
            }
        }

        if (properties.has('name')){
            const name = properties.get('name');
    
            drawingCommands.push([
                PlaceHolderCommands.label,
                [name, numeric(20), numeric(useBusPinY - 20)],
                new Map([["font_size", numeric(defaultPinIdTextSize)]]),
                null
            ]);
        }

        drawingCommands.push(...[
            [   // Set the main bus width
                PlaceHolderCommands.lineWidth,
                [Defaults.BusWireLineWidth]
            ],
            [   // Set the bus color
                PlaceHolderCommands.lineColor,
                [ColorScheme.BusWireColor],
            ],
            [
                // Draw the main bus line down
                PlaceHolderCommands.line,
                [
                    numeric(0), numeric(busLineStart),
                    numeric(0), numeric(busLineEnd),
                ]
            ]
        ]);
        
        const busParams: ParamDefinition[] = [];

        if (properties.has("name")){
            busParams.push(
                new ParamDefinition("bus_name", properties.get("name")));
        }

        const props = {
            units: [[
                'unit', {
                    pins: usePinsDef,
                    arrange: null,
                    display: new SymbolDrawingCommands(() => {
                        return drawingCommands;
                    }),
                    width: 100,

                    followWireOrientation: true,
                }
            ]],
        }

        const moduleInstanceName = this.getExecutor().getUniqueInstanceName();
        const busComponent = this.getExecutor().createComponent(
            moduleInstanceName, usePinsDef, busParams, props);
        busComponent.typeProp = typeProp;

        this.setResult(ctx, busComponent);
    }

    visitCreateBehaviorExpr = (ctx: CreateBehaviorExprContext): void => {
        const behavior = new ComponentBehavior(ctx.behavior_block(), this);
        this.setResult(ctx, behavior);
    }

    visitCreate_scenario_expr = (ctx: Create_scenario_exprContext): void => {
        this.log('created scenario');
        const scope = this.getScope();

        if (scope.scenario !== null) {
            this.throwWithContext(ctx, 'Nested scenarios not allowed');
        }

        const scenario = new Scenario();
        scope.scenario = scenario;
        this.scenarios.push(scenario);

        let testDescp: string| null = null;
        const ctxDataExpr = ctx.data_expr();

        // resolve the data expr
        if (ctxDataExpr) {
            testDescp = this.visitResult(ctxDataExpr);
            if (typeof testDescp !== "string") {
                this.throwWithContext(ctx, "Invalid description for scenario");
            }
            scenario.description = testDescp;
        }

        if (scenario.description === null){
            // Create description from the line number
            scenario.description = 'Scenario at line ' + getLinePositionAsString(ctx);
        }

        // setup the scenario methods
        linkScenarioFunctions(this.builtInContext, this);
        this.log('done linking scenario functions');

        const originalNetMap = scope.netMap;
        const clonedNetMap = originalNetMap.clone();

        clonedNetMap.getNets().forEach(([, , net]) => {
            scenario.solvedVoltages.set(net, HIGH_IMPEDANCE);
        });

        scope.netMap = clonedNetMap;
        this.log('scenario net map set up');

        try {
            this.visit(ctx.expressions_block());
            scenario.finalPass = true;
        } catch (err) {
            if (err instanceof ScenarioRuntimeError) {
                scenario.failError = err;
                scenario.finalPass = false;
            } else {
                scenario.errorWhenEvaluate = true;
                this.throwWithContext(ctx, err);
            }
        }

        // restore
        scope.netMap = originalNetMap;
        scope.scenario = null;

        unlinkScenarioFunctions(this.builtInContext);
    }

    visitBehavior_block = (ctx: Behavior_blockContext): void => {
        const items = ctx.behavior_block_expr();
        for (let i = 0; i < items.length; i++) {
            const innerCtx = items[i];
            const ctxAssignmentExpr = innerCtx.assignment_expr();
            const ctxFlowExpressions = innerCtx.flow_expressions();
            const ctxCallableExpr = innerCtx.callable_expr();
            const ctxBehaviorStateExpr = innerCtx.behavior_state_expr();

            if (ctxAssignmentExpr) {
                this.visit(ctxAssignmentExpr);
            } else if (ctxFlowExpressions) {
                this.visit(ctxFlowExpressions);
            } else if (ctxCallableExpr) {
                this.visit(ctxCallableExpr);
            } else if (ctxBehaviorStateExpr) {
                this.visit(ctxBehaviorStateExpr);
                
                // If the state condition is true, then it is match, so 
                // stop running further expressions.
                if (this.getResult(ctxBehaviorStateExpr) === true) {
                    break;
                }
            }
        }
    }

    visitBehavior_state_expr = (ctx: Behavior_state_exprContext): void => {
        const ctxDataExpr = ctx.data_expr();
        if (ctxDataExpr.length > 2) {
            this.throwWithContext(ctx, 'Invalid state syntax');
        }

        let ctxCondition: Data_exprContext;

        if (ctxDataExpr.length === 2) {
            ctxCondition = ctxDataExpr[1];
        } else {
            ctxCondition = ctxDataExpr[0];
        }

        const result = this.visitResult(ctxCondition);
        if (result) {
            this.visit(ctx.expressions_block());
            this.setResult(ctx, true);
        } else {
            this.setResult(ctx, false);
        }
    }

    visitProperty_block_expr = (ctx: Property_block_exprContext): void  => {
        const keyName = this.visitResult(ctx.property_key_expr());

        const expressionsBlock = ctx.expressions_block();

        this.setResult(ctx, [keyName, expressionsBlock]);
    }

    visitProperty_expr = (ctx: Property_exprContext): void => {
        // Handle multiple keys
        const ctxKeys = ctx.property_key_expr();
        const ctxValue = ctx.property_value_expr();

        const scope = this.getScope();
        const map = new Map<string, unknown>();

        // The value of each key is re-parsed each time.
        ctxKeys.forEach(ctxKey => {
            this.getScope().enterContext(ctxKey);
            this.getScope().enterContext(ctxValue);

            const keyName = this.visitResult(ctxKey);
            const value = this.visitResult(ctxValue);

            scope.triggerPropertyHandler(this, value, ctxValue);

            this.getScope().exitContext();
            this.getScope().exitContext();

            if (value instanceof UndeclaredReference && (
                value.reference.rootValue === undefined
                && value.reference.value === undefined
            )) {
                throw value.throwMessage();
            }

            // Map stores the result of key and value.
            map.set(keyName, value);
        });
        
        // Return result to higher contexts.
        this.setResult(ctx, map);
    }

    visitSingle_line_property = (ctx: Single_line_propertyContext): void => {
        this.getScope().enterContext(ctx);

        let value;
        if (ctx.data_expr().length === 1) {
            value = this.visitResult(assertDefined(ctx.data_expr(0), "Missing data expression"));
        } else {
            value = ctx.data_expr().map((item, index) => {
                this.getScope().enterContext(index);
                const result = this.visitResult(item);
                this.getScope().triggerPropertyHandler(this, result, item);
                this.getScope().exitContext();
                return result;
            });
        }

        this.getScope().exitContext();
        this.setResult(ctx, value);
    }

    visitWithBracketsProperty = (ctx: WithBracketsPropertyContext): void => {
        // Same handling
        this.visitSingle_line_property(ctx);
    }

    visitProperties_block = (ctx: Properties_blockContext): void => {
        const result = new Map<string, PropertyValue>();

        // For duplicated keys, track a counter value with the key.
        const keyCounter = new Map<string, number>();

        ctx.property_expr().forEach(item => {
            const property: PropertyMap = this.visitResult(item);

            // Get out all items, by default
            for (const [key, value] of property) {

                let useKey = key;

                const counterValue = keyCounter.get(key) ?? 0;
                keyCounter.set(key, counterValue + 1);

                if (counterValue > 0){
                    useKey = key + ':' + counterValue;
                }

                result.set(useKey, value);
            }
        });

        this.setResult(ctx, result);
    }

    visitNested_properties = (ctx: Nested_propertiesContext): void => {
        this.passResult(ctx, ctx.children[0]);
    }

    visitProperty_key_expr = (ctx: Property_key_exprContext): void => {
        const ctxID = ctx.ID();
        const ctxIntegerValue = ctx.INTEGER_VALUE();
        const ctxStringValue = ctx.STRING_VALUE();

        let result: string| number| null = null;
        if (ctxID) {
            result = ctxID.getText();
        } else if (ctxIntegerValue) {
            result = Number(ctxIntegerValue.getText());
        } else if (ctxStringValue) {
            result = this.prepareStringValue(ctxStringValue.getText());
        }
        this.setResult(ctx, result);
    }

    visitData_expr_with_assignment = (ctx: Data_expr_with_assignmentContext): void => {
        let dataResult: ComplexType = null;
        let componentCtx!: ParserRuleContext;

        const ctxDataExpr = ctx.data_expr();
        const ctxAssignmentExpr = ctx.assignment_expr();

        let referenceType: ReferenceTypes | null = null;

        if (ctxDataExpr) {
            componentCtx = ctxDataExpr;

            this.setResult(ctxDataExpr, { keepReference: true });
            const reference = this.visitResult(ctxDataExpr) as AnyReference;
            if (reference.found) {
                referenceType = reference.type;

                const { trailers = [], rootValue = null } = reference;
                if (rootValue instanceof ClassComponent && trailers.length > 0
                    && trailers[0] === ModuleContainsKeyword) {
                        
                    dataResult = rootValue;
                    const moduleLocation = this.placeModuleContains(dataResult as ModuleComponent);
                    if (moduleLocation !== null) {
                        // Return the last location within the module.
                        this.setResult(ctx, [moduleLocation.component, moduleLocation.pin]);
                        return;
                    }
                }

                dataResult = unwrapValue(reference);
            } else {
                dataResult = reference;
            }

        } else if (ctxAssignmentExpr) {
            dataResult = this.visitResult(ctxAssignmentExpr);
            componentCtx = ctxAssignmentExpr;
        }

        if (typeof dataResult === "string"){
            // Handle as a point ID
            dataResult = this.getExecutor().resolveVariable(
                this.executionStack, dataResult);
        }

        // Unwrap the reference, if it is a reference.
        dataResult = unwrapValue(dataResult);        

        if (dataResult === null || dataResult === undefined) {
            if (componentCtx){
                this.throwWithContext(componentCtx, 
                    "Could not find component: " + componentCtx.getText());
            } else {
                this.throwWithContext(ctx, "Failed to parse");
            }
        }

        if (dataResult instanceof ClassComponent
            && dataResult.copyProp) {
            dataResult = this.getExecutor().copyComponent(dataResult);
        }

        if (dataResult instanceof SymbolDrawingCommands) {
            const executor = this.getExecutor();
            if (executor.graphicsComponentMap.has(dataResult)) {
                dataResult = executor.graphicsComponentMap.get(dataResult) as ClassComponent;
            } else {
                dataResult = this.createComponentFromGraphics(dataResult, componentCtx);
            }
        }

        if (dataResult && dataResult instanceof ClassComponent) {
            // Modifiers will only affect the default component unit.
            const defaultUnit = dataResult.getUnit();

            const modifiers = ctx.component_modifier_expr();
            modifiers.forEach(modifier => {
                const modifierText = assertDefined(modifier.ID(0), "Missing modifier name").getText();
                const ctxDataExpr = assertDefined(modifier.data_expr(), "Missing modifier value");

                // This is needed to preserve the IDs for xy, etc.
                this.setResult(ctxDataExpr, {keepReference: true});
                const result = this.visitResult(ctxDataExpr);

                let shouldIgnoreWireOrientation = false;

                if (modifierText === ParamKeys.flip) {
                    const flipValue = result as string;
                    let didSetX = false;
                    let didSetY = false;

                    if (flipValue.indexOf('x') !== -1) {
                        defaultUnit.setParam(ParamKeys.flipX, numeric(1));
                        didSetX = true;
                    }

                    if (flipValue.indexOf('y') !== -1) {
                        defaultUnit.setParam(ParamKeys.flipY, numeric(1));
                        didSetY = true;
                    }

                    // If only both x and y are set, then ignore the wire direction.
                    shouldIgnoreWireOrientation = didSetX && didSetY;

                } else if (modifierText === ParamKeys.angle) {
                    defaultUnit.setParam(ParamKeys.angle, result as NumericValue);
                    shouldIgnoreWireOrientation = true;
                } else {
                    // For all other params, set it directly on the component.
                    if (result instanceof DeclaredReference && !result.found){
                        this.throwWithContext(modifier, "Failed to resolve modifier value");
                    }
                    
                    dataResult.setParam(modifierText, result);
                }

                if (shouldIgnoreWireOrientation) {
                    // User defined modifiers will overwrite the
                    // wire orientation
                    defaultUnit.useWireOrientationAngle = false;
                }
            });
        }


        let pinValue: PinId | null = null;
        const ctxPinSelectExpr = ctx.pin_select_expr();

        if (ctxPinSelectExpr) {
            pinValue = this.visitResult(ctxPinSelectExpr);
        } else {
            if (dataResult instanceof ClassComponent) {
                pinValue = (dataResult as ClassComponent).getDefaultPin();
            }  else {
                if (dataResult instanceof UndeclaredReference){
                    const undeclaredRef = (dataResult as UndeclaredReference);
                    this.throwWithContext(
                        componentCtx,
                        'Invalid component: ' + undeclaredRef.reference.name
                    )
                } else {
                    if (referenceType === ReferenceTypes.function){
                        this.throwWithContext(
                            componentCtx,
                            'Function definition used for component'
                        );
                    } else {
                        this.throwWithContext(
                            componentCtx,
                            'Invalid component'
                        );
                    }
                }
            }
        }

        this.setResult(ctx, [dataResult, pinValue]);
    }

    /** Creates a new context and execute the expressions within the module
     *  `contains` block. */
    private expandModuleContains(component: ModuleComponent, 
        netNamespace: string, componentNamespace: string): void {
        this.getExecutor().log('expanding module `contains`')

        const executionStack = this.executionStack;
        const executor = this.getExecutor();

        const executionContextName = 
            executor.namespace + Delimiter1
            + component.instanceName
            + Delimiter1 + component.moduleCounter;

        const tmpNamespace = this.getNetNamespace(
            netNamespace,
            "+/" + component.instanceName + Delimiter1 + component.moduleCounter
        );

        this.enterNewChildContext({
            executionStack,
            parentContext: executor,
            contextName: executionContextName,
            options: {
                netNamespace: tmpNamespace,
                componentNamespace,
            },
            scopeParentContext: executor,
        });

        component.moduleCounter += 1;

        // Create all the internal circuits of the module
        this.visit(component.moduleContainsExpressions);

        // Done with the new context
        const executionContext = assertDefined(executionStack.pop(), "Empty execution stack");

        // Defer the merging of execution context
        component.moduleExecutionContext = executionContext;
        component.moduleExecutionContextName = executionContextName;

        this.linkModuleSymbolWithContains(component, executionContext);
    }

    private linkModuleSymbolWithContains(moduleComponent: ModuleComponent,
        executionContext: ExecutionContext): void {

        this.log('link module symbol')

        // Link the module pins with the internal pins
        const modulePinMapping = new Map<string, number>();

        moduleComponent.pins.forEach(pin => {
            const pinName = pin.name;
            modulePinMapping.set(pinName, pin.id);
        });

        const pinIdToPortMap = new Map<number, ClassComponent>();
        moduleComponent.modulePinIdToPortMap = pinIdToPortMap;

        for (const [, component] of executionContext.scope.instances) {
            // Skip ports that were created but never placed
            if (component.isPort && component.getFirstCtxReference(true) !== null) {
                // Link sub-circuit ports to module pin

                // Get the port name, which is the net name
                const portName = component.parameters.get(ParamKeys.net_name);
                const modulePinId = getOrThrow(modulePinMapping, portName, "module pin");

                pinIdToPortMap.set(modulePinId, component);

                // Determine the port type and apply back to the module
                // symbol
                const portType = getPortType(component);
                const tmpPin = getOrThrow(moduleComponent.pins, modulePinId, "module pin");
                tmpPin.pinType = portType;
            }
        }
    }

    private placeModuleContains(moduleComponent: ModuleComponent): { component: ClassComponent, pin: PinId, wire: number } | null {
        if (moduleComponent.typeProp === ComponentTypes.module
            && moduleComponent.moduleContainsExpressions) {
            this.log('place module `contains`');

            // Merge directly into the current execution namespace
            this.getExecutor().mergeScope(
                moduleComponent.moduleExecutionContext.scope,
                moduleComponent.moduleExecutionContextName
            );

            this.log('connect module ports');
            // Link module ports to inner ports
            for (const [pinId, portComponent] of moduleComponent.modulePinIdToPortMap) {
                this.getExecutor().atComponent(
                    moduleComponent, pinId
                );

                this.getExecutor().toComponent(
                    portComponent, 1
                );
            }

            const scope = this.getScope();
            return {
                component: scope.currentComponent!,
                pin: scope.currentPin!,
                wire: scope.currentWireId
            };
        }

        return null;
    }

    visitUnaryOperatorExpr = (ctx: UnaryOperatorExprContext): void => {
        let value = this.visitResult(ctx.data_expr());
        this.checkValueUndefined(value, ctx.data_expr());

        if (ctx.Not()) {
            if (typeof value === "boolean") {
                value = !value;
            } else if (value instanceof NumericValue){
                value = (value.toNumber() === 0) ? true: false;
            } else {
                this.throwWithContext(ctx, 'Failed to do Not operation');
            }
        } else if (ctx.Minus()) {
            if (value instanceof NumericValue){
                value = value.neg();
            } else if (value instanceof HighImpedanceValue) {
                // Hi-Z propagates unchanged through negation.
            } else {
                this.throwWithContext(ctx, 'Failed to do Negation operator');
            }
        }

        this.setResult(ctx, value);
    }

    visitCreateExpr = (ctx: CreateExprContext): void => {
        const result = this.visitResult(ctx.create_expr());
        this.setResult(ctx, result);
    }
    
    visitBinaryOperatorExpr = (ctx: BinaryOperatorExprContext): void => {
        const ctx0 = assertDefined(ctx.data_expr(0), "Missing data expression");
        const ctx1 = assertDefined(ctx.data_expr(1), "Missing data expression");

        let value1: number | boolean | NumericValue | HighImpedanceValue = this.visitResult(ctx0);
        let value2: number | boolean | NumericValue | HighImpedanceValue = this.visitResult(ctx1);

        const extraData = this.resultMetaData.get(ctx0);
        if (extraData === false) {
            // An earlier link in this chain already short-circuited to false.
            this.setResult(ctx, false);
            this.resultMetaData.set(ctx, false);
            return;
        }

        if (Array.isArray(extraData) && extraData.length === 2) {
            // chained comparison handling
            if (!value1) {
                // If false then stop parsing further and do not pass an
                // extra result data.
                this.setResult(ctx, false);
                this.resultMetaData.set(ctx, false);
                return;
            }
            value1 = extraData[1] as number;

        } else {
            if (value1 instanceof NumericValue) {
                value1 = value1.toNumber();
            }

            this.checkValueUndefined(value1, assertDefined(ctx.data_expr(0), "Missing data expression"));
        }

        if (value2 instanceof NumericValue) {
            value2 = value2.toNumber();
        }

        this.checkValueUndefined(value2, assertDefined(ctx.data_expr(1), "Missing data expression"));

        if (value1 instanceof HighImpedanceValue || value2 instanceof HighImpedanceValue) {
            // NaN-mirroring: any comparison touching Hi-Z is false, except !=
            // which is true (Hi-Z never equals anything, including itself).
            // Store a `false` sentinel (not the raw operands) so a chained
            // comparison (a < HiZ < b) short-circuits the whole chain to false.
            const result = ctx.NotEquals() ? true : false;
            this.setResult(ctx, result);
            this.resultMetaData.set(ctx, false);
            return;
        }

        const result = this.commonBinaryCompare(value1, value2, ctx);
        this.setResult(ctx, result);

        this.resultMetaData.set(ctx, [value1, value2]);
    }

    private commonBinaryCompare(
        value1: number | boolean,
        value2: number | boolean,
        ctx: BinaryOperatorExprContext): boolean | null {

        let result: boolean | null = null;

        if (ctx.Equals()) {
            result = value1 == value2; // Boolean result
        } else if (ctx.NotEquals()) {
            result = value1 != value2;
        } else if (ctx.GreaterThan()) {
            result = value1 > value2;
        } else if (ctx.GreatOrEqualThan()) {
            result = value1 >= value2;
        } else if (ctx.LessThan()) {
            result = value1 < value2;
        } else if (ctx.LessOrEqualThan()) {
            result = value1 <= value2;
        }

        return result;
    }


    visitLogicalOperatorExpr = (ctx: LogicalOperatorExprContext): void => {
        const ctx0 = assertDefined(ctx.data_expr(0), "Missing data expression");
        const ctx1 = assertDefined(ctx.data_expr(1), "Missing data expression");

        let value1: number | boolean | NumericValue = this.visitResult(ctx0);
        if (value1 instanceof NumericValue){
            value1 = value1.toNumber();
        }
        this.checkValueUndefined(value1, assertDefined(ctx.data_expr(0), "Missing data expression"));

        
        // Skip evaluating value2 when value1 already determines the result
        let skipEvalValue2 = false;

        const isLogicalOr = ctx.LogicalOr();
        const isLogicalAnd = ctx.LogicalAnd();

        // `||` short-circuits only when value1 is truthy
        if (isLogicalOr && value1) {
            skipEvalValue2 = true;
        }

        // `&&` short-circuits only when value1 is falsy
        if (isLogicalAnd && !value1) {
            skipEvalValue2 = true;
        }
        
        let value2: number | boolean = false;
        if (!skipEvalValue2){
            value2 = this.visitResult(ctx1);
            if (value2 instanceof NumericValue){
                value2 = value2.toNumber();
            }    
        }

        this.checkValueUndefined(value2, assertDefined(ctx.data_expr(1), "Missing data expression"));
        
        let result: number | boolean | null = null;

        if (ctx.LogicalAnd()) {
            result = value1 && value2;

        } else if (isLogicalOr) {
            result = value1 || value2;
        }

        if (typeof result === "number"){
            result = numeric(result);
        }

        this.setResult(ctx, result);
    }

    visitMultiplyExpr = (ctx: MultiplyExprContext): void => {
        const value1 = this.resolveDataExpr<number>(ctx.data_expr(0));
        const value2 = this.resolveDataExpr<number>(ctx.data_expr(1));

        const mulOp = ctx.Multiply() ? '*' : ctx.Divide() ? '/' : '%';
        this.checkNoArrayOperands(ctx, mulOp, value1, value2);

        const operator = new NumberOperator();
        const tmpValue1 = operator.prepare(value1);
        const tmpValue2 = operator.prepare(value2);

        this.checkValueUndefined(tmpValue1, assertDefined(ctx.data_expr(0), "Missing data expression"));
        this.checkValueUndefined(tmpValue2, assertDefined(ctx.data_expr(1), "Missing data expression"));

        let result: number | null | NumberOperatorType | HighImpedanceValue = null;
        if (ctx.Multiply()) {
            result = operator.multiply(tmpValue1, tmpValue2);
        } else if (ctx.Divide()) {
            result = operator.divide(tmpValue1, tmpValue2);
        } else if (ctx.Modulus()) {
            result = operator.modulus(tmpValue1, tmpValue2);
        }

        this.setResult(ctx, result);
    }

    visitAdditionExpr = (ctx: AdditionExprContext): void => {
        const value1 = unwrapValue(
            this.resolveDataExpr<number>(ctx.data_expr(0)));
        const value2 = unwrapValue(
            this.resolveDataExpr<number>(ctx.data_expr(1)));

        this.checkValueUndefined(value1, assertDefined(ctx.data_expr(0), "Missing data expression"));
        this.checkValueUndefined(value2, assertDefined(ctx.data_expr(1), "Missing data expression"));

        if (ctx.Addition()) {
            this.setResult(ctx, this.addValues(ctx, value1, value2));
        } else {
            this.checkNoArrayOperands(ctx, '-', value1, value2);
            const operator = new NumberOperator();
            this.setResult(ctx, operator.subtraction(
                operator.prepare(value1), operator.prepare(value2)));
        }
    }

    visitFunction_def_expr = (ctx: Function_def_exprContext): void => {
        const functionName = ctx.ID().getText();

        // TODO: include the filepath
        const uniqueFunctionID = '__._' + assertDefined(ctx.start, "Missing start token").line + '_' 
            + assertDefined(ctx.start, "Missing start token").column + '_' + functionName + '_' + this.environment.hashStringSHA256(ctx.getText());

        // These are the defined arguments for the function
        let funcDefinedParameters: FunctionDefinedParameter[] = [];
        const ctxFunctionArgsExpr = ctx.function_args_expr();
        if (ctxFunctionArgsExpr) {
            funcDefinedParameters = this.visitResult(ctxFunctionArgsExpr);
        }

        const executionStack = this.executionStack;
        const functionCounter = { counter: 0 };

        const resolveNet = this.createNetResolver(executionStack);
        const resolveComponentPinNet = this.createComponentPinNetResolver(executionStack);
        const parentCtx = executionStack[executionStack.length - 1];

        const __runFunc = (passedInParameters:CallableParameter[], 
            options: CFunctionOptions): [
            executionContext: ExecutionContext, 
            result: ComplexType | null] => {

            // The function definition context is used, because this is the 
            // part where the repetition starts, so the refdes needs to be
            // indexed.
            const executor = this.getExecutor();

            const functionCounterIndex = functionCounter['counter'];
            functionCounter['counter'] += 1;
            
            const executionContextName = `${functionName}-${functionCounterIndex}`;
        
            const newExecutor = this.handleEnterContext({
                executor,
                executionStack,
                contextName: executionContextName,
                ctx,
                options,
                funcDefinedParameters,
                passedInParameters,
                scopeParentContext: parentCtx
            });

            newExecutor.scope.presetLocalVariables = functionEntry.localVariableNames;

            const sameComponentNamespace = executor.componentNamespace === options.componentNamespace;
            if (sameComponentNamespace){
                this.log(`executors has same component namespace, same tmpComponentNamespaceId is used: ${executor.tmpComponentNamespaceId}`);
                newExecutor.tmpComponentNamespaceId = executor.tmpComponentNamespaceId;
            }

            // TODO: check if need to overwrite this.
            newExecutor.resolveNet = resolveNet;
            newExecutor.resolveComponentPinNet = resolveComponentPinNet;

            const returnValue = this.runExpressions(newExecutor,
                ctx.function_expr());
            
            // Function execution is completed, get the last executor
            const lastExecution = this.handlePopContext(executor,
                executionStack, 
                executionContextName
            );

            if (sameComponentNamespace){
                executor.tmpComponentNamespaceId = newExecutor.tmpComponentNamespaceId;
                this.log(`executors have same namespace, update tmpComponentNamespaceId: ${executor.tmpComponentNamespaceId}`);
            }

            // Return the last execution context and the final return value of the function
            return [lastExecution, returnValue];
        };

        // Get local assignments within the function.
        const localSymbolVisitor = new SymbolValidatorVisitor(true, null,
            this.environment);

        localSymbolVisitor.ignoreFunctionDefs = true;
        localSymbolVisitor.localAssignmentOnly = true;

        localSymbolVisitor.visitChildren(ctx);
        const symbolTable = localSymbolVisitor.getSymbols();

        const functionEntry = this.getExecutor().createFunction(
            this.getExecutor().namespace, functionName, __runFunc,
            ctx, uniqueFunctionID);

        // Set file path to where function is defined.
        functionEntry.filePath = this.getCurrentFile();

        const localVariables: string[] = [];

        for (const [, item] of symbolTable.getSymbols()) {
            // The `localAssignmentOnly` flag only retuns symbols without
            // any trailers.
            if (item.type === ParseSymbolType.Variable) {
                localVariables.push(item.id as string);
            }
        }

        functionEntry.localVariableNames = localVariables;
    }

    visitAt_block_pin_expr = (ctx: At_block_pin_exprContext): void => {
        const executor = this.getExecutor();
        const scope = this.getScope();
        const scopeLevel = scope.scopeLevel;

        const params = this.getResult(ctx);
        const blockIndex = params.index as number;

        let useComponent!: ClassComponent;

        // Get the position from the blockstack at the parent scope level
        // Find the nearest block stack entry with AtBlock
        for (let i = scopeLevel - 1; i >= 0; i--) {
            const blockStackEntry = getOrThrow(scope.blockStack, i, "block stack entry");
            if (blockStackEntry.type === BlockTypes.AtBlock) {
                useComponent = blockStackEntry.start_point[0];
                break;
            }
        }

        // Close any open path blocks. Depending on path block type, 
        // this might change the current location, so the earlier statement
        // saves the correct location within the `at` block.
        executor.closeOpenPathBlocks(); 

        const allPropKeys = ctx.property_key_expr().map(ctxPropKey => {
            return this.visitResult(ctxPropKey);
        });

        allPropKeys.forEach(propKey => {
            const atPin: PinId = new PinId(propKey);

            executor.atComponent(useComponent, atPin, {
                addSequence: true
            });

            executor.log(`at block pin expressions, pin id: ${atPin}`);

            const ctxExpression = ctx.non_newline_expression();
            const ctxExpressionsBlock = ctx.expressions_block();

            if (ctxExpression.length > 0) {
                this.runExpressions(executor, ctxExpression);
            } else if (ctxExpressionsBlock) {
                this.visit(ctxExpressionsBlock);
            }
        });

        // Do not go back at the end of the expression, let the upper context
        // reset the current point.

        // Special handling: If direct parent scope is a 'join' block, then
        // treat the block ending like a join block too.
        // TODO: Explore if this could be merged with path blocks
        const parentBlockStackEntry = getOrThrow(scope.blockStack, scopeLevel-1, "block stack entry");
        if (parentBlockStackEntry.type === BlockTypes.Join){
            if (blockIndex === 0 && parentBlockStackEntry.current_index === 0){
                // Treat it as a join block.
                executor.addPointForBlockType(BlockTypes.Join);

                parentBlockStackEntry.end_point = [
                    assertDefined(scope.currentComponent, "Missing current component"),
                    scope.currentPin,
                    scope.currentWireId
                ];
            } else {
                const { end_point: finalPoint } = parentBlockStackEntry;
                const [component, pin] = finalPoint;
                executor.toComponent(component, pin, { addSequence: true });
            }
        }
    }

    visitAt_block_expressions = (ctx: At_block_expressionsContext):void => {
        let atBlockPinIndex = 0;

        for (const tmpCtx of ctx.at_block_expressions_inner()) {
            const ctxAtBlockPin = tmpCtx.at_block_pin_expr();
            if (ctxAtBlockPin) {
                this.setResult(ctxAtBlockPin, { index: atBlockPinIndex });
                atBlockPinIndex++;
                this.visit(ctxAtBlockPin);
            } else {
                this.visit(assertDefined(tmpCtx.expression(), "Missing expression"));
            }
        }
    }

    visitAt_block_header = (ctx: At_block_headerContext):void => {
        // This is only used for adding refdes annotation.
        // Extract the component link and attach it to this context instead, so
        // that the insertion point for the comment will be correct (after
        // the ':' character)

        const ctxAtComponent = ctx.at_component_expr();
        this.visit(ctxAtComponent);

        const [currentComponent, ] = this.getExecutor().getCurrentPoint();  

        this.componentCtxLinks.delete(ctxAtComponent);
        this.componentCtxLinks.set(ctx, currentComponent);

        // Multiple annotation comments might be set.
        ctx.annotation_comment_expr().forEach(ctx => {
            this.visit(ctx);
        });
    }

    visitAt_block = (ctx: At_blockContext): void => {
        const executor = this.getExecutor();
        const scope = this.getScope();
        const scopeLevel = scope.scopeLevel;

        // If there is an existing block, then close it.
        if (scope.blockStack.has(scopeLevel)){
            executor.exitBlocks();
        }

        const ctxAtBlockComponent = ctx.at_block_header();
        this.visit(ctxAtBlockComponent);

        const [currentComponent, currentPin] = executor.getCurrentPoint();
        
        // Save current location in the block stack.
        scope.blockStack.set(scopeLevel, {
            start_point: [
                scope.currentComponent,
                scope.currentPin,
                scope.currentWireId
            ],
            end_point: null,
            current_index: 0,
            type: BlockTypes.AtBlock,
        })

        executor.log('entering at block');
        executor.scope.scopeLevel += 1; // Child level is one level deeper.

        this.visit(ctx.at_block_expressions());

        executor.scope.scopeLevel -= 1;

        // Once all done, then restore.
        executor.scope.setCurrent(currentComponent, currentPin);

        // Clear the block stack.
        scope.blockStack.delete(scopeLevel);

        executor.log('leaving at block');
    }

    visitWire_expr = (ctx: Wire_exprContext): void => {
        const segments = [];
        ctx.ID().forEach((ctxId, index) => {
            const valueText = ctxId.getText();
            const ctxDataExpr = ctx.data_expr(index);

            let value: Direction | null = null;

            // Accept alternative direction symbols.
            switch(valueText){
                case 'right':
                case 'rg':
                case 'r':
                    value = Direction.Right;
                    break;
                case 'left':
                case 'lf':
                case 'l':
                    value = Direction.Left;
                    break;
                case 'up':
                case 'u':
                    value = Direction.Up;
                    break;
                case 'down':
                case 'dw':
                case 'd':
                    value = Direction.Down;
                    break;
            }

            if ((valueText === WireAutoDirection.Auto || valueText === WireAutoDirection.Auto_) && ctxDataExpr === null) {
                segments.push([valueText]);
            } else if (this.acceptedDirections.indexOf(value) !== -1 && ctxDataExpr) {
                const useValue = this.visitResult(ctxDataExpr) as NumericValue;
                segments.push([value, new UnitDimension(useValue.toNumber())]);
            } else {
                // Invalid segment
                this.throwWithContext(ctx, "Invalid wire expression");
            }
        });

        if (segments.length === 0){
            this.throwWithContext(ctx, "Invalid wire expression");
        }
        
        const newWire = this.getExecutor().addWire(segments, ctx);
        this.creationCtx.set(newWire, ctx);
        this.wireCreationFile.set(newWire, this.getCurrentFile());

        this.wireCtxLinks.set(newWire, ctx);
    }

    visitPoint_expr = (ctx: Point_exprContext): ComponentPin => {
        const ctxDataExpr = ctx.data_expr();

        // Visit expression to get the name/reference.
        this.setResult(ctxDataExpr, { keepReference: true });
        const result = this.visitResult(ctxDataExpr);

        let pointValue: string;
        if (result.found) {
            const resultValue = unwrapValue(result);
            if (typeof resultValue === 'string') {
                pointValue = resultValue;
            } else {
                throw new RuntimeExecutionError('Invalid value for point');
            }
        } else {
            if (typeof result === "string") {
                pointValue = result;
            } else {
                // Parse the identifier
                pointValue = result.name;
                throw new RuntimeExecutionError("No longer supported", ctx);
            }
        }

        return this.getExecutor().addPoint(pointValue);
    }
    
    visitDouble_dot_property_set_expr = (ctx: Double_dot_property_set_exprContext): void => {
        const result = this.visitResult(ctx.data_expr());
        
        const scope = this.getScope();
        const useObject = scope.lastObjectReference;

        const lastReference = new AnyReference({
            found: true,
            value: useObject,
            type: ReferenceTypes.instance,
            trailerIndex: 0,
        });

        const firstId = ctx.ID().getText();

        if (useObject instanceof Frame
            && !(Object.values(FrameParamKeys) as string[]).includes(firstId)) {
            this.warnLogger.add(WarningStage.Execution, WarningCode.FrameUnknownProperty,
                `Unknown frame property "..${firstId}" is not a recognized frame/sheet `
                    + `parameter and will be ignored`,
                { ctx });
        }

        if (useObject instanceof Frame && firstId === FrameParamKeys.PlaceDefault) {
            this.validateBoolean(result, ctx);
        }

        const referenceWithFirstID = this.getExecutor().resolveTrailers(
            null, lastReference.value, [firstId]);

        const useReference = this.resolveTrailersForReference(
            referenceWithFirstID, 
            null, null, ctx);
        
        this.assignValueToReference([], useReference, ctx, result);
    }

    visitExpressions_block = (ctx: Expressions_blockContext): void => {
        this.runExpressions(this.getExecutor(), ctx.expression());
    }

    visitFrame_expr = (ctx: Frame_exprContext): void => {
        // Frame can be either a 'sheet' or 'frame'. 'sheet' frames have 
        // fixed dimensions based on the document page size.

        let frameType = FrameType.Frame;
        if (ctx.Sheet()) {
            frameType = FrameType.Sheet;
        }

        const activeFrame =
            this.getScope().frames.find(
                frame => frame.frameId === this.getScope().currentFrameId);
        
        if (activeFrame && activeFrame.frameType === FrameType.Sheet){
            if (frameType === FrameType.Sheet){
                // Cannot have nested sheets!
                this.throwWithContext(ctx, "Nested sheets are not allowed");
            }
        }

        const ctxExpressionsBlock = ctx.expressions_block();

        if (ctxExpressionsBlock ){
            // Modifiers are plain identifiers, so a bare modifier name with
            // no title (e.g. `frame row:`) parses as the title expression.
            const modifiers = ctx._modifiers.map(token => assertDefined(token.text, "Missing modifier text"));
            let ctxTitle = ctx._title;
            if (ctxTitle && FrameModifiers.includes(ctxTitle.getText())) {
                modifiers.unshift(ctxTitle.getText());
                ctxTitle = undefined;
            }

            let title: unknown = undefined;
            if (ctxTitle) {
                title = this.visitResult(ctxTitle);
                if (typeof title !== "string") {
                    this.throwWithContext(ctxTitle, "Frame title must be a string");
                }
            }

            const seen = new Set<string>();
            for (const modifier of modifiers) {
                if (!FrameModifiers.includes(modifier)) {
                    this.throwWithContext(ctx, `Unknown frame modifier '${modifier}'`);
                }
                if (seen.has(modifier)) {
                    this.throwWithContext(ctx, `Duplicate frame modifier '${modifier}'`);
                }
                seen.add(modifier);
            }
            if (seen.has('row') && seen.has('column')) {
                this.throwWithContext(ctx, "Frame cannot be both 'row' and 'column'");
            }
            if (frameType === FrameType.Sheet && seen.has('layout')) {
                this.throwWithContext(ctx, "Sheet does not accept modifier 'layout'");
            }

            const frameId = this.getExecutor().enterFrame(frameType);
            const frame = this.getExecutor().scope.frames[frameId - 1];
            frame.sourceLine = ctx.start?.line ?? null;
            frame.sourceFile = this.getCurrentFile();
            if (title !== undefined) {
                frame.parameters.set(FrameParamKeys.Title, title);
            }
            if (seen.has('row')) {
                frame.parameters.set(FrameParamKeys.Direction, FramePlotDirection.Row);
            } else if (seen.has('column')) {
                frame.parameters.set(FrameParamKeys.Direction, FramePlotDirection.Column);
            }
            // Set before the body so '..padding' and '..border' can override.
            if (seen.has('layout')) {
                frame.parameters.set(FrameParamKeys.Padding, numeric(0));
                frame.parameters.set(FrameParamKeys.Border, numeric(0));
            }
            this.visit(ctxExpressionsBlock);
            this.getExecutor().exitFrame(frameId);
            this.getScope().currentFrameId = -1;
        }
    }

    visitDecorator_namespace_expr = (ctx: Decorator_namespace_exprContext): void => {
        let dataValue: AnyReference | string;

        let netNamespace = null;
        const hasPlus = ctx.Addition();
        const hasDivide = ctx.Divide();

        // Net namespace is defined
        if (hasDivide){
            const ctxDataExpr = ctx.data_expr();
            
            if (ctxDataExpr) {
                this.setResult(ctxDataExpr, { keepReference: true, 
                    throwUndefined: false});
                dataValue = this.visitResult(ctxDataExpr);

                if (typeof dataValue === "string") {
                    // String literal or computed (e.g. concatenation) expression -
                    // the common case for parametric namespaces such as /("ch" + i).
                    netNamespace = "/" + dataValue;
                } else if (dataValue instanceof AnyReference && dataValue.found &&
                    typeof dataValue.value === "string") {
                    // A declared variable holding a string, e.g. `chname = "ch0"` then
                    // `/chname`.
                    netNamespace = "/" + dataValue.value;
                } else if (dataValue instanceof AnyReference && dataValue.name) {
                    // Bare namespace tag, e.g. `/scope1` - resolveVariable finds no
                    // such declared variable (found === false), but `.name` carries
                    // the identifier text itself, which is the intended namespace
                    // string for this syntax.
                    netNamespace = "/" + dataValue.name;
                } else {
                    this.throwWithContext(ctxDataExpr,
                        "Failed to resolve net namespace value: '" +
                        ctxDataExpr.getText() + "' did not evaluate to a string");
                }
            }

            // A bare '/' with no name refers to the global net namespace.
            if (netNamespace === null) {
                netNamespace = "/";
            }

            netNamespace = (hasPlus ? "+" : "") + netNamespace;
        }

        const createComponentNamespace = (hasDivide && ctx.AtChar().length === 2)
            || (!hasDivide);

        this.setResult(ctx, {
            netNamespace,
            createComponentNamespace,
        });
    }

    visitIf_expr = (ctx: If_exprContext): void => {
        const result = this.visitResult(ctx.data_expr());

        let resultValue = result;
        if (result instanceof UndeclaredReference){
            resultValue = false;
        }

        if (resultValue) {
            this.visit(ctx.expressions_block());
        } else {
            const ctxInnerIfExprs = ctx.if_inner_expr();
            let innerIfWasTrue = false;

            for (let i = 0; i < ctxInnerIfExprs.length; i++) {
                const innerResult = this.visitResult(ctxInnerIfExprs[i]);

                // If this was true, then ignore further states
                if (innerResult) {
                    innerIfWasTrue = true;
                    break;
                }
            }

            if (!innerIfWasTrue) {
                // Run the else statement
                const elseCtx = ctx.else_expr();

                if (elseCtx) {
                    this.visit(elseCtx);
                }
            }
        }
    }

    visitIf_inner_expr = (ctx: If_inner_exprContext): void => {
        const result = this.visitResult(ctx.data_expr());

        if (result) {
            this.visit(ctx.expressions_block());
        }

        this.setResult(ctx, result);
    };

    visitWhile_expr = (ctx: While_exprContext): void => {
        const dataExpr = ctx.data_expr();
        let keepLooping = true;

        this.log('enter while loop');

        const executor = this.getExecutor();
        executor.addBreakContext(ctx);

        let counter = 0;

        while (keepLooping) {
            // Evaulate the while condition
            const result = this.visitResult(dataExpr);

            if (result) { // some truthy value

                executor.setBreakContextIndex(counter);

                // Reset counter for any function calls within
                executor.resetBreakContextFunctionCalls();

                this.visit(ctx.expressions_block());
                keepLooping = true;

                const currentResult = this.getResult(ctx) ?? {};
                const {breakSignal = false, continueSignal = false} = currentResult;
               
                if (breakSignal && !continueSignal) {
                    keepLooping = false;

                } else if (breakSignal && continueSignal) {
                    // Reset these signals
                    this.setResult(ctx, {
                        ...currentResult,
                        breakSignal: false,
                        continueSignal: false
                    });
                }

                counter++;
            } else {
                keepLooping = false;
            }
        }

        this.getExecutor().popBreakContext();
        this.log('exit while loop');
    }

    visitFor_expr = (ctx: For_exprContext): void => {
        this.log('in for loop');
        const forVariableNames = ctx.ID().map(item => item.getText());
        let listItems = this.visitResult(ctx.data_expr());
        listItems = unwrapValue(listItems);

        const executor = this.getExecutor();
        executor.addBreakContext(ctx);

        let keepLooping = true;
        let counter = 0;

        while (keepLooping) {
            if (counter < listItems.length) {

                let itemValue: unknown[] = listItems[counter];
                
                if (forVariableNames.length === 1){
                    this.getScope().setVariable(forVariableNames[0], itemValue);
                } else {
                    if (!Array.isArray(itemValue)){
                        itemValue = [itemValue];
                    }

                    itemValue.forEach((value, index) => {
                        this.getScope().setVariable(
                            forVariableNames[index], value);
                    });
                }

                executor.setBreakContextIndex(counter);
                
                // Reset counter for any function calls within
                executor.resetBreakContextFunctionCalls();

                this.visit(ctx.expressions_block());
                keepLooping = true;

                const currentResult = this.getResult(ctx) ?? {};
                const {breakSignal = false, continueSignal = false} = currentResult;
                this.log('condition result: ', breakSignal, continueSignal);
               
                if (breakSignal && !continueSignal) {
                    keepLooping = false;

                } else if (breakSignal && continueSignal) {
                    // Reset these signals
                    this.setResult(ctx, {
                        ...currentResult,
                        breakSignal: false,
                        continueSignal: false
                    });
                }

                counter += 1;
            } else {
                keepLooping = false;
            }
        }

        executor.popBreakContext();
    }

    private setComponentRefdes(refdesValue: string,
        forceSave = false,
        component: ClassComponent): void {

        component.refdesCommentType = null;
        if (component !== null) {
            const parsed = parseRefDes(refdesValue) ?? RefDes.opaque(refdesValue);
            if (!parsed.isIndexedOrPlaceholder()) {
                // Normal refdes, not a placeholder refdes
                component.setParam('refdes', refdesValue);
                component.refdesCommentType = 'refdes';
            } else {
                // Store the placeholder refdes. In the annotation stage, this
                // will be used.
                component.placeHolderRefDes = parsed;
                component.refdesCommentType = 'placeholder';
            }
            component.forceSaveRefdesAnnotation = forceSave;
        }
    }

    /** Applies refdes to components using the comment annotation syntax */
    visitAnnotation_comment_expr = (ctx: Annotation_comment_exprContext): void => {
        // Only parse a single ID for now
        const refdesID = ctx.getText().replace('#=', '').trim();

        const params = this.getResult(ctx) ?? {};
        const { setRefdes = true } = params;

        if (setRefdes) {
            const currentComponent = this.getScope().currentComponent;
            const { component = currentComponent } = params;
            this.setComponentRefdes(refdesID, false, component);
        }

        this.setResult(ctx, refdesID);
    }
    
    visitPart_set_expr = (ctx: Part_set_exprContext): void => {
        // The initial set expression captures the param keys to be updated
        // and follows with the matching condition blocks.
        const paramKeys = ctx.data_expr().map(ctx => {
            return this.visitResult(ctx) as string;
        });

        const partConditionTree = this.visitResult(ctx.part_match_block());

        // Flatten this tree
        const flattenedTree = flattenConditionNodes(partConditionTree);
        const partConditions = extractPartConditions(flattenedTree);

        // Get all components
        const instances = this.getScope().getInstances();
        applyPartConditions(instances, paramKeys, partConditions, this.warnLogger);
    }

    visitPart_match_block = (ctx: Part_match_blockContext): void => {
        const results = ctx.part_sub_expr().reduce((accum, ctxExpr) => {
            const result = this.visitResult(ctxExpr);
            if (result !== undefined){
                accum.push(result);
            }
            return accum;
        }, []);

        this.setResult(ctx, results);
    }

    visitPart_sub_expr = (ctx: Part_sub_exprContext): void => {
        this.visitChildren(ctx);
        const result = this.getResult(ctx.children[0]);

        if (result !== undefined){
            this.setResult(ctx, result);
        }
    }

    visitPart_set_key = (ctx: Part_set_keyContext): void => {
        // The key for each condition/matcher in the condition tree.
        const ctxID = ctx.ID();
        const ctxIntegerValue = ctx.INTEGER_VALUE();
        const ctxNumericValue = ctx.NUMERIC_VALUE();
        const ctxStringValue = ctx.STRING_VALUE();

        let useType = '';
        let useValue: string | number | NumericValue | undefined;

        if (ctxID) {
            useType = 'ID';
            useValue = ctxID.getText();
        } else if (ctxIntegerValue){
            useType = 'number',
            useValue = Number(ctxIntegerValue.getText());
        } else if (ctxNumericValue) {
            useType = 'NUMERIC_VALUE';
            useValue = numeric(ctxNumericValue.getText());
        } else if (ctxStringValue) {
            useType = 'STRING_VALUE';
            useValue = this.prepareStringValue(ctxStringValue.getText());
        }

        this.setResult(ctx, {
            type: useType,
            value: useValue
        });
    }

    visitPart_value_expr = (ctx: Part_value_exprContext): void => {
        const key = this.visitResult(ctx.part_set_key());

        const ctxPartMatchBlock = ctx.part_match_block();
        if (ctxPartMatchBlock) {
            const children = this.visitResult(ctxPartMatchBlock);
            this.setResult(ctx, { key, children });
        } else {
            const values = ctx.data_expr().map(ctxData => {
                return this.visitResult(ctxData);
            });
            this.setResult(ctx, { key, endValue: values });
        }
    }

    visitPart_condition_expr = (ctx: Part_condition_exprContext): void => {
        const allKeys = ctx._key_id.map(ctx => {
            return this.visitResult(ctx);
        });

        const allValues = ctx._values.map(ctx => {
            return this.visitResult(ctx);
        })

        // If there is a match block children, then it should be set to
        // the children of the deepest node
        let deepestChildren: ConditionNode[] = [];
        const ctxPartMatchBlock = ctx.part_match_block();
        if (ctxPartMatchBlock) {
            deepestChildren = this.visitResult(ctxPartMatchBlock);
        }

        // If the expression ends with value(s), instead of the part match block
        let lastValue = undefined;
        if (ctx._last_data.length > 0){
            lastValue = ctx._last_data.map(ctxData => {
                return this.visitResult(ctxData); 
            });
        }

        // If the expression ends with a key, instead of complete key-value pairs.
        if (ctx._id_only){
            // If this is set, this should be the inner most value.
            allKeys.push(this.visitResult(ctx._id_only));

            // Add place holder value.
            allValues.push(undefined);
        }

        // Reverse they key-value pairs so that the first one in code becomes
        // the outer-most item.
        const reversedKeys = [...allKeys].reverse();
        const reversedValues = [...allValues].reverse();

        // Parse from the inner most item first (at index 0).
        let tmpKeyValues: ConditionNode;
        reversedKeys.forEach((key, index) => {
            const node: ConditionNode = {
                key,
                values: (reversedValues[index] !== undefined) ? [reversedValues[index]]: undefined,
                children: (index === 0) ? deepestChildren : [tmpKeyValues],
            };

            if (index === 0 && lastValue !== undefined){
                node.endValue = lastValue;
            }

            tmpKeyValues = node;
        });

        this.setResult(ctx, tmpKeyValues);
    }

    getPathRefdesFile(filePath: string): string {
        // Get the main schematic file path (first file in the stack)
        const mainDir = this.environment.dirname(filePath);
        const mainExt = this.environment.extname(filePath);
        const mainBasename = this.environment.basename(filePath, mainExt);

        // Look for <mainSchematicFile>.refdes.json
        return this.environment.join(mainDir, `${mainBasename}${RefdesFileSuffix}`);
    }

    checkLibraryInRefdesFile(filePath: string): void {
        // Checks if the main schematic file has an refdes json file with
        // annotations for the given library import.

        // If the filePathStack is empty, then it is a script being parsed in 
        // directly, not a file.
        if (this.filePathStack.length === 0){
            return;
        }

        // Look for <mainSchematicFile>.refdes.json
        const [baseFile] = this.filePathStack;
        const mainDir = this.environment.dirname(baseFile);
        const refdesFilePath = this.getPathRefdesFile(baseFile);

        const exists = this.loadedFiles.has(refdesFilePath);
        if (exists) {
            this.log(`Main schematic has refdes file: ${refdesFilePath}`);

            // Load the file and extract the annotations
            const fileData = getOrThrow(this.loadedFiles, refdesFilePath, "loaded file");
            const jsonData = JSON.parse(fileData);

            // Get relative path from main file to the library file being checked
            const relativeLibraryPath = this.environment.relative(mainDir, filePath);

            const { libraries = [] } = jsonData;
            for (const library of libraries) {
                const { path: libraryPath, items } = library;

                // Match by relative path
                if (libraryPath === relativeLibraryPath) {
                    this.log(`Found refdes annotations for library at: ${libraryPath}`);

                    const useFilePath = this.environment.join(mainDir, libraryPath);

                    for (const refdes in items) {
                        const val = items[refdes];
                        const parts = val.split(':');

                        const key = this.getRefdesFileAnnotationKey(useFilePath,
                            Number(parts[0]),
                            Number(parts[1]),
                            Number(parts[2]),
                            Number(parts[3]));

                        this.refdesFileAnnotations.set(key, refdes);
                    }

                    // Once library is matched, no need to process any others
                    break;
                }
            }
        }
    }

    private resolveDataExpr<T>(data_expr: Data_exprContext | null): T {
        const value: T | UndeclaredReference = this.visitResult(assertDefined(data_expr, "Missing data expression"));

        if (value instanceof UndeclaredReference) {
            this.throwWithContext(data_expr, value.throwMessage());
        } else if (value instanceof DeclaredReference) {
            return this.resolveDataValue(value) as T;
        }

        return value;
    }

    private resolveDataValue(reference: DeclaredReference): unknown {
        const { value } = reference;
        if (value instanceof NumericValue) {
            return value.toDisplayString();
        } else {
            return value;
        }
    }

    /** Parses the pin defintion from the `pins` property */
    private extractPinDefintion(
        pinData: NumericValue | PropertyMap,
        lastNumericPinId: number,
        numberer: PinNameNumberer,
    ): PinDefinition[] {
        const pins: PinDefinition[] = [];

        if (pinData instanceof NumericValue) {
            // Convert to a map
            const tmpMap = new Map<number, NumericValue>();
            const lastPin = pinData.toNumber();
            for (let i = 0; i < lastPin; i++) {
                const pinId = lastNumericPinId + i + 1;
                tmpMap.set(pinId, numeric(pinId));
            }

            pinData = tmpMap;
        }

        pinData = pinData ?? [];

        for (const [pinId, pinDef] of pinData) {
            let pinIdType = PinIdType.Int;
            let pinType = PinTypes.Passive;
            let pinName: string | null = null;
            let altPinNames: string[] = [];

            if (typeof pinId === 'string') {
                pinIdType = PinIdType.Str;
            }

            if (Array.isArray(pinDef)) {
                // pinName is first, then optional pinType, then altNames
                pinName = pinDef[0];

                if (pinDef.length > 1) {
                    const maybeType = normalizePinType(pinDef[1]);
                    if (AllPinTypes.indexOf(maybeType) !== -1) {
                        pinType = assertDefined(resolvePinType(maybeType), "Unknown pin type");
                        if (pinDef.length > 2) {
                            altPinNames = pinDef.slice(2);
                        }
                    } else {
                        // Second value is not a pin type — treat as alt name
                        altPinNames = pinDef.slice(1);
                    }
                }

            } else {
                // Single value: it is the pin name; type defaults to passive
                pinName = pinDef;
            }

            // Expand "{}" in the primary name only
            const rawPinName = pinName;
            if (typeof rawPinName === 'string') {
                pinName = numberer.expand(rawPinName);
            }

            this.log('pins', pinId, pinIdType, pinName, pinType, altPinNames);

            const pinDefinition = new PinDefinition(
                pinId,
                pinIdType,
                pinName,
                pinType,
                altPinNames,
            );
            if (PinNameNumberer.isTemplate(rawPinName)) {
                pinDefinition.templateName = rawPinName;
            }
            pins.push(pinDefinition);
        }

        return pins;
    }

    /**
     * Returns module ports defined in the `create module` command
     */
    private parseCreateModulePorts(portsDefinition: PropertyMap)
        : ModulePortsDefinition {

        return {
            left: this.getPortItems(portsDefinition, SymbolPinSide.Left),
            right: this.getPortItems(portsDefinition, SymbolPinSide.Right),
            top: this.getPortItems(portsDefinition, SymbolPinSide.Top),
            bottom: this.getPortItems(portsDefinition, SymbolPinSide.Bottom),
        }
    }

    private getArrangePropFromModulePorts(
        modulePorts: { [key: string]: (string | [blank: number])[] },
        nameToPinId: Map<string, number>
    ): PropertyMap {
        const keys = [SymbolPinSide.Left, SymbolPinSide.Right, SymbolPinSide.Top, SymbolPinSide.Bottom];

        const arrangeProp = new Map<string, PropertyValue>();

        keys.forEach(key => {
            // Prepare for the arrange prop
            if (modulePorts[key]) {
                const items = modulePorts[key].map(item => {
                    if (Array.isArray(item)) {
                        return item;
                    } else {
                        return new PinId(nameToPinId.get(item) as number);
                    }
                });

                if (items.length > 0){
                    arrangeProp.set(key, items);
                }
            }
        });
        
        return arrangeProp;
    }

    private getPortItems(portsDefinition: PropertyMap, key: string)
        : (string | [blank: number])[] {

        let tmpItems: (string | [blank: number])[] = [];
        if (portsDefinition.has(key)) {
            tmpItems = portsDefinition.get(key);

            if (!Array.isArray(tmpItems)) {
                tmpItems = [tmpItems];
            }
        }

        return tmpItems;
    }

    private parseCreateComponentParams(
        params: PropertyMap,
    ): ParamDefinition[] {
        const result = [];
        if (params) {
            for (const [key, value] of params) {
                result.push(new ParamDefinition(key, value));
            }
        }

        return result;
    }


    printNets(): void {
        this.getScope().printNets();
    }

    dumpNets(): ComponentPinNet[]  {
        return this.getScope().netMap.dump();
    }

    dumpUniqueNets(): Net[] {
        const nets = this.getScope().netMap.getNets();
        return nets.reduce((accum, [, , net]) => {
            accum.push(net);
            return accum;
        }, [] as Net[])
    }

    dumpVariables(): PropertyMap {
        return this.getScope().variables;
    }

    dumpInstances(): Map<string, ClassComponent> {
        return this.getScope().instances;
    }

    dump2(): Array<{ name: string; refdes: string | null; pins: Record<string, unknown> }> {
        const instances = this.getScope().instances;
        const items = [];

        for (const [instanceName, instance] of instances) {
            if (instance.assignedRefDes === null) {
                continue;
            }

            const pinNets = this.resolveNets(
                this.getScope(),
                instance,
            );

            const componentItem = {
                name: instanceName,
                refdes: instance.getRefDesString(),
                pins: {},
            };

            pinNets.forEach((item) => {
                componentItem.pins[item.pin.id] = item.netName;
            });

            items.push(componentItem);
        }

        return items;
    }

    getNetList(): NetListItem[] {
        const netlist: NetListItem[] = [];

        const instances = this.getScope().instances;
        for (const [instanceName, instance] of instances) {
            const pinNets = this.resolveNets(
                this.getScope(),
                instance,
            );

            const componentItem = {
                instanceName,
                instance,
                pins: {},
            };
            pinNets.forEach((item) => {
                componentItem.pins[item.pin.id] = {
                    netName: item.netName,
                    netBaseName: item.netBaseName,
                    net: item,
                }
            });

            netlist.push(componentItem)
        }

        return netlist;
    }

    /** 
     * Returns the sequence of commands in the script and the final list of
     * nets generated when executed.
     */
    getGraph(): {sequence: SequenceItem[], nets: ComponentPinNetPair[]} {
        const executor = this.getExecutor();
        const fullSequence = executor.scope.sequence;

        // If the __root component is not connected to any nets, then remove
        // it as the first action in the sequence. Otherwise it will occupy
        // some space in the final graphical output.
        const componentRoot = assertDefined(executor.scope.componentRoot, "Missing component root");
        const tmpNet = executor.scope.netMap.get(
            componentRoot, componentRoot.getDefaultPin()
        );

        const sequence = (tmpNet === null)
            ? fullSequence.slice(1) : fullSequence;

        const nets = executor.scope.netMap.getNets();

        return {
            sequence,
            nets
        };
    }

    /** Refdes mode used by the last annotateComponents call */
    getRefdesMode(): RefdesAssignmentMode {
        return this.refdesMode;
    }

    /** Resolves the mode from an explicit option, then document.refdes_assignment */
    private resolveRefdesMode(explicitMode?: RefdesAssignmentMode): RefdesAssignmentMode {
        if (explicitMode) {
            return explicitMode;
        }
        const document = this.getBuiltInVariable(GlobalDocumentName);
        const value = document?.[FrameParamKeys.RefdesAssignment];
        if (value === undefined) {
            return RefdesAssignmentMode.Indexed;
        }
        if (!RefdesModes.includes(value)) {
            throw new Error(
                `Invalid document.refdes_assignment '${value}', expected one of: ${RefdesModes.join(', ')}`);
        }
        return value;
    }

    /** Performs simple annotation for components and rename nets */
    annotateComponents(simplifyRefdes = true, explicitRefdesMode?: RefdesAssignmentMode): void {
        const refdesMode = this.refdesMode = this.resolveRefdesMode(explicitRefdesMode);
        this.log('===== annotate components =====');

        // Show paths relative to the main script's folder
        const mainFile = this.filePathStack[0];
        const annotater = mainFile
            ? new ComponentAnnotater(filePath => this.environment.relative(
                this.environment.dirname(mainFile), filePath), refdesMode, this.logger, this.warnLogger)
            : new ComponentAnnotater(undefined, refdesMode, this.logger, this.warnLogger);
        const instances = this.getScope().instances;
        const toAnnotate: ClassComponent[] = [];

        for (const [, instance] of instances) {
            // Net and graphic components are skipped as they do not need
            // to be annotated.
            if (instance.typeProp === ComponentTypes.net
                || instance.typeProp === ComponentTypes.graphic
                || instance.typeProp === ComponentTypes.bus
            ) {
                continue;
            }

            if (instance.assignedRefDes === null) {

                /** If instance has a placeholder reference but is not used
                 * in an indexed way, then use the placeholder refdes as a
                 * normal refdes. */
                const firstCtx = instance.getFirstCtxReference() as CtxReference;
                if (firstCtx && firstCtx.indexedStack.length === 0 && instance.placeHolderRefDes) {
                    const normalRefDes = instance.placeHolderRefDes.base();
                    this.warnLogger.add(WarningStage.Annotation, WarningCode.RefdesPlaceholderNotIndexed,
                        `Placeholder refdes '${instance.placeHolderRefDes.toString()}' should be a `
                            + `normal refdes. Change it to '${normalRefDes.toString()}'`,
                        { ctx: firstCtx.ctx });
                    instance.assignedRefDes = normalRefDes;
                    instance.placeHolderRefDes = null;
                }

                /** If component has a refdes parameter already defined, then
                 * use it for the final value as well. */
                if (instance.hasParam('refdes')) {
                    const refdes = instance.getParam('refdes') as string;
                    if (refdes) {
                        instance.assignedRefDes = parseRefDes(refdes) ?? RefDes.opaque(refdes);
                    }
                }

                if (instance.assignedRefDes) {
                    this.setComponentUnitRefdesSuffix(instance);

                    annotater.trackRefDes(instance.assignedRefDes, instance, firstCtx.ctx);
                    this.log(instance.assignedRefDes.toString(), '-', instance.instanceName);
                    continue;
                }

                toAnnotate.push(instance);
            }
        }

        // Reserve placeholder prefixes after all explicit refdes are tracked.
        toAnnotate.forEach(instance => {
            const first = instance.getFirstCtxReference();
            if (refdesMode !== RefdesAssignmentMode.Flat && instance.placeHolderRefDes && first
                && first.indexedStack.length > 0 && first.creationFlag) {

                const didReserve = annotater.reservePlaceholder(
                    instance.placeHolderRefDes.base(), instance);

                // If reservation failed, then clear the placeholder refdes, 
                // otherwise, the annotation will result in duplicates.
                if (!didReserve) {
                    instance.placeHolderRefDes = null;
                }
            }
        });

        toAnnotate.forEach(instance => {
            const newRefDes = annotater.getAnnotation(instance);

            if (newRefDes !== null) {
                instance.assignedRefDes = newRefDes;
                this.log(newRefDes.toString(), '-', instance.instanceName);
                this.setComponentUnitRefdesSuffix(instance);
            } else {
                this.log('Failed to annotate:', instance.instanceName);
            }
        });


        if (simplifyRefdes) {
            // Simplify indexed refdes that only have one instance (e.g. R1_1 → R1).
            const simplifications = annotater.getIndexedRefdesSimplifications();
            const assignedNames = new Set<string>();
            for (const [, instance] of instances) {
                if (instance.assignedRefDes) assignedNames.add(instance.assignedRefDes.toString());
            }
            if (simplifications.size > 0) {
                for (const [, instance] of instances) {
                    const simplified = simplifications.get(instance.getRefDesString() ?? '');
                    if (simplified !== undefined && !assignedNames.has(simplified.toString())) {
                        this.log(`Simplify refdes: ${instance.assignedRefDes?.toString()} → ${simplified.toString()}`);
                        instance.assignedRefDes = simplified;
                        this.setComponentUnitRefdesSuffix(instance);
                    }
                }
            }
        }

        // Fill in the final refdes after simplification.
        annotater.resolvePlaceholderWarnings();

        this.log('===== annotate components done =====');

        this.log('===== rename nets =====');
        this.renameNetsWithRefdes();
        this.log('===== rename nets done =====');
    }

    private setComponentUnitRefdesSuffix(instance: ClassComponent): void {
        if (instance.assignedRefDes){
            const {units} = instance;

            if (units.length > 1){
                // By default assign in alphabetical sequence
                units.forEach((unit, index) => {
                    let useRefdes = String.fromCharCode("A".charCodeAt(0) + index);
                    if (unit.suffix !== null){
                        useRefdes = unit.suffix;
                    }
                    
                    unit.refdesSuffix = useRefdes;
                });
            } else {
                // There will be at least one component unit, set the refdes
                // suffix to blank.
                const [firstUnit] = units;
                firstUnit.refdesSuffix = '';
            }
        }
    }

    /**
     * Renames nets that have a priority of 0 (not directly defined by user) 
     * based on the first component and component pin that it is connected to.
     * 
     * This is useful in the PCB layout stage to show which components the
     * net connects to.
     */
    private renameNetsWithRefdes(): void {
        const nets = this.getScope().netMap.getNets();
        const seenNets:Net[] = [];

        // Get all net names first
        const uniqueNets = new Set<Net>(nets.map(([,,net]) => net));
        const fullNetNames = Array.from(uniqueNets).map(item => item.toString());

        // Get all bus components, this is used for renaming unlabeled nets.
        const netsInBus = new Map<Net, [ClassComponent, PinId]>();
        nets.forEach(([component, pin, net]) => {
            if (component.typeProp === ComponentTypes.bus && !net.busNet) {
                netsInBus.set(net, [component, pin]);
            }
        });

        nets.forEach(([component, pin, net]) => {
            if (net.priority === 0 
                && seenNets.indexOf(net) === -1 
                && component.typeProp !== ComponentTypes.module
                && component.typeProp !== ComponentTypes.net
                && component.typeProp !== ComponentTypes.bus) {
                
                // Update both names, since both are originally system
                // created net names.

                let useIdName = component.instanceName;
                if (component.assignedRefDes !== null){
                    useIdName = component.assignedRefDes.toString();
                }

                let useNetName = `${GeneratedNetPrefix}(${useIdName}-${pin.toString()})`;
                if (netsInBus.has(net)){
                    const [busComponent, busPinId] = netsInBus.get(net);

                    let useBusName = '';
                    if (busComponent.hasParam('bus_name')){
                        useBusName = `${busComponent.getParam('bus_name')}.`;
                    }

                    useNetName = `${GeneratedNetPrefix}(${useIdName}-${pin.toString()}-${useBusName}${busPinId.value})`;
                }

                net.baseName = net.name = useNetName;

                // If net already exists, this is an unhandled case, since it
                if (fullNetNames.indexOf(net.toString()) !== -1) {
                    throw new RuntimeExecutionError('Net renaming failed due to clash: ' + net);
                }

                seenNets.push(net);
            }
        });

    }

    /** Sets the frame component used for the document sheet type as the sheet
     *  type for each frame. */
    applySheetFrameComponent(): {
        frameComponent: ClassComponent | null
    } {
        const baseScope = this.getScope();
        const document = this.getBuiltInVariable(GlobalDocumentName);

        let frameComponent: ClassComponent | null = null;

        if (document && document[FrameParamKeys.SheetType]) {
            const sheetTypeVar = document[FrameParamKeys.SheetType] as ClassComponent;

            if (sheetTypeVar instanceof SymbolDrawingCommands) {
                frameComponent = this.createComponentFromGraphics(sheetTypeVar, null);
            } else {
                frameComponent = sheetTypeVar;
            }

            // Get all sheet type frames
            const sheets = baseScope.frames.filter(item => {
                return item.frameType === FrameType.Sheet;
            });

            const totalSheets = sheets.length;

            // Assign frame component, sheet number and sheet total. This will
            // override existing params!
            sheets.forEach((item, index) => {
                item.parameters.set(FrameParamKeys.SheetType, frameComponent)
                    .set(FrameParamKeys.SheetNumber, index + 1)
                    .set(FrameParamKeys.SheetTotal, totalSheets);
            });
        }

        return {
            frameComponent
        };
    }

    /**
     * Copies names from the library's scope into the current scope. See
     * `BaseVisitor.importIntoScope` for what each import form copies.
     *
     * Each target name is cleared with `clearSymbol` before it is set, so an
     * import replaces any existing variable, function or library of that
     * name. Functions go through `importFunctionIntoScope`, which clones the
     * entry, sets its namespace to the current one and carries over its call
     * counter. Nested libraries are shared by reference.
     */
    protected importIntoScope(importedLibrary: ImportedLibrary,
        importHandling: ImportFunctionHandling, 
        specificImports: string[]): void {

        this.log(`importing into scope: ${importHandling}`);
        if (importHandling === ImportFunctionHandling.SpecificImport) {
            this.log(`specific imports:  ${specificImports.join(' ')}`);
        }

        const importScope = importedLibrary.context.scope;
        const scope = this.getScope();
        const executionContext = this.getExecutor();
        const namespace = executionContext.namespace;

        // Import everything
        if (importHandling === ImportFunctionHandling.WildCardImport) {

            let allVariable: string[] | null = null;
            // Check if there is __all__ variable first
            if (importScope.variables.has(PythonImportAllVariable)) {
                allVariable = importScope.variables.get(PythonImportAllVariable) as string[];
                if (!Array.isArray(allVariable)) {
                    throw new RuntimeExecutionError(`Invalid ${PythonImportAllVariable}`);
                }
            }

            const importedSymbols: string[] = [];

            // Copy all variables and functions
            for (const [key, value] of importScope.variables) {
                if ((allVariable !== null && allVariable.indexOf(key) === -1)
                    || (allVariable === null && key.startsWith('_'))
                ) {
                    continue;
                }

                scope.clearSymbol(key);
                scope.setVariable(key, value);
                importedSymbols.push(key);

                this.log(`import variable: ${key}`);
            }

            for (const [key, value] of importScope.functions) {
                if ((allVariable !== null && allVariable.indexOf(key) === -1)
                    || (allVariable === null && key.startsWith('_'))
                ) {
                    continue;
                }
                
                scope.clearSymbol(key);
                const copiedFuncEntry = 
                    this.importFunctionIntoScope(value, importScope, scope, namespace);

                importedSymbols.push(key);
                this.log(`import function: ${copiedFuncEntry.name}`);
            }

            for (const [key, value] of importScope.libraries) {
                if ((allVariable !== null && allVariable.indexOf(key) === -1)
                    || (allVariable === null && key.startsWith('_'))
                ) {
                    continue;
                }

                scope.clearSymbol(key);
                scope.libraries.set(key, value);
                importedSymbols.push(key);

                this.log(`import library: ${key}`);
            }

            /* Dotted imports of the library (`sub`, `sub.user`). `__all__` and
               the `_` rule apply to the first part, the name the import binds.
               Placeholders look up the next part in their own context, so the
               importer gets one of its own instead of the library's. */
            for (const [key, value] of importScope.libraryNamespaces) {
                const root = key.split('.')[0];
                if ((allVariable !== null && allVariable.indexOf(root) === -1)
                    || (allVariable === null && root.startsWith('_'))
                ) {
                    continue;
                }

                if (value instanceof LibraryPlaceholder) {
                    if (!scope.libraryNamespaces.has(key)) {
                        scope.libraryNamespaces.set(key,
                            new LibraryPlaceholder(key, executionContext));
                    }
                } else {
                    // Otherwise it is LibraryBinding
                    scope.libraryNamespaces.set(key, value);
                }

                if (importedSymbols.indexOf(root) === -1) {
                    importedSymbols.push(root);
                }
                this.log(`import library namespace: ${key}`);
            }
            
            // Check invalid symbols in the __all__ array
            if (allVariable !== null){
                const missing = allVariable.filter(item => {
                    return (importedSymbols.indexOf(item) === -1);
                });

                if (missing.length > 0){
                    const missingItems = missing.join(", ");
                    throw new RuntimeExecutionError(`Invalid import for ${PythonImportAllVariable}: ${missingItems}`);
                }
            }

        } else if (importHandling === ImportFunctionHandling.SpecificImport) {
            // Check both variables and functions for now
            specificImports.forEach(name => {

                let found = false;
                if (importScope.variables.has(name)) {
                    found = true;
                    scope.clearSymbol(name);
                    scope.setVariable(name, importScope.variables.get(name));
                    this.log(`import variable: ${name}`);
                }

                if (!found && importScope.functions.has(name)) {
                    found = true;
                    scope.clearSymbol(name);

                    const funcEntry = importScope.functions.get(name) as CFunctionEntry;
                    const copiedFuncEntry =
                        this.importFunctionIntoScope(funcEntry, importScope, scope, namespace);

                    this.log(`import function: ${copiedFuncEntry.name}`);
                }

                if (!found && importScope.libraries.has(name)) {
                    found = true;
                    scope.clearSymbol(name);

                    scope.libraries.set(name,
                        importScope.libraries.get(name) as LibraryBinding);
                }

                if (!found) {
                    // Symbol not found, then throw an exception
                    throw `Failed to find import: ${name}`;
                }
            });
        }
    }

    private importFunctionIntoScope(funcEntry: CFunctionEntry,
        importScope: ExecutionScope,
        scope: ExecutionScope,
        scopeNamespace: string): CFunctionEntry {

        const copiedFuncEntry = funcEntry.clone();

        // Update the namespace.
        copiedFuncEntry.namespace = scopeNamespace;

        scope.functions.set(copiedFuncEntry.name, copiedFuncEntry);
        scope.functionCounter.set(
            copiedFuncEntry.execute,
            importScope.functionCounter.get(copiedFuncEntry.execute) ?? 0);

        return copiedFuncEntry;
    }

    private createComponentFromGraphics(
        drawingCommands: SymbolDrawingCommands,
        ctx: ParserRuleContext
    ): ClassComponent {
        const executor = this.getExecutor();

        // Convert this into a component
        const graphicComponentId = `${Delimiter1}graphic.${executor.tmpGraphicsId}`;
        executor.tmpGraphicsId++;

        const graphicComponent = ClassComponent.simple(graphicComponentId, 1);
        graphicComponent.typeProp = ComponentTypes.graphic;
        graphicComponent.copyProp = false;
        graphicComponent.addDefaultUnit(drawingCommands);

        const graphicSubtype = drawingCommands.getGraphicSubtype();
        if (graphicSubtype !== null) {
            if (ctx !== null){
                this.validateSubtype(ctx, ComponentTypes.graphic,
                    graphicSubtype);
            }
            graphicComponent.subtype = graphicSubtype;
        }

        const graphicParamsObject = drawingCommands.getGraphicParamsCommand();
        if (graphicParamsObject !== null) {
            graphicComponent.parameters = graphicParamsObject;
        }

        if (graphicComponent.parameters.has(ParamKeys.FollowWireOrientation)) {
            graphicComponent.units[0].followWireOrientationProp =
                (graphicComponent.parameters.get(ParamKeys.FollowWireOrientation) ?? true) as boolean;
        }

        let addDefaultPin = true;
        if (graphicComponent.parameters.has(ParamKeys.SkipDefaultPin)) {
            addDefaultPin = !(graphicComponent.parameters.get(ParamKeys.SkipDefaultPin) ?? true);
        }

        if (addDefaultPin) {
            drawingCommands.postCallback = (commands, variables) => {
                const hasPin = commands.find(item => item[0] === PlaceHolderCommands.pin);

                if (hasPin) {
                    return commands;
                } else {
                    return [
                        [PlaceHolderCommands.pin,
                        [
                            numeric(1), "1", "unspecified",
                            numeric(0), numeric(0), numeric(0), numeric(0)
                        ],
                        new Map([["pin_only", true]]), null
                        ],
                        ...commands
                    ];
                }
            }
        }

        this.getScope().instances.set(graphicComponentId, graphicComponent);
        executor.graphicsComponentMap.set(drawingCommands, graphicComponent);
        return graphicComponent;
    }

    /** Returns the list of nets that a component's pins are assigned to */
    private resolveNets(
        scope: ExecutionScope,
        instance: ClassComponent,
    ): { pin: PinDefinition; netName: string, netBaseName: string }[] {

        const result = [];

        for (const [pinId, pin] of instance.pins) {
            let netName = NoNetText;
            let netBaseName = NoNetText;

            if (scope.netMap.hasNet(instance, pinId)) {
                const netObject = assertDefined(scope.netMap.get(instance, pinId), "Missing net");
                netName = netObject.namespace + netObject.name;
                netBaseName = netObject.baseName;
            }

            result.push({
                pin: pin,
                netName: netName,
                netBaseName,
            });
        }

        return result;
    }

    private getPropertyExprList(items: Property_exprContext[]): Map<string, unknown> {
        const properties = new Map<string, unknown>();

        // For duplicated keys, track a counter value with the key.
        const keyCounter = new Map<string, number>();

        items.forEach((item) => {
            const result: Map<string, unknown> = this.visitResult(item); // Map should be returned
            
            for (const [key, value] of result) {
                let useKey = key;

                const counterValue = keyCounter.get(key) ?? 0;
                keyCounter.set(key, counterValue + 1);

                if (counterValue > 0){
                    useKey = key + ':' + counterValue;
                }

                properties.set(useKey, value);
            }
        });

        return properties;
    }

    getWarnings(): readonly PipelineWarning[] {
        return this.warnLogger.getWarnings();
    }

    printScenarioResults(): void {
        if (this.scenarios.length === 0) {
            return;
        }

        console.log("Scenario results:");
        for (const line of formatScenarioResults(this.scenarios)) {
            console.log(line);
        }
    }
}


/**
 * Standard prefixes for components
 */
/** Parses refdes text, mapping the prefix back to a component type */
export function parseRefDes(text: string): RefDes | null {
    return RefDes.parse(text, prefix => {
        for (const [type, typePrefix] of Object.entries(ComponentRefDesPrefixes)) {
            if (typePrefix === prefix) {
                return type;
            }
        }
        return null;
    });
}

export const ComponentRefDesPrefixes: { [key: string]: string } = {
    res: 'R',
    cap: 'C',
    ind: 'L',
    diode: 'D',
    conn: 'J',
    transistor: 'Q',
    relay: 'K',
    ic: 'U',

    '?': '?',
}

export type NetListItem = {
    instanceName: string,
    instance: ClassComponent,
    pins: {
        [key: string | number]: NetListItemPin
    },
}

export type NetListItemPin = {
    netName: string,
    netBaseName: string,
    net: Net
}

export type ModulePortsDefinition = {
    left: (string | [blank: number])[],
    right: (string | [blank: number])[],
    top: (string | [blank: number])[],
    bottom: (string | [blank: number])[]
}

export class VisitorExecutionException {
    
    errorMessage: string;
    context: ParserRuleContext;
    
    constructor(context: ParserRuleContext, errorMessage: string){
        this.errorMessage = errorMessage;
        this.context = context;
    }

    print(scriptData: string): void {
        const startPoint = this.context.start.start;
        const endPoint = this.context.stop.stop + 1;

        console.log('Error at line ' + 
            this.context.start.line + "," + this.context.start.column + ": " 
            + scriptData.slice(startPoint, endPoint) + " - " + this.errorMessage);

    }
}