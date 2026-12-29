/*
 * Tests for import de-duplication by resolved file path, and for mixing
 * namespace and `from ... import` styles for the same library.
 */

import { existsSync, readFileSync, rmSync } from 'fs';
import { CharStream, CommonTokenStream } from 'antlr4ng';
import { ComponentTypes } from '../src/globals.js';
import { MainLexer } from '../src/lexer.js';
import { CircuitScriptParser } from '../src/antlr/CircuitScriptParser.js';
import { ParserVisitor } from '../src/visitor.js';
import { BaseVisitor, OnErrorHandler, ImportFileResult } from '../src/BaseVisitor.js';
import { parseFileWithVisitor, CircuitscriptParserErrorListener } from '../src/parser.js';
import { getLibraryId } from '../src/importResolver.js';
import { getTestEnvironment, ThrownScriptError } from './helpers.js';

const scriptPath = '__tests__/testData/importData/main.cst';

const cacheDirs = [
    '__tests__/testData/importData/.cst.cache',
    '__tests__/testData/importData/sub/.cst.cache',
    '__tests__/testData/importData/_hidden/.cst.cache',
];

function removeCacheDirs(): void {
    cacheDirs.forEach(dir => rmSync(dir, { recursive: true, force: true }));
}

async function runImportScript(script: string, useCache = false): Promise<{
    hasError: boolean;
    error: unknown;
    visitor: ParserVisitor;
    reportedErrors: string[];
}> {
    const env = getTestEnvironment();

    await env.prepareSVGEnvironment();
    env.setCurrentFile(scriptPath);

    const visitor = new ParserVisitor(true, null, env);
    visitor.printToConsole = false;
    visitor.enableCachedImportsRead = useCache;

    // Errors inside an imported file are reported here, not thrown.
    const reportedErrors: string[] = [];
    visitor.onErrorHandler = (message: string) => {
        reportedErrors.push(message);
    };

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

    return { hasError, error, visitor, reportedErrors };
}

function countPrints(visitor: ParserVisitor, text: string): number {
    return visitor.printStream.filter(s => s === `"${text}"`).length;
}

const libMsg = 'top-level of lib runs';
const userMsg = 'top-level of user runs';
const subLibMsg = 'top-level of sub lib runs';
const nsLibUserMsg = 'top-level of ns_lib_user runs';

function numberOf(visitor: ParserVisitor, name: string): number {
    return visitor.dumpVariables().get(name).toNumber();
}

// Runs a script that must succeed and returns its visitor.
async function runOk(script: string, useCache = false): Promise<ParserVisitor> {
    const { hasError, error, visitor } = await runImportScript(script, useCache);
    expect(error).toBeNull();
    expect(hasError).toBe(false);
    return visitor;
}

async function expectFails(script: string, message: string): Promise<void> {
    const { hasError, error } = await runImportScript(script);
    expect(hasError).toBe(true);
    expect(String(error)).toContain(message);
}

