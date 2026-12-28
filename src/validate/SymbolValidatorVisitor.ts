/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { TerminalNode, Token } from "antlr4ng";
import { Assignment_exprContext,
    UnaryOperatorExprContext,
    MultiplyExprContext, AdditionExprContext, BinaryOperatorExprContext,
    Function_def_exprContext,
    Flow_expressionsContext,
    For_exprContext,
    Import_simpleContext,
    Import_specific_or_allContext,
    CreateGraphicExprContext,
    GraphicCommandExprContext,
    GraphicForExprContext,
    TrailerContext,
    CreateBehaviorExprContext,
    Create_scenario_exprContext,
    Frame_exprContext,
    Call_trailerContext,
    Non_call_trailerContext,
    Callable_exprContext,
    Module_callable_exprContext} from "../antlr/CircuitScriptParser.js";

import { builtInBehaviorFunctionsNamesList, builtInFunctionsNamesList, linkScenarioFunctions, unlinkScenarioFunctions } from "../builtinMethods.js";
import { ExecutionContext } from "../execute.js";
import { ComplexType, FunctionDefinedParameter, ImportedLibrary, ImportFunctionHandling, ParseSymbolType } from "../objects/types.js";
import { cloneSymbol, SymbolTableItem, SymbolTableItemDefined } from "./SymbolTable.js";
import { SymbolTable } from "./SymbolTable.js";
import { BaseVisitor } from "../BaseVisitor.js";
import { FrameModifiers } from "../objects/Frame.js";
import { PythonNameVariable, SymbolValidatorContext } from "../globals.js";
import { AllPinTypes } from "../objects/PinTypes.js";
import { assertDefined } from "../utils.js";
import { getImportBindingName } from "../importResolver.js";

/**
 * @class SymbolValidatorVisitor
 * @brief Primary symbol validation visitor for CircuitScript AST analysis
 *
 * This visitor extends BaseVisitor to perform symbol table construction and
 * validation during AST traversal. It maintains a comprehensive symbol table
 * of variables, functions, and undefined references across different execution
 * contexts and scopes.
 *
 * ## Architecture
 * - **Symbol Table Management**: Maintains hierarchical symbol tables across execution contexts
 * - **Scope Resolution**: Implements lexical scoping with parent context searching
 * - **Validation**: Tracks undefined symbols and validates references
 * - **Function Scoping**: Creates isolated scopes for function definitions
 *
 * ## Symbol Types Supported
 * - **Variables**: Component instances, values, and expressions
 * - **Functions**: User-defined and built-in function definitions
 * - **Undefined**: Unresolved symbol references for error reporting
 *
 * ## Usage
 * Used during the semantic analysis phase to:
 * - Build complete symbol tables for language server features
 * - Validate symbol references before execution
 * - Provide error reporting for undefined symbols
 * - Support code completion and navigation features
 *
 * @see BaseVisitor
 * @see SymbolTable
 * @see ExecutionContext
 */

export class SymbolValidatorVisitor extends BaseVisitor {

    // Disable cache, because everything within import should be parsed.
    enableCacheImports = false;
    enableCachedImportsRead = false;
    enableCachedImportsWrite = false;

    // If true, then do not handle expressions within function definitions.
    ignoreFunctionDefs = false;

    // If true, only capture local variable assigments.
    localAssignmentOnly = false;


    /** @brief Symbol table maintaining all variables, functions, and undefined references */
    symbolTable = new SymbolTable();

    builtInMethods: string[] = [...builtInFunctionsNamesList];

    /**
     * @brief Adds a variable symbol to the symbol table in the specified execution context
     *
     * @param name Variable identifier name
     * @param value Variable value or type information
     * @param executor Execution context for scoping (uses current if null)
     *
     * @details
     * Variables are stored with their execution context for proper scoping.
     * The variable can represent component instances, literal values, or
     * complex expressions that have been evaluated.
     */
    protected addSymbolVariable(token: Token, name: string, value: ComplexType,
        executor: ExecutionContext | null = null): void {
        const useExecutor = executor === null ? this.getExecutor() : executor;
        this.symbolTable.addVariable(
            token,
            this.getCurrentFile(),
            useExecutor,
            name,
            value);

        this.log2('add symbol variable: ' + name);
    }

