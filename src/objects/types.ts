/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { CommonTokenStream, ParserRuleContext, Token } from 'antlr4ng';
import { ExecutionContext } from '../execute.js';
import { ClassComponent } from './ClassComponent.js';
import { Net } from './Net.js';
import { NumericValue } from './NumericValue.js';
import { PercentageValue } from "./PercentageValue.js";
import { ReferenceTypes } from '../globals.js';
import { RuntimeExecutionError } from "../errors.js";
import { PinDefinition, PinId } from './PinDefinition.js';
import { ScriptContext } from 'src/antlr/CircuitScriptParser.js';
import { SymbolDrawingCommands } from 'src/render/draw_symbols.js';
import { RefdesModification } from 'src/annotate/utils.js';
import { SerializedExpression } from 'src/cache/types.js';
import { BomConfig } from 'src/BomGeneration.js';
import { FrameParamKeys } from './Frame.js';
import type { Frame } from './Frame.js';
import type { NetClass } from './NetClass.js';

export type CFunction = (args: CallableParameter[],
    options?: CFunctionOptions) => CFunctionResult;

export class CFunctionEntry {
    
    // Function name, without namespace/library
    name: string;

    // This may change depending on how the function is imported.
    namespace: string;

    // Holds the original namespace/library of the function entry and does not change.
    originalNamespace: string;

    execute: CFunction;

    uniqueId?: string;
    source?: ParserRuleContext;

    lazyLoaded = false;
    
    lazyLoader: ((funcEntry: CFunctionEntry) => void) | null = null;

    // Tokens that used when loaded
    tokens: CommonTokenStream;
    tree: ScriptContext;
    
    // File path that the function is defined in.
    filePath: string | null = null;

    // Local variables scanned during the function definition. This will be
    // used to check if a variable in the scope is local.
    localVariableNames: string[] = [];

    constructor(namespace: string, name: string, 
        execute: CFunction, source?: ParserRuleContext, 
        uniqueId?: string) {
        
        this.name = name;
        this.namespace = namespace;
        this.originalNamespace = namespace;

        this.execute = execute;
        this.uniqueId = uniqueId;
        this.source = source;
    }

    toString(): string {
        return `[Function: ${this.name}]`;
    }

    /** @deprecated */
    getFunctionPath(): string {
        return `${this.namespace}${this.name}`;
    }

    /** Copies the entry; `execute`, `source`, `tokens` and `tree` are shared. */
    clone(): CFunctionEntry {
        const entry = new CFunctionEntry(this.namespace, this.name,
            this.execute, this.source, this.uniqueId);

        entry.originalNamespace = this.originalNamespace;
        entry.lazyLoaded = this.lazyLoaded;
        entry.lazyLoader = this.lazyLoader;
        entry.tokens = this.tokens;
        entry.tree = this.tree;
        entry.localVariableNames = [...this.localVariableNames];

        entry.filePath = this.filePath;

        return entry;
    }
};

export type CFunctionOptions = {
    netNamespace?: string,
    componentNamespace?: string,

    // The nth time that the function was called within the executing scope.
    functionCallIndex: number,
}

export type NewContextOptions = {
    netNamespace?: string,
    namespace?: string,

    // Only for function contexts: The nth time that the function was 
    // called within the executing scope.
    functionCallIndex?: number,

    componentNamespace?: string,
}

export type CFunctionResult = [
    executionContext: ExecutionContext, 
    result: ValueType | ClassComponent | null
];

// export type NetMap = Map<ComponentPin, Net>;

export type ComponentPinNet = [
    netName: string, instanceName: string, pin: number];

    // Need to improve name...
export type ComponentPinNetPair = [
    component: ClassComponent,
    pin: PinId,
    net: Net
];

export type ComponentPinWireId = [
    component: ClassComponent,
    pin: number,
    wireId: number,
]

export type ComponentPin = [
    component: ClassComponent,
    pinId: PinId
];

// This is the null/undefined/None value for circuitscript.
export class NoneValue {
    toString(): string {
        return "none";
    }
}

export type ComplexType = ValueType 
                        | ClassComponent 
                        | UndeclaredReference 
                        | NoneValue;

export type ValueType = boolean | number | string |
    NumericValue | PercentageValue;

/**
 * Value kinds found by inspecting instanceof checks and ExecutionScope /
 * ParamsContainer get/set sites: boolean, number, string, NumericValue,
 * PercentageValue, ClassComponent, Net, Frame, NetClass, UndeclaredReference,
 * NoneValue, references, null/undefined, arrays and plain objects (property
 * trees, e.g. bom config) and function entries.
 */
export type RuntimeValue = ComplexType
    | Net
    | Frame
    | NetClass
    | AnyReference
    | CFunctionEntry
    | null
    | undefined
    | RuntimeValue[]
    | { [key: string]: RuntimeValue };
    
