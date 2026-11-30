/*
 * Tests for import de-duplication by resolved file path.
 */

import { rmSync } from 'fs';
import { CharStream, CommonTokenStream } from 'antlr4ng';
import { MainLexer } from '../src/lexer.js';
import { CircuitScriptParser } from '../src/antlr/CircuitScriptParser.js';
import { ParserVisitor } from '../src/visitor.js';
import { BaseVisitor, OnErrorHandler, ImportFileResult } from '../src/BaseVisitor.js';
import { parseFileWithVisitor, CircuitscriptParserErrorListener } from '../src/parser.js';
import { getTestEnvironment } from './helpers.js';

const scriptPath = '__tests__/testData/importData/main.cst';

const cacheDirs = [
    '__tests__/testData/importData/.cst.cache',
    '__tests__/testData/importData/sub/.cst.cache',
];

function removeCacheDirs(): void {
    cacheDirs.forEach(dir => rmSync(dir, { recursive: true, force: true }));
}

async function runImportScript(script: string, useCache = false): Promise<{
    hasError: boolean;
    error: unknown;
    visitor: ParserVisitor;
}> {
    const env = getTestEnvironment();

    await env.prepareSVGEnvironment();
    env.setCurrentFile(scriptPath);

    const visitor = new ParserVisitor(true, null, env);
    visitor.printToConsole = false;
    visitor.enableCachedImportsRead = useCache;

    visitor.onImportFile = (v: BaseVisitor, filePath: string, fileData: string,
        onErr: OnErrorHandler, fileLineOffset: number): ImportFileResult => {
        v.enterFile(filePath);
        const result = parseFileWithVisitor(v, fileData, { lineOffset: fileLineOffset });
        v.exitFile();
        return result;
    };

    visitor.enterFile(scriptPath);
    await visitor.resolveImportsAndLoad(scriptPath, script);

    const chars = CharStream.fromString(script);
    const lexer = new MainLexer(chars);
    const tokens = new CommonTokenStream(lexer);
    const parser = new CircuitScriptParser(tokens);
    parser.removeErrorListeners();

    const errorListener = new CircuitscriptParserErrorListener(visitor.onErrorHandler);
    parser.addErrorListener(errorListener);
    const tree = parser.script();

    let hasError = false;
    let error: unknown = null;
    try {
        visitor.visit(tree);
    } catch (err) {
        error = err;
        hasError = true;
    }
    visitor.exitFile();

    hasError = hasError || errorListener.hasSyntaxErrors();

    if (useCache && !hasError) {
        visitor.cacheLibraries();
    }

    return { hasError, error, visitor };
}

function countPrints(visitor: ParserVisitor, text: string): number {
    return visitor.printStream.filter(s => s === `"${text}"`).length;
}

const libMsg = 'top-level of lib runs';
const userMsg = 'top-level of user runs';
const subLibMsg = 'top-level of sub lib runs';

describe('import de-duplication by resolved path', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    test('1. same file via "lib" and "./lib" wildcard imports', async () => {
        const { hasError, visitor } = await runImportScript(
            'from "lib" import *\nfrom "./lib" import *\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
    });

    test('2. same file via "lib" and "./lib" namespace imports', async () => {
        const { hasError, visitor } = await runImportScript(
            'import "lib"\nimport "./lib"\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
    });

    test('3. alias spelling binds the namespace name', async () => {
        const { hasError, visitor } = await runImportScript(
            'import "./lib"\nimport "lib"\nx = lib.lib_func()\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
    });

    test('4. ".cst" suffix in the import name', async () => {
        const { hasError, visitor } = await runImportScript(
            'import "lib.cst"\nimport "lib"\nx = lib.lib_func()\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);

        const lib = visitor.getScope().libraries.get('lib');
        expect(lib).toBeDefined();
        expect(lib!.libraryNamespace).toBe('--.[lib].');
        expect(lib!.libraryName).toBe('lib');
    });

    test('5. nested import of the same file', async () => {
        const { hasError, visitor } = await runImportScript(
            'from "lib" import *\nfrom "sub/user" import *\nx = user_func()\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(countPrints(visitor, userMsg)).toBe(1);
    });

    test('6. nested import of the same file, reversed order', async () => {
        const { hasError, visitor } = await runImportScript(
            'from "sub/user" import *\nfrom "lib" import *\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
    });

    test('7. different files with the same import name', async () => {
        const { hasError, visitor } = await runImportScript(
            'from "lib" import *\nfrom "sub/inner" import *\nx = lib_func()\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(countPrints(visitor, subLibMsg)).toBe(1);
    });

    test('8. different files with the same import name, reversed order', async () => {
        const { hasError, visitor } = await runImportScript(
            'from "sub/inner" import *\nfrom "lib" import *\nx = lib_func()\n');
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(countPrints(visitor, subLibMsg)).toBe(1);
    });

    test('9. mixing namespace and wildcard imports across spellings', async () => {
        const { hasError, error } = await runImportScript(
            'import "lib"\nfrom "./lib" import *\n');
        expect(hasError).toBe(true);
        expect(String(error)).toContain('cannot be mixed');
    });

    test('10. cache replay of an alias import', async () => {
        const script = 'from "alias" import *\nx = alias_func()\n';
        for (let i = 0; i < 2; i++) {
            const { hasError, visitor } = await runImportScript(script, true);
            expect(hasError).toBe(false);
            expect(countPrints(visitor, libMsg)).toBe(1);
        }
    });

    test('11. cache replay of a nested de-dup hit', async () => {
        const first = await runImportScript(
            'from "lib" import *\nfrom "sub/user" import *\n', true);
        expect(first.hasError).toBe(false);

        const { hasError, visitor } = await runImportScript(
            'from "sub/user" import *\nx = user_func()\n', true);
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
    });
});