    /**
     * @brief Adds a function symbol to the symbol table with parameter definitions
     *
     * @param functionName Function identifier name
     * @param funcDefinedParameters Array of function parameter definitions
     *
     * @details
     * Function symbols store their parameter signatures for validation of
     * function calls. Only adds the function if it doesn't already exist
     * in the current scope to prevent redefinition errors.
     */
    protected addSymbolFunction(token: Token, functionName: string,
        funcDefinedParameters: FunctionDefinedParameter[]): void {
        if (!this.symbolTable.exists(this.getExecutor(), functionName)) {
            this.symbolTable.addFunction(
                token,
                this.getCurrentFile(),
                this.getExecutor(),
                functionName,
                funcDefinedParameters);

            this.log2('add symbol function: ' + functionName);
        }
    }

    /**
     * @brief Handles symbol resolution for atomic identifiers with scope traversal
     *
     * @param atom Terminal node containing the identifier text
     * @return SymbolTableItem representing the resolved or undefined symbol
     *
     * @details
     * Implements lexical scoping by:
     * 1. Checking current execution context for the symbol
     * 2. Searching parent contexts if not found locally
     * 3. Creating an undefined symbol entry if not found anywhere
     *
     * This enables proper variable shadowing and scope resolution while
     * tracking undefined references for error reporting.
     */
    protected handleAtomSymbol(atom: TerminalNode): SymbolTableItem {
        const atomId = atom.getText();
        const executor = this.getExecutor();

        let tmpSymbol: SymbolTableItem;

        if (this.symbolTable.exists(executor, atomId)) {
            tmpSymbol = this.symbolTable.get(executor, atomId);
        } else {
            if (this.builtInMethods.indexOf(atomId) !== -1) {
                // If it's built-in method and the symbol does not exist
                // in the symbol table yet, then add it
                tmpSymbol = this.symbolTable.addFunction(
                    null,
                    "<builtIn>", // Builtin function does not have a file defined.
                    this.getRootExecutor(),
                    atomId, {});
            } else if (atomId === PythonNameVariable && !this.localAssignmentOnly
                && this.symbolTable.searchParentContext(executor, atomId) === null) {
                /* The runtime sets `__name__` in the top-level scope of every
                   file. Skipped when collecting a function's local variables,
                   where it would hide the file's `__name__`. */
                tmpSymbol = this.symbolTable.add("<builtIn>",
                    this.getRootExecutor(), atomId, ParseSymbolType.Variable,
                    { variableValue: null, trailers: [] }, null);
            } else {
                const foundContext = this.symbolTable.searchParentContext(executor, atomId);
                if (foundContext === null) {
                    // Undefined symbol is found, save it too
                    tmpSymbol = this.symbolTable.addUndefined(
                        this.getCurrentFile(), executor, atomId, 
                            atom.getSymbol());
                    this.log2('symbol not found: ' + atomId);
                } else {
                    tmpSymbol = this.symbolTable.get(foundContext, atomId);
                }
            }
        }

        if (tmpSymbol && tmpSymbol.type !== ParseSymbolType.Undefined){
            this.addSymbolInstance(tmpSymbol, atom.getSymbol());
        }
 
        return tmpSymbol;
    }

    protected addSymbolInstance(symbol: SymbolTableItem, token: Token): void {
        symbol = symbol as SymbolTableItemDefined;
        if (symbol.instances.indexOf(token) == -1){
            symbol.instances.push(token);
        }
    }

    /**
     * @brief Sets the symbol table for this visitor instance
     * @param symbolTable Pre-constructed symbol table to use
     */
    setSymbols(symbolTable: SymbolTable): void {
        this.symbolTable = symbolTable;
    }

    //
    // AST Visitor Methods - Symbol table construction and validation
    //
    
    private importCommon(ctx: Import_simpleContext | Import_specific_or_allContext,
        handling: ImportFunctionHandling): void {

        const specifiedImports: string[] = [];

        if (ctx instanceof Import_specific_or_allContext) {
            const tmpImports = ctx._funcNames.map(item => {
                return assertDefined(item.text, "Missing import name text");
            });
            specifiedImports.push(...tmpImports);
        }

        const id = assertDefined(assertDefined(ctx._libraryName, "Missing library name").text, "Missing library name text").slice(1, -1);
        const { pathExists, importedLibrary } =
            this.handleImportFile(id, handling,
                true, ctx, specifiedImports);

        if (!pathExists) {
            this.symbolTable.addUndefined(
                this.getCurrentFile(), this.getExecutor(), id,
                assertDefined(ctx._libraryName, "Missing library name"));
        } else {
            // `sub/user` binds `sub.user`; only the leading `sub` is a symbol.
            const bindingName = getImportBindingName(id).split('.')[0];
            this.applyLibraryImports(importedLibrary, handling,
                specifiedImports, bindingName,
                assertDefined(ctx._libraryName, "Missing library name"));
        }
    }

    visitImport_simple = (ctx: Import_simpleContext): void => {
        this.importCommon(ctx, ImportFunctionHandling.NamespaceImport);
    }
    
    visitImport_specific_or_all = (ctx: Import_specific_or_allContext): void => {
        let importType = ImportFunctionHandling.SpecificImport;
        if (ctx._all){
            importType = ImportFunctionHandling.WildCardImport
        }

        this.importCommon(ctx, importType);
    }

    /**
     * Add library function imports into the symbolTable based on the import handling.
     * @param library
     * @param handling Import handling of the current import statement
     * @param names Names listed by a specific import statement
     * @param bindingName Name a namespace import binds to
     * @param token Token of the library name
     *
     * Each statement adds only the names it binds, overwriting earlier
     * symbols of the same name, so the last statement wins as at runtime.
     */
    private applyLibraryImports(library: ImportedLibrary,
        handling: ImportFunctionHandling, names: string[],
        bindingName: string, token: Token): void {
        const executor = this.getExecutor();

        // Namespace imports bind the first part of the dotted import name.
        if (handling === ImportFunctionHandling.NamespaceImport) {
            if (/^[A-Za-z_]\w*$/.test(bindingName)
                && !(this.symbolTable.exists(executor, bindingName)
                    && this.symbolTable.get(executor, bindingName).type === ParseSymbolType.Variable)) {
                this.symbolTable.addVariable(token, this.getCurrentFile(),
                    executor, bindingName, null);
            }
            return;
        }

        const addedSymbols: [key:string, symbol: SymbolTableItemDefined][] = [];

        const symbolTable = this.symbolTable.getSymbols();
        symbolTable.forEach((value, _key) => {
            if (value.type === ParseSymbolType.Function) {
                const definedSymbol = (value as SymbolTableItemDefined);
                // The symbol is part of the library
                if (definedSymbol.fileName === library.libraryFilePath) {

                    const addSymbolToNamespace =
                        handling === ImportFunctionHandling.WildCardImport
                        || names.includes(definedSymbol.id);

                    if (addSymbolToNamespace) {
                        const funcPath = `${executor.namespace}${definedSymbol.id}`;

                        // Clone symbol and update the context, so that it is 
                        // not the import context, but the main
                        const tmpSymbol = cloneSymbol(value);
                        tmpSymbol.context = executor;

                        addedSymbols.push([funcPath, tmpSymbol]);
                    }
                }
            }
        });

        addedSymbols.forEach(item => {
            const [key, value] = item;
            symbolTable.set(key, value);
        });
    }

