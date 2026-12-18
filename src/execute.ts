/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ComponentTypes, Delimiter1, FrameType, GeneratedNetPrefix, GlobalNames, 
    NoNetText, ParamKeys, 
    ReferenceTypes, 
    SymbolPinSide} from './globals.js';
import { BlockTypes } from "./objects/BlockTypes.js";
import { assertDefined, getOrThrow } from "./utils.js";
import { WarningCode, WarningStage } from "./objects/warnings.js";
import type { WarnLogger } from "./objects/WarnLogger.js";
import { ClassComponent, ComponentUnit, ModuleComponent } from './objects/ClassComponent.js';
import { ActiveObject, ExecutionScope, FrameAction, 
    SequenceAction,
    InnerBlockStackEntry } from './objects/ExecutionScope.js';
import { Net } from './objects/Net.js';
import { NumericValue } from './objects/NumericValue.js';
import { ParamDefinition } from "./objects/ParamDefinition.js";
import { numeric } from "./objects/NumericValue.js";
import { PinDefinition, PinId, PortSide } from './objects/PinDefinition.js';
import { AnyReference, CFunction, CFunctionEntry, CFunctionResult, CallableParameter, ComponentPin, 
    ComponentPinNetPair, 
    ComponentUnitDefinition, 
    DeclaredReference, 
    Direction,
    ImportedLibrary} from './objects/types.js';
import { Wire, WireSegment } from './objects/Wire.js';
import { Logger } from './logger.js';
import { Frame } from './objects/Frame.js';
import { CalculatePinPositions } from './render/layout.js';
import { Geometry } from './render/geometry.js';
import { UnitDimension } from './helpers.js';
import { ParserRuleContext } from 'antlr4ng';
import { PlaceHolderCommands, SymbolDrawingCommands } from './render/draw_symbols.js';
import { getBlockTypeString } from './utils.js';
import { RuntimeExecutionError } from "./errors.js";
import { NetClass } from './objects/NetClass.js';
import { PinTypes } from './objects/PinTypes.js';
import { Scenario } from './objects/Scenario.js';

/** Contains the current running state of the circuit graph */
export interface ExecutionSettings { maxNetRenameAttempts: number }

const DIRECTION_ANGLE = new Map<Direction, number>([
    [Direction.Right, 0], [Direction.Down, 90],
    [Direction.Left, 180], [Direction.Up, 270],
]);

export interface ExecutionContextOptions {
    name: string;
    namespace: string;
    
    netNamespace: string;
    componentNamespace: string;

    executionLevel?: number;
    scopeLevel?: number;
    silent?: boolean;
    logger: Logger;
    warnLogger: WarnLogger;
    settings: ExecutionSettings;
    parent: ExecutionContext | null;
    scopeParentContext: ExecutionContext | null;
};

export class ExecutionContext {

    /** Local name of the execution context.  */
    name: string;      
    
    /** Namespace of current execution context, used for 
     * building the specific name of instances */
    namespace: string; 

    /** Namespace for building nets, split away from instance namespace so 
     * that the net names generated are cleaner. */
    netNamespace: string;

    /** Tracks how nested the current execution context is within the
     * execution stack */
    executionLevel: number;

    /** Components created in this namespace */
    componentNamespace = "";

    /** Contains variables, components within this execution context */
    scope: ExecutionScope;

    tmpPointId = 0;     // Counter for points created within the context
    tmpGraphicsId = 0;  // Counter for graphic only components/objects

    tmpComponentNamespaceId = 1;

    // Map graphic commands (SymbolDrawingCommands) to ClassComponent to ensure
    // unique/single instances.
    graphicsComponentMap: Map<SymbolDrawingCommands, ClassComponent> = new Map();

    /** Callback to determine how nets in parent execution contexts are resolved */
    resolveNet: (name: string, netNamespace:string) => ({
        found: boolean, net?: Net
    }) = null;

    resolveComponentPinNet!: (component: ClassComponent, pin: PinId) => Net | null;
    
    resolveScenario!: () => Scenario | null;

    /** If true, then do no evaluate further expressions. 
     * Used for function state control */
    stopFurtherExpressions = false;

    /** Return result of the context */
    returnValue = null;

    /** If true, then do not print any messages */
    silent = false;

    logger: Logger;

    __functionCache = new Map<string, CFunction>();

    parentContext: ExecutionContext;

    // Enclosing/parent scope to resolve variables/symbols/IDs.
    scopeParentContext: ExecutionContext | null = null;
    
    // If true, the component angle will be adjusted based on the
    // wire that it is connected to.
    componentAngleFollowsWire = true;

    warnLogger: WarnLogger;

    settings: ExecutionSettings;
    
    // Stores the index for a given parser rule context
    indexedStack = new Map<ParserRuleContext, {
        index: number,
        funcCallIndex: Map<ParserRuleContext, number>
    }>();

    constructor({
        name,
        namespace,
        netNamespace,
        componentNamespace,
        executionLevel = 0,
        scopeLevel = 0,
        silent = false,
        logger,
        warnLogger,
        settings,
        parent,
        scopeParentContext
    }: ExecutionContextOptions) {
        this.settings = settings;
        this.name = name;
        this.namespace = namespace;
        this.netNamespace = netNamespace;
        this.componentNamespace = componentNamespace;

        this.executionLevel = executionLevel;
        this.logger = logger;

        this.scope = ExecutionScope.create((...params) => {
            this.log(...params);
        }, () => this.isLogging);
        
        this.scope.scopeLevel = scopeLevel;
        
        this.setupRoot();
        
        this.silent = silent;
        
        this.log(`create new execution context, namespace: ${this.namespace}, name: ${this.name}, netNamespace: ${netNamespace}, componentNamespace: ${this.componentNamespace}, level: ${this.scope.scopeLevel}`);
        
        this.parentContext = parent;
        this.scopeParentContext = scopeParentContext;

        this.warnLogger = warnLogger;

    }

    /** True if log() output goes anywhere (logger enabled or console not
     * silenced). Callers building expensive log arguments can check this. */
    get isLogging(): boolean {
        return this.logger.enabled || !this.silent;
    }

    log(...params: unknown[]): void {
        if (!this.isLogging) {
            return;
        }

        const indentOutput = ''.padStart(this.scope.scopeLevel * 4, '    ');
        const indentLevelText = this.scope.scopeLevel
            .toString()
            .padStart(3, ' ');

        const args = ['[' + indentLevelText + ']', indentOutput, ...params];

        this.logger.add(args.join(' '));

        if (this.silent) {
            return;
        }
        console.log.apply(null, args);
    }

    /** All scope will always have a root node. This is first added to the
     * canvas */
    private setupRoot(): void {
        const componentRoot = ClassComponent.simple(
            GlobalNames.__root, 1);
        componentRoot.typeProp = ComponentTypes.net;
        componentRoot.addDefaultUnit(this.getPointSymbol());

        this.scope.instances.set(GlobalNames.__root, componentRoot);

        this.scope.setCurrent(componentRoot);
        this.scope.componentRoot = componentRoot;
    }

    getUniqueInstanceName(): string {
        const tmpName = `COMP${Delimiter1}${this.scope.unnamedCounter}`;
        this.scope.unnamedCounter += 1;

        return tmpName;
    }

    private getUniqueNetName(): string {
        const tmpName = `${GeneratedNetPrefix}${this.scope.netCounter}`;
        this.scope.netCounter++;
        return tmpName;
    }

    /** Returns current insertion point within the scope */
    getCurrentPoint(): ComponentPin {
        return [this.scope.currentComponent, this.scope.currentPin];
    }

    /** Connects two component-pin pairs into the same net. If either of
     * the pins have already been assigned nets, the nets with a higher priority
     * number will be used for both pins. Returns the final net that is used.
    */
    private linkComponentPinNet(
        component1: ClassComponent,
        component1Pin: PinId,
        component2: ClassComponent,
        component2Pin: PinId,
    ): Net {

        return this.scope.netMap.linkComponentPinNet(
            component1, component1Pin,
            component2, component2Pin,
            this.netNamespace
        )
    }

    /**
     * Extracts a component definition name from a scoped execution context name.
     *
     * The input `name` is a fully-qualified scope path containing library segments
     * in brackets (e.g. `[lib1][lib2]`) and a trailing function call segment of the
     * form `funcName-<index>.`. This method collects all bracketed library names and
     * combines them with the last function name into a dash-separated identifier.
     *
     * @param name - The scoped execution context name to parse.
     * @returns A dash-joined string of library names and the last function name,
     *          or `null` if the name does not match the expected pattern.
     */
    private extractComponentDefinitionName(name: string): string | null {
        const matches = name.matchAll(/\[(\w+)\]/g);
        const libraries: string[] = []
        for (const match of matches) {
            libraries.push(match[1]);
        }

        // last function definition
        const lastFuncMatch = name.match(/([\w_]+)-[\d]+\.$/);
        if (lastFuncMatch) {
            const funcName = lastFuncMatch[1];
            return [...libraries, funcName].join("-");
        }
        return null;
    }