export type CallableParameter = 
    ['keyword', key: string, value: ValueType] | 
    ['position', key: number, value: ValueType];

export type FunctionDefinedParameter = 
    [name: string, token: Token, defaultValue: ValueType] 
    | [name: string, token: Token];

/**
 * Parent class for references to instances, variables, etc.
 */
export class AnyReference {

    // If true, then the value pointed by value or by 
    // (parentValue, value) exists within the current execution scope.
    found = false;

    name?: string;

    // Stores the access key to retrieve the value from `rootValue`, only used
    // if `value` is a primitive and is a property of some object.
    trailers: (string| ['index', number])[] = [];

    // This indicates the depth within an object, relative to the 
    // rootValue/parentValue.
    trailerIndex = -1;

    type: ReferenceTypes;

    // Stores the final value pointed by the reference (i.e. the actual
    // value of an object property/param)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- read as arbitrary runtime values (indexed, narrowed) by visitors; RuntimeValue cascades into many errors
    value?: any;

    objectValue?: any;

    // Nested objects will hold this rootValue reference and this value should be present within
    // the scope's variables property.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see `value`
    rootValue?: any; // If trailers are available, then this holds the parent
    // object of the trailers

    referenceName = 'AnyReference';

    constructor(refType: {
        found: boolean;
        name?: string;
        trailers?: (string| ['index', number])[];
        trailerIndex: number,
        type?: ReferenceTypes;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors AnyReference.value
        value?: any;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors AnyReference.rootValue
        rootValue?: any;
        objectValue?: any;
    }) {

        // Only allow function references to be nested.
        if (refType.value instanceof AnyReference 
            && refType.value.type !== ReferenceTypes.function){
            throw new RuntimeExecutionError("Nested reference types!");
        }

        this.found = refType.found;
        this.name = refType.name;
        
        this.trailers = refType.trailers;
        this.trailerIndex = refType.trailerIndex;

        this.type = refType.type ?? ReferenceTypes.unknown;
        this.value = refType.value;
        this.rootValue = refType.rootValue;

        this.objectValue = refType.objectValue;
    }

    toString(): string {        
        return `[${this.referenceName} name: ${this.name} trailers:${this.trailers} found: ${this.found}]`;
    }

    toVariableString(): string {
        return this.name as string;
    }
}


export class UndeclaredReference extends AnyReference {
    reference: AnyReference;

    constructor(reference: AnyReference) {
        super(reference);
        this.reference = reference;
    }

    throwMessage(): string{
        return `Unknown symbol: ${this.reference.name}`;
    }

    toString(): string {
        return 'undefined';
    }

    nameString(): string {
        const {name, trailers = []} = this.reference;
        let extra = '';
        if (trailers.length > 0){
            extra = '.' + trailers.join('.');
        } 
        return name + extra;
    }
}

/**
 * Reference that is explicitly declared by the user.
 */
export class DeclaredReference extends AnyReference {

    referenceName = 'DeclaredReference';

    toDisplayString(): string {
        let returnValue: unknown = undefined;

        if (this.rootValue) {
            // Have trailers
            const trailersString = this.trailers.join(".");
            if (this.type === 'instance') {
                returnValue = (this.rootValue as ClassComponent).parameters.get(trailersString);
            } else if (this.type === 'variable') {
                returnValue = this.rootValue[trailersString];
            }
        } else {
            returnValue = this.value;
        }

        if (returnValue !== undefined) {
            if (returnValue !== null) {
                const displayable = returnValue as
                    { toDisplayString?: () => string, toString(): string };
                if (displayable.toDisplayString) {
                    return displayable.toDisplayString();
                } else {
                    return displayable.toString();
                }
            } else {
                return 'null';
            }
        }

        throw 'Could not find string value: ' + this;
    }
}

export enum ParseSymbolType {
    Variable = 'variable',
    Function = 'function',

    Undefined = 'undefined',
}

export enum Direction {
    Left = 'left',
    Right = 'right',
    Down = 'down',
    Up = 'up',
}

export enum NetTypes {
    Any = 'any',
    Source = 'source',
}

export class ImportedLibrary {
    libraryId: string;

    context: ExecutionContext;

    libraryNamespace: string;
    libraryFilePath: string;

    // If true, generate refdes annotations for library.
    enableRefdesAnnotation = false;

    // If true, generate refdes annotations in external refdes json file.
    enableRefdesAnnotationFile = false;

    // These are needed for the refdes annotation stage.
    tree: ScriptContext;
    tokens: CommonTokenStream;

    // Stores [tokens, tree] pairs from parsing expressions within the library.
    referencedTokens: [tokens: CommonTokenStream, tree: ParserRuleContext][] = [];
    
    fileHash: string;

