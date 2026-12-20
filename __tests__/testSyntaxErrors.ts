/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/*
 * Tests for how syntax errors found by ANTLR are reported: the message text,
 * the position, and that a script with syntax errors is not executed.
 */

import { readFileSync } from 'fs';
import { jest } from '@jest/globals';
import { CharStream, CommonTokenStream } from 'antlr4ng';
import { CircuitScriptParser } from '../src/antlr/CircuitScriptParser.js';
import { MainLexer } from '../src/lexer.js';
import { CircuitscriptParserErrorListener, parseFileWithVisitor } from '../src/parser.js';
import { ParserVisitor } from '../src/visitor.js';
import { ParseSyntaxError } from '../src/errors.js';
import { RenderScriptReturn } from '../src/helpers.js';
import { renderScript } from '../src/pipeline.js';
import { getTestEnvironment } from './helpers.js';

const dataDir = '__tests__/testData/parseData/syntaxErrors/';

async function render(script: string, inputPath = ''): Promise<RenderScriptReturn> {
    const environment = getTestEnvironment();
    await environment.prepareSVGEnvironment();
    return await renderScript(script, [], {
        dumpNets: false,
        dumpData: false,
        showStats: false,
        environment,
        inputPath,
    });
}

async function renderErrors(script: string, inputPath = ''): Promise<string[]> {
    const { errors } = await render(script, inputPath);
    return errors.map(error => error.toString());
}

// Renders the script and also returns what its print() calls wrote.
async function renderPrints(script: string, inputPath = ''):
    Promise<{ prints: string[], result: RenderScriptReturn }> {

    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
        const result = await render(script, inputPath);
        const prints = log.mock.calls
            .filter(args => args[0] === '::')
            .map(args => args.slice(1).join(' '));
        return { prints, result };
    } finally {
        log.mockRestore();
    }
}

// Parses with only the error listener attached, without running the visitor.
function parseWithListener(script: string, listener: CircuitscriptParserErrorListener): void {
    const lexer = new MainLexer(CharStream.fromString(script));
    const parser = new CircuitScriptParser(new CommonTokenStream(lexer));
    parser.removeErrorListeners();
    parser.addErrorListener(listener);
    parser.script();
}

describe('syntax error messages', () => {
    test('extraneous input omits the list of possible tokens', async () => {
        expect(await renderErrors('a = 4k7\n')).toStrictEqual([
            "ParseSyntaxError at 1:7-1:8: extraneous input '7'",
        ]);
    });

    test('mismatched input omits the list of possible tokens', async () => {
        expect(await renderErrors('a = [1, 2\nb = 3\n')).toStrictEqual([
            "ParseSyntaxError at 2:3-2:4: extraneous input '='",
            "ParseSyntaxError at 1:5-1:6: mismatched input '<EOF>'",
        ]);
    });

    test.each([
        ['extraneous input', 'x = 1\nif x 5:\n    x = 2\n',
            "ParseSyntaxError at 2:6-2:7: extraneous input '5' expecting ':'"],
        ['mismatched input', 'def foo\n    x = 1\n',
            "ParseSyntaxError at 1:1-1:4: mismatched input 'newline' expecting '('"],
    ])('%s keeps a single expected token', async (_name, script, expected) => {
        expect(await renderErrors(script)).toContain(expected);
    });

    test('missing token names the token', async () => {
        expect(await renderErrors('a = (1 + 2\nb = 3\n')).toStrictEqual([
            "ParseSyntaxError at 2:1-2:2: missing ')' at 'b'",
        ]);
    });

    test.each([
        ['on the same line as', 'a = 1 import "std"\n', '1:7-1:13'],
        ['below', 'a = 1\nimport "std"\n', '2:1-2:7'],
    ])('import %s another statement is invalid', async (_name, script, position) => {
        expect(await renderErrors(script)).toStrictEqual([
            `ParseSyntaxError at ${position}: Invalid import statement`,
        ]);
    });
});

describe('syntax errors repaired by ANTLR', () => {
    test.each([
        ['extra token', 'a = 4k7\n'],
        ['missing token', 'a = (1 + 2\nb = 3\n'],
    ])('%s is returned as an error and stops the render', async (_name, script) => {
        const result = await render(script);

        expect(result.errors).toHaveLength(1);
        expect(result.errors[0]).toBeInstanceOf(ParseSyntaxError);
        expect(result.outputReturn).toBe('');
    });

    test('valid script has no errors', async () => {
        const result = await render('a = 4.7k\n');

        expect(result.errors).toHaveLength(0);
        expect(result.outputReturn).not.toBe('');
    });
});