    /** Given the component parameters, returns a component */
    createComponent(
        instanceName: string,
        pins: PinDefinition[],
        params: ParamDefinition[],
        props: {
            arrange?: Map<string, PinId[]>,
            display?: SymbolDrawingCommands,
            type?: string,
            subtype?: string | null,
            width?: number,
            height?: number,
            copy: boolean,
            angle?: NumericValue,
            
            followWireOrientation: boolean,
            units: [string, ComponentUnitDefinition][],

            behavior?: Map<unknown, unknown>,

            sim?: Map<string, unknown>,

            erc_net_bridge?: boolean,
        },
        isModule = false
    ): ClassComponent {
        const className = isModule ? ModuleComponent : ClassComponent;
        pins = this.extractPinsFromUnits(props.units);

        const component: ClassComponent = new className(
            instanceName,
            pins.length
        );

        if (!isModule){
            component.definitionName = 
                this.extractComponentDefinitionName(this.namespace); 

            if (this.componentNamespace !== ""){
                component.componentNamespace.push(this.componentNamespace);
            }
        }

        pins.forEach((pin) => {
            component.pins.set(pin.id, pin);
        });

        component.typeProp = props.type ?? null;
        component.subtype = props.subtype ?? null;
        component.copyProp = props.copy ?? false;
        component.simProp = props.sim ?? null;
        component.behaviorProp = props.behavior ?? null;

        if (props.erc_net_bridge !== undefined) {
            component.setParam('erc_net_bridge', props.erc_net_bridge);
        }

        if (component.ercNetBridgeProp && component.numPins !== 2) {
            throw new RuntimeExecutionError("'erc_net_bridge' is only valid on components with exactly 2 pins");
        }

        const paramsMap = new Map<string, unknown>();
        params.forEach((param) => {
            component.parameters.set(param.paramName, param.paramValue);
            paramsMap.set(param.paramName, param.paramValue);
        });
        
        if (component.typeProp === ComponentTypes.net) {
            // If the net name is not defined, then generate a unique net name
            const netName = (paramsMap.get(ParamKeys.net_name) as string | undefined) ?? this.getUniqueNetName();

            let priority = 0;
            if (paramsMap.has(ParamKeys.priority)) {
                priority = (paramsMap.get(ParamKeys.priority) as NumericValue).toNumber();
            }

            // Check if the net exists
            const result = this.resolveNet(netName, this.netNamespace);
            let tmpNet: Net;

            if (result.found) {
                tmpNet = assertDefined(result.net, "Net not found");
                this.log('net found', tmpNet.namespace, tmpNet.name);

            } else {
                tmpNet = this.scope.netMap.newNet(
                    this.netNamespace, netName, priority);
                this.log('net not found, added net instance', 
                    tmpNet.namespace, tmpNet.name);
            }

            const defaultPin = component.getDefaultPin();
            this.scope.netMap.set(component, defaultPin, tmpNet);

            // Assign the net to a property of the component.
            component.setParam('net', tmpNet);
        }

        this.scope.instances.set(instanceName, component);

        const pinsOutput = pins.map((pin) => {
            return pin.id + ':' + pin.name;
        });

        this.log(
            'add symbol',
            instanceName,
            '[' + pinsOutput.join(', ') + ']',
        );

        component.units = this.generateComponentUnits(props.units, component);
        component.refreshPinUnitMap();
        return component;
    }

    private extractPinsFromUnits(units: [key: string, ComponentUnitDefinition][]): PinDefinition[] {
        const pins: PinDefinition[] = [];
        units.forEach(([, definition]) => {
            pins.push(...definition.pins);
        });
        return pins;
    }

    private generateComponentUnits(units: [key: string, ComponentUnitDefinition][], parent: ClassComponent): ComponentUnit[] {
        return units.map(([key, unitDef]) => {

            unitDef = { ...unitDef }; // Generate a copy

            let useAngle = null;
            const { pins } = unitDef;

            const pinsMap = new Map<PinId, PinDefinition>();
            pins.forEach(pin => {
                pinsMap.set(pin.id, pin);
            });

            if (unitDef.angle) {
                // Make sure it is within 0 to 360
                useAngle = unitDef.angle.toNumber() % 360;
                if (useAngle < 0) {
                    useAngle += 360;
                }
            }

            if (unitDef.display === null && unitDef.arrange === null) {
                // If display is not defined and arrange is not defined, then
                // automatically populate the arrange prop with a predefined pin
                // arrangement.

                const tmpArrangeLeft: PinId[] = [];
                const tmpArrangeRight: PinId[] = [];

                // TODO: pins should be sorted!
                pins.forEach((pin, index) => {
                    const useArray = (index % 2 === 0) ? tmpArrangeLeft : tmpArrangeRight;
                    useArray.push(pin.id);
                });

                const arrangeProp = new Map<string, PinId[]>([
                    [SymbolPinSide.Left, tmpArrangeLeft],
                    [SymbolPinSide.Right, tmpArrangeRight]
                ]);

                unitDef.arrange = arrangeProp;
            }

            // Remove duplicates from component.arrangeProps
            if (unitDef.arrange !== null) {
                unitDef.arrange = this.parseArrangePropPinIds(unitDef.arrange);
                unitDef.arrange = this.resolveArrangePropsStrPinIds(pins, unitDef.arrange);
                unitDef.arrange = this.removeArrangePropDuplicates(unitDef.arrange);

                const arrangePropPins = this.getArrangePropPins(unitDef.arrange);

                pins.forEach(pin => {
                    if (arrangePropPins.find(id => id.equals(pin.id)) === undefined) {
                        // Pin not found in the arrange props, show a warning
                        this.warnLogger.add(WarningStage.Execution, WarningCode.ArrangePinMissing, `Pin ${pin.id} is not specified in arrange property`);
                    }
                });

            } else {
                unitDef.arrange = null;
            }

            unitDef.angle = useAngle ?? 0;

            // Determine the side for each pin and update the
            // pin definition
            const { pins: pinSides, maxPositions } =
                getPortSide(pinsMap, unitDef.arrange);

            const pinIdKeys = Array.from(pinsMap.keys());

            pinSides.forEach(({ pinId, side, position }) => {
                const matchedPinId = pinIdKeys.find(id => id.equals(pinId));
                if (matchedPinId) {
                    const tmpPin = getOrThrow(pinsMap, matchedPinId, "pin");
                    tmpPin.side = side;
                    tmpPin.position = position;
                } else {
                    throw 'Not found!';
                }
            });

            const componentUnit = new ComponentUnit(key, parent);

            componentUnit.widthProp = unitDef.width;
            componentUnit.heightProp = unitDef.height;
            componentUnit.angleProp = unitDef.angle;
            componentUnit.followWireOrientationProp = unitDef.followWireOrientation;

            componentUnit.pins = pinsMap;
            componentUnit.pinsFlat = pins;

            componentUnit.numPins = unitDef.pins.length;

            componentUnit.pinsMaxPositions = maxPositions;

            componentUnit.displayProp = unitDef.display;
            componentUnit.arrangeProps = unitDef.arrange;
            
            componentUnit.suffix = unitDef.suffix ?? null;

            return componentUnit;
        });
    }

    /**
     * Resolves the entries of an `arrange` property to valid pin ids. An entry
     * may reference a pin by id or by pin name; names are replaced with the
     * matching pin id, and entries matching neither are dropped.
     *
     * @param pinDefinitions - Pins of the component unit being built.
     * @param arrangeProps - Map of side to pin ids; mutated in place.
     */
    private resolveArrangePropsStrPinIds(pinDefinitions: PinDefinition[], arrangeProps: Map<string, PinId[]>): Map<string, PinId[]> {
        const arrangeKeys = Array.from(arrangeProps.keys());

        for (const arrangeKey of arrangeKeys) {
            const pinIds = arrangeProps.get(arrangeKey) ?? [];
            const resolvedPinIds: PinId[] = [];

            for (const pinId of pinIds) {

                // Preserve the blank markers
                if (Array.isArray(pinId)){
                    resolvedPinIds.push(pinId);
                    continue;
                }

                const matchedPin = pinDefinitions.find(pinDef => pinDef.id.equals(pinId));
                if (matchedPin) {
                    resolvedPinIds.push(pinId);
                    continue;
                }
                const matchedByName = pinDefinitions.find(pinDef => pinDef.name === pinId.getValue());
                if (matchedByName) {
                    resolvedPinIds.push(matchedByName.id);
                    continue;
                }

                // Does not match anything
                this.warnLogger.add(WarningStage.Execution, WarningCode.ArrangePinUnknown, `Item in arrange list does not match pin definition: ${pinId}`);
            }

            arrangeProps.set(arrangeKey, resolvedPinIds);
        }

        return arrangeProps;
    }

    /**
     * Converts each `arrange` entry into a PinId, wrapping a lone value in an
     * array first. Entries that are not valid pin id types, which mark blank
     * slots, are kept as-is.
     *
     * @param arrangeProp - Map of side to the specified pin ids.
     * @returns A new map with one entry per side, items parsed into PinIds.
     */
    private parseArrangePropPinIds(arrangeProp: Map<string, PinId[]>)
        : Map<string, PinId[]> {

        const sides = [
            SymbolPinSide.Left,
            SymbolPinSide.Right,
            SymbolPinSide.Top,
            SymbolPinSide.Bottom
        ];

        const result = new Map();

        sides.forEach(side => {
            let items = arrangeProp.get(side) ?? [];

            // If there is only a single pin specified, then it will need
            // to be wrapped in an array.
            if (!Array.isArray(items)){
                items = [items];
            }

            // Convert items to PinId objects
            items = items.map(item => {
                if (item instanceof NumericValue) {
                    item = item.toNumber();
                }

                if (item instanceof PinId) {
                    return item;
                } else if (PinId.isPinIdType(item)) {
                    return new PinId(item);
                }

                return item;
            });

            result.set(side, items);
        });

        return result;
    }