    /**
     * @brief Visits assignment expressions and adds variables to symbol table
     * @param ctx Assignment expression context
     * @return null (assignments don't return values)
     *
     * @details
     * Processes variable assignments by evaluating the right-hand side expression
     * and creating a symbol table entry for the assigned variable.
     *
     * Example: `R1 = res(10k)`
     */
    visitAssignment_expr = (ctx: Assignment_exprContext): ComplexType => {
        const ctxDataExpr = ctx.data_expr();
        this.visit(ctxDataExpr);
        const value = this.getResult(ctxDataExpr) as ComplexType;
        
        const ctxCallable = ctx.callable_expr();
        const atomId = ctxCallable.ID();
        const atomText = atomId.getText();
        const executor = this.getExecutor();

        const trailers = ctxCallable.trailer().map(item => {
            return item.getText();
        });

        if (this.localAssignmentOnly) {

            // Local variables should not have any trailers.
            if (trailers.length === 0) {
                if (!this.symbolTable.exists(executor, atomText)) {
                    this.addSymbolVariable(atomId.getSymbol(), atomId.getText(),
                        value, null);
                } else {
                    const tmpSymbol = this.symbolTable.get(executor, atomText);

                    if (tmpSymbol.type === ParseSymbolType.Undefined) {
                        tmpSymbol.type = ParseSymbolType.Variable;
                    }

                    this.addSymbolInstance(tmpSymbol, atomId.getSymbol());
                }
            }

            return null;
        }
        
        if (!this.symbolTable.exists(executor, atomText)){
            // If the symbol does not exist yet, then create it.
            this.addSymbolVariable(atomId.getSymbol(), atomId.getText(), value);
        } else {
            // If symbol is already defined, then add this as an instance, and
            // do not overwrite the existing symbol. In circuitscript, there is
            // no specific keyword for variable declaration, so the very first
            // instance of variable assignment will be used.
            const tmpSymbol = this.symbolTable.get(executor, atomText);
            this.addSymbolInstance(tmpSymbol, atomId.getSymbol()); 
        }
        
        return null;
    };

    /**
     * @brief Visits callable expressions (variable references and function calls)
     * @param ctx Callable expression context
     *
     * @details
     * Resolves the leading identifier and visits the trailers (and the final
     * call trailer of a namespaced call) for scope analysis.
     */
    private visitCallableCommon(ctx: Callable_exprContext | Module_callable_exprContext): void {
        const tmpSymbol = this.handleAtomSymbol(ctx.ID());

        ctx.trailer().forEach(trailer => this.visit(trailer));
        if (ctx instanceof Module_callable_exprContext) {
            this.visit(ctx.call_trailer());
        }

        this.setResult(ctx, tmpSymbol);
    }

    visitCallable_expr = (ctx: Callable_exprContext): void => {
        if (AllPinTypes.indexOf(ctx.getText()) !== -1 && ctx.trailer().length === 0) {
            // Ignore pin types constants.
            return;
        }
        this.visitCallableCommon(ctx);
    };

    visitModule_callable_expr = (ctx: Module_callable_exprContext): void => {
        this.visitCallableCommon(ctx);
    };

    /**
     * @brief Visits frame/sheet headers
     * @param ctx Frame_expr context
     *
     * @details
     * A bare modifier with no title (`frame row:`) parses as the title
     * expression, so it is skipped to avoid reporting an undefined symbol.
     */
    visitFrame_expr = (ctx: Frame_exprContext): void => {
        const ctxTitle = ctx._title;
        if (ctxTitle && !FrameModifiers.includes(ctxTitle.getText())) {
            this.visit(ctxTitle);
        }

        const ctxExpressionsBlock = ctx.expressions_block();
        if (ctxExpressionsBlock) {
            this.visit(ctxExpressionsBlock);
        }
    };

    /**
     * @brief Visits unary operator expressions and validates operands
     * @param ctx Unary operator expression context
     *
     * @details
     * Processes unary operators (e.g., -x, +x) by visiting the operand expression
     * to ensure proper symbol validation.
     */
    visitUnaryOperatorExpr = (ctx: UnaryOperatorExprContext): void => {
        this.visit(ctx.data_expr());
    };