// Asserts that every library in the last run was read from the cache.
function expectReadFromCache(visitor: ParserVisitor): void {
    const libraries = visitor.getImportedLibraries();
    expect(libraries.length).toBeGreaterThan(0);
    libraries.forEach(library => {
        expect(library.writeToCache).toBe(false);
    });
}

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

        const lib = visitor.getScope().libraries.get('lib')?.library;
        expect(lib).toBeDefined();
        expect(lib!.libraryNamespace).toBe('--.[lib].');
        expect(lib!.libraryId).toBe('lib');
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

    test('9. namespace and wildcard imports across spellings coexist', async () => {
        const { hasError, error, visitor } = await runImportScript(
            'import "lib"\nfrom "./lib" import *\nx = lib.lib_func()\ny = lib_func()\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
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

    /*
     * A namespace import binds the name from its own statement, not the
     * spelling a nested file used when it loaded the library first.
     */
    test.each([
        // sub/user.cst imports "../lib", which binds `...lib`.
        ['parent folder path', 'from "sub/user" import *\nimport "lib"\nx = lib.lib_func()\n',
            1, 'lib'],
        ['another spelling', 'from "sub/user" import *\nimport "./lib.cst"\nx = lib.lib_func()\n',
            1, 'lib'],
        // nested/ns_user.cst imports "chain_c", which binds `chain_c`.
        ['folder path', 'from "nested/ns_user" import *\nimport "nested/chain_c"\n'
            + 'x = nested.chain_c.c_func()\n', 100, 'nested.chain_c'],
    ])('12. a nested file imports the library first - %s',
        async (_label, script, expected, bindingName) => {
            // The second run reads the libraries from the cache.
            for (let i = 0; i < 2; i++) {
                const visitor = await runOk(script, true);
                expect(numberOf(visitor, 'x')).toBe(expected);
                expect(visitor.getScope().libraries.has(bindingName)).toBe(true);

                // Each file is loaded once.
                const paths = visitor.getImportedLibraries().map(lib => lib.libraryFilePath);
                expect(new Set(paths).size).toBe(paths.length);
            }
        });

    test('12. a nested file keeps the name it bound', async () => {
        // ns_func() reads `chain_c` from nested/ns_user.cst's own scope.
        const visitor = await runOk('import "nested/chain_c"\nfrom "nested/ns_user" import ns_func\n'
            + 'x = nested.chain_c.c_func()\ny = ns_func()\n');
        expect(numberOf(visitor, 'x')).toBe(100);
        expect(numberOf(visitor, 'y')).toBe(100);
        expect(visitor.getScope().libraries.has('chain_c')).toBe(false);
    });
});

describe('library functions resolving their own imports', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    // Second run with the cache enabled replays the libraries from cache.
    const cacheModes: [string, boolean, number][] = [
        ['without cache', false, 1],
        ['with cache', true, 2],
    ];

    test.each(cacheModes)('1. wildcard imports chained through libraries, %s',
        async (_label, useCache, runs) => {
            for (let i = 0; i < runs; i++) {
                const { hasError, error, visitor } = await runImportScript(
                    'from "nested/chain_a" import *\nprint(a_func())\n', useCache);
                expect(error).toBeNull();
                expect(hasError).toBe(false);
                expect(visitor.printStream).toEqual(['111']);
            }
        });

    test.each(cacheModes)('2. namespace import used inside a library, %s',
        async (_label, useCache, runs) => {
            for (let i = 0; i < runs; i++) {
                const { hasError, error, visitor } = await runImportScript(
                    'from "nested/ns_user" import *\nprint(ns_func())\n', useCache);
                expect(error).toBeNull();
                expect(hasError).toBe(false);
                expect(visitor.printStream).toEqual(['100']);
            }
        });

    // dotted_lib.cst imports "sub/user" and calls sub.user.user_func() in a function.
    test.each(cacheModes)('6. a dotted path used inside a library function, %s',
        async (_label, useCache, runs) => {
            for (let i = 0; i < runs; i++) {
                const specific = await runOk(
                    'from "dotted_lib" import dotted_func\nx = dotted_func()\n', useCache);
                expect(numberOf(specific, 'x')).toBe(1);

                const namespace = await runOk(
                    'import "dotted_lib"\nx = dotted_lib.dotted_func()\n', useCache);
                expect(numberOf(namespace, 'x')).toBe(1);
            }
        });

    // As in Python, `import sub.user` in a library makes `lib.sub.user` reachable.
    test.each(cacheModes)('7. a dotted import of a library is reachable through its name, %s',
        async (_label, useCache, runs) => {
            for (let i = 0; i < runs; i++) {
                const visitor = await runOk(
                    'import "dotted_lib"\nx = dotted_lib.sub.user.user_func()\n', useCache);
                expect(numberOf(visitor, 'x')).toBe(1);
            }
        });

    // As in Python, `from a import *` copies `sub` along with the other public names.
    test.each(cacheModes)('8. a wildcard import copies a dotted import of the library, %s',
        async (_label, useCache, runs) => {
            for (let i = 0; i < runs; i++) {
                const visitor = await runOk(
                    'from "dotted_lib" import *\nx = sub.user.user_func()\n', useCache);
                expect(numberOf(visitor, 'x')).toBe(1);
            }
        });

    /*
     * The importer and dotted_lib.cst both import from `sub`. Each keeps a
     * `sub` that reads its own scope, so the importer reaches both files
     * and dotted_func() still reaches sub.user.
     */
    test.each([
        ['own import first', 'import "sub/main_nested"\nfrom "dotted_lib" import *\n'],
        ['wildcard import first', 'from "dotted_lib" import *\nimport "sub/main_nested"\n'],
    ])('9. a wildcard import keeps the dotted imports of the importer - %s',
        async (_label, imports) => {
            const script = imports + 'x = sub.main_nested.get_value()\n'
                + 'y = sub.user.user_func()\nz = dotted_func()\n';

            // The last run reads the libraries from the cache.
            for (const useCache of [false, true, true]) {
                const visitor = await runOk(script, useCache);
                expect(numberOf(visitor, 'x')).toBe(5);
                expect(numberOf(visitor, 'y')).toBe(1);
                expect(numberOf(visitor, 'z')).toBe(1);
            }
        });

    // As in Python, `import *` also copies the names the library imported.
    test('3. a wildcard import re-exports wildcard imports of the library', async () => {
        const { hasError, error, visitor } = await runImportScript(
            'from "nested/chain_a" import *\nx = b_func()\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);
        expect(numberOf(visitor, 'x')).toBe(110);
        expect([...visitor.getScope().libraries.keys()]).toEqual([]);
    });

    test('3. a namespace import keeps the names of the library private', async () => {
        const { hasError, error, visitor } = await runImportScript(
            'import "nested/chain_a"\nx = nested.chain_a.b_func()\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);
        expect(numberOf(visitor, 'x')).toBe(110);

        const bare = await runImportScript('import "nested/chain_a"\nx = b_func()\n');
        expect(bare.hasError).toBe(true);
        expect(String(bare.error)).toContain('Function not found: b_func()');
    });

    test('4. a wildcard import re-exports namespace imports of the library', async () => {
        const { hasError, error, visitor } = await runImportScript(
            'from "nested/ns_user" import *\nx = chain_c.c_func()\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);
        expect(numberOf(visitor, 'x')).toBe(100);
        expect([...visitor.getScope().libraries.keys()]).toEqual(['chain_c']);
    });

    test('5. library calls do not merge library instances again', async () => {
        const { hasError, error, visitor } = await runImportScript(
            'from "nested/comp_lib" import *\nx = comp_func()\ny = comp_func()\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);

        const resistors = visitor.getScope().getInstances()
            .filter(c => c.instanceName.startsWith('--.[nested.comp_lib].'))
            .map(c => c.instanceName);
        expect(resistors).toHaveLength(1);
    });
});

describe('mixed namespace and from imports', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    const namespaceThenSpecific =
        'import "lib"\nfrom "lib" import lib_func\nx = lib.lib_func()\ny = lib_func()\n';
    const specificThenNamespace =
        'from "lib" import lib_func\nimport "lib"\nx = lib.lib_func()\ny = lib_func()\n';
    const nestedNamespace =
        'from "lib" import *\nfrom "ns_lib_user" import *\nx = ns_lib_user_func()\ny = lib_func()\n';
    const nestedNamespaceReversed =
        'from "ns_lib_user" import *\nfrom "lib" import lib_func\nx = ns_lib_user_func()\ny = lib_func()\n';

    test('1. namespace then specific', async () => {
        const visitor = await runOk(namespaceThenSpecific);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('2. specific then namespace', async () => {
        const visitor = await runOk(specificThenNamespace);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('3. wildcard then namespace', async () => {
        const visitor = await runOk(
            'from "lib" import *\nimport "lib"\nx = lib.lib_func2()\ny = lib_func2()\n');
        expect(numberOf(visitor, 'x')).toBe(2);
        expect(numberOf(visitor, 'y')).toBe(2);
    });

    test('4. a specific import does not merge other names', async () => {
        const visitor = await runOk(
            'import "lib"\nfrom "lib" import lib_func\nx = lib.lib_func2()\n');
        expect(numberOf(visitor, 'x')).toBe(2);

        await expectFails('import "lib"\nfrom "lib" import lib_func\nx = lib_func2()\n',
            'Function not found: lib_func2()');
    });

    test('5. nested namespace import inside the library', async () => {
        const visitor = await runOk(nestedNamespace);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(countPrints(visitor, nsLibUserMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('6. nested namespace import, reverse order', async () => {
        const visitor = await runOk(nestedNamespaceReversed);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('7. nested wildcard import adds names next to a namespace import', async () => {
        const visitor = await runOk(
            'import "lib"\nfrom "sub/user" import *\nx = lib.lib_func()\ny = user_func()\n');
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(countPrints(visitor, userMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);

        // sub/user.cst imports lib_func from lib.cst, so it is re-exported.
        const reExported = await runOk(
            'import "lib"\nfrom "sub/user" import *\nx = lib_func()\n');
        expect(numberOf(reExported, 'x')).toBe(1);
    });

    test('8. nested namespace import does not shadow a variable', async () => {
        const visitor = await runOk(
            'from "lib" import *\nfrom "ns_lib_user" import *\nlib = 5\nx = lib\ny = ns_lib_user_func()\n');
        expect(numberOf(visitor, 'x')).toBe(5);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('9. nested wildcard import adds names next to a specific import', async () => {
        const visitor = await runOk(
            'from "lib" import lib_func\nfrom "sub/user" import *\nx = lib_func()\ny = user_func()\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);

        const reExported = await runOk(
            'from "lib" import lib_func\nfrom "sub/user" import *\nx = lib_func2()\n');
        expect(numberOf(reExported, 'x')).toBe(2);
    });

    // As in Python, the statement that binds `selflib` last decides what it is.
    test('10. function named after its library - namespace first', async () => {
        const nsFirst = 'import "selflib"\nfrom "selflib" import selflib\n';
        const visitor = await runOk(nsFirst + 'x = selflib()\nz = selflib\nprint(z)\n');
        expect(numberOf(visitor, 'x')).toBe(3);
        expect(visitor.printStream).toEqual(['[Function: selflib]']);

        await expectFails(nsFirst + 'y = selflib.other()\n',
            'Invalid attribute access on a function');
    });

    test('10. function named after its library - specific first', async () => {
        const specificFirst = 'from "selflib" import selflib\nimport "selflib"\n';
        const visitor = await runOk(specificFirst + 'y = selflib.other()\n');
        expect(numberOf(visitor, 'y')).toBe(4);

        await expectFails(specificFirst + 'x = selflib()\n', 'Invalid function');
    });

    test('10. function named after its library - assignment target', async () => {
        const visitor = await runOk(
            'import "selflib"\nfrom "selflib" import selflib\nselflib = 5\nx = selflib\n');
        expect(numberOf(visitor, 'x')).toBe(5);
    });

    test('10. function named after its library - wildcard after namespace', async () => {
        const visitor = await runOk(
            'import "selflib"\nfrom "selflib" import *\nx = selflib()\ny = other()\n');
        expect(numberOf(visitor, 'x')).toBe(3);
        expect(numberOf(visitor, 'y')).toBe(4);
    });

    test('10. function named after its library - another spelling', async () => {
        const visitor = await runOk(
            'import "selflib"\nfrom "./selflib" import selflib\nx = selflib()\n');
        expect(numberOf(visitor, 'x')).toBe(3);
        expect(visitor.getImportedLibraries()).toHaveLength(1);
        expect(visitor.getScope().libraries.has('selflib')).toBe(false);
    });

    test('10. function named after its library - nested file imports it first', async () => {
        // sub/selflib_user.cst imports from "../selflib" before main does.
        const visitor = await runOk('from "sub/selflib_user" import *\n'
            + 'import "selflib"\nfrom "selflib" import selflib\n'
            + 'x = selflib()\ny = selflib_user_func()\n');
        expect(numberOf(visitor, 'x')).toBe(3);
        expect(numberOf(visitor, 'y')).toBe(4);
    });

    test('10. function named after its library - namespace import again', async () => {
        const visitor = await runOk('import "selflib"\nfrom "selflib" import selflib\n'
            + 'import "selflib"\ny = selflib.other()\n');
        expect(numberOf(visitor, 'y')).toBe(4);
    });

    test('10. same name from another library', async () => {
        // rival.cst defines selflib() returning 9.
        const visitor = await runOk(
            'import "selflib"\nfrom "rival" import selflib\nx = selflib()\n');
        expect(numberOf(visitor, 'x')).toBe(9);

        const reversed = await runOk(
            'from "rival" import selflib\nimport "selflib"\ny = selflib.other()\n');
        expect(numberOf(reversed, 'y')).toBe(4);
    });

    // As in Python's `import sub.user`, the folder is part of the name.
    test('14. a nested path binds its dotted path', async () => {
        const visitor = await runOk('import "sub/user"\nx = sub.user.user_func()\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect([...visitor.getScope().libraries.keys()]).toEqual(['sub.user']);

        await expectFails('import "sub/user"\nx = user.user_func()\n',
            'user.user_func');
    });

    test('14. two libraries in the same folder share its name', async () => {
        const visitor = await runOk('import "sub/user"\nimport "sub/lib"\n'
            + 'x = sub.user.user_func()\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect([...visitor.getScope().libraries.keys()]).toEqual(['sub.user', 'sub.lib']);
    });

    test('14. a dotted path is reachable inside a function', async () => {
        const visitor = await runOk('import "sub/user"\n'
            + 'def f():\n    return sub.user.user_func()\n'
            + 'x = sub.user.user_func()\ny = f()\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('15. same basename, different files', async () => {
        // lib.cst defines lib_func; sub/lib.cst defines no functions.
        const visitor = await runOk('from "lib" import *\nimport "sub/lib"\nx = lib_func()\n');
        expect(numberOf(visitor, 'x')).toBe(1);

        const binding = visitor.getScope().libraries.get('sub.lib');
        expect(binding?.library.libraryFilePath).toContain('sub/lib.cst');

        // `lib` and `sub.lib` are separate bindings.
        const both = await runOk('import "lib"\nimport "sub/lib"\nx = lib.lib_func()\n');
        expect(numberOf(both, 'x')).toBe(1);
        expect(both.getScope().libraries.get('lib')?.library.libraryFilePath)
            .not.toContain('sub/');
    });

    test('16. a local def hides a namespace of the same name', async () => {
        const visitor = await runOk('import "lib"\ndef lib():\n    return 7\nx = lib()\n');
        expect(numberOf(visitor, 'x')).toBe(7);
    });

    test('16. a variable hides a namespace of the same name', async () => {
        const visitor = await runOk('import "lib"\nlib = 5\nx = lib\n');
        expect(numberOf(visitor, 'x')).toBe(5);

        await expectFails('import "lib"\nlib = 5\nlib()\n',
            'Invalid function, type is variable');
    });

    test('16. a component variable hides a namespace of the same name', async () => {
        const visitor = await runOk('import "lib"\nfrom "std" import *\n'
            + 'lib = res(10k)\nx = lib.value\nprint(lib.value)\n');
        expect(numberOf(visitor, 'x')).toBe(10000);
        expect(visitor.printStream).toEqual([`"${libMsg}"`, '10k']);
    });

    test('11. accumulating specific imports', async () => {
        const visitor = await runOk(
            'from "lib" import lib_func\nfrom "lib" import lib_func2\nx = lib_func()\ny = lib_func2()\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(2);

        const widened = await runOk(
            'from "lib" import lib_func\nfrom "lib" import *\ny = lib_func2()\n');
        expect(numberOf(widened, 'y')).toBe(2);
    });

    test('12. cache replay of a mixed import', async () => {
        let visitor: ParserVisitor | null = null;
        for (let i = 0; i < 2; i++) {
            visitor = await runOk(specificThenNamespace, true);
            expect(countPrints(visitor, libMsg)).toBe(1);
            expect(numberOf(visitor, 'x')).toBe(1);
            expect(numberOf(visitor, 'y')).toBe(1);
        }
        expectReadFromCache(visitor!);
    });

    test('13. cache replay of a nested namespace import', async () => {
        await runOk(nestedNamespace, true);

        const visitor = await runOk(nestedNamespaceReversed, true);
        expect(countPrints(visitor, libMsg)).toBe(1);
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
        expectReadFromCache(visitor);
    });

    // mod_outer imports mod_mid, which imports mod_inner.
    const memberChains: [string, string, number][] = [
        ['function of a nested library',
            'import "mod_mid"\nx = mod_mid.mod_inner.inner_func()\n', 2],
        ['variable of a nested library',
            'import "mod_mid"\nx = mod_mid.mod_inner.inner_value\n', 6],
        ['function three libraries deep',
            'import "mod_outer"\nx = mod_outer.mod_mid.mod_inner.inner_func()\n', 2],
        ['property of a library variable',
            'import "mod_outer"\nx = mod_outer.part.value\n', 10000],
        ['nested library from a specific import',
            'from "mod_mid" import mod_inner\nx = mod_inner.inner_func()\n', 2],
        ['nested library from a wildcard import',
            'from "mod_mid" import *\nx = mod_inner.inner_func()\n', 2],
    ];

    test.each(memberChains)('17. library member chain - %s', async (_label, script, expected) => {
        // The second run reads the libraries from the cache.
        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            expect(numberOf(visitor, 'x')).toBe(expected);
        }
    });

    test('17. library member chain - missing member', async () => {
        await expectFails('import "mod_mid"\nx = mod_mid.mod_inner.nope()\n',
            'mod_mid.mod_inner.nope');
        await expectFails('import "mod_mid"\nx = mod_mid.mod_inner.nope\n',
            'mod_mid.mod_inner.nope');

        // A nested library does not expose the members of the outer one.
        await expectFails('import "mod_mid"\nx = mod_mid.mod_inner.mid_func()\n',
            'mod_mid.mod_inner.mid_func');
    });

    test.each([
        ['specific', 'from "mod_inner" import inner_func\n'],
        ['wildcard', 'from "mod_inner" import *\n'],
    ])('18. a later %s import keeps the namespace', async (_label, fromImport) => {
        const script = `import "mod_inner"\n${fromImport}`
            + 'x = mod_inner.inner_func()\ny = inner_func()\nz = mod_inner.inner_value\n';

        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            expect(numberOf(visitor, 'x')).toBe(2);
            expect(numberOf(visitor, 'y')).toBe(2);
            expect(numberOf(visitor, 'z')).toBe(6);
        }
    });

    test('18. a from import does not bind the library name', async () => {
        await expectFails('from "mod_inner" import inner_func\nx = mod_inner.inner_func()\n',
            'Function not found: mod_inner.inner_func()');
    });

    test('18. a from import keeps an earlier symbol named after the library', async () => {
        const visitor = await runOk(
            'from "mod_rival" import mod_inner\nfrom "mod_inner" import inner_func\n'
            + 'x = mod_inner()\ny = inner_func()\n');
        expect(numberOf(visitor, 'x')).toBe(9);
        expect(numberOf(visitor, 'y')).toBe(2);
    });

    test('18. hiding an imported namespace does not affect its library', async () => {
        // mod_mid still has to reach its own mod_inner.
        const visitor = await runOk(
            'from "mod_mid" import *\nfrom "mod_rival" import mod_inner\n'
            + 'x = mod_inner()\ny = mid_func()\n');
        expect(numberOf(visitor, 'x')).toBe(9);
        expect(numberOf(visitor, 'y')).toBe(2);
    });

    test('19. a wildcard import skips a variable starting with _', async () => {
        await expectFails('from "private_lib" import *\nx = _hidden\n', '_hidden');
    });

    test('19. a wildcard import skips a function starting with _', async () => {
        await expectFails('from "private_lib" import *\nx = _hidden_func()\n', '_hidden_func');
    });

    test('19. names starting with _ are reachable explicitly', async () => {
        const visitor = await runOk('import "private_lib"\n'
            + 'from "private_lib" import _hidden, _hidden_func\n'
            + 'a = _hidden\nb = _hidden_func()\n'
            + 'c = private_lib._hidden\nd = private_lib._hidden_func()\n');
        expect(numberOf(visitor, 'a')).toBe(5);
        expect(numberOf(visitor, 'b')).toBe(7);
        expect(numberOf(visitor, 'c')).toBe(5);
        expect(numberOf(visitor, 'd')).toBe(7);
    });

    test('20. assigning through a namespace rebinds the library variable', async () => {
        const visitor = await runOk('import "private_lib"\n'
            + 'from "private_lib" import shown\nprivate_lib.shown = 9\n'
            + 'x = private_lib.shown\ny = private_lib.get_shown()\nz = shown\n');
        expect(numberOf(visitor, 'x')).toBe(9);
        expect(numberOf(visitor, 'y')).toBe(9);

        // The earlier `from` import keeps the value it copied.
        expect(numberOf(visitor, 'z')).toBe(6);
    });

    test('20. assigning an imported name does not change the library', async () => {
        const visitor = await runOk('import "private_lib"\n'
            + 'from "private_lib" import *\nshown = 9\n'
            + 'x = private_lib.shown\ny = get_shown()\n');
        expect(numberOf(visitor, 'x')).toBe(6);
        expect(numberOf(visitor, 'y')).toBe(6);
    });

    test('19. a wildcard import skips a library starting with _', async () => {
        await expectFails('from "private_mod_user" import *\nx = _private_mod.value\n',
            '_private_mod');
    });

    test('19. a library starting with _ is reachable explicitly', async () => {
        const visitor = await runOk('import "private_mod_user"\n'
            + 'from "private_mod_user" import _private_mod\n'
            + 'x = _private_mod.value\ny = private_mod_user._private_mod.value\n');
        expect(numberOf(visitor, 'x')).toBe(3);
        expect(numberOf(visitor, 'y')).toBe(3);
    });

    // private_dotted_lib.cst has `import "_hidden/mod"`.
    test('19. a wildcard import skips a dotted import starting with _', async () => {
        await expectFails('from "private_dotted_lib" import *\nx = _hidden.mod.mod_func()\n',
            '_hidden.mod.mod_func');
    });

    test('19. a dotted import starting with _ is reachable explicitly', async () => {
        const visitor = await runOk('import "private_dotted_lib"\n'
            + 'x = private_dotted_lib._hidden.mod.mod_func()\n');
        expect(numberOf(visitor, 'x')).toBe(3);
    });

    test('20. assigning a property of a library component', async () => {
        const visitor = await runOk('import "mod_outer"\n'
            + 'mod_outer.part.value = 22k\nx = mod_outer.part.value\n');
        expect(numberOf(visitor, 'x')).toBe(22000);
    });

    test('20. assigning a variable of a nested library', async () => {
        const visitor = await runOk('import "mod_mid"\nimport "mod_inner"\n'
            + 'mod_mid.mod_inner.inner_value = 9\n'
            + 'x = mod_inner.inner_value\ny = mod_mid.mod_inner.inner_value\n');
        expect(numberOf(visitor, 'x')).toBe(9);
        expect(numberOf(visitor, 'y')).toBe(9);
    });

    test('20. assigning an array item of a library', async () => {
        const visitor = await runOk('import "private_lib"\n'
            + 'private_lib.items[0] = 9\nx = private_lib.first_item()\n');
        expect(numberOf(visitor, 'x')).toBe(9);
    });
});

/*
 * A library can define `__all__`, a list of the names `import *` copies. It
 * replaces the rule that skips names starting with `_`.
 */
describe('__all__ controls wildcard imports', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    const wildcard = 'from "all_lib" import *\n';

    test('1. listed names are imported, with and without cache', async () => {
        const script = wildcard
            + 'a = listed\nb = _listed_private\nc = listed_func()\n'
            + 'd = lib_func()\ne = mod_inner.inner_func()\n';

        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            expect(numberOf(visitor, 'a')).toBe(1);
            expect(numberOf(visitor, 'b')).toBe(2);
            // Reads `unlisted`, which stays visible inside the library.
            expect(numberOf(visitor, 'c')).toBe(3);
            expect(numberOf(visitor, 'd')).toBe(1);
            expect(numberOf(visitor, 'e')).toBe(2);

            if (i === 1) {
                expectReadFromCache(visitor);
            }
        }
    });

    test.each([
        ['variable', 'x = unlisted\n', 'unlisted'],
        ['function', 'x = unlisted_func()\n', 'unlisted_func'],
        ['function the library imported', 'x = lib_func2()\n', 'lib_func2'],
        ['library the library imported', 'x = mod_mid.mid_func()\n', 'mod_mid'],
        ['__all__ itself', 'x = __all__\n', '__all__'],
    ])('2. an unlisted name is not imported - %s', async (_label, usage, message) => {
        await expectFails(wildcard + usage, message);
    });

    test('3. an unlisted name does not replace a name of the importer', async () => {
        const visitor = await runOk('from "_private_mod" import value\n'
            + 'from "all_empty" import *\nx = value\n');
        expect(numberOf(visitor, 'x')).toBe(3);
    });

    test('4. unlisted names are reachable explicitly', async () => {
        const visitor = await runOk('import "all_lib"\n'
            + 'from "all_lib" import unlisted, unlisted_func\n'
            + 'a = unlisted\nb = unlisted_func()\n'
            + 'c = all_lib.unlisted\nd = all_lib.unlisted_func()\n');
        expect(numberOf(visitor, 'a')).toBe(3);
        expect(numberOf(visitor, 'b')).toBe(5);
        expect(numberOf(visitor, 'c')).toBe(3);
        expect(numberOf(visitor, 'd')).toBe(5);
    });

    test('5. an empty list imports nothing', async () => {
        await expectFails('from "all_empty" import *\nx = value\n', 'value');
    });

    test('6. a listed name the library does not define is an error', async () => {
        await expectFails('from "all_missing" import *\n', 'missing_name');
    });

    test('6. an undefined listed name only affects a wildcard import', async () => {
        const visitor = await runOk('import "all_missing"\n'
            + 'from "all_missing" import value\nx = value\ny = all_missing.value\n');
        expect(numberOf(visitor, 'x')).toBe(1);
        expect(numberOf(visitor, 'y')).toBe(1);
    });

    test('7. __all__ does not carry over to a library that imports it', async () => {
        const visitor = await runOk('from "all_chain" import *\nx = own\ny = listed\n');
        expect(numberOf(visitor, 'x')).toBe(7);
        expect(numberOf(visitor, 'y')).toBe(1);

        await expectFails('from "all_chain" import *\nx = _listed_private\n',
            '_listed_private');
    });

    // Both libraries have `import "sub/user"`; `__all__` lists the bound name `sub`.
    test('8. a dotted import is copied only when its first part is listed', async () => {
        // dotted_all_lib.cst lists only dotted_func.
        const visitor = await runOk('from "dotted_all_lib" import *\nx = dotted_func()\n');
        expect(numberOf(visitor, 'x')).toBe(1);

        await expectFails('from "dotted_all_lib" import *\nx = sub.user.user_func()\n',
            'sub.user.user_func');

        // dotted_all_sub_lib.cst lists sub.
        const listed = await runOk('from "dotted_all_sub_lib" import *\n'
            + 'x = sub.user.user_func()\n');
        expect(numberOf(listed, 'x')).toBe(1);
    });
});

/*
 * `__name__` is set in the top-level scope of each file: "__main__" for the
 * script being run, and the dotted import name for an import.
 */
describe('__name__ and the __main__ check', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    const demoMsg = 'demo of main_lib runs';

    function readImportData(name: string): string {
        return readFileSync(`__tests__/testData/importData/${name}`, { encoding: 'utf8' });
    }

    // Runs twice, the second time with every library read from the cache.
    async function expectPrints(script: string, expected: string[]): Promise<void> {
        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            expect(visitor.printStream).toEqual(expected.map(item => `"${item}"`));

            if (i === 1) {
                expectReadFromCache(visitor);
            }
        }
    }

    test('1. __name__ is "__main__" in the script being run', async () => {
        const visitor = await runOk('def f():\n    return __name__\n'
            + 'print(__name__)\nprint(f())\n');
        expect(visitor.printStream).toEqual(['"__main__"', '"__main__"']);
    });

    test('2. the __main__ block runs when the file is run directly', async () => {
        const visitor = await runOk(readImportData('main_lib.cst'));
        expect(countPrints(visitor, demoMsg)).toBe(1);
        expect(numberOf(visitor, 'demo_ran')).toBe(1);
    });

    test.each([
        ['namespace', 'import "main_lib"\nx = main_lib.demo_ran\ny = main_lib.get_value()\n'],
        ['specific', 'from "main_lib" import demo_ran, get_value\nx = demo_ran\ny = get_value()\n'],
        ['wildcard', 'from "main_lib" import *\nx = demo_ran\ny = get_value()\n'],
    ])('3. the __main__ block is skipped by a %s import', async (_label, script) => {
        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            expect(countPrints(visitor, demoMsg)).toBe(0);
            expect(numberOf(visitor, 'x')).toBe(0);
            expect(numberOf(visitor, 'y')).toBe(5);

            if (i === 1) {
                expectReadFromCache(visitor);
            }
        }
    });

    test('4. an imported file sees its own name', async () => {
        await expectPrints('import "main_lib"\n'
            + 'print(main_lib.module_name)\nprint(main_lib.__name__)\n',
            ['main_lib', 'main_lib']);
    });

    // The last print checks that the call leaves the script's own name alone.
    test.each([
        ['namespace', 'import "main_lib"\nprint(main_lib.get_name())\nprint(__name__)\n'],
        ['specific', 'from "main_lib" import get_name\nprint(get_name())\nprint(__name__)\n'],
        ['wildcard', 'from "main_lib" import *\nprint(get_name())\nprint(__name__)\n'],
    ])('5. a library function reads the name of its own file - %s import',
        async (_label, script) => {
            await expectPrints(script, ['main_lib', '__main__']);
        });

    test('6. each file in a chain of imports has its own name', async () => {
        await expectPrints('import "main_user"\nprint(main_user.user_name)\n'
            + 'print(main_user.get_user_name())\nprint(main_user.get_inner_name())\n'
            + 'print(main_user.main_lib.__name__)\nprint(__name__)\n',
            ['main_user', 'main_user', 'main_lib', 'main_lib', '__main__']);
    });

    // The import path without `./` and `.cst`; folders are kept.
    test.each([
        ['./main_lib', 'main_lib', 'main_lib'],
        ['main_lib.cst', 'main_lib', 'main_lib'],
        ['sub/main_nested', 'sub.main_nested', 'sub.main_nested'],
    ])('7. the name is the import path without ./ and .cst - %s', async (path, binding, name) => {
        await expectPrints(`import "${path}"\nprint(${binding}.module_name)\n`, [name]);
    });

    test('8. a circuit in the __main__ block is only added when run directly', async () => {
        const countParts = (visitor: ParserVisitor): number =>
            visitor.getScope().getInstances()
                .filter(c => c.typeProp === ComponentTypes.resistor).length;

        const direct = await runOk(readImportData('main_circuit.cst'));
        expect(countParts(direct)).toBe(1);

        const imported = await runOk('import "main_circuit"\n');
        expect(countParts(imported)).toBe(0);

        // The definitions in the file can still be used.
        const used = await runOk('import "main_circuit"\nadd main_circuit.part()\n');
        expect(countParts(used)).toBe(1);
    });
});

/*
 * A library's id sets its `__name__` and its namespace. It comes from where
 * the file sits relative to the script being run, not from the import string.
 */
describe('library id from the file location', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    type LibraryInfo = { id: string, namespace: string, name: unknown };

    function libraryInfo(visitor: ParserVisitor, filePath: string): LibraryInfo {
        const library = visitor.getImportedLibraries()
            .find(lib => lib.libraryFilePath === `__tests__/testData/importData/${filePath}`);
        expect(library).toBeDefined();
        return {
            id: library!.libraryId,
            namespace: library!.libraryNamespace,
            name: library!.context.scope.variables.get('__name__'),
        };
    }

    // Runs twice, the second time with every library read from the cache.
    async function expectLibraries(script: string,
        expected: Record<string, LibraryInfo>): Promise<void> {
        for (let i = 0; i < 2; i++) {
            const visitor = await runOk(script, true);
            for (const [filePath, info] of Object.entries(expected)) {
                expect(libraryInfo(visitor, filePath)).toEqual(info);
            }

            if (i === 1) {
                expectReadFromCache(visitor);
            }
        }
    }

    test('1. a library imported by a nested file has a dotted name', async () => {
        // sub/inner.cst imports "lib", which is sub/lib.cst.
        await expectLibraries('import "sub/inner"\n', {
            'sub/lib.cst': { id: 'sub.lib', namespace: '--.[sub.lib].', name: 'sub.lib' },
        });
    });

    test('2. a library imported from a parent folder has its basename', async () => {
        // sub/user.cst imports "../lib", which binds `...lib` but is named `lib`.
        await expectLibraries('from "sub/user" import *\n', {
            'lib.cst': { id: 'lib', namespace: '--.[lib].', name: 'lib' },
        });
    });

    test('3. files with the same basename have separate namespaces', async () => {
        await expectLibraries('from "lib" import *\nimport "sub/inner"\n', {
            'lib.cst': { id: 'lib', namespace: '--.[lib].', name: 'lib' },
            'sub/lib.cst': { id: 'sub.lib', namespace: '--.[sub.lib].', name: 'sub.lib' },
        });
    });

    test.each([
        ['same folder', 'project/lib.cst', 'lib'],
        ['one folder down', 'project/sub/lib.cst', 'sub.lib'],
        ['two folders down', 'project/a/b/lib.cst', 'a.b.lib'],
        ['parent folder', 'lib.cst', 'lib'],
        // Files outside the folder of the script keep only their basename.
        ['sibling folder', 'other/lib.cst', 'lib'],
    ])('4. getLibraryId - %s', (_label, importPath, expected) => {
        expect(getLibraryId(importPath, 'project/main.cst', getTestEnvironment()))
            .toBe(expected);
    });
});

describe('two files importing each other', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    /*
     * cycle_a imports cycle_b and cycle_b imports cycle_a. The import that
     * closes the loop is rejected, which fails the outer import. Python
     * would load both files instead.
     */
    test.each([
        ['cycle_a first', 'import "cycle_a"\nimport "cycle_b"\n', 'cycle_a', 'cycle_b'],
        ['cycle_b first', 'import "cycle_b"\nimport "cycle_a"\n', 'cycle_b', 'cycle_a'],
    ])('1. a circular import is an error - %s', async (_label, imports, first, second) => {
        const { hasError, error, visitor, reportedErrors } = await runImportScript(
            imports + 'x = cycle_a.a_func()\ny = cycle_b.b_func()\n');
        expect(hasError).toBe(true);
        expect(String(error)).toContain(`Failed to import: ${first}`);
        expect(reportedErrors).toEqual([
            'Import failed due to circular import',
            `Failed to import: ${second}`,
        ]);

        // Neither file finishes its top-level code.
        expect(countPrints(visitor, 'top-level of cycle_a runs')).toBe(0);
        expect(countPrints(visitor, 'top-level of cycle_b runs')).toBe(0);
    });
});

/*
 * These record current behaviour that differs from Python. Update a test when
 * the feature it covers is added.
 */
describe('known differences from Python imports', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    // All of these are valid in Python.
    test.each([
        ['import after a statement', 'x = 1\nimport "lib"\n'],
        ['import inside a function', 'def f():\n    import "lib"\n    return 1\nx = f()\n'],
        ['import inside an if', 'if true:\n    import "lib"\n'],
        ['import with an alias', 'import "lib" as other\n'],
        ['from import with an alias', 'from "lib" import lib_func as other\n'],
        ['several libraries in one import', 'import "lib", "selflib"\n'],
        ['parentheses around imported names', 'from "lib" import (lib_func, lib_func2)\n'],
    ])('1. unsupported syntax - %s', async (_label, script) => {
        const { hasError } = await runImportScript(script);
        expect(hasError).toBe(true);
    });

    test('2. a namespace import of a parent folder binds no usable name', async () => {
        /*
         * sub/parent_ns_user.cst has `import "../lib"`, which binds
         * `...lib`. Python's `from .. import lib` would bind `lib`.
         */
        const { hasError, error } = await runImportScript(
            'from "sub/parent_ns_user" import *\nx = parent_ns_func()\n');
        expect(hasError).toBe(true);
        expect(String(error)).toContain('lib.lib_func');
    });

    test('3. a library path is relative to the importing file', async () => {
        // sub/inner.cst imports "lib", which is sub/lib.cst and not lib.cst.
        const { hasError, error, visitor } = await runImportScript('import "sub/inner"\n');
        expect(error).toBeNull();
        expect(hasError).toBe(false);
        expect(countPrints(visitor, subLibMsg)).toBe(1);
        expect(countPrints(visitor, libMsg)).toBe(0);
    });
});

describe('position of an error in an imported function', () => {
    beforeEach(() => {
        removeCacheDirs();
    });

    afterAll(() => {
        removeCacheDirs();
    });

    const wrapScript = `import "error_lib"
def wrap():
    x = 1
    return error_lib.broken()

wrap()
`;

    // The position is the call in the main script, not the line in the library.
    const cases: [string, string, number][] = [
        ['namespace import', 'import "error_lib"\nerror_lib.broken()\n', 2],
        ['wildcard import', 'from "error_lib" import *\nbroken()\n', 2],
        ['call inside a function', wrapScript, 4],
    ];

    async function expectErrorLine(script: string, line: number, useCache: boolean): Promise<void> {
        const { hasError, error } = await runImportScript(script, useCache);
        expect(hasError).toBe(true);

        const { message, startToken } = error as ThrownScriptError;
        expect(message).toBe('Name not found: nope');
        expect(startToken.line).toBe(line);
    }

    test.each(cases)('%s, without cache', async (_label, script, line) => {
        await expectErrorLine(script, line, false);
    });

    test.each(cases)('%s, with cache', async (_label, script, line) => {
        // A failing run does not write the cache, so fill it first.
        const { error } = await runImportScript(
            'import "error_lib"\nx = error_lib.ok()\n', true);
        expect(error).toBeNull();
        expect(existsSync(cacheDirs[0])).toBe(true);

        await expectErrorLine(script, line, true);
    });
});