    /**
     * Removes pins that appear more than once across all four sides, warning
     * for each duplicate. Non-PinId entries, which mark blank slots, are
     * kept as-is.
     *
     * @param arrangeProp - Map of side to the parsed pin ids.
     * @returns A new map with one entry per side, duplicates removed.
     */
    private removeArrangePropDuplicates(arrangeProp: Map<string, PinId[]>)
        : Map<string, PinId[]> {

        const sides = [
            SymbolPinSide.Left,
            SymbolPinSide.Right,
            SymbolPinSide.Top,
            SymbolPinSide.Bottom
        ];

        const result = new Map();
        const seenIds: PinId[] = [];

        sides.forEach(side => {
            let items = arrangeProp.get(side) ?? [];

            if (!Array.isArray(items)) {
                items = [items];
            }

            const uniqueItems: PinId[] = [];

            items.forEach(item => {
                // Only if valid PinId, then check for duplicates
                if (item instanceof PinId) {
                    const found = seenIds.find(id => id.equals(item));
                    if (!found) {
                        seenIds.push(item);
                        uniqueItems.push(item);
                    } else {
                        this.warnLogger.add(WarningStage.Execution, WarningCode.ArrangePinDuplicate, `Pin ${item.toString()} specified more than once in arrange property`);
                    }
                } else {
                    // Otherwise if not numeric value, then probably
                    // an array to indicate the blank values
                    uniqueItems.push(item);
                }
            });

            result.set(side, uniqueItems);
        });

        return result;
    }

    private getArrangePropPins(arrangeProps: Map<string, PinId[]>): PinId[] {
        const pins: PinId[] = [];
        const sides = [
            SymbolPinSide.Left,
            SymbolPinSide.Right,
            SymbolPinSide.Top,
            SymbolPinSide.Bottom
        ];

        sides.forEach(side => {
            const items = arrangeProps.get(side);
            if (items) {
                items.forEach(item => {
                    if (item instanceof PinId){
                        pins.push(item);
                    }
                });
            }
        });

        return pins;
    }

    printPoint(extra = ''): void {
        let netString = NoNetText;

        if (this.scope.currentComponent === null || this.scope.currentPin === null){
            this.log(
                (extra !== '' ? (extra + ' ') : '') + 'point is null'
            );
            return;
        }

        if (this.scope.netMap.hasNet(
            this.scope.currentComponent,
            this.scope.currentPin
        )) {
            netString = this.scope
                .netMap.get(this.scope.currentComponent, this.scope.currentPin)
                .toString();
        }

        this.log(
            (extra !== '' ? (extra + ' ') : '') + 'point: ' +
            this.scope.currentComponent.instanceName +
            ' ' +
            this.scope.currentPin + ' ' + netString
        );
    }

    addComponentExisting(component: ClassComponent, pin: PinId): ComponentPin {
        const nextPin = component.getNextPinAfter(pin);

        this.applyComponentAngleFromWire(component, pin);

        // Connect previous position to the component pin
        this.toComponent(component, pin, {addSequence: true});

        // Continue the circuit graph from the next pin of the component
        this.log(`move to next pin: ${nextPin}`);
        this.atComponent(component, nextPin, {
            addSequence: true
        });

        return this.getCurrentPoint();
    }

    toComponent(
        component: ClassComponent,
        pinId: number | null,
        options?: {
            addSequence?: boolean,
        }): ComponentPin {
        this.log('to component');

        const { addSequence = false } = options ?? {};
        
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the current component is set whenever a connection is added
        const currentComponent = this.scope.currentComponent!;
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the current pin is set whenever a connection is added
        const currentPin = this.scope.currentPin!;

        if (!(component instanceof ClassComponent)){
            throw new RuntimeExecutionError("Not a valid component!");
        }

        if (pinId === null) {
            pinId = component.getDefaultPin();
        } else {

            if (component.hasPin(pinId)) {
                pinId = component.getPin(pinId);
            } else {
                console.trace();
                throw new RuntimeExecutionError(
                    'Invalid pin number ' +
                    pinId +
                    ' in ' +
                    component.instanceName
                );
            }
        }

        const toPinDef = assertDefined(component.pins.get(component.getPin(pinId)), "Pin definition not found");
        const fromPinDef = assertDefined(currentComponent.pins.get(
            currentComponent.getPin(currentPin)
        ), "Pin definition not found");

        let busConnectComponents: ClassComponent[] = [];
        let labelBusConnect = false;

        const pinTypes = [toPinDef.pinType, fromPinDef.pinType].sort();        
        const busPins = pinTypes.filter(item => {
            return item === PinTypes.Bus;
        })

        // If pin is of bus type.
        if (busPins.length > 0) {
            if (busPins.length === 2) {
                // Both components are buses.
                busConnectComponents = [component, currentComponent];
                
            } else if (busPins.length === 1) {
                // Only 1 component is a bus, then other must be a component label.

                const tmpArray = [currentComponent, component];
                const busComponent = tmpArray.find(item => item.typeProp === ComponentTypes.bus);
                const labelComponent = tmpArray.find(item => item.typeProp === ComponentTypes.net && item.isNetLabel);

                const labelPinId = labelComponent === currentComponent ? currentPin : pinId;

                if (busComponent && labelComponent) {
                    const tmpNet = this.scope.netMap.get(labelComponent, labelPinId);
                    if (tmpNet) {
                        if (tmpNet.busNet) {
                            // If net is already connected to a bus, then use that bus.
                            busConnectComponents = [assertDefined(tmpNet.busComponent, "Bus component not set"), busComponent];
                        } else {
                            tmpNet.busNet = true;
                            tmpNet.busComponent = busComponent;
                            labelBusConnect = true;

                            busConnectComponents = [busComponent, labelComponent];
                        }
                    } else {
                        throw new RuntimeExecutionError("Invalid net for label");
                    }
                }
            } else {
                throw new RuntimeExecutionError("Invalid connection to bus");
            }
        }

        if (this.scope.netMap.hasNet(currentComponent, currentPin)) {
            this.log('net: ',this.scope.netMap.get(currentComponent, currentPin)
                                .toString());
        }

        const linkedNet = this.linkComponentPinNet(
            currentComponent, currentPin, component, pinId
        );

        if (labelBusConnect) {
            // Connection between a bus and a label.
            const busComponent = busConnectComponents[0];
            const labelComponent = busConnectComponents[1];

            const useBusComponent = busComponent._pointLinkComponent ? busComponent._pointLinkComponent : busComponent;
            const useLabelComponent = labelComponent._pointLinkComponent ? labelComponent._pointLinkComponent: labelComponent;

            const labelNetName = useLabelComponent.getParam('net_name');
            const busName = useBusComponent.getParam('bus_name') ?? null;
            const useBusName = busName !== null ? `${busName}.` : '';

            const busComponentPins = Array.from(useBusComponent.pins.values());
            for (let i = 0; i < busComponentPins.length; i++) {
                const tmpPin = busComponentPins[i];
                if (tmpPin.pinType !== PinTypes.Bus) {
                    const pinNet = this.scope.netMap.get(useBusComponent, tmpPin.id);
                    if (pinNet && pinNet.priority === 0) {
                        const proposedNetName = `${labelNetName}.${useBusName}${tmpPin.name}`;

                        // Check that proposed net name does not exist.
                        const matchingNet = this.scope.netMap.getNetWithNamespacePath(pinNet.namespace, proposedNetName);
                        if (matchingNet === null) {
                            pinNet.baseName = pinNet.name = proposedNetName;
                            pinNet.priority = 1;
                        }
                    }
                }
            }
        } else if (busConnectComponents.length === 2) {
            // Handle connections between 2 buses only.
            const tmpComponent1 = busConnectComponents[0];
            const tmpComponent2 = busConnectComponents[1];

            const useComponent1 = tmpComponent1._pointLinkComponent ? tmpComponent1._pointLinkComponent : tmpComponent1;
            const useComponent2 = tmpComponent2._pointLinkComponent ? tmpComponent2._pointLinkComponent: tmpComponent2;

            // Check if both buses are the same.
            const pin1Names = Array.from(useComponent1.pins.values()).filter(pin => {
                return pin.id.getValue() !== 1;
            }).map(pinDef => pinDef.name);

            const pin2Names = Array.from(useComponent2.pins.values()).filter(pin => {
                return pin.id.getValue() !== 1;
            }).map(pinDef => pinDef.name);

            // Sort pin names so that the order does not matter.
            const sortedPin1Names = pin1Names.sort();
            const sortedPin2Names = pin2Names.sort();

            // Check that both matches
            let numMatches = 0;
            for (let i = 0; i < sortedPin1Names.length; i++) {
                if (sortedPin1Names[i] === sortedPin2Names[i]) {
                    numMatches++;
                }
            }

            // Ensure that the buses match up first.
            if (numMatches !== sortedPin1Names.length || numMatches !== sortedPin2Names.length) {
                throw new RuntimeExecutionError("Buses are different");
            }

            // Connect up all the bus connections by finding the matching pairs
            const pins1 = Array.from(useComponent1.pins.values());
            const pins2 = Array.from(useComponent2.pins.values());
            
            for (let i = 0; i < pins1.length; i++) {
                const targetPin = pins1[i];
                const matchingPin = pins2.find(pin => {
                    return targetPin.id.equals(pin.id);
                });

                if (matchingPin === undefined) {
                    throw new RuntimeExecutionError("Failed to find matching bus pin: " + targetPin.id.toString());
                }
                
                this.linkComponentPinNet(
                    useComponent1, targetPin.id,
                    useComponent2, matchingPin.id
                );
            }
        }

        // If wire is connected, then apply the wire orientation, if 
        // applicable.
        this.applyComponentAngleFromWire(component, pinId);
        this.scope.setCurrent(component, pinId);

        this.applyComponentPlaceDefault(component);

        this.scope.clearActive();
        this.log('clear active wire/frame (to component)');

        if (addSequence) {
            if (this.scope.sequence.length > 0) {

                // Prevent component pin from being connected to multiple
                // wires at the same time. This happens if the user tries
                // to add the same (non-net) component at multiple places.
                // if (component.pinWires.has(pinId) && component.typeProp !== ComponentTypes.point) {
                //     // throw "Component pin already connected to wire"
                // }

                // Check if the previous entry is a wire
                const [entryType, , segments]: [SequenceAction, number, WireSegment[]] =
                    this.scope.sequence[this.scope.sequence.length - 1];

                if (entryType === SequenceAction.Wire && isWireSegmentsEndAuto(segments)) {
                    segments[segments.length - 1].until = [
                        component, pinId
                    ];
                }

                component.pinWires.set(pinId, segments);
            }

            this.scope.sequence.push([SequenceAction.To, component,
                pinId, linkedNet]);
        }

        this.printPoint();

        return this.getCurrentPoint();
    }