describe('scripts with syntax errors are not executed', () => {
    const inputPath = `${dataDir}main.cst`;

    test('valid script prints', async () => {
        const { prints, result } = await renderPrints('print(1)\nprint(2)\n');

        expect(prints).toStrictEqual(['1', '2']);
        expect(result.errors).toHaveLength(0);
    });

    test.each([
        ['extra token', 'print(1)\na = 4k7\nprint(a)\n'],
        ['missing token', 'print(1)\na = (1 + 2\nprint(a)\n'],
        ['mismatched token', 'print(1)\na = [1, 2\nb = 3\n'],
        ['unrecognised character', 'print(1)\na = 5 $\nprint(a)\n'],
    ])('%s stops statements before and after it', async (_name, script) => {
        const { prints, result } = await renderPrints(script);

        expect(prints).toStrictEqual([]);
        expect(result.errors.length).toBeGreaterThan(0);
    });

    test('every syntax error is reported', async () => {
        expect(await renderErrors('a = 4k7\nb = 1\nc = 5k6\n')).toStrictEqual([
            "ParseSyntaxError at 1:7-1:8: extraneous input '7'",
            "ParseSyntaxError at 3:7-3:8: extraneous input '6'",
        ]);
    });

    test('only syntax errors are reported', async () => {
        const { errors } = await render('missing_name\ndef 5(a):\n    print(a)\n');

        expect(errors.length).toBeGreaterThan(0);
        expect(errors.map(error => error.name)).toStrictEqual(
            errors.map(() => 'ParseSyntaxError'));
    });

    test('runtime error still runs the statements before it', async () => {
        const { prints, result } = await renderPrints('print(1)\nprint(missing_name)\n');

        expect(prints).toStrictEqual(['1']);
        expect(result.errors.map(error => error.message)).toStrictEqual([
            'Name not found: missing_name',
        ]);
    });

    test('imports of a file with a syntax error do not run', async () => {
        const { prints, result } = await renderPrints(
            'import "good-import"\na = 4k7\n', inputPath);

        expect(prints).toStrictEqual([]);
        expect(result.errors).toHaveLength(1);
        expect(result.importedFiles).toStrictEqual([`${dataDir}good-import.cst`]);
    });

    test('imported file with a syntax error does not run and fails the import', async () => {
        const { prints, result } = await renderPrints(
            readFileSync(inputPath, { encoding: 'utf8' }), inputPath);

        expect(prints).toStrictEqual(['"good import"']);

        const errors = result.errors.map(error => error.toString());
        expect(errors[0]).toBe("ParseSyntaxError at 2:20-2:21: extraneous input '7'");
        expect(errors.join('\n')).toContain('Error parsing imported file');
    });

    test.each([
        ['parser', 'a = 4k7\n'],
        ['lexer', 'a = 5 $\n'],
    ])('parseFileWithVisitor skips the visitor on a %s error', (_name, script) => {
        const visitor = new ParserVisitor(true, jest.fn(), getTestEnvironment());
        const visit = jest.spyOn(visitor, 'visit');

        const result = parseFileWithVisitor(visitor, script);

        expect(visit).not.toHaveBeenCalled();
        expect(result.hasError).toBe(true);
        expect(result.hasParseError).toBe(true);
        expect(result.throwError).toBeUndefined();
    });
});

describe('CircuitscriptParserErrorListener', () => {
    test('passes repaired errors to the handler with the offending token', () => {
        const handler = jest.fn();
        const listener = new CircuitscriptParserErrorListener(handler);
        parseWithListener('a = 4k7\n', listener);

        expect(handler).toHaveBeenCalledTimes(1);
        const [message, context, error] = handler.mock.calls[0];
        expect(message).toBe("extraneous input '7'");
        expect(context).toBeNull();
        expect(error).toBeInstanceOf(ParseSyntaxError);
        expect((error as ParseSyntaxError).startToken?.text).toBe('7');
        expect(listener.hasSyntaxErrors()).toBe(true);
    });

    test('logs the shortened message when there is no handler', () => {
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        try {
            const listener = new CircuitscriptParserErrorListener();
            parseWithListener('a = 4k7\n', listener);

            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0].join(' ')).toMatch(/extraneous input '7'$/);
            expect(listener.hasSyntaxErrors()).toBe(true);
        } finally {
            log.mockRestore();
        }
    });
});