    // If true, this library should be cached. 
    writeToCache = false;

    // stores refdes annotation comments within the library.
    refdesAnnotations = new Map<ParserRuleContext, RefdesModification>;

    // True if there was an error while parsing the library.
    parseError = false;

    importStatement: SerializedExpression;

    loaded = false;

    constructor(libraryId: string, libraryNamespace: string, 
        libraryFilePath: string,
        tree: ScriptContext, tokens: CommonTokenStream,
        context: ExecutionContext,
        fileHash: string, importStatement: SerializedExpression) {

        this.libraryId = libraryId;
        this.libraryNamespace = libraryNamespace;
        this.libraryFilePath = libraryFilePath;
        
        this.tree = tree;
        this.tokens = tokens;

        this.context = context;

        this.fileHash = fileHash;
        this.importStatement = importStatement;
    }
    
    /** Names of the functions defined in the library, without namespace. */
    getFunctionNames(): string[] {
        return Array.from(this.context.scope.functions.keys());
    }

    addRefdesModifications(mods: Map<ParserRuleContext, RefdesModification>): void {
        for (const [ctx, modification] of mods) {
            this.refdesAnnotations.set(ctx, modification);
        }
    }
}

/**
 * How one scope imports one library. The library itself is loaded once
 * per run; each importing scope keeps its own binding.
 */
export class LibraryBinding {
    library: ImportedLibrary;

    // True once this scope has run `import "lib"`.
    namespaceImport = false;

    // True once this scope has run `from "lib" import *`.
    wildcardImport = false;

    // Names from `from "lib" import a, b`; ignored when wildcardImport is true.
    specifiedImports: string[] = [];

    constructor(library: ImportedLibrary) {
        this.library = library;
    }

    /** Records one import statement's style; styles accumulate. */
    addImport(handling: ImportFunctionHandling, names: string[] = []): void {
        if (handling === ImportFunctionHandling.NamespaceImport) {
            this.namespaceImport = true;
        } else if (handling === ImportFunctionHandling.WildCardImport) {
            this.wildcardImport = true;
            this.specifiedImports = [];
        } else if (!this.wildcardImport) {
            for (const name of names) {
                if (!this.specifiedImports.includes(name)) {
                    this.specifiedImports.push(name);
                }
            }
        }
    }

    /** True if `name` symbol is reachable without the library namespace. */
    specifiesName(name: string): boolean {
        return this.wildcardImport || this.specifiedImports.includes(name);
    }
}

/**
 * A leading part of a dotted library name, such as `sub` in `sub.lib`.
 *
 * `import "sub.lib"` stores a placeholder for each leading part in the
 * importing scope's `libraryNamespaces`, so `sub` resolves as a library
 * reference and `sub.lib` can be reached through trailers. Parts that are
 * themselves imported libraries hold a LibraryBinding instead.
 */
export class LibraryPlaceholder {

    /**
     * @param libraryId Dotted path up to this part, such as `sub`.
     * @param context Context of the importing scope, whose
     *   `libraryNamespaces` holds the next part (`sub.lib`).
     */
    constructor(
        public libraryId: string,
        public context: ExecutionContext
    ) { };
}

/**
 * Determines handling of functions within the import/library.
 */
export enum ImportFunctionHandling {
    // Library namespace is needed to reference the function.
    NamespaceImport = 'namespace-import',

    // Library namespace is no longer needed to reference the function. Function
    // should be in the current namespace.
    WildCardImport = 'wildcard-import',
    
    SpecificImport = 'specific-import',
}

/** Defines the properties for a given component unit */
export type ComponentUnitDefinition = {
    width: NumericValue | null,
    height: NumericValue | null,
    pinLength: NumericValue | null,
    angle: NumericValue | null,
    followWireOrientation: boolean | null,

    pins: PinDefinition[],

    display: SymbolDrawingCommands | null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- arrange is a Map consumed by execute.ts; RuntimeValue breaks callers
    arrange: any | null,

    suffix: string | null,
}

export type DocumentVariable = {
    bom: BomConfig;
} & Partial<Record<FrameParamKeys, ValueType | ClassComponent>>;

export type ParamValue = number | string | boolean | NumericValue | Net;
export type ParamMap = Map<string, ParamValue>;

export type CtxReference = {
    // Rule context that uses/references the component.
    ctx: ParserRuleContext,

    // Stores the stack of the current execution stack and the corresponding
    // index. For example, a loop rule context (while, for) will have the 
    // current iteration index. For a function rule context, the current 
    // number of invocation within the scope is used (i.e. the nth time the
    // function is called).
    indexedStack: [ParserRuleContext, number][],

    // If true, then the component reference was created during the 
    // execution of the rule.
    creationFlag: boolean,

    // Identify filepath of this ctx reference.
    filePath: string,
}