    private applyComponentPlaceDefault(component: ClassComponent): void { 
        const skipTypes: string[] = [
            ComponentTypes.net, ComponentTypes.graphic, ComponentTypes.port
        ];

        if (!this.scope.lastPlaceDefault
            && !component._didApplyPlaceDefault
            && !component.hasParam('place') 
            && !skipTypes.includes(component.typeProp)) {
            
            component.setParam('place', this.scope.lastPlaceDefault);
        }

        component._didApplyPlaceDefault = true;
    }

    atComponent(
        component: ClassComponent,
        pinId: PinId | null,
        options?: {
            addSequence?: boolean,
        }): ComponentPin {
        this.log('at component');

        const { addSequence = false } = options ?? {};

        let usePinId: PinId;
        if (pinId === null) {
            usePinId = component.getDefaultPin();
        } else if (component.hasPin(pinId)) {
            usePinId = component.getPin(pinId);
        } else {
            throw new RuntimeExecutionError('Invalid pin number ' 
                + pinId + ' in ' + component);
        }

        this.scope.setCurrent(component, usePinId);
        this.applyComponentPlaceDefault(component);
        
        // Check if there is an existing net, otherwise create the net
        if (!this.scope.netMap.hasNet(component, usePinId)) {
            let tmpNet: Net;
            let useNetName: string | null = null;

            if (component.typeProp === ComponentTypes.bus){
                // if new net, and component is a bus, then use generated
                // net name with bus name and pin name.

                const busNet = this.scope.netMap.get(component, component.getDefaultPin());
                if (busNet){
                    let busName = "";
                    if (component.hasParam('bus_name')){
                        busName = `${component.getParam('bus_name')}.`;
                    }
                    
                    const busNetName = busNet.name;
                    useNetName = `${busNetName}.${busName}${usePinId.getValue()}`;
                }
            }

            if (useNetName === null){
                tmpNet = this.scope.netMap.newNet(this.netNamespace);
            } else {
                tmpNet = this.scope.netMap.newNet(this.netNamespace, useNetName);
                
                if (component.typeProp === ComponentTypes.bus){
                    tmpNet.priority = 1;
                }
            }

            // Set property if it is a bus pin.
            const pinDef = assertDefined(component.pins.get(component.getPin(usePinId)), "Pin definition not found");
            if (pinDef.pinType === PinTypes.Bus) {
                tmpNet.busNet = true;
                tmpNet.busComponent = component;
            }

            this.scope.netMap.set(component, usePinId, tmpNet);
        }

        // Insertion point is currently at a component pin, so clear
        // any wire/frame selected.
        this.scope.clearActive();
        this.log('clear active wire/frame (at component)');

        if (addSequence) {
            this.scope.sequence.push([SequenceAction.At, 
                component, usePinId]);
        }

        this.printPoint();

        return this.getCurrentPoint();
    }

    copyComponent(component: ClassComponent): ClassComponent {
        this.log('create clone of net component:', component);

        // This creates a clone from a given component
        let componentCopy: ClassComponent = null;
        
        if (!this.scope.copyIDs.has(component.instanceName)) {
            this.scope.copyIDs.set(component.instanceName, 0);
        }

        const idNum = this.scope.copyIDs.get(component.instanceName);
        componentCopy = component.clone();
        componentCopy._copyID = idNum;
        componentCopy._copyFrom = component;

        // Set linkIDs to the next value to use
        this.scope.copyIDs.set(component.instanceName, idNum + 1);

        const cloneInstanceName = component.instanceName + ':' + idNum;

        // Add the cloned component
        this.scope.instances.set(cloneInstanceName, 
            componentCopy);
        componentCopy.instanceName = cloneInstanceName;

        const defaultPin = component.getDefaultPin();

        if(this.scope.netMap.get(component, defaultPin) === null){
            // If component is not in the same scope, then need to 
            // copy the net in the scope itself.
            const foundNet = this.resolveComponentPinNet(component, defaultPin);
            if (foundNet !== null){
                this.log('found net in upper scopes', foundNet);
                this.scope.netMap.set(component, defaultPin, foundNet);
            }
        }

        // Link pin of cloned component onto the same net
        this.linkComponentPinNet(
            component, defaultPin,
            componentCopy, defaultPin
        );

        this.log('created clone of net component:', cloneInstanceName);

        return componentCopy;
    }

    enterBlocks(blockType: BlockTypes): void {
        // Create object to track all the inner blocks of 
        // the block group

        if (blockType === BlockTypes.Point
            || blockType === BlockTypes.Parallel
            || blockType === BlockTypes.Branch) {

            // For these block types, create a point so that it is easier to
            // connect future components/wires.
            
            const key = getBlockTypeString(blockType);

            // Preserve the wire id for the wire direction later.
            const wireIdBefore = this.scope.currentWireId;
            
            this.addPoint(`${Delimiter1}${key}.${this.name}.${this.tmpPointId}`, false);
            this.tmpPointId += 1;

            if (wireIdBefore !== -1){
                this.scope.currentWireId = wireIdBefore;
            }
        }

        this.scope.blockStack.set(this.scope.scopeLevel, {
            // Tracks the position when the block is entered
            start_point: [
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only entered after a component/pin is set
                this.scope.currentComponent!,
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only entered after a component/pin is set
                this.scope.currentPin!,
                this.scope.currentWireId],
            end_point: null,
            inner_blocks: new Map<number, InnerBlockStackEntry>(),
            current_index: 0,
            type: blockType,
        });

        this.log('enter blocks');
    }

    exitBlocks(scopeLevel: number | null = null): void {
        if (scopeLevel === null) {
            scopeLevel = this.scope.scopeLevel;
        }

        const stackRef = assertDefined(this.scope.blockStack.get(
            scopeLevel,
        ), "Block stack entry not found");

        const { type: blockType } = stackRef;

        if (blockType === BlockTypes.Join || blockType === BlockTypes.Parallel) {
            // Move to the end location of the first block
            const { end_point: finalPoint } = stackRef;
            const [component, pin, wireId] = finalPoint;

            this.scope.setCurrent(component, pin);
            this.scope.currentWireId = wireId;

            if (wireId !== -1) {
                this.scope.sequence.push([
                    SequenceAction.WireJump, wireId, 1
                ]);
            }
        } else if (blockType === BlockTypes.Point) {
            const { start_point: [component, pin,] } =
                stackRef;

            // Preblock location should be a created point without any wires
            this.atComponent(component, pin, { addSequence: true });
        }

        // Delete any inner levels as well, since they should be closed too
        // since it is not at their levels anymore.
        const scopeLevels = Array.from(this.scope.blockStack.keys());
        for(const level of scopeLevels){
            if (level >= scopeLevel){
                this.log(`blockstack delete level ${level}`)
                this.scope.blockStack.delete(level);
            }
        }

        this.log('exit blocks');
    }

    closeOpenPathBlocks(): void {
        const scope = this.scope;
        const scopeLevel = scope.scopeLevel;

        if(scope.blockStack.has(scopeLevel)){
            this.exitBlocks();
        }
    }