    /**
     * @brief Visits multiplication expressions and validates both operands
     * @param ctx Multiply expression context
     *
     * @details
     * Processes multiplication and division operations by visiting both
     * operand expressions to ensure symbol validation.
     */
    visitMultiplyExpr = (ctx: MultiplyExprContext): void => {
        this.visit(assertDefined(ctx.data_expr(0), "Missing left expression"));
        this.visit(assertDefined(ctx.data_expr(1), "Missing right expression"));
    };

    /**
     * @brief Visits addition expressions and validates both operands
     * @param ctx Addition expression context
     *
     * @details
     * Processes addition and subtraction operations by visiting both
     * operand expressions to ensure symbol validation.
     */
    visitAdditionExpr = (ctx: AdditionExprContext): void => {
        this.visit(assertDefined(ctx.data_expr(0), "Missing left expression"));
        this.visit(assertDefined(ctx.data_expr(1), "Missing right expression"));
    };

    /**
     * @brief Visits binary operator expressions and validates both operands
     * @param ctx Binary operator expression context
     *
     * @details
     * Processes binary comparison and logical operations by visiting both
     * operand expressions to ensure symbol validation.
     */
    visitBinaryOperatorExpr = (ctx: BinaryOperatorExprContext): void => {
        this.visit(assertDefined(ctx.data_expr(0), "Missing left expression"));
        this.visit(assertDefined(ctx.data_expr(1), "Missing right expression"));
    };

    /**
     * @brief Visits function definition expressions and creates isolated scopes
     * @param ctx Function definition expression context
     *
     * @details
     * Processes function definitions by:
     * 1. Adding the function symbol to the current scope
     * 2. Creating a new execution context for the function body
     * 3. Adding parameter symbols to the function scope
     * 4. Validating the function body expressions
     * 5. Restoring the previous execution context
     *
     * This ensures proper scoping for function parameters and local variables.
     *
     * Example: `def myFunction(param1, param2): body`
     */
    visitFunction_def_expr = (ctx: Function_def_exprContext): void => {        
        if (this.ignoreFunctionDefs) {
            return;
        }
        
        const functionName = ctx.ID().getText();
        
        // Process function parameter definitions
        let funcDefinedParameters: FunctionDefinedParameter[] = [];
        const ctxFunctionArgsExpr = ctx.function_args_expr();
        if (ctxFunctionArgsExpr) {
            this.visit(ctxFunctionArgsExpr);
            funcDefinedParameters = this.getResult(ctxFunctionArgsExpr);
        }

        this.addSymbolFunction(ctx.ID().getSymbol(), 
            functionName, funcDefinedParameters);

        // Create isolated execution context for function validation
        const executionContextName = functionName + SymbolValidatorContext;

        const passedInParamsNull = funcDefinedParameters.map((param, index) => {
            return ['position', index, null];
        });

        const newExecutor = this.enterNewChildContext({
            executionStack: this.executionStack,
            parentContext: this.getExecutor(),
            contextName: executionContextName,
            options: { netNamespace: "" },
            funcDefinedParameters,
            passedInParameters: passedInParamsNull,
        });

        // Add function parameters as variables in the function scope
        funcDefinedParameters.forEach(param => {
            this.addSymbolVariable(
                param[1], // Add token value
                param[0],
                null,
                newExecutor
            );
        });

        // Validate function body expressions in isolated scope
        this.runExpressions(newExecutor, ctx.function_expr());

        // Restore previous execution context
        this.executionStack.pop();
    };

    visitFor_expr = (ctx: For_exprContext): void => {
        // Resolve the iterable before declaring the loop variables
        this.visit(ctx.data_expr());

        // `for` does not create a new scope, loop variables live in the
        // enclosing scope. Reuse an existing symbol so earlier instances are
        // kept.
        const executor = this.getExecutor();
        ctx.ID().forEach(item => {
            const name = item.getText();
            if (this.symbolTable.exists(executor, name)) {
                const existing = this.symbolTable.get(executor, name);
                if (existing.type !== ParseSymbolType.Variable){
                    existing.type = ParseSymbolType.Variable;
                }
                
                this.addSymbolInstance(existing, item.getSymbol());
            } else {
                this.addSymbolVariable(item.getSymbol(), name, null);
            }
        });

        this.visit(ctx.expressions_block());
    }

