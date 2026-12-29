/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/*
 * Tests for the message and position of errors raised while a script runs.
 * Positions in imported files are tested in testImport.ts.
 */

import { ParseError, UndefinedReferenceError } from '../src/errors.js';
import { runScript, runScriptExpectErrorObject } from './helpers.js';

describe('position of an error in a block', () => {
    const functionScript = (statement: string): string => `a = 1
def f():
    b = 2
    c = 3
    ${statement}

d = 4
f()
`;

    const nestedScript = `def g():
    b = 2
    print(nope)

def f():
    c = 3
    g()

f()
`;

    const scenarioScript = `a = 1
create scenario "t":
    b = 2
    print(nope)
`;

    // Lines are 1-based, columns are 0-based
    test.each([
        ['undefined name in a function', functionScript('print(nope)'),
            'Name not found: nope', { line: 5, column: 10 }],
        ['undefined function in a function', functionScript('nofn()'),
            'Function not found: nofn()', { line: 5 }],
        ['undefined name in a nested call', nestedScript,
            'Name not found: nope', { line: 3 }],
        ['undefined name in a scenario', scenarioScript,
            'Name not found: nope', { line: 4 }],
    ])('%s', async (_, script, message, startToken) => {
        const err = await runScriptExpectErrorObject(script);
        expect(err.message).toBe(message);
        expect(err.startToken).toMatchObject(startToken);
    });
});

describe('point without a name', () => {
    const setup = `from "std" import *
R1 = res(1k)
at R1 pin 1
wire right 100
`;

    test.each([
        ['at point, first statement', 'at point\nwire right 100\n', 1],
        ['to point, first statement', 'to point\nwire right 100\n', 1],
        ['at point, after a wire', `${setup}at point\n`, 5],
        ['to point, after a wire', `${setup}to point\n`, 5],
    ])('%s', async (_, script, line) => {
        const err = await runScriptExpectErrorObject(script);
        expect(err).toBeInstanceOf(ParseError);
        expect(err.message).toContain('Missing point name');
        expect(err.startToken.line).toBe(line);
    });
});

describe('reading an index that is out of range', () => {
    const setup = `a = [1, 2]
s = "ab"
n = [a]
`;

    test.each([
        ['print(a[5])', 'No item at index 5: a[5] (length 2)'],
        ['b = a[5]', 'No item at index 5: a[5] (length 2)'],
        ['print(a[-1])', 'No item at index -1: a[-1] (length 2)'],
        ['print(a[5] + 1)', 'No item at index 5: a[5] (length 2)'],
        ['print(s[5])', 'No item at index 5: s[5] (length 2)'],
        ['print(n[0][5])', 'No item at index 5: n[0][5] (length 2)'],
        ['if a[5]:\n    print("yes")', 'No item at index 5: a[5] (length 2)'],
        ['print(a[5].value)', 'No item at index 5: a[5].value (length 2)'],
    ])('raises: %s', async (script, message) => {
        const err = await runScriptExpectErrorObject(`${setup}${script}\n`);
        expect(err.message).toBe(message);
        expect(err.startToken.line).toBe(4);
    });

    test.each([
        ['defined()', 'print(defined(a[5]))', ['false']],
        ['assignment past the end', 'a[2] = 5\nprint(a)', ['[1, 2, 5]']],
        ['bounds check before the read', `i = 5
if i < 2 and a[i] == 1:
    print("in range")
print("done")`, ['"done"']],
    ])('no error: %s', async (_, script, expected) => {
        const { visitor, hasError } = await runScript(`${setup}${script}\n`);
        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(expected);
    });

    // net_get() returns null for a pin that has no net
    test('no error: null item', async () => {
        const { visitor, hasError } = await runScript(`from "std" import *
part = res(1k)
at part pin 1
unconnected = net_get(part, 2)
nulls = [unconnected]
print(nulls[0])
`);
        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['null']);
    });
});

describe('index that is not a number', () => {
    // 7 lines, so the statement is on line 8
    const setup = `a = [1, 2]
s = "ab"
n = [a]
k = "x"
def nothing():
    b = 1

`;

    // Columns are 0-based
    test.each([
        ['print(a["x"])', 'Index must be a number: "x"', 8],
        ['print(a[k])', 'Index must be a number: k', 8],
        ['print(a[true])', 'Index must be a number: true', 8],
        ['print(a[nothing()])', 'Index must be a number: nothing()', 8],
        ['print(s["x"])', 'Index must be a number: "x"', 8],
        ['print(n[0]["x"])', 'Index must be a number: "x"', 11],
        ['print(a["x"].value)', 'Index must be a number: "x"', 8],
        ['print(a["x"]())', 'Index must be a number: "x"', 8],
        ['a["x"] = 5', 'Index must be a number: "x"', 2],
        ['a["x"] += 5', 'Index must be a number: "x"', 2],
        ['print(defined(a["x"]))', 'Index must be a number: "x"', 16],
        ['print(defined(a["x"].value))', 'Index must be a number: "x"', 16],
    ])('raises: %s', async (script, message, column) => {
        const err = await runScriptExpectErrorObject(`${setup}${script}\n`);
        expect(err).toBeInstanceOf(ParseError);
        expect(err).not.toBeInstanceOf(UndefinedReferenceError);
        expect(err.message).toBe(message);
        expect(err.startToken).toMatchObject({ line: 8, column });
    });

    // enumerate() returns its indexes as plain numbers
    test.each([
        ['read', `for j, v in enumerate(a):
    print(a[j])`, ['1', '2']],
        ['assignment', `for j, v in enumerate(a):
    a[j] = v + 1
print(a)`, ['[2, 3]']],
    ])('no error: enumerate() index, %s', async (_, script, expected) => {
        const { visitor, hasError } = await runScript(`${setup}${script}\n`);
        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(expected);
    });
});