    enterBlock(blockIndex: number): void {
        // Current net before any blocks is already stored in enterBlocks()
        const stackRef = assertDefined(this.scope.blockStack.get(this.scope.scopeLevel), "Block stack entry not found");

        const { type: blockType } = stackRef;

        const blockTypeName = getBlockTypeString(blockType);

        // Setup the state for the inner block at the given index
        stackRef.inner_blocks.set(blockIndex, {
            last_net: null,
            ignore_last_net: false,
        });

        if (blockType === BlockTypes.Join || blockType === BlockTypes.Point) {
            // Clear current component, pin, wire before entering the block
            this.scope.setCurrent(null);
            this.scope.currentWireId = -1;

        } else if (blockType === BlockTypes.Parallel) {
            // Move to starting point of the parallel blocks
            const { start_point: [component, pin,] } = stackRef;
            this.atComponent(component, pin, { addSequence: true });
        }

        this.log(`enter inner block of type (${blockTypeName}) >>>`);

        this.scope.scopeLevel += 1;
    }

    exitBlock(blockIndex: number): void {
        const stackRef = assertDefined(this.scope.blockStack.get(this.scope.scopeLevel - 1), "Block stack entry not found");
        const { type: blockType } = stackRef;

        // Save the last net reference
        const blockIndexRef = assertDefined(stackRef.inner_blocks.get(blockIndex), "Inner block entry not found");
        blockIndexRef.last_net = [
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only recorded after a component/pin is set
            this.scope.currentComponent!,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only recorded after a component/pin is set
            this.scope.currentPin!,
            this.scope.currentWireId
        ];

        this.scope.scopeLevel -= 1;

        this.log('exit inner block <<<');

        if (blockType === BlockTypes.Branch) {

            // Restore the latest entry in the branch stack
            const { start_point: [component, pin, wireId] } =
                stackRef;

            // Do not duplicate any net symbol since this is a branch
            this.atComponent(component, pin, { addSequence: true });

            if (wireId !== -1) {
                // If previous node is a wire, then jump to END of wire
                const wireObject = this.scope.wires[wireId];
                this.scope.sequence.push([SequenceAction.WireJump, 
                    wireId, PinId.from(1), wireObject]);
            }
        } else if (blockType === BlockTypes.Join || blockType === BlockTypes.Parallel) {
            if (blockIndex === 0) {
                // First join/parallel block will determine the final join location.
                this.addPointForBlockType(blockType);

                stackRef.end_point = [
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only closed after a component/pin is set
                    this.scope.currentComponent!,
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- block points are only closed after a component/pin is set
                    this.scope.currentPin!,
                    this.scope.currentWireId
                ];

            } else {
                const { end_point: finalPoint } = stackRef;
                const [component, pin,] = finalPoint;

                // Link the current component to the join component and join pin
                this.toComponent(component, pin, { addSequence: true });
            }
        }
    }

    addPointForBlockType(blockType: BlockTypes): void {
        const pointIdName = `${Delimiter1}${getBlockTypeString(blockType)}`;

        // Add point to current location, start with _join keyword to
        // indicate that this is a point for join keyword
        this.addPoint(`${pointIdName}.${this.name}.${this.tmpPointId}`, false);
        this.tmpPointId += 1;
    }

    getPointBlockLocation(): [component: ClassComponent, pin: number, wireId: number] {
        // Returns the position at the nearest `point:` block, searches within
        // previous block stacks
        this.log('get block point');

        for (let i = 0; i < this.scope.scopeLevel; i++) {
            const stackRef = this.scope.blockStack.get(this.scope.scopeLevel - 1 - i);
            if (stackRef){
                const { start_point } = stackRef;
                const component: ClassComponent = start_point[0];
    
                if (component.instanceName.startsWith(`${Delimiter1}point.`)) {
                    return start_point;
                }
            }
        }

        this.log('did not find block point');

        return null;
    }

    getParentBreakContext(): null | ParserRuleContext {
        if (this.scope.breakStack.length > 0) {
            return this.scope.breakStack[this.scope.breakStack.length - 1];
        }
        return null;
    }

    addBreakContext(ctx: ParserRuleContext): void {
        this.log('add break context');
        this.scope.breakStack.push(ctx);
        this.indexedStack.set(ctx, {
            index: 0,
            funcCallIndex: new Map(),
        }); // Initialize to 0
    }

    setBreakContextIndex(index: number): void {
        // If the break context is a indexed structure (while, for, function), 
        // then indicates the current index within the structure.
        const latestCtx = this.scope.breakStack[this.scope.breakStack.length - 1];
        if (latestCtx) {
            const current = assertDefined(this.indexedStack.get(latestCtx), "Break context not indexed");
            this.indexedStack.set(latestCtx, {
                ...current,
                index,
            });
        }
    }

    /** 
     * This resets the function call counters within the latest breakContext. 
     * It is easier to do this, rather than keep track of all the different 
     * counters for different function contexts.
     */
    resetBreakContextFunctionCalls(): void {
        const latestCtx = this.scope.breakStack[this.scope.breakStack.length - 1];
        if (latestCtx) {
            const current = assertDefined(this.indexedStack.get(latestCtx), "Break context not indexed");
            this.indexedStack.set(latestCtx, {
                index: current.index,
                funcCallIndex: new Map(), // Reset the function calls
            });
        }
    }

    popBreakContext(): ParserRuleContext {
        this.log('pop break context');
        // Find the nearest break
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- callers pop only after pushing a break context
        return this.scope.breakStack.pop()!;
    }

    getBreakContext(): ParserRuleContext {
        return this.scope.breakStack[this.scope.breakStack.length-1];
    }

    /**
     * 
     * @param namespace Used to determine where (which library) function was defined
     * @param functionName 
     * @param uniqueId Used if the function does not have a defined name.
     * @param __runFunc 
     */
    createFunction(namespace: string, functionName: string, __runFunc: CFunction,
        source?: ParserRuleContext, uniqueId?: string): CFunctionEntry {

        // Check if the function already exists and if it is a lazy loaded function
        const functionEntry = new CFunctionEntry(
            namespace, functionName, __runFunc,
            source,
            uniqueId,
        );
        const functionPath = functionEntry.getFunctionPath();

        if (this.scope.functions.has(functionPath)) {
            this.log(`function: ${functionPath} already exists`);

            const existingEntry = getOrThrow(this.scope.functions, functionPath, "function");
            if (existingEntry.lazyLoaded) {
                this.log(`updating lazy function: ${functionPath}`);

                // update the entry instead
                existingEntry.execute = __runFunc;
                existingEntry.source = source;
            } else {
                this.log(`function is already defined: ${functionName}`);
                this.warnLogger.add(WarningStage.Execution, WarningCode.FunctionRedefined,
                    `Function is already defined: ${functionName}`, { ctx: source });
                // throw new RuntimeExecutionError('Function is already defined');
            }
        } else {
            this.scope.functions.set(functionPath, functionEntry);
            this.log(`defined new function: ${functionPath}`);
        }

        // Remove variable if it has the same name as function name.
        if (this.scope.variables.has(functionName)) {
            this.scope.variables.delete(functionName);
        }
            
        this.__functionCache.set(functionPath, __runFunc);
        return functionEntry;
    }

    createFunctionLazyLoaded(namespace:string, functionName: string, uniqueId: string): CFunctionEntry {
        const functionEntry = new CFunctionEntry(
            namespace, functionName, null, null, uniqueId
        );
        const functionPath = functionEntry.getFunctionPath();
        functionEntry.lazyLoaded = true;

        this.scope.functions.set(functionPath, functionEntry);
        this.__functionCache.set(functionPath, null);

        this.log(`defined new function with lazy flag: ${functionPath}`);
        return functionEntry;
    }

    hasFunction(functionName: string): boolean {
        return this.scope.functions.has(functionName);
    }

    getFunction(functionName: string): CFunctionEntry {
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- callers rely on lookups of functions known to exist (may be undefined otherwise, as before)
        return this.scope.functions.get(functionName)!;
    }

    resolveVariable(executionStack: ExecutionContext[], idName: string,
        trailers: string[] = []): AnyReference {
        this.log('resolve id name:', idName, 'trailers:', trailers);

        let depth = 0;
        let useCtx = this as ExecutionContext;

        // Check enclosing scopes
        while (useCtx !== null && depth < 1000) {
            const result = this.searchScopeForId(useCtx, idName, trailers);
            this.log('check scope for id: ', depth, result);
            if (result.found) {
                return result;
            }

            depth++;
            useCtx = useCtx.scopeParentContext as ExecutionContext;
        }

        return this.referenceNotFound(idName, trailers);
    }

    private referenceNotFound(idName: string, trailers: string[],
        trailerIndex = 0): DeclaredReference {

        return new DeclaredReference({
            found: false,
            name: idName,
            trailers,
            trailerIndex,
        });
    }

