/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
    CircuitScriptParser, 
    ScriptContext} from './antlr/CircuitScriptParser.js';

import { MainLexer } from './lexer.js';
import { SimpleStopwatch } from './utils.js';
import { BaseError, ParseSyntaxError, RuntimeExecutionError } from "./errors.js";
import {
    ANTLRErrorListener, ATNConfigSet, ATNSimulator,
    BitSet, CharStream, CommonTokenStream, DFA, Parser,
    PredictionMode,
    RecognitionException, Recognizer, Token
} from 'antlr4ng';
import { BaseVisitor, OnErrorHandler } from './BaseVisitor.js';

export function parseFileWithVisitor(
    visitor: BaseVisitor,
    data: string,
    options?: {
        enableLexerDiagnostics?: boolean;
        enableLexerVerbose?: boolean;
        enableLexerTokenStream?: boolean;
        lineOffset: number,
    }
): {
    tree: ScriptContext,
    parser: CircuitScriptParser,
    tokens: CommonTokenStream,
    lexer: MainLexer,
    hasError: boolean, hasParseError: boolean,
    parserTimeTaken: number, lexerTimeTaken: number,
    throwError: BaseError | undefined,
} {

    const lexerErrorListener = new CircuitscriptParserErrorListener(
        visitor.onErrorHandler);

    const parserErrorListener = new CircuitscriptParserErrorListener(
        visitor.onErrorHandler);

    const chars = CharStream.fromString(data);

    const enableDiagnostics = options?.enableLexerDiagnostics ?? false;
    const enableVerbose = options?.enableLexerVerbose ?? false;
    const enableTokenStream = options?.enableLexerTokenStream ?? false;
    const lineOffset = options?.lineOffset ?? 0;

    const lexer = new MainLexer(chars, enableDiagnostics);
    lexer.setLineOffset(lineOffset);

    // Set source text for character-to-token visualization
    if (enableDiagnostics) {
        lexer.diagnosticCollector.setSourceText(data);
        lexer.diagnosticCollector.setVerboseLogging(enableVerbose);
        if (enableTokenStream) {
            lexer.diagnosticCollector.setRecordTokenStream(true);
        }
    }

    lexer.removeErrorListeners();
    lexer.addErrorListener(lexerErrorListener);

    const lexerTimer = new SimpleStopwatch();
    
    const tokens = new CommonTokenStream(lexer);
    tokens.fill();

    const lexerTimeTaken = lexerTimer.lap();
    
    const parser = new CircuitScriptParser(tokens);
    parser.interpreter.predictionMode = PredictionMode.SLL;

    parser.removeErrorListeners();
    parser.addErrorListener(parserErrorListener);
    
    const parserTimer = new SimpleStopwatch();
    const tree = parser.script();
    
    let throwError: BaseError | undefined;
    let hasError = false;
    let hasParseError = false;
    
    if (lexerErrorListener.hasSyntaxErrors() || parserErrorListener.hasSyntaxErrors()) {
        hasError = true;
        hasParseError = true;
    } else {
        try {
            visitor.visit(tree);
        } catch (error) {
            // Error is not handled by the ANTLR parsing code, since the
            // error will have cancelled subsequent parsing.
            if (visitor.onErrorHandler) {
                if (error instanceof RuntimeExecutionError) {
                    visitor.onErrorHandler(error.message, null, error);
                } else {
                    throwError = error as BaseError;
                }
            }

            hasError = true;
            hasParseError = true;
        }
    }
    
    const parserTimeTaken = parserTimer.lap();

    return {
        tree, parser,
        tokens,
        lexer,
        hasParseError,
        hasError,
        parserTimeTaken,
        lexerTimeTaken,
        throwError
    };
}

export class CircuitscriptParserErrorListener implements ANTLRErrorListener {

    syntaxErrorCounter = 0;
    onErrorHandler: OnErrorHandler | null = null;

    constructor(onErrorHandler: OnErrorHandler | null = null) {
        this.onErrorHandler = onErrorHandler;
    }

    syntaxError<S extends Token, T extends ATNSimulator>(
        recognizer: Recognizer<T>, offendingSymbol: S | null,
        line: number, column: number, msg: string,
        e: RecognitionException | null): void {

        if (offendingSymbol && msg.match("extraneous input 'import' expecting")) {
            msg = "Invalid import statement";
        }

        // Drop ANTLR's list of possible tokens, keep single-token hints
        msg = msg.replace(/ expecting \{.*\}$/s, '');

        if (this.onErrorHandler) {
            // e is null when ANTLR repairs a single extra or missing token
            const error = e ?? new ParseSyntaxError(msg, offendingSymbol ?? undefined);

            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the handler accepts a null context
            this.onErrorHandler(msg, e?.ctx ?? null!, error);
        } else {
            console.log("Syntax error at line", line, ':', column, ' - ', msg);
        }

        this.syntaxErrorCounter++;
    }

    reportAmbiguity(_recognizer: Parser, _dfa: DFA, _startIndex: number,
        _stopIndex: number, _exact: boolean, _ambigAlts: BitSet | undefined,
        _configs: ATNConfigSet): void {
        // throw new Error('Method not implemented.');
    }
    reportAttemptingFullContext(_recognizer: Parser, _dfa: DFA,
        _startIndex: number, _stopIndex: number,
        _conflictingAlts: BitSet | undefined, _configs: ATNConfigSet): void {
        // throw new Error('Method not implemented.');
    }
    reportContextSensitivity(_recognizer: Parser, _dfa: DFA,
        _startIndex: number, _stopIndex: number, _prediction: number,
        _configs: ATNConfigSet): void {
        // throw new Error('Method not implemented.');
    }

    hasSyntaxErrors(): boolean {
        return (this.syntaxErrorCounter > 0);
    }
}