    /**
     * `break` and `continue` are ignored, since setting the break signal
     * would stop the validation of the remaining expressions.
     */
    visitFlow_expressions = (ctx: Flow_expressionsContext): void => {
        if (ctx.Break() || ctx.Continue()) {
            return;
        }
        this.visitChildren(ctx);
    }

    visitCreateGraphicExpr = (ctx: CreateGraphicExprContext): void => {
        const ctxID = ctx.ID();
        if (ctxID){
            this.addSymbolVariable(ctxID.getSymbol(), ctxID.getText(), null);
        }
        this.visit(ctx.graphic_expressions_block());
    }

    visitGraphicCommandExpr = (ctx: GraphicCommandExprContext): void => {
        const ctxProperties = ctx.properties_block();
        const ctxParameters = ctx.parameters();

        if (ctx._command?.text === 'pin' && !ctxProperties && ctxParameters) {
            // The first argument of `pin` is the pin id, which may be a
            // bare name that is not declared anywhere.
            const args = ctxParameters.data_expr_with_doubledot();
            args.slice(1).forEach(item => this.visit(item));
            ctxParameters.keyword_assignment_expr().forEach(
                item => this.visit(item));
            return;
        }

        this.visitChildren(ctx);
    }

    visitGraphicForExpr = (ctx: GraphicForExprContext): void => {
        // Resolve the iterable before declaring the loop variables
        this.visit(ctx.data_expr());
        ctx.ID().forEach(item => {
            this.addSymbolVariable(item.getSymbol(), item.getText(), null);
        });
        this.visit(ctx.graphic_expressions_block());
    }

    visitTrailer = (ctx: TrailerContext): void => {
        const ctxCallTrailer = ctx.call_trailer();
        const ctxNonCallTrailer = ctx.non_call_trailer();

        if (ctxCallTrailer) {
            this.visit(ctxCallTrailer);
        } else if (ctxNonCallTrailer) {
            this.visit(ctxNonCallTrailer);
        }
    }

    visitCall_trailer = (ctx: Call_trailerContext): void => {
        const ctxParameters = ctx.parameters();
        if (ctxParameters){
            this.visit(ctxParameters);
        }
    }

    visitNon_call_trailer = (ctx: Non_call_trailerContext):void => {
        const ctxDataExpr = ctx.data_expr();
        if (ctxDataExpr){
            this.visit(ctxDataExpr);
        }
    }

    private withScenarioFunctions(callback: () => void): void {
        linkScenarioFunctions(this.builtInContext, this);
        this.builtInMethods = [
            ...builtInFunctionsNamesList,
            ...builtInBehaviorFunctionsNamesList,
        ];

        callback();

        unlinkScenarioFunctions(this.builtInContext);
        this.builtInMethods = [
            ...builtInFunctionsNamesList
        ];
    }

    visitCreateBehaviorExpr = (ctx: CreateBehaviorExprContext): void => {
        this.withScenarioFunctions(() => {
            this.visit(ctx.behavior_block());
        });
    }

    visitCreate_scenario_expr = (ctx: Create_scenario_exprContext): void => {
        this.withScenarioFunctions(() => {
            this.visit(ctx.expressions_block());
        });
    }

    //
    // Public API Methods
    //
    /**
     * @brief Returns the symbol table containing all validated symbols
     * @return SymbolTable with variables, functions, and undefined references
     */
    getSymbols(): SymbolTable {
        return this.symbolTable;
    }

    /**
     * @brief Debug method to dump all symbols to console
     *
     * @details
     * Outputs all symbol table entries for debugging and development.
     * Useful for understanding symbol resolution and scope issues.
     */
    dumpSymbols(): void {
        this.symbolTable.dumpSymbols();
    }
}