    /**
     * Resolves a variable, component instance, or function by searching through
     * the execution stack. Searches from most recent to oldest execution 
     * context until a match is found.
     */
    resolveVariable2(executionStack: ExecutionContext[], idName: string, 
        trailers:string[] = []): AnyReference {

        this.log('resolve variable name:', idName, 'trailers:', trailers);
        const reversed = [...executionStack].reverse();

        for (let i = 0; i < reversed.length; i++) {
            const context = reversed[i];

            // Check if the idName is a library name
            const binding = context.scope.libraries.get(idName);
            
            const isLibrary = binding !== undefined 
                && binding.namespaceImport;

            let isVariable = context.scope.variables.has(idName);

            // TODO: idName will not resolve due to different naming
            // format of instances
            let isComponentInstance = context.scope.instances.has(idName);

            const functionPath = `${context.namespace}${idName}`;
            const functionExists = context.hasFunction(functionPath);

            if (isLibrary || isVariable || isComponentInstance || functionExists) {
                let useValue: any = null;
                let referenceType: ReferenceTypes = ReferenceTypes.unknown;

                if (!isComponentInstance && (useValue instanceof ClassComponent)) {
                    isComponentInstance = true;
                    isVariable = false;
                }

                if (isVariable) {
                    useValue = context.scope.variables.get(idName);
                    referenceType = ReferenceTypes.variable;
                } else if (isComponentInstance) {
                    useValue = context.scope.instances.get(idName);
                    referenceType = ReferenceTypes.instance;
                } else if (functionExists) {
                    useValue = context.getFunction(functionPath);
                    referenceType = ReferenceTypes.function;
                } else if (isLibrary) {
                    useValue = binding!.library;
                    referenceType = ReferenceTypes.library;
                }

                const tmpReference = this.resolveTrailers(
                    referenceType,
                    useValue,
                    trailers
                );

                return new DeclaredReference({
                    type: referenceType,
                    found: (tmpReference.value !== undefined),
                    rootValue: tmpReference.rootValue,
                    value: tmpReference.value,
                    name: idName,
                    trailers,
                });
            }

            // Check functions merged in by `from ... import`; later
            // imports have precedence.
            const merged = this.findLibrarySpecifiedSymbol(context, idName);
            if (merged !== null) {
                return merged;
            }
        }

        return this.referenceNotFound(idName, trailers);
    }

    private searchScopeForId(context: ExecutionContext, idName: string, 
        trailers: string[]): AnyReference {
        
        // Check if the idName is a library name
        const binding = context.scope.libraries.get(idName);

        const isLibrary = binding !== undefined
            && binding.namespaceImport;

        let isVariable = context.scope.variables.has(idName);

        // TODO: idName will not resolve due to different naming
        // format of instances
        let isComponentInstance = context.scope.instances.has(idName);

        const functionPath = `${context.namespace}${idName}`;
        const functionExists = context.hasFunction(functionPath);

        if (isLibrary || isVariable || isComponentInstance || functionExists) {
            let useValue: any = null;
            let referenceType: ReferenceTypes = ReferenceTypes.unknown;

            if (!isComponentInstance && (useValue instanceof ClassComponent)) {
                isComponentInstance = true;
                isVariable = false;
            }

            if (isVariable) {
                useValue = context.scope.variables.get(idName);
                referenceType = ReferenceTypes.variable;
            } else if (isComponentInstance) {
                useValue = context.scope.instances.get(idName);
                referenceType = ReferenceTypes.instance;
            } else if (functionExists) {
                useValue = context.getFunction(functionPath);
                referenceType = ReferenceTypes.function;
            } else if (isLibrary) {
                useValue = binding!.library;
                referenceType = ReferenceTypes.library;
            }

            const tmpReference = this.resolveTrailers(
                referenceType,
                useValue,
                trailers
            );

            return new DeclaredReference({
                type: referenceType,
                found: (tmpReference.value !== undefined),
                rootValue: tmpReference.rootValue,
                value: tmpReference.value,
                name: idName,
                trailers,
            });
        }

        // Check functions merged in by `from ... import`; later
        // imports have precedence.
        const merged = this.findLibrarySpecifiedSymbol(context, idName);
        if (merged !== null) {
            return merged;
        }

        return this.referenceNotFound(idName, trailers);
    }

    /**
     * Finds `idName` among the functions/symbols merged into `context` by
     * `from ... import`. Later imports win.
     */
    private findLibrarySpecifiedSymbol(context: ExecutionContext,
        idName: string): DeclaredReference | null {
        const bindings = Array.from(context.scope.libraries.values()).reverse();
        for (const binding of bindings) {
            if (!binding.specifiesName(idName)) {
                continue;
            }
            const { library } = binding;
            const { context: libraryContext } = library;
            const functionPath = `${libraryContext.namespace}${idName}`;
            if (libraryContext.hasFunction(functionPath)) {
                return new DeclaredReference({
                    found: true,
                    rootValue: library,
                    value: libraryContext.getFunction(functionPath),
                    type: ReferenceTypes.function,
                    name: idName,
                    trailerIndex: 1,
                    trailers: [idName],
                });
            }
        }
        return null;
    }

    /**
     * Resolves property access chains (dot notation) on variables and component instances.
     * For variables, accesses properties directly. For component instances, resolves 
     * parameters from the component's parameter map or associated net parameters.
     * 
     * @param type - reference type for <item>
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- item is walked via dynamic property indexing on arbitrary runtime values
    resolveTrailers(type: ReferenceTypes, item: any, trailers: string[] = []): AnyReference {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stored into AnyReference.rootValue (any-typed)
        let rootValue: any;
        let useValue = item;

        if (trailers.length > 0) {
            rootValue = item;
            useValue = item;

            for (let i = 0; i < trailers.length; i++) {
                if (useValue instanceof ClassComponent) {
                    useValue = (useValue as ClassComponent).parameters.get(trailers[i]);
                
                } else if (useValue instanceof Net) {
                    useValue = (useValue as Net).parameters.get(trailers[i]);

                } else if (useValue instanceof NetClass){
                    useValue = (useValue as NetClass).parameters.get(trailers[i]);

                } else if (useValue instanceof ImportedLibrary) {
                    // Only handle a specific case for now..
                    const funcName = trailers[0];
                    const library = rootValue as ImportedLibrary;

                    const functionPath = `${library.libraryNamespace}${funcName}`;
                    if (library.context.hasFunction(functionPath)) {
                        const foundFunc = library.context.getFunction(functionPath);

                        return new AnyReference({
                            found: true,
                            type: ReferenceTypes.function,
                            rootValue,
                            trailers,
                            trailerIndex: trailers.length,
                            value: foundFunc,
                        });
                    }
                } else {
                    useValue = useValue[trailers[i]];
                }
            }
        }

        let found = false;
        if (useValue !== undefined){
            found = true;
        } 

        return new AnyReference({
            found, // Always true, assumes that item is not undefined
            type,
            rootValue,
            trailers,
            trailerIndex: trailers.length,
            value: useValue,
        });
    }

    callFunction(
        functionReference: AnyReference,
        functionParams: CallableParameter[],
        executionStack: ExecutionContext[],
        netNamespace: string,
        componentNamespace: string
    ): CFunctionResult {

        const functionEntry = functionReference.value as CFunctionEntry;
        const { name: functionName } = functionEntry;
        let {execute: __runFunc } = functionEntry;

        // TODO: function caching disabled for now, not sure if caching is 
        // actually useful at this point.
        // let __runFunc: CFunction | null = null;
        // // Function is not cached yet, so look for it
        // if (!this.__functionCache.has(functionName)) {
        //     if (this.hasFunction(functionName)) {
        //         const entry = this.getFunction(functionName);
        //         __runFunc = entry.execute;
        //     }
    
        //     // If the function does not exist in the current execution context,
        //     // then try to search in the upper execution context
        //     if (__runFunc === null) {
        //         this.log(`searching for function ${functionName} in upper context`);

        //         const tmpResolveResult = 
        //             this.resolveVariable(executionStack, functionName);
                
        //         if (tmpResolveResult.found) {
        //             const entry = tmpResolveResult.value as CFunctionEntry;
        //             __runFunc = entry.execute;
        //         } else {
        //             this.log(`Could not find function: ${functionName}`);
        //             throw `Could not find function ${functionName}`;
        //         }
        //     }
        //     this.log('save function to cache:', functionName);
        //     this.__functionCache.set(functionName, __runFunc!);

        // } else {
        //     this.log('found function in cache:', functionName);
        //     __runFunc = this.__functionCache.get(functionName)!;
        // }

        if (__runFunc === null && functionEntry.lazyLoaded) {
            this.log(`load lazy function: ${functionEntry.getFunctionPath()}`);
            // Function is not loaded yet!
            functionEntry.lazyLoader !== null && functionEntry.lazyLoader();

            this.log(`done loading lazy function: ${functionEntry.getFunctionPath()}, replacing execute method`);

            // functionEntry should be updated with execute function
            __runFunc = functionEntry.execute;
        }

        if (__runFunc !== null) {
            // Get function usage call within the current scope. This is used
            // to identify each unique function call, which is important for
            // refdes assignment.
            let functionCallIndex = -1;
            if (!this.scope.functionCounter.has(__runFunc)){
                this.scope.functionCounter.set(__runFunc, 0);
                functionCallIndex = 0;
            } else {
                functionCallIndex = getOrThrow(this.scope.functionCounter, __runFunc, "function counter");
            }

            this.scope.functionCounter.set(__runFunc, functionCallIndex + 1);

            this.log(`call function '${functionName}', netNamespace: ${netNamespace}, componentNamespace: ${componentNamespace}`);

            const functionResult = __runFunc(
                functionParams,
                { 
                    netNamespace, 
                    componentNamespace,
                    functionCallIndex
                });

            this.log(`done call function '${functionName}'`);
            
            return functionResult;
        } else {
            this.log(`Invalid function: ${functionName}`);
            throw `Invalid function '${functionName}'`;
        }
    }

    mergeScope(childScope: ExecutionScope, namespace: string): ClassComponent[] {
        /**
         * Merges a child scope (instances, nets) into the parent scope.
         */
        this.log('-- merging scope to parent --');

