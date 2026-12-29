/* eslint jest/expect-expect: ["warn", { "assertFunctionNames": ["expect", "expectInlineScriptTest"] }] */
import { expectInlineScriptTest, runScript, runScriptExpectError, ScriptTest } from "./helpers";
import {
    inlineScript51,
    inlineScript52,
    inlineScript53,
    inlineScript55,
    inlineScript63,
    inlineScript64,
    inlineScript65,
    inlineScript66,
    inlineScript67,
    inlineScript68,
    inlineScript69,
    inlineScript70,
    inlineScript71,
    inlineScript72,
    inlineScript73,
    inlineScript74,
    inlineScript86,
    inlineScript87,
    inlineScript88,
    inlineScript89,
    inlineScript90,
    inlineScript91,
    inlineScript92,
    inlineScript93,
    inlineScript94,
    inlineScript95,
    inlineScript96,
    inlineScript97,
    inlineScript98,
    inlineScript99,
    inlineScript100,
    inlineScript105,
    inlineScript106,
    inlineScript107,
    inlineScript108,
    inlineScript109,
    inlineScript110,
    inlineScript111,
    inlineScript112,
    inlineScript113,
    inlineScript114,
    inlineScript115,
    inlineScript116,
    inlineScript124,
    inlineScript125,
    inlineScript126,
    inlineScript127,
    inlineScript128,
    inlineScript129,
    inlineScript130,
    inlineScript131,
    inlineScript132,
    inlineScript133,
    inlineScript139,
    inlineScript153,
} from './parseScripts.js';

function testInlineScriptTest(description: string, scriptTest: ScriptTest<unknown>): void {
    test(`${description}`, async () => {
        await expectInlineScriptTest(description, scriptTest);
    });
}

