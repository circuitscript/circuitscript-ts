/* eslint jest/expect-expect: ["warn", { "assertFunctionNames": ["expect", "expectPrints", "expectThrows"] }] */

/*
 * Tests for resolving local variables in functions. As in Python, a name that
 * is assigned anywhere in a function body is local to that function, so it
 * does not fall back to an enclosing variable while it is unassigned.
 */

import { runScript, runScriptExpectError } from './helpers.js';

async function expectPrints(script: string, expected: string[]): Promise<void> {
    const { hasError, visitor } = await runScript(script);
    expect({ hasError, prints: visitor.printStream })
        .toStrictEqual({ hasError: false, prints: expected });
}

async function expectThrows(script: string, expected: string): Promise<void> {
    const message = await runScriptExpectError(script);
    expect(message).toContain(expected);
}

describe('local variable resolution in functions', () => {
    test.each<[string, string, string[]]>([
        ['a name that is only read resolves to the global', `
x = 1
def f():
    print(x)
f()
`, ['1']],
        ['a global assigned after the definition is visible at call time', `
def f():
    print(x)
x = 1
f()
`, ['1']],
        ['assignment creates a local and leaves the global unchanged', `
x = 1
def f():
    x = 2
    print(x)
f()
print(x)
`, ['2', '1']],
        ['assignment in a taken branch creates a local', `
x = 1
def f():
    if true:
        x = 2
    print(x)
f()
print(x)
`, ['2', '1']],
        ['a loop variable is local', `
i = 9
def f():
    for i in [1, 2]:
        print(i)
f()
print(i)
`, ['1', '2', '9']],
        ['a reassigned parameter keeps its passed value until assigned', `
x = 1
def f(x):
    print(x)
    x = 5
    print(x)
f(3)
print(x)
`, ['3', '5', '1']],
        ['a local in one function does not affect another function', `
x = 1
def f():
    x = 2
def g():
    print(x)
f()
g()
`, ['1']],
        ['a nested function reads the local of the enclosing function', `
x = 1
def f():
    x = 2
    def g():
        print(x)
    g()
f()
`, ['2']],
        ['each recursive call has its own local', `
def f(n):
    r = 1
    if n > 1:
        r = n * f(n - 1)
    return r
print(f(4))
`, ['24']],
        ['defined() is false for an unassigned local that shadows a global', `
x = 1
def f():
    if false:
        x = 2
    print(defined(x))
f()
print(defined(x))
`, ['false', 'true']],
    ])('%s', async (_, script, expected) => {
        await expectPrints(script, expected);
    });

    test.each([
        ['assignment in a branch that is not taken', `
x = 1
def f():
    if false:
        x = 2
    print(x)
f()
`, 'Name not found: x'],
        ['loop variable of an empty loop', `
x = 1
def f():
    for x in []:
        print("loop")
    print(x)
f()
`, 'Name not found: x'],
        ['local that was only assigned in an earlier call', `
x = 1
def f(assign):
    if assign:
        x = 2
    print(x)
f(true)
f(false)
`, 'Name not found: x'],
        ['unassigned local of an enclosing function', `
x = 1
def f():
    def g():
        print(x)
    g()
    x = 2
f()
`, 'Name not found: x'],
        ['compound assignment to a global', `
x = 1
def f():
    x += 1
f()
`, 'Undefined reference: x'],
        ['local of the calling function', `
def g():
    print(x)
def f():
    x = 2
    g()
f()
`, 'Name not found: x'],
    ])('throws: %s', async (_, script, expected) => {
        await expectThrows(script, expected);
    });
});

describe('collecting the local variables of a function', () => {
    // An earlier read of `x` does not stop it from being a local.
    test.each([
        ['read before assignment', `
x = 1
def f():
    print(x)
    x = 2
f()
`],
        ['read in the first assignment', `
x = 1
def f():
    x = x + 1
f()
`],
    ])('throws: %s', async (_, script) => {
        await expectThrows(script, 'Name not found: x');
    });

    // Locals of nested functions are not locals of the outer one.
    test.each([
        ['local', `
x = 1
def f():
    def g():
        x = 2
        print(x)
    g()
    print(x)
f()
`, ['2', '1']],
        ['parameter', `
x = 1
def f():
    def g(x):
        print(x)
    g(7)
    print(x)
f()
`, ['7', '1']],
    ])('a nested function %s does not hide the global in the outer function',
        async (_, script, expected) => {
            await expectPrints(script, expected);
        });

    // `a.b = v` and `a[i] = v` modify `a`, they do not make `a` a local.
    test('property assignment modifies a global component', async () => {
        await expectPrints(`
from "std" import *
R1 = res(1k)
def f():
    R1.foo = "a"
    print(R1.foo)
f()
print(R1.foo)
`, ['"a"', '"a"']);
    });

    test('item assignment modifies a global array', async () => {
        await expectPrints(`
a = [1, 2]
def f():
    a[0] = 5
f()
print(a)
`, ['[5, 2]']);
    });

    // Reading `a` first does not make `a[0] = v` or `a.b = v` an assignment to `a`.
    test.each([
        ['item', `
a = [1, 2]
def f():
    a[0] = a[0] + 1
f()
print(a)
`, ['[2, 2]']],
        ['property', `
from "std" import *
R1 = res(1k)
def f():
    print(R1.value)
    R1.foo = "a"
f()
print(R1.foo)
`, ['1k', '"a"']],
    ])('%s assignment after a read modifies the global', async (_, script, expected) => {
        await expectPrints(script, expected);
    });

    test.each([
        ['loop variable read before the loop', `
i = 9
def f():
    print(i)
    for i in [1, 2]:
        print(i)
f()
`, 'Name not found: i'],
        ['item assignment before a plain assignment', `
a = [1, 2]
def f():
    a[0] = 5
    a = [3]
f()
`, 'Name not found: a'],
    ])('throws: %s', async (_, script, expected) => {
        await expectThrows(script, expected);
    });
});

describe('item and property reads of unassigned locals', () => {
    // Reading `a[0]` or `a.b` does not stop `a` from being a local.
    test.each([
        ['item read of an unassigned local', `
a = [1, 2]
def f():
    if false:
        a = [3]
    print(a[0])
f()
`, 'Name not found: a'],
        ['property read of an unassigned local', `
from "std" import *
R1 = res(1k)
def f():
    if false:
        R1 = res(2k)
    print(R1.value)
f()
`, 'Name not found: R1'],
        ['item read before assignment', `
a = [1, 2]
def f():
    print(a[0])
    a = [3]
f()
`, 'Name not found: a'],
    ])('throws: %s', async (_, script, expected) => {
        await expectThrows(script, expected);
    });
});