        // Save these position first, because this needs to be restored
        // after the merge operation
        const {currentComponent, currentPin, currentWireId} = this.scope;

        // move all instances into the parent scope first, with a namespace extension
        const tmpInstances = childScope.instances;
        const childScopeNets = childScope.netMap.getNets();

        const mergedInstances: ClassComponent[] = [];

        for (const [instanceName, component] of tmpInstances) {
            // Rename instance names with the addition of the namespace

            // If namespace is not blank string, then append it, otherwise
            // keep the exisiting instanceName.
            const newInstanceName = namespace !== "" ? `${namespace}.${instanceName}`: instanceName;
            component.instanceName = newInstanceName;

            // Do not add root and gnd components of child scope to the
            // parent scope
            if (component === childScope.componentRoot) {
                continue;
            }

            if (!this.scope.instances.has(newInstanceName)) {
                this.scope.instances.set(newInstanceName, component);
            } else {
                throw "Invalid instance name to merge into parent scope!";
            }
            
            mergedInstances.push(component);
        }

        // Get all unique nets in the scope
        const childScopeUniqueNets = new Set<Net>(childScopeNets.map(([,,net]) => net));

        // Re-name child scope nets that exist in the parent scope
        for (const net of childScopeUniqueNets) {
            // If the same net exists, then rename it with a new unique name.
            // Net with priority 0 are generated nets (not user-defined).
            if (net.priority === 0) {

                if (this.scope.netMap.getNetWithNamespacePath(net.namespace, net.name) !== null) {
                    this.log('net namespace and name already used in parent scope', net);

                    const limit = this.settings.maxNetRenameAttempts;
                    let renamed = false;
                    for (let i = 0; i < limit; i++) {
                        const newNetName = this.scope.netMap.getUniqueNetName();

                        // Ensure that the net does not exist yet, otherwise try
                        // again.
                        if (this.scope.netMap.getNetWithNamespacePath(net.namespace, newNetName) === null) {
                            net.name = newNetName;
                            renamed = true;
                            break;
                        } else {
                            this.log('net name exists: ', newNetName);
                        }
                    }

                    if (!renamed) {
                        throw new RuntimeExecutionError(
                            `Unable to find an unused name for generated net "${net.name}" in ` +
                            `namespace "${net.namespace}" after ${limit} attempts. ` +
                            'Increase the limit with --max-net-rename-attempts.');
                    }

                    this.log('assigned new name: ', net);
                } else {
                    this.scope.netMap.updateCounter(net);
                }
            }
        }

        // Merge all child scope nets into parent scope
        childScopeNets.forEach(([component, pin, net]) => {
            this.scope.netMap.set(component, pin, net);
        });

        const { mergedNets: childScopeMergedNets } = childScope.netMap;
        const toUpdate: ComponentPinNetPair[] = [];

        const scopeNets = this.scope.netMap.getNets();
        scopeNets.forEach(([component, pin, net]) => {
            // If the parent scope net was merged in the child scope net,
            // then add an entry to update.
            if (childScopeMergedNets.has(net)) {
                // New entry sets the new net.
                toUpdate.push([component, pin, getOrThrow(childScopeMergedNets, net, "merged net")]);
            }
        });

        // Update parent scope nets for merged items.
        toUpdate.forEach(([component, pin, net]) => {
            this.scope.netMap.set(component, pin, net);
        });

        // Pass on the merged nets to the parent scope to continue tracking.
        childScopeMergedNets.forEach((value, key) => {
            this.scope.netMap.mergedNets.set(key, value);
        });

        // If true, then __root component of the child_scope will
        // be connected to the current component/pin of the parent
        const linkRootComponent = true;

        const tmpRoot = assertDefined(childScope.componentRoot, "Child scope has no component root");

        if (linkRootComponent) {
            // Join the child_scope's __root net to the current component / pin

            // Get the net of the child scope's root.
            // Pin 1 is always the default for the root component.
            const netConnectedToRoot = childScope.netMap.get(tmpRoot, tmpRoot.getDefaultPin());

            if (netConnectedToRoot !== null){
                // Only if the child scope root component is connected 
                // to a net, then merge them together.
                let currentNet = this.scope.netMap.get(
                    currentComponent, currentPin
                );

                if (currentNet === null){
                    // Current net does not exist yet, so create it
                    const tmpNet = this.scope.netMap.newNet(
                        this.netNamespace,
                        this.getUniqueNetName());

                    this.scope.netMap.set(
                        currentComponent, currentPin, netConnectedToRoot);
                    currentNet = tmpNet
                }

                // Connect current component to the root component. The final
                // net will depend on the priority.
                this.toComponent(tmpRoot, 1);
            }
        }

        // Merge the sequences together, need to renumber the wire ids.
        const wireIdOffset = this.scope.wires.length;

        // Need to renumber the frame ids too.
        const frameIdOffset = this.scope.frames.length;

        childScope.sequence.forEach(sequenceAction => {
            const [action] = sequenceAction;

            if (action === SequenceAction.Wire) {
                // Need to have new IDs for wires
                const [, innerWireId, segments, wire] = sequenceAction;

                this.scope.sequence.push(
                    [SequenceAction.Wire, wireIdOffset + innerWireId, 
                        segments, wire]
                );

                this.scope.wires.push(new Wire(segments));

            } else if (action === SequenceAction.WireJump) {
                // Wire IDs in wire jumps need to be updated.
                const jumpWireId = wireIdOffset + sequenceAction[1];
                const wireObject = this.scope.wires[jumpWireId];
                this.scope.sequence.push(
                    [SequenceAction.WireJump, jumpWireId, 
                        PinId.from(1), wireObject]
                );

            } else if (action === SequenceAction.At || action === SequenceAction.To) {    
                this.scope.sequence.push(sequenceAction);

            } else if (action === SequenceAction.Frame){
                const frame: Frame = sequenceAction[1];
                const frameAction: string = sequenceAction[2];
                if (frameAction === FrameAction.Enter){
                    frame.frameId += frameIdOffset;   
                    this.scope.frames.push(frame);
                }
                
                this.scope.sequence.push(sequenceAction);
            }
        });

        if (childScope.currentComponent === childScope.componentRoot) {
            // If child scope is current at the root node, then use the 
            // location in the parent scope as the current component 
            // since that would be equivalent
            this.scope.setCurrent(currentComponent, currentPin);
            this.scope.currentWireId = currentWireId;

        } else {
            // Otherwise move the current scope to the current node within 
            // the child scope
            this.scope.setCurrent(childScope.currentComponent, 
                childScope.currentPin);

            this.scope.currentWireId = childScope.currentWireId + wireIdOffset;
        }

        this.printPoint('resume at');
        
        this.log('-- nets --');

        // dump the list of nets in the current scope
        const currentNets = this.scope.netMap.getNets();
        
        currentNets.reduce((accum, [,,net]) => {
            if (accum.indexOf(net) === -1){
                accum.push(net);
                this.log(`${net.namespace}${net.name} ${net.priority}`);
            }
            return accum;
        }, []);

        this.log('-- done merging scope --');