describe('builtin methods', () => {

    test.each([
        ['range function', inlineScript51],
        ['enumerate function', inlineScript52],
        ['enumerate function with `for` loop', inlineScript53],
        ['array_push basic', inlineScript63],
        ['array_get by index', inlineScript64],
        ['array_set overwrites element', inlineScript65],
        ['array_push with mixed types', inlineScript66],

        ['pin_get_type returns default type', inlineScript67],
        ['pin_set_type changes pin type', inlineScript68],
        ['pin_set_type all supported types', inlineScript69],
        ['pin_set_type overwrite', inlineScript70],

        ['has_pin returns true for existing numeric pin', inlineScript71],
        ['has_pin returns false for non-existent numeric pin', inlineScript72],
        ['has_pin checks boundary pins correctly', inlineScript73],
        ['has_pin with named string pin', inlineScript74],

        ['textwrap_dedent removes common leading whitespace', inlineScript105],
        ['textwrap_dedent preserves relative indentation', inlineScript106],
        ['textwrap_dedent no-op when no common indent', inlineScript107],
        ['textwrap_dedent handles blank lines', inlineScript108],
        ['textwrap_dedent normalizes whitespace-only blank line longer than common indent', inlineScript109],

        ['strip removes leading/trailing whitespace', inlineScript111],
        ['strip removes leading/trailing tab and newline', inlineScript112],
        ['strip removes custom chars', inlineScript113],
        ['strip removes multiple custom chars', inlineScript114],
        ['strip is a no-op when nothing to strip', inlineScript115],
        ['pins_match substring on pin name', inlineScript124],
        ['pins_match returns empty array when nothing matches', inlineScript125],
        ['pins_match wildcard patterns', inlineScript126],
        ['pins_match treats regex metacharacters literally', inlineScript127],
        ['pins_match matches alt names and returns pin id', inlineScript128],
        ['pins_match does not duplicate pin matched by name and alt name', inlineScript129],
        ['pins_match is case sensitive', inlineScript130],
        ['pins_match returns numeric and string pin ids', inlineScript139],
        ['defined function', inlineScript153],

    ])('built-in functions - %s',  async (description, scriptTest) =>
        await expectInlineScriptTest(description, scriptTest)
    );

    testInlineScriptTest('test builtin methods', inlineScript55);

    describe('pin_set_type / pin_get_type - explicit component/pin args', () => {

        test('sets and gets a pin type', async () => {
            const { visitor, hasError } = await runScript(inlineScript86);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('input');
        });

        test('invalid pin type string produces an error', async () => {
            const { visitor, hasError } = await runScript(inlineScript87);
            expect(hasError).toBe(true);
            expect(visitor.printStream.join(' ')).toContain('marker');
        });

        test('invalid pin id produces an error for pin_set_type and pin_get_type', async () => {
            const { hasError: setHasError } = await runScript(inlineScript88);
            expect(setHasError).toBe(true);

            const { hasError: getHasError } = await runScript(inlineScript89);
            expect(getHasError).toBe(true);
        });

        test('malformed arity throws for pin_set_type and pin_get_type', async () => {
            const { hasError: setHasError } = await runScript(inlineScript90);
            expect(setHasError).toBe(true);

            const { hasError: getHasError } = await runScript(inlineScript91);
            expect(getHasError).toBe(true);
        });
    });

    describe('pin_set_type / pin_get_type - cursor form', () => {

        test('sets and gets a pin type at the current cursor', async () => {
            const { visitor, hasError } = await runScript(inlineScript92);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('output');
        });

        test('pin_get_type with no cursor set falls back to the document root component', async () => {
            // ExecutionScope.currentComponent is initialized to the document root
            // component, not null, so this doesn't hit the non-null assertions.
            const { visitor, hasError } = await runScript(inlineScript93);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('passive');
        });
    });

    describe('net_get', () => {

        test('resolves the same net from both ends of a wire', async () => {
            const { visitor, hasError } = await runScript(inlineScript94);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('blue');
        });

        test('no-args form matches the cursor pin net', async () => {
            const { visitor, hasError } = await runScript(inlineScript95);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('green');
        });

        test('component-only form uses the default pin', async () => {
            const { visitor, hasError } = await runScript(inlineScript96);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('yellow');
        });

        test('unconnected pin has no net', async () => {
            const { visitor, hasError } = await runScript(inlineScript97);
            expect(hasError).toBe(false);
            expect(visitor.printStream.join(' ')).toContain('null');
        });

        test('invalid first parameter throws RuntimeExecutionError', async () => {
            const { hasError } = await runScript(inlineScript98);
            expect(hasError).toBe(true);
        });
    });

    describe('has_pin - malformed arity', () => {

        test('single argument is treated as a pin id against the cursor component and fails', async () => {
            const { hasError } = await runScript(inlineScript99);
            expect(hasError).toBe(true);
        });

        test('three arguments throws', async () => {
            const { hasError } = await runScript(inlineScript100);
            expect(hasError).toBe(true);
        });
    });

    describe('defined', () => {
        const setup = `
from "std" import *
part = res(1k)
power = supply("5V")
items = [1, 2]
parts = [part]
empty = []
flag = false
zero = 0
blank = ""
percent = 10%
def func():
    return 1
at part pin 1
unconnected = net_get(part, 2)
`;

        test.each([
            ['number', 'zero', 'true'],
            ['string', 'blank', 'true'],
            ['boolean', 'flag', 'true'],
            ['percentage', 'percent', 'true'],
            ['array', 'items', 'true'],
            ['empty array', 'empty', 'true'],
            ['array item', 'items[1]', 'true'],
            ['property of an array item', 'parts[0].value', 'true'],
            ['missing property of an array item', 'parts[0].missing', 'false'],
            ['component', 'part', 'true'],
            ['net component', 'power', 'true'],
            ['component property', 'part.value', 'true'],
            ['function', 'func', 'true'],
            ['builtin function', 'range', 'true'],
            ['function result', 'func()', 'true'],
            ['variable holding null', 'unconnected', 'true'],
            ['missing name', 'missing', 'false'],
            ['missing property', 'part.missing', 'false'],
            ['property of a missing name', 'missing.value', 'false'],
            ['property of a missing property', 'part.missing.value', 'false'],
            ['missing function', 'missing()', 'false'],
            ['missing function on a component', 'part.missing()', 'false'],
            ['array item out of range', 'items[5]', 'false'],
            ['property of an out of range item', 'items[5].value', 'false'],
            ['property of null', 'unconnected.name', 'false'],
            ['missing name in a function argument', 'str(missing)', 'false'],
            ['missing name in an operation', 'missing + 1', 'false'],
        ])('%s', async (_, expression, expected) => {
            const { visitor, hasError } = await runScript(
                `${setup}print(defined(${expression}))\n`);
            expect(hasError).toBe(false);
            expect(visitor.printStream).toStrictEqual([expected]);
        });

        test.each([
            ['lib.lib_func', 'true'],
            ['lib.missing', 'false'],
            ['lib.missing.value', 'false'],
            ['lib.missing()', 'false'],
        ])('library member %s', async (expression, expected) => {
            const { visitor, hasError } = await runScript(
                `import "lib"\nprint(defined(${expression}))\n`,
                '__tests__/testData/importData/main.cst');
            expect(hasError).toBe(false);
            // lib.cst may print when it loads
            expect(visitor.printStream.at(-1)).toBe(expected);
        });

        test.each([
            ['error raised in the called function', `
def f():
    return len(5)
print(defined(f()))
`, 'Could not get length of object'],
            ['undefined name in the called function', `
def f():
    return missing_in_f
print(defined(f()))
`, 'Name not found: missing_in_f'],
            ['undefined name in a nested call', `
def g():
    return missing_in_g
def f():
    return g()
print(defined(f()))
`, 'Name not found: missing_in_g'],
            ['invalid operation in the argument', `
print(defined([1] - 1))
`, 'Invalid operands'],
        ])('raises: %s', async (_, script, expected) => {
            expect(await runScriptExpectError(script)).toContain(expected);
        });

        test('defined() inside a function only covers its own argument', async () => {
            const { visitor, hasError } = await runScript(`
x = "global"
def f():
    x = "local"
    return defined(missing)
print(defined(f()))
print(f())
print(x)
`);
            expect(hasError).toBe(false);
            expect(visitor.printStream).toStrictEqual(['true', 'false', '"global"']);
        });
    });

    describe('properties of array items', () => {
        const setup = `
from "std" import *
part = res(1k)
other = res(2k)
items = [part, [other, 2]]
def get():
    return items
`;

        test.each([
            ['read', 'print(items[0].value)', ['1k']],
            ['read from a nested array', 'print(items[1][0].value)', ['2k']],
            ['read from a function result', 'print(get()[0].value)', ['1k']],
            ['write keeps the array item', `items[0].value = 5k
print(part.value, items[0].value)`, ['5k 5k']],
            ['write to a nested array item', `items[1][0].mpn = "X"
print(other.mpn)`, ['"X"']],
            ['write to the item itself', `items[0] = other
print(items[0].value, part.value)`, ['2k 1k']],
        ])('%s', async (_, script, expected) => {
            const { visitor, hasError } = await runScript(`${setup}${script}\n`);
            expect(hasError).toBe(false);
            expect(visitor.printStream).toStrictEqual(expected);
        });

        test.each([
            ['print(items[0].missing)', 'Name not found: items[0].missing'],
            ['print(items[9].value)', 'No item at index 9: items[9].value (length 2)'],
            ['items[0].missing += 1', 'Undefined reference: items[0].missing'],
        ])('raises: %s', async (script, expected) => {
            expect(await runScriptExpectError(`${setup}${script}\n`)).toContain(expected);
        });
    });

    describe('compound assignment', () => {
        const setup = `
from "std" import *
part = res(1k)
other = res(2k)
items = [part, [other, 2], 3]
`;

        test.each([
            ['component property', `part.value += 1k
print(part.value)
part.value -= 500
print(part.value)
part.value *= 4
print(part.value)
part.value /= 3
print(part.value)
part.value %= 300
print(part.value)`, ['2k', '1.5k', '6k', '2k', '200']],
            ['property of an array item', `items[0].value += 1k
items[1][0].value *= 2
print(part.value, other.value)`, ['2k 4k']],
            ['array item', `items[2] += 1
items[1][1] -= 1
print(items[2], items[1][1])`, ['4 1']],
            ['document property', `document.custom = 1
document.custom += 1
print(document.custom)`, ['2']],
            ['property on the right side', `x = 1
x += part.value
x += items[2]
print(x)`, ['1.004k']],
            ['plain variable', `x = 1
x += 2
print(x)`, ['3']],
            ['string', `s = "a"
s += "b"
s += 1k
print(s)`, ['"ab1k"']],
            ['number and string', `n = 1
n += "a"
print(n)`, ['"1a"']],
            ['string property', `part.mpn = "X"
part.mpn += "-1"
print(part.mpn)`, ['"X-1"']],
            ['array, without changing other references to it', `a = [1]
b = a
a += [2, 3]
print(a, b)`, ['[1, 2, 3] [1]']],
            ['nested array', `items[1] += [5]
print(len(items[1]))`, ['3']],
            ['number and tolerances, same as +', `x = 10k
x += [5%]
y = 10k
y = y + [5%]
print(str(x) == str(y))`, ['true']],
        ])('%s', async (_, script, expected) => {
            const { visitor, hasError } = await runScript(`${setup}${script}\n`);
            expect(hasError).toBe(false);
            expect(visitor.printStream).toStrictEqual(expected);
        });

        test.each([
            ['part.missing += 1', 'Undefined reference: part.missing'],
            ['items[9] += 1', 'Undefined reference: items[9]'],
            ['nope += 1', 'Undefined reference: nope'],
            ['part.value += nope', 'Name not found: nope'],
            ['items += 1', "Invalid operands for '+'"],
            ['items -= [1]', "Invalid operands for '-='"],
            ['items *= 2', "Invalid operands for '*='"],
            ['part.value += items[9]', 'No item at index 9: items[9]'],
        ])('raises: %s', async (script, expected) => {
            expect(await runScriptExpectError(`${setup}${script}\n`)).toContain(expected);
        });

        // net_get() returns null for a pin that has no net
        const nullSetup = `${setup}
at part pin 1
unconnected = net_get(part, 2)
`;

        test.each([
            ['unconnected += 1', "Cannot use '+=' on null: unconnected"],
            ['unconnected -= 1', "Cannot use '-=' on null: unconnected"],
            ['unconnected *= 1', "Cannot use '*=' on null: unconnected"],
            ['unconnected /= 1', "Cannot use '/=' on null: unconnected"],
            ['unconnected %= 1', "Cannot use '%=' on null: unconnected"],
            ['unconnected += "a"', "Cannot use '+=' on null: unconnected"],
            ['nulls = [unconnected]\nnulls[0] += 1', "Cannot use '+=' on null: nulls[0]"],
            ['part.custom = unconnected\npart.custom += 1',
                "Cannot use '+=' on null: part.custom"],
        ])('raises for null: %s', async (script, expected) => {
            expect(await runScriptExpectError(`${nullSetup}${script}\n`)).toContain(expected);
        });
    });

    describe('adding a tolerance leaves the original number unchanged', () => {
        test.each([
            ['+', `r = 4700
s = r + [5%]
print(r, s)`, ['4.7k 4.7k +- 5%']],
            ['+=', `r = 10k
s = r
s += [5%, 1%]
print(r, s)`, ['10k 10k +5%/-1%']],
            ['replaces an existing tolerance', `r = 10k + [5%]
s = r + [1%]
print(r, s)`, ['10k +- 5% 10k +- 1%']],
            ['component property', `from "std" import *
r = 10k
R1 = res(r)
R2 = res(r)
R1.value += [1%]
print(r, R1.value, R2.value)`, ['10k 10k +- 1% 10k']],
        ])('%s', async (_, script, expected) => {
            const { visitor, hasError } = await runScript(`${script}\n`);
            expect(hasError).toBe(false);
            expect(visitor.printStream).toStrictEqual(expected);
        });

        test('raises for a tolerance that has its own tolerance', async () => {
            expect(await runScriptExpectError('r = 10k + [5 + [1%]]\n'))
                .toContain('Invalid tolerance value');
        });
    });

    describe('reading from a missing value', () => {
        test.each([
            ['part.missing.value', 'Name not found: part.missing'],
            ['part.missing()', 'Function not found: part.missing'],
            // The first missing name is read, not called
            ['part.funcA.missing()', 'Name not found: part.funcA'],
        ])('%s', async (expression, expected) => {
            const message = await runScriptExpectError(
                `from "std" import *\npart = res(1k)\nprint(${expression})\n`);
            expect(message).toContain(expected);
        });

        test('std.missing()', async () => {
            const message = await runScriptExpectError(
                'import "std"\nprint(std.missing())\n');
            expect(message).toContain('Function not found: std.missing');
        });
    });

    describe('textwrap_dedent', () => {
        test('throws for non-string input', async () => {
            const { hasError } = await runScript(inlineScript110);
            expect(hasError).toBe(true);
        });
    });

    describe('strip', () => {
        test('throws for non-string input', async () => {
            const { hasError } = await runScript(inlineScript116);
            expect(hasError).toBe(true);
        });
    });

    describe('pins_match - invalid parameters', () => {
        test('throws when first arg is not a component', async () => {
            const { hasError } = await runScript(inlineScript131);
            expect(hasError).toBe(true);
        });

        test('throws when pattern is not a string', async () => {
            const { hasError } = await runScript(inlineScript132);
            expect(hasError).toBe(true);
        });

        test('throws when pattern is missing', async () => {
            const { hasError } = await runScript(inlineScript133);
            expect(hasError).toBe(true);
        });
    });
});