        return mergedInstances;
    }

    addWire(segments: [string, (number | UnitDimension)?][], _ctx: ParserRuleContext): Wire {
        if (this.scope.currentComponent === null) {
            throw "No current component";
        }

        const tmp = segments.map(item => {
            const [direction, value = null] = item;

            return {
                direction,
                value
            } as WireSegment
        });

        // This ID is used to identify/jump to wires later
        const wireId = this.scope.wires.length;
        const newWire = new Wire(tmp);
        this.scope.wires.push(newWire);

        const output: string[] = [];
        segments.forEach(item => {

            const tmpArray = item.map(item2 => {
                if (item2 instanceof UnitDimension) {
                    return item2.value;
                } else {
                    return item2;
                }
            });

            output.push(tmpArray.join(","));
        });

        this.log('add wire: ', output.join("|"));

        this.scope.setActive(ActiveObject.Wire, wireId);
        this.scope.sequence.push([SequenceAction.Wire, wireId, tmp, newWire]);

        // if (this.scope.currentComponent.pinWires.has(this.scope.currentPin)) {
        //     throw "Component pin already connected to wire"
        // }

        this.scope.currentComponent.pinWires.set(
            this.scope.currentPin, tmp
        );

        const currentUnit = 
            this.scope.currentComponent.getUnitForPin(assertDefined(this.scope.currentPin, "No current pin"));

        if (!currentUnit.didSetWireOrientationAngle) {
            this.applyComponentAngleFromWire(
                this.scope.currentComponent,
                assertDefined(this.scope.currentPin, "No current pin"), true);
            currentUnit.didSetWireOrientationAngle = true;
        }
        
        return newWire;
    }

    addPoint(pointId: string, userDefined = true): ComponentPin {
        // User-defined point ids must only contain alphanumeric characters
        // and underscores (no spaces or other punctuation).
        if (userDefined && !/^[A-Za-z0-9_]+$/.test(pointId)) {
            throw new RuntimeExecutionError(
                `Invalid point id '${pointId}': only alphanumeric characters ` +
                `and underscores are allowed`
            );
        }

        if (this.scope.instances.has(pointId)) {
            this.log('Warning: ' + pointId + ' is being redefined');
        }

        const useName = userDefined ? 'point.' + pointId : pointId;
        const componentPoint = ClassComponent.simple(useName, 1);
        componentPoint.typeProp = ComponentTypes.net;

        let usePointLinkComponent = null;
        if (this.scope.currentComponent._pointLinkComponent) {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- guarded by the truthiness check above (property narrowing is lost)
            usePointLinkComponent = this.scope.currentComponent!._pointLinkComponent;
        } else {
            usePointLinkComponent = this.scope.currentComponent;
        }

        componentPoint._pointLinkComponent = usePointLinkComponent;
        componentPoint.addDefaultUnit(this.getPointSymbol(useName));

        componentPoint._isInternalPathObject = true;

        const currentNet = this.scope.netMap.get(
            this.scope.currentComponent,
            this.scope.currentPin
        );

        if (currentNet && currentNet.busNet){
            // Force change the point's pin to a bus type
            componentPoint.pins.get(componentPoint.getDefaultPin())
                .pinType = PinTypes.Bus;
        }
        
        // the pointId itself is set as an instance name.
        this.scope.instances.set(pointId, componentPoint);
        this.toComponent(componentPoint, 1, { addSequence: true });

        return this.getCurrentPoint();
    }

    /** Provides the drawing commands for a point object on the canvas */
    private getPointSymbol(name=""): SymbolDrawingCommands {

        const commands = [
            [PlaceHolderCommands.pin,
            [numeric(1), numeric(0), numeric(0),
            numeric(0), numeric(0)],
            new Map([
                ["display_id", false]
            ]),
                null
            ]
        ];

        // eslint-disable-next-line no-constant-condition -- intentionally disabled block
        if (false){
            commands.push(...[
                [PlaceHolderCommands.lineColor,
                ["red"],
                new Map(), null
                ],

                [PlaceHolderCommands.hline,
                [numeric(-25), numeric(0), numeric(50)],
                new Map(),
                    null
                ],

                [PlaceHolderCommands.vline,
                [numeric(0), numeric(-25), numeric(50)],
                new Map(),
                    null
                ],

                [PlaceHolderCommands.hline,
                [numeric(0), numeric(0),
                numeric(10)],

                new Map([]), null
                ],

                [PlaceHolderCommands.text,
                [],
                new Map([
                    ["content", name],
                    ["font_size", numeric(10)],
                ]),
                    null
                ]
            ]);
        }

        return new SymbolDrawingCommands(() => {
            return commands;
        });
    }

    applyComponentAngleFromWire(component: ClassComponent, pin: PinId, 
        opposite = false): void {
        // By default the last segment of the wire is used. But if opposite
        // is set to true, then use the first segment and also flip the
        // wire direction that is used.

        const usePin = component.getPin(pin);
        const targetUnit = component.getUnitForPin(usePin);

        if (this.componentAngleFollowsWire 
            && targetUnit.followWireOrientationProp 
            && targetUnit.useWireOrientationAngle
            && !targetUnit.didSetWireOrientationAngle
            && this.scope.currentWireId !== -1) {

            this.printPoint();

            const currentWire = this.scope.wires[this.scope.currentWireId];
            
            let useSegment = currentWire.path[currentWire.path.length - 1];
            if (opposite){
                useSegment = currentWire.path[0];
            }

            // Graphical symbol of component unit is drawn to determine the 
            // pin positions.
            const pinPositions = CalculatePinPositions(targetUnit);

            if (pinPositions.has(usePin)){
                const connectedPinPos = getOrThrow(pinPositions, usePin, "pin position");

                // This is the final angle that the component unit will have
                let targetAngle = DIRECTION_ANGLE.get(useSegment.direction);

                // If wire direction is auto or auto_, then do not
                // apply the wire orientation
                if (targetAngle === undefined) {
                    return;
                }
                if (opposite) {
                    targetAngle = (targetAngle + 180) % 360;
                }

                const pinAngle = connectedPinPos.angle.toNumber();
                this.log('set component unit angle from wire, target angle:', targetAngle,
                    ', component unit angle:', targetUnit.angleProp, 'pin angle:',
                    pinAngle);
                    
                // Unit is rotated first, then mirrored by the user flips.
                const userFlipX = (targetUnit.parameters.get(ParamKeys.flipX) as NumericValue | undefined)?.toNumber() ?? 0;
                const userFlipY = (targetUnit.parameters.get(ParamKeys.flipY) as NumericValue | undefined)?.toNumber() ?? 0;

                const result = Geometry.resolveWireOrientation(
                    pinAngle, targetAngle, userFlipX, userFlipY);

                if (result.angle !== undefined) {
                    targetUnit.setParam(ParamKeys.angle, numeric(result.angle));
                }
                if (result.flipX) {
                    targetUnit.setParam(ParamKeys.flipX, numeric(1));
                }
                if (result.flipY) {
                    targetUnit.setParam(ParamKeys.flipY, numeric(1));
                }

                targetUnit.wireOrientationAngle = result.rotation;
                targetUnit.didSetWireOrientationAngle = true;     
            }
        }
    }

    enterFrame(frameType: FrameType): number {
        // Frame 0 is the 'base' frame
        const frameId = this.scope.frames.length + 1;
        const frameObject = new Frame(frameId, frameType);

        this.log('Enter frame', frameId);

        this.scope.frames.push(frameObject);

        // Store the parent's frame place default
        frameObject._parentPlaceDefault = this.scope.lastPlaceDefault;

        this.scope.sequence.push([SequenceAction.Frame,
            frameObject, FrameAction.Enter]);

        this.scope.currentFrameId = frameId;
        this.scope.setActive(ActiveObject.Frame, frameId);
        this.scope.lastObjectReference = frameObject;
        this.log('lastObjectReference: ', this.scope.lastObjectReference);
        
        return frameId;
    }

    exitFrame(frameId: number): void {
        const frame = this.scope.frames[frameId-1];
        this.scope.sequence.push([SequenceAction.Frame,
            frame, FrameAction.Exit]);

        this.scope.lastPlaceDefault = frame._parentPlaceDefault;

        this.log('Leave frame', frameId);
    }
}

function isWireSegmentsEndAuto(segments:WireSegment[]): boolean {
    if (segments.length > 0){
        if (segments[segments.length -1].value === null){
            return true;
        }
    }

    return false;
}

export function getPortSide(pins: Map<PinId, PinDefinition>, arrangeProps: null | Map<string, number[]>): 
    { 
        pins: PortSideItem[],
        maxPositions: Map<string, number>
    } {
    // Takes the arrangeProps and determines how to arrange pins in the symbol.

    const result = [];
    const pinDefs = Array.from(pins.values());

    const maxPositions: Map<string, number> = new Map();
    maxPositions.set(SymbolPinSide.Left, 0);
    maxPositions.set(SymbolPinSide.Right, 0);
    maxPositions.set(SymbolPinSide.Top, 0);
    maxPositions.set(SymbolPinSide.Bottom, 0);

    // If arrangeProps are not defined, then follow this sequence to assign
    // the pin positions.
    if (arrangeProps === null) {
        let counter = 0;
        for (const [pinId] of pins) {
            result.push({
                pinId,
                side: counter % 2 === 0 ? PortSide.WEST : PortSide.EAST,
                order: counter,
                position: Math.floor(counter/2),
            });
            counter++;
        }

        const leftSideItems = result.filter(item => {
            return item.side === PortSide.WEST
        });

        const rightSideItems = result.filter(item => {
            return item.side === PortSide.EAST
        });

        maxPositions.set(SymbolPinSide.Left, leftSideItems.length);
        maxPositions.set(SymbolPinSide.Right, rightSideItems.length);

    } else {
        let counter = pins.size;
        const existingPinIds = Array.from(pins.keys());

        for (const [key, items] of arrangeProps) {
            let useItems: PinId[];
            if (!Array.isArray(items)){
                useItems = [items];
            } else {
                // Do not mutate original array
                useItems = [...items];
            }

            let useSide = PortSide.WEST;
            switch(key){
                case SymbolPinSide.Left:
                    useSide = PortSide.WEST;
                    break;
                case SymbolPinSide.Right:
                    useSide = PortSide.EAST;
                    break;
                case SymbolPinSide.Top:
                    useSide = PortSide.NORTH;
                    break;
                case SymbolPinSide.Bottom:
                    useSide = PortSide.SOUTH;
                    break;
            }

            let position = 0;

            useItems.forEach(item => {
                if (typeof item === 'object' && Array.isArray(item)) {
                    // This is for blank spaces
                    position += (item[0] as NumericValue).toNumber();
                } else {

                    let matchPinId = existingPinIds.find(id => id.equals(item));
                    if (matchPinId === undefined){
                        const tmpPinDef = pinDefs.find(pinDef => pinDef.name === item.getValue());
                        if (tmpPinDef){
                            matchPinId = tmpPinDef.id;
                        }
                    } 

                    if (matchPinId) {
                        result.push({
                            pinId: matchPinId,
                            side: useSide,
                            position,
                            order: counter
                        });
                        counter--;
                        position += 1;
                    }
                }
            });

            maxPositions.set(key, position);
        }
    }
    
    return {
        pins: result,
        maxPositions,
    }
}

type PortSideItem = {
    pinId: PinId,
    side: string,
    order: number,
    position: number,
};

