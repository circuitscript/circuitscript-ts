/* eslint jest/expect-expect: ["warn", { "assertFunctionNames": ["expect", "expectInlineScriptTest"] }] */

import { ClassComponent } from '../src/objects/ClassComponent.js';
import { Assignment_exprContext } from '../src/antlr/CircuitScriptParser.js';
import { NetGraph } from '../src/render/graph.js';
import { LayoutEngine } from '../src/render/layout.js';
import { Logger } from '../src/logger.js';
import { expectInlineScriptTest, findItem, findItemByRefDes, getTestEnvironment, orderNets, runScript, runScriptExpectError, runScriptExpectErrorObject, ScriptTest } from './helpers.js';
import { FrameType, RefdesAssignmentMode } from '../src/globals.js';
import { renderScript } from '../src/pipeline.js';
import { readFileSync } from 'fs';
import { parseMarkdownTable } from '../src/markdownTable.js';
import { resolveValuesInTemplateWith } from '../src/objects/paramTemplate.js';
import { numeric } from '../src/objects/NumericValue.js';
import {
    inlineScript17, inlineScript18, inlineScript19,
    inlineScript20, inlineScript21, inlineScript22, inlineScript23, inlineScript24, inlineScript25, inlineScript26,
    inlineScript27, inlineScript28, inlineScript29, inlineScript30, inlineScript31, inlineScript32,
    inlineScript33, inlineScript34, inlineScript35, inlineScript36, inlineScript37, inlineScript38, inlineScript39,
    script21_,
    inlineScript40,
    inlineScript41,
    inlineScript42,
    inlineScript43,
    inlineScript44,
    inlineScript45,
    inlineScript46,
    inlineScript47,
    inlineScript48,
    inlineScript49,
    inlineScript50,
    inlineScriptTests,
    inlineScript56,
    inlineScript57,
    inlineScript58,
    inlineScript59,
    inlineScript60,
    inlineScript61,
    inlineScript62,
    inlineScript75,
    inlineScript76,
    inlineScript77,
    inlineScript78,
    inlineScript79,
    inlineScript80,
    inlineScript81,
    inlineScript82,
    inlineScript83,
    inlineScript84,
    inlineScript85,
    inlineScript101,
    inlineScript102,
    inlineScript103,
    inlineScript104,
    inlineScriptChain1,
    inlineScriptChain2,
    inlineScriptChain3,
    inlineScriptChain4,
    inlineScriptChain5,
    inlineScriptChain6,
    inlineScriptChain7,
    inlineScriptChain8,
    inlineScriptChain9,
    inlineScriptChain10,
    inlineScriptChain11,
    inlineScriptChain12,
    inlineScriptChain13,
    inlineScriptChain14,
    inlineScriptChain15,
    inlineScriptChain16,
    inlineScriptChain17,
    inlineScriptChain18,
    inlineScriptChain19,
    inlineScriptChain20,
    inlineScript117,
    inlineScript118,
    inlineScript119,
    inlineScript120,
    inlineScript121,
    inlineScript122,
    inlineScript123,
    inlineScript134,
    inlineScript135,
    inlineScript136,
    inlineScript137,
    inlineScript138,
    inlineScript140,
    inlineScript141,
    inlineScript142,
    inlineScript143,
    inlineScript144,
    inlineScript145,
    inlineScript146,
    inlineScript147,
    inlineScript148,
    inlineScript149,
    inlineScript150,
    inlineScript151,
    inlineScript152
} from './parseScripts.js';

function testInlineScriptTest(description: string, scriptTest: ScriptTest<unknown>): void {
    test(`${description}`, async () => {
        await expectInlineScriptTest(description, scriptTest);
    });
}

describe('test parsing', () => {

    test.each(inlineScriptTests)('parse script - %s', async (description, scriptTest) => {
        // Test only parsing, does not check the correctness of the 
        // parsed result!

        // Access scripts like this to prevent having to 
        // define the script content before the test itself
        const {hasError, componentPinNets} = await runScript(scriptTest.script);

        expect(hasError).toEqual(false);

        const orderedNets = orderNets(componentPinNets);
        const expectedOrderedNets = orderNets(scriptTest.expected);

        expect(orderedNets)
            .toStrictEqual(expectedOrderedNets);
    });

    test('component annotation', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

variant = "MainVariantX"
gnd = dgnd()

at net("5V")
wire down 20
branch:
    wire down 20
    add res(10k) ..angle = 90
    ..place = (variant == "MainVariant")
    wire down 20 to gnd

wire right 40
branch:
    wire down 20
    add res(20k) ..angle = 90
    ..place = true
    wire down 20
    to gnd

wire right 40
branch:
    wire down 20
    add cap(100n)
    wire down 20
    to gnd
`);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        expect(findItem(instances, 'res', 'R1', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R2', 'numeric:20k')).not.toBeNull();
        expect(findItem(instances, 'cap', 'C1', 'numeric:100n')).not.toBeNull();
    });

    test('simplify refdes enabled', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
v33 = supply("3V3")
gnd = dgnd()

def opamp():
    return res(10k)

def tmp_block():
    tmp = opamp()
    at v33
    -- d 100
    to tmp

def tmp_block_2():
    tmp = opamp()
    at v33
    -- d 100
    to tmp

tmp_block()

tmp_block_2()
tmp_block_2()
`);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        expect(findItem(instances, 'res', 'R1', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R2_1', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R2_2', 'numeric:10k')).not.toBeNull();
    });

    test('simplify refdes disabled', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
v33 = supply("3V3")
gnd = dgnd()

def opamp():
    return res(10k)

def tmp_block():
    tmp = opamp()
    at v33
    -- d 100
    to tmp

def tmp_block_2():
    tmp = opamp()
    at v33
    -- d 100
    to tmp

tmp_block()

tmp_block_2()
tmp_block_2()
`, undefined, { simplifyRefdes: false });
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        // With simplifyRefdes disabled, single-instance indexed refdes are NOT simplified
        expect(findItem(instances, 'res', 'R1_1', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R2_1', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R2_2', 'numeric:10k')).not.toBeNull();
    });

    const getRefdes = (instances: Map<string, ClassComponent>, type: string | null) =>
        [...instances.values()].filter(i => i.typeProp === type)
            .map(i => i.getRefDesString() as string).sort();

    test('indexedRefdes disabled: loop gives running refdes', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
for i in range(0, 3):
    branch:
        add res(10k)

`, undefined, { indexedRefdes: false });
        expect(hasError).toEqual(false);
        expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2', 'R3']);
    });

    test('indexedRefdes disabled: explicit refdes skipped', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
for i in range(0, 3):
    branch:
        add res(10k)
add res(1k) #= R2

`, undefined, { indexedRefdes: false });
        expect(hasError).toEqual(false);
        expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2', 'R3', 'R4']);
    });

    test('indexedRefdes disabled: function called twice', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
def blk():
    add cap(1u)

blk()
blk()

`, undefined, { indexedRefdes: false });
        expect(hasError).toEqual(false);
        expect(getRefdes(visitor.dumpInstances(), 'cap')).toEqual(['C1', 'C2']);
    });

    test('indexedRefdes disabled: stale placeholder ignored', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
for i in range(0, 3):
    branch:
        add res(10k) #= R5_

`, undefined, { indexedRefdes: false });
        expect(hasError).toEqual(false);
        expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2', 'R3']);
    });

    test('indexedRefdes default still indexed', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

document.sheet_type = sheet_A5()
for i in range(0, 3):
    branch:
        add res(10k)

`, undefined, undefined);
        expect(hasError).toEqual(false);
        expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3']);
    });

    describe('indexed-flat refdes mode', () => {
        const head = `
from "std" import *

document.sheet_type = sheet_A5()
`;
        const flat = (body: string, simplifyRefdes = true) =>
            runScript(head + body, undefined, { refdesMode: RefdesAssignmentMode.IndexedFlat, simplifyRefdes });

        const loopBody = `
for i in range(0, 2):
    branch:
        add res(10k)
`;

        test('document.refdes_assignment sets the mode', async () => {
            const { hasError, visitor } = await runScript(
                head + 'document.refdes_assignment = "indexed-flat"\n' + loopBody);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2']);
        });

        test('document.refdes_assignment simple', async () => {
            const { visitor } = await runScript(
                head + 'document.refdes_assignment = "flat"\n' + loopBody);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2']);
        });

        test('explicit option overrides document.refdes_assignment', async () => {
            const { visitor } = await runScript(
                head + 'document.refdes_assignment = "indexed-flat"\n' + loopBody,
                undefined, { refdesMode: RefdesAssignmentMode.Flat });
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2']);
        });

        test('invalid document.refdes_assignment throws', async () => {
            await expect(runScript(
                head + 'document.refdes_assignment = "bogus"\n' + loopBody))
                .rejects.toThrow(/refdes_assignment/);
        });

        test('single loop', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 3):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3']);
        });

        test('nested loops use one counter', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    for j in range(0, 2):
        branch:
            add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3', 'R1_4']);
        });

        test('function called three times', async () => {
            const { hasError, visitor } = await flat(`
def blk():
    add res(1k)

blk()
blk()
blk()
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3']);
        });

        test('loop and function use separate bases', async () => {
            const { hasError, visitor } = await flat(`
def blk():
    add res(1k)

for i in range(0, 2):
    branch:
        add res(10k)
blk()
blk()
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R2_1', 'R2_2']);
        });

        test('two loops of the same type get separate bases', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    branch:
        add res(10k)
for i in range(0, 3):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R2_1', 'R2_2', 'R2_3']);
        });

        test('two functions of the same type get separate bases', async () => {
            const { hasError, visitor } = await flat(`
def a():
    add res(1k)

def b():
    add res(1k)

a()
a()
b()
b()
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R2_1', 'R2_2']);
        });

        test('repeated calls from different call sites share the function base', async () => {
            const { hasError, visitor } = await flat(`
def blk():
    add res(1k)

for i in range(0, 2):
    blk()
blk()
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3']);
        });

        test('nested loop and sibling loop', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    for j in range(0, 2):
        branch:
            add res(10k)
for k in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R1_3', 'R1_4', 'R2_1', 'R2_2']);
        });

        test('single-iteration loops simplify independently', async () => {
            const body = `
for i in range(0, 1):
    branch:
        add res(10k)
for i in range(0, 1):
    branch:
        add res(10k)
`;
            const a = await flat(body);
            expect(a.hasError).toEqual(false);
            expect(getRefdes(a.visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2']);
            const b = await flat(body, false);
            expect(b.hasError).toEqual(false);
            expect(getRefdes(b.visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R2_1']);
        });

        test('one single-iteration loop and one multi-iteration loop', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 1):
    branch:
        add res(10k)
for i in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1', 'R2_1', 'R2_2']);
        });

        test('second site skips a base already claimed by an explicit refdes', async () => {
            const { hasError, visitor } = await flat(`
add res(10k) #= R2
for i in range(0, 2):
    branch:
        add res(10k)
for i in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R2', 'R3_1', 'R3_2']);
        });

        test('types stay independent across sites', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    branch:
        add res(10k)
for i in range(0, 2):
    branch:
        add cap(1u)
for i in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R2_1', 'R2_2']);
            expect(getRefdes(visitor.dumpInstances(), 'cap')).toEqual(['C1_1', 'C1_2']);
        });

        test('capacitors and resistors count independently', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    branch:
        add res(10k)
    branch:
        add cap(1u)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2']);
            expect(getRefdes(visitor.dumpInstances(), 'cap')).toEqual(['C1_1', 'C1_2']);
        });

        test('single instance simplifies, unless disabled', async () => {
            const body = `
for i in range(0, 1):
    branch:
        add res(10k)
`;
            const a = await flat(body);
            expect(getRefdes(a.visitor.dumpInstances(), 'res')).toEqual(['R1']);
            const b = await flat(body, false);
            expect(getRefdes(b.visitor.dumpInstances(), 'res')).toEqual(['R1_1']);
        });

        test('explicit placeholder gets its own base', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    branch:
        add res(10k) #= R40_
for i in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R40_1', 'R40_2']);
        });

        const tmpComponent = `
def tmp():
    return create component:
        pins: 3
`;

        test.each([
            [RefdesAssignmentMode.Indexed, true, ['U3']],
            [RefdesAssignmentMode.Indexed, false, ['U3_1']],
            [RefdesAssignmentMode.IndexedFlat, true, ['U3']],
            [RefdesAssignmentMode.IndexedFlat, false, ['U3_1']],
        ])('placeholder on "at a = comp():" in a function (%s, simplify %s)', async (refdesMode, simplifyRefdes, expected) => {
            const { hasError, visitor } = await runScript(head + tmpComponent + `
def inner():
    at a = tmp():   #= U3_
        wire down 100

inner()
`, undefined, { refdesMode, simplifyRefdes });
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), null)).toEqual(expected);
        });

        test('placeholder on "at a = comp():" in a function called twice', async () => {
            const { hasError, visitor } = await flat(tmpComponent + `
def inner():
    at a = tmp():   #= U3_
        wire down 100

inner()
inner()
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), null)).toEqual(['U3_1', 'U3_2']);
        });

        test('placeholder on "add x" for a component assigned earlier in the loop', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    x = res(10k)
    branch:
        add x #= R5_
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R5_1', 'R5_2']);
        });

        test('placeholder on "add x" does not shift the next site', async () => {
            const { hasError, visitor } = await flat(`
for i in range(0, 2):
    x = res(10k)
    branch:
        add x #= R5_
for i in range(0, 2):
    branch:
        add res(10k)
`);
            expect(hasError).toEqual(false);
            expect(getRefdes(visitor.dumpInstances(), 'res')).toEqual(['R1_1', 'R1_2', 'R5_1', 'R5_2']);
        });

        test('same placeholder at two sites warns in flat and indexed', async () => {
            const body = `
for i in range(0, 2):
    branch:
        add res(10k) #= R32_
for i in range(0, 2):
    branch:
        add res(10k) #= R32_
`;
            const runs = [
                await flat(body),
                await runScript(head + body, undefined, { refdesMode: RefdesAssignmentMode.Indexed }),
            ];
            for (const { hasError, visitor } of runs) {
                expect(hasError).toEqual(false);
                const messages = visitor.getWarnings().map(w => w.message);
                expect(messages).toContainEqual(
                    "Placeholder 'R32_' is used at line 8, new placeholder 'R1_' will be used for line 11");
                expect(messages).not.toContainEqual(expect.stringContaining('%PLACEHOLDER%'));
                expect(getRefdes(visitor.dumpInstances(), 'res'))
                    .toEqual(['R1_1', 'R1_2', 'R32_1', 'R32_2']);
            }
        });
    });

    test('component annotation with custom type param', async () => {

        const script = `
from "std" import *

v5v = supply("5V")
gnd = dgnd()

a = create component:
        type: "X"
        pins: 2

a2 = create component:
        type: "X"
        pins: 3

at v5v
wire down 20 right 20
to a pin 1

at v5v
wire down 20 right 20
to a2 pin 3

`
        const {hasError, visitor} = await runScript(script);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        expect(findItemByRefDes(instances, 'X', 'X1')).not.toBeNull();
        expect(findItemByRefDes(instances, 'X', 'X2')).not.toBeNull();
    });

    test('component annotation with defined refdes', async () => {

        const script = `
from "std" import *

v5v = supply("5V")
gnd = dgnd()

at v5v
wire down 10 
add res(10k)
..refdes = "R2"

wire down 10
add res(20k)

wire down 10
add res(30k)

wire down 10
add res(40k)
..refdes = "R100"
`
        const {hasError, visitor} = await runScript(script);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        expect(findItem(instances, 'res', 'R2', 'numeric:10k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R1', 'numeric:20k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R3', 'numeric:30k')).not.toBeNull();
        expect(findItem(instances, 'res', 'R100', 
            'numeric:40k')).not.toBeNull();
    });

    test('indents in function definition', async() => {
        // Check that indents within parantheses/brackets are ignored.
        const script = `
def test1(a, 
  b,
    c):
    return a + b + c

print(test1(1,2,3))
`
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toEqual(false);

        expect(visitor.printStream[0]).toBe('6');
    });

    test('double dot syntax', async () => {
        // Check that the double dot syntax works for 'place' parameter

        const script = `
from "std" import *
gnd = dgnd()

at net("5V")
wire down 20

add res(10k)
..place = false

wire down 20

add res(20k)
..place = true
wire down 20
to gnd
`
        const {hasError, visitor} = await runScript(script);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        const item1 = findItem(instances, 'res', 'R1', 'numeric:10k');
        expect(item1.parameters.get('place')).toBe(false);

        const item2 = findItem(instances, 'res', 'R2', 'numeric:20k');
        expect(item2.parameters.get('place')).toBe(true);
    });

    test('bom_exclude double dot parameter', async () => {
        const script = `
from "std" import *
at net("5V")
wire down 20
add res(10k)
..bom_exclude = true
wire down 20
to dgnd()
`;
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toBe(false);
        const instances = visitor.dumpInstances();
        const item = findItem(instances, 'res', 'R1', 'numeric:10k');
        expect(item.parameters.get('bom_exclude')).toBe(true);
    });

    test('bom_exclude in component definition must be boolean', async () => {
        const script = `
from "std" import *
def part():
    return create component:
        pins: 1
        params:
            bom_exclude: "yes"

at part()
`;
        const { hasError } = await runScript(script);
        expect(hasError).toBe(true);
    });

    test('instance assignment syntax', async () => {

        const script = `
from "std" import *
gnd = dgnd()

at supply("5V")
wire down 20
add R1 = res(10k)
wire down 20
to gnd

# update resistor value
R1.value = 20k
R1.place = false
R1.mpn = "res-12345"
`;

        const {hasError, visitor} = await runScript(script);
        expect(hasError).toEqual(false);

        const instances = visitor.dumpInstances();

        // console.log('instances', instances);

        const item1 = findItem(instances, 'res', 'R1', 'numeric:20k');
        expect(item1.parameters.get('place')).toBe(false);
        expect(item1.parameters.get('mpn')).toBe('res-12345');
    });

    test('unary minus operator', async () => {
        const script = `
b = 20
print(b)
print(-b)
print(--b)
print(---b)
`;

        const { hasError, visitor } = await runScript(script);
        expect(hasError).toEqual(false);

        expect(visitor.printStream).toStrictEqual(['20', '-20', '20', '-20']);
    });

    test.each([
        ["greater than case 1", inlineScript17],
        ["greater than case 2", inlineScript18],
        ["greater than case 3", inlineScript19],

        ["less than case 1", inlineScript20],
        ["less than case 2", inlineScript21],
        ["less than case 3", inlineScript22],

        ["greater than or equal case 1", inlineScript23],
        ["greater than or equal case 2", inlineScript24],
        ["greater than or equal case 3", inlineScript25],

        ["less than or equal case 1", inlineScript26],
        ["less than or equal case 2", inlineScript27],
        ["less than or equal case 3", inlineScript28],

        ["and case 1", inlineScript29],
        ["and case 2", inlineScript30],
        ["and case 3", inlineScript31],

        ["or case 1", inlineScript32],
        ["or case 2", inlineScript33],
        ["or case 3", inlineScript34],

        ["if, else if, else case 1", inlineScript35],
        ["if, else if, else case 2", inlineScript36],
        ["if, else if, else case 3", inlineScript37],
        ["if, else if, else case 4", inlineScript38],
        ["if, else if, else case 5", inlineScript39],

    ])('comparison, logical operators and if, else if, else - %s', async (description, scriptTest) => 
        await expectInlineScriptTest(description, scriptTest)
    );

    test.each([
        ['while loop with continue', inlineScript40],
        ['basic while loop', inlineScript42],
        ['nested while loop', inlineScript43],
        ['infinite loop with break', inlineScript44],
        ['while loop should not run', inlineScript45],

        ['while with continue (skip even numbers)', inlineScript46],
        ['while infinite loop with `continue` and break', inlineScript47],
        ['nested `while` with `continue`', inlineScript48],

        ['for loop with array', inlineScript41],
        ['for, skipping even numbers', inlineScript49],
        ['for, skipping all iterations', inlineScript50]

    ])('while, for loop - %s',  async (description, scriptTest) => 
        await expectInlineScriptTest(description, scriptTest)
    );

    test('net namespace with non-string computed expression throws with source position', async () => {
        const err = await runScriptExpectErrorObject(`
from "std" import *

def sub():
    add res(0)
    add net("SIG")

@/(1 + 2) sub()
`);

        expect(err.message).toContain('did not evaluate to a string');
        expect(err.startToken).toBeDefined();
        expect(err.startToken.line).toBeGreaterThan(0);
    });

    test('net namespace with bare undeclared identifier still resolves (does not throw)', async () => {
        const { hasError, componentPinNets } = await runScript(`
from "std" import *

def sub():
    add res(0)
    add net("SIG")

@/undeclaredVar sub()
`);

        expect(hasError).toEqual(false);
        expect(componentPinNets.some(([net]) => net.startsWith('/undeclaredVar/'))).toEqual(true);
    });

    test('wire auto failure case', async () => {

        const { hasError, visitor } = await runScript(script21_);

        expect(hasError).toEqual(false);

        const { sequence, nets } = visitor.getGraph();

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        const layoutEngine = new LayoutEngine(logger);

        let errorMessage = "";
        try {
            const {graph, containerFrames} = 
                graphEngine.generateLayoutGraph(sequence, nets);

            await layoutEngine.runLayout(graph, containerFrames, nets);
        } catch (err) {
            errorMessage = err;
        }

        expect(errorMessage.message)
            .toEqual("Wire auto length failed. Please specify a fixed wire length.");
    });

    testInlineScriptTest('test component parameters', inlineScript56);

    test('reading an undefined component parameter throws', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins: 2

print(tmp.hello)
`);

        expect(message).toContain('Name not found: tmp.hello');
    });

    testInlineScriptTest('test setting of net params', inlineScript57);

    testInlineScriptTest('test function return values and referenced values', inlineScript58);

    testInlineScriptTest('function call with out-of-order keyword arguments', inlineScript101);
    testInlineScriptTest('function call with default parameter values', inlineScript102);
    testInlineScriptTest('function call mixing positional and keyword arguments', inlineScript103);
    testInlineScriptTest('function call passing a component as an argument', inlineScript104);
});

describe('line continuation tests', () => {
    testInlineScriptTest('basic expression continuation', inlineScript75);
    testInlineScriptTest('variable expression continuation', inlineScript76);
    testInlineScriptTest('condition continuation with and', inlineScript77);
    testInlineScriptTest('multi-line continuation chain', inlineScript78);
    testInlineScriptTest('function call argument continuation', inlineScript79);
    testInlineScriptTest('.. as sole positional argument', inlineScript80);
    testInlineScriptTest('.. as first of multiple positional arguments', inlineScript81);
    testInlineScriptTest('.. used in consecutive calls', inlineScript82);
    testInlineScriptTest('.. as keyword argument value', inlineScript83);
    testInlineScriptTest('.. after reassignment reflects new last object', inlineScript84);
    testInlineScriptTest('.. full example2 reproduction', inlineScript85);
});

describe('chained comparison tests', () => {
    testInlineScriptTest('simple chain, all true', inlineScriptChain1);
    testInlineScriptTest('simple chain, first comparison false short-circuits', inlineScriptChain2);
    testInlineScriptTest('simple chain, second comparison false', inlineScriptChain3);
    testInlineScriptTest('three-way chain, all true', inlineScriptChain4);
    testInlineScriptTest('three-way chain, false comparison short-circuits rest', inlineScriptChain5);
    testInlineScriptTest('chained greater than, all true', inlineScriptChain6);
    testInlineScriptTest('chained greater than, false', inlineScriptChain7);
    testInlineScriptTest('chained less-or-equal, all true', inlineScriptChain8);
    testInlineScriptTest('chained less-or-equal, false', inlineScriptChain9);
    testInlineScriptTest('mixed operators in chain (< and <=)', inlineScriptChain10);
    testInlineScriptTest('chained equality', inlineScriptChain11);
    testInlineScriptTest('chain with variables', inlineScriptChain12);
    testInlineScriptTest('chain with numeric unit values, all true', inlineScriptChain13);
    testInlineScriptTest('chain with numeric unit values, false', inlineScriptChain14);
    testInlineScriptTest('chained comparison used as if condition, true branch', inlineScriptChain15);
    testInlineScriptTest('chained comparison used as if condition, false branch', inlineScriptChain16);
    testInlineScriptTest('four-way chain, short-circuit on first link', inlineScriptChain17);
    testInlineScriptTest('four-way chain, short-circuit on first link (descending)', inlineScriptChain18);
    testInlineScriptTest('five-way chain, all true', inlineScriptChain19);
    testInlineScriptTest('six-way chain, short-circuit on non-terminal interior link', inlineScriptChain20);
});

describe('atom expr and trailers tests', () => {
    testInlineScriptTest('test nested array access (atom expr)', inlineScript59);

    testInlineScriptTest('test nested function calls', inlineScript60);

    testInlineScriptTest('test nested function calls mixed with array access', inlineScript61);

    testInlineScriptTest('test nested objects in variables', inlineScript62);
});

describe('multi-line array tests', () => {
    testInlineScriptTest('elements split across lines', inlineScript134);
    testInlineScriptTest('brackets on their own lines', inlineScript135);
    testInlineScriptTest('nested multi-line arrays', inlineScript136);
    testInlineScriptTest('multi-line array in call inside indented block', inlineScript137);
    testInlineScriptTest('multi-line index expression', inlineScript138);

    test('unterminated array reports a syntax error', async () => {
        const { hasError } = await runScript(`
b = [1,
    2
print(b)
`);
        expect(hasError).toEqual(true);
    });
});

describe('frame and sheet header tests', () => {
    testInlineScriptTest('frame row with title', inlineScript140);
    testInlineScriptTest('frame column with title', inlineScript141);
    testInlineScriptTest('frame with title', inlineScript142);
    testInlineScriptTest('frame without header arguments', inlineScript143);
    testInlineScriptTest('sheet with title', inlineScript144);
    testInlineScriptTest('frame title from variable', inlineScript145);
    testInlineScriptTest('frame with title, direction and layout', inlineScript146);
    testInlineScriptTest('frame with direction and no title', inlineScript147);
    testInlineScriptTest('frame with layout and no title', inlineScript148);
    testInlineScriptTest('sheet row with title', inlineScript149);
    testInlineScriptTest('sheet column with title', inlineScript150);
    testInlineScriptTest('sheet row without title', inlineScript151);
    testInlineScriptTest('sheet column without title', inlineScript152);

    test('sheet row and column set direction', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *
sheet "a" row:
    R1 = res(10k)
    add res(1k)
sheet "b" column:
    R2 = res(10k)
    add res(1k)
`);
        expect(hasError).toEqual(false);
        const sheets = visitor.getExecutor().scope.frames
            .filter(f => f.frameType === FrameType.Sheet);
        expect(sheets.length).toEqual(2);
        expect(sheets[0].parameters.get('direction')).toEqual('row');
        expect(sheets[1].parameters.get('direction')).toEqual('column');
    });

    test('layout sets border and padding to 0, body overrides', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *
frame "a" layout:
    R1 = res(10k)
frame "b" layout:
    ..border = 5
    ..padding = 20
    R2 = res(10k)
frame "c":
    R3 = res(10k)
`);
        expect(hasError).toEqual(false);
        const frames = visitor.getExecutor().scope.frames;
        const byTitle = (title: string) =>
            frames.find(f => f.parameters.get('title') === title)!;
        expect(byTitle('a').parameters.get('border').toNumber()).toEqual(0);
        expect(byTitle('a').parameters.get('padding').toNumber()).toEqual(0);
        expect(byTitle('b').parameters.get('border').toNumber()).toEqual(5);
        expect(byTitle('b').parameters.get('padding').toNumber()).toEqual(20);
        expect(byTitle('c').parameters.has('border')).toEqual(false);
    });

    test.each([
        ['unknown modifier', 'frame "a" diagonal:'],
        ['duplicate modifier', 'frame "a" row row:'],
        ['row and column together', 'frame "a" row column:'],
        ['row and column on sheet', 'sheet "a" row column:'],
        ['duplicate modifier on sheet', 'sheet "a" row row:'],
        ['unknown modifier on sheet', 'sheet "a" diagonal:'],
    ])('%s reports an error', async (_name, header) => {
        const { hasError } = await runScript(`
from "std" import *
${header}
    R1 = res(10k)
`);
        expect(hasError).toEqual(true);
    });

    test('layout on sheet reports an error', async () => {
        const err = await runScriptExpectErrorObject(`
from "std" import *
sheet "a" layout:
    R1 = res(10k)
`);
        expect(err.message).toContain("Sheet does not accept modifier 'layout'");
    });

    test('bare layout on sheet reports an error', async () => {
        const err = await runScriptExpectErrorObject(`
from "std" import *
sheet layout:
    R1 = res(10k)
`);
        expect(err.message).toContain("Sheet does not accept modifier 'layout'");
    });
});

describe('array addition tests', () => {
    testInlineScriptTest('array + array concatenates', inlineScript117);
    testInlineScriptTest('concatenation does not mutate operands', inlineScript118);
    testInlineScriptTest('concatenation with empty operands', inlineScript119);
    testInlineScriptTest('concatenation with mixed element types', inlineScript120);
    testInlineScriptTest('chained concatenation', inlineScript121);
    testInlineScriptTest('concatenation result usable with builtins', inlineScript122);
    testInlineScriptTest('nested array concatenation', inlineScript123);

    test('array operand error for +', async () => {
        const err = await runScriptExpectErrorObject(`
print([1] + 5)
`);

        expect(err.message).toContain('Invalid operands for');
        expect(err.message).not.toContain('toBigNumber');
        expect(err.startToken).toBeDefined();
    });

    test('array operand error for -', async () => {
        const err = await runScriptExpectErrorObject(`
print([1] - [2])
`);

        expect(err.message).toContain('Invalid operands for');
        expect(err.message).not.toContain('toBigNumber');
        expect(err.startToken).toBeDefined();
    });

    test('array operand error for *', async () => {
        const err = await runScriptExpectErrorObject(`
print([1] * 2)
`);

        expect(err.message).toContain('Invalid operands for');
        expect(err.message).not.toContain('toBigNumber');
        expect(err.startToken).toBeDefined();
    });

    test('array operand error for /', async () => {
        const err = await runScriptExpectErrorObject(`
print([1] / [2])
`);

        expect(err.message).toContain('Invalid operands for');
        expect(err.message).not.toContain('toBigNumber');
        expect(err.startToken).toBeDefined();
    });
});

describe('function argument errors', () => {
    test('missing required function argument throws', async () => {
        const err = await runScriptExpectErrorObject(`
def test1(a, b):
    return a + b
print(test1(1))
`);

        expect(err.message).toContain('Missing arguments');
        expect(err.message).toContain('b');
        expect(err.startToken).toBeDefined();
    });

    test('unknown keyword argument name throws', async () => {
        const err = await runScriptExpectErrorObject(`
def test1(a, b):
    return a + b
print(test1(1, z=2))
`);

        expect(err.message).toContain('Invalid keyword argument');
        expect(err.message).toContain('z');
        expect(err.startToken).toBeDefined();
    });

    test('too many positional arguments throws', async () => {
        const err = await runScriptExpectErrorObject(`
def test1(a, b):
    return a + b
print(test1(1, 2, 3))
`);

        expect(err.message).toContain('Invalid positional argument');
        expect(err.startToken).toBeDefined();
    });

    test('keyword argument colliding with positional argument throws', async () => {
        const err = await runScriptExpectErrorObject(`
def test1(a, b):
    return a + b
print(test1(1, a=2))
`);

        expect(err.message).toContain('Got multiple values for argument');
        expect(err.message).toContain('a');
        expect(err.startToken).toBeDefined();
    });

    test('repeated keyword argument throws', async () => {
        const err = await runScriptExpectErrorObject(`
def test1(a, b):
    return a + b
print(test1(a=1, a=2, b=3))
`);

        expect(err.message).toContain('Got multiple values for argument');
        expect(err.message).toContain('a');
        expect(err.startToken).toBeDefined();
    });
});

describe('function and variable shadowing', () => {
    test('variable assignment replaces a function of the same name', async () => {
        const { hasError, visitor } = await runScript(`
def foo():
    return 1
foo = 5
print(foo)
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['5']);
    });

    test('function definition replaces a variable of the same name', async () => {
        const { hasError, visitor } = await runScript(`
x = 3
def x():
    return 7
print(x())
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['7']);
    });

    test('variable to function to variable round trip', async () => {
        const { hasError, visitor } = await runScript(`
x = 3
def x():
    return 7
print(x())
x = 4
print(x)
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['7', '4']);
    });

    test('function to variable to function round trip', async () => {
        const { hasError, visitor } = await runScript(`
def foo():
    return 1
foo = 5
print(foo)
def foo():
    return 2
print(foo())
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['5', '2']);
    });

    test('local variable shadows an outer function without removing it', async () => {
        const { hasError, visitor } = await runScript(`
def foo():
    return 1
def bar():
    foo = 9
    return foo
print(bar())
print(foo())
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['9', '1']);
    });

    test('add on a function name reports the function error', async () => {
        const message = await runScriptExpectError(`
from "std" import *
def foo():
    return 1
add foo
`);

        expect(message).toContain('Function definition used for component');
    });

    test('add on a non-component value reports the generic error', async () => {
        const message = await runScriptExpectError(`
from "std" import *
add 5
`);

        expect(message).toContain('Invalid component');
        expect(message).not.toContain('Function definition');
    });

    test('add on an undeclared name reports name not found', async () => {
        const message = await runScriptExpectError(`
from "std" import *
add nothing_here
`);

        expect(message).toContain('Name not found: nothing_here');
    });

    test('calling a variable that shadowed a function reports Invalid function', async () => {
        const message = await runScriptExpectError(`
def foo():
    return 1
foo = 5
print(foo())
`);

        expect(message).toContain('Invalid function');
    });

    test('calling a plain non-function value reports Invalid function', async () => {
        const message = await runScriptExpectError(`
x = 5
print(x())
`);

        expect(message).toContain('Invalid function');
    });

    test('function stored in an array is still callable', async () => {
        const { hasError, visitor } = await runScript(`
def foo():
    return 1
arr = [foo]
print(arr[0]())
`);

        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(['1']);
    });

    test('add on an array element holding a function reports the function error', async () => {
        const message = await runScriptExpectError(`
from "std" import *
def foo():
    return 1
arr = [foo]
add arr[0]
`);

        expect(message).toContain('Function definition used for component');
    });

    test('add on a function returned from a call reports the function error', async () => {
        const message = await runScriptExpectError(`
from "std" import *
def foo():
    return 1
def getf():
    return foo
add getf()
`);

        expect(message).toContain('Function definition used for component');
    });

    test('add on a non-component array element reports the generic error', async () => {
        const message = await runScriptExpectError(`
from "std" import *
arr = [5]
add arr[0]
`);

        expect(message).toContain('Invalid component');
    });
});

describe('undefined function reference', () => {
    test.each([
        ['direct call', 'foo()'],
        ['method call', 'foo.bar()'],
        ['nested method call', 'foo.bar.baz()'],
        ['call on array item', 'foo[0]()'],
    ])('%s throws function not found', async (_, expression) => {
        const message = await runScriptExpectError(`${expression}\n`);
        expect(message).toContain(`Function not found: ${expression}`);
    });

    test.each([
        ['property access', 'foo.bar'],
        ['array access', 'foo[0]'],
        ['property access after call', 'foo().bar'],
    ])('%s throws name not found', async (_, expression) => {
        const message = await runScriptExpectError(`a = ${expression}\n`);
        expect(message).toContain('Name not found: foo');
    });
});

describe('bus without a name', () => {
    const mkScript = (busParams: string, connection: string): string => `
from "std" import *
bus1 = create bus:
    ${busParams}

${connection}
`;

    const labelToBus = 'at label("hello")\nwire right 100\nto bus1';
    const busToLabel = 'at bus1\nwire right 100\nto label("hello")';

    test.each([
        ['label to bus', labelToBus],
        ['bus to label', busToLabel],
    ])('connecting %s throws', async (_, connection) => {
        const script = mkScript('pins: "A", "B"', connection);
        const err = await runScriptExpectErrorObject(script);

        expect(err.message).toContain('Bus name is not defined');
        const toLine = script.split('\n').findIndex(line => line.startsWith('to ')) + 1;
        expect(err.startToken.line).toBe(toLine);
    });

    test.each([
        ['label to bus', labelToBus],
        ['bus to label', busToLabel],
    ])('connecting %s is allowed when the bus has a name', async (_, connection) => {
        const { hasError } = await runScript(
            mkScript('name: "tmp"\n    pins: "A", "B"', connection));
        expect(hasError).toBe(false);
    });
});

describe('bare at: block tests', () => {
    test('bare at: block with no current component throws', async () => {
        const err = await runScriptExpectErrorObject(`
from "std" import *

at:
    "A1": wire left 100
`);

        expect(err.message).toContain('Invalid pin number');
    });

    test('bare at: block is equivalent to explicit at component', async () => {
        const definition = `
from "std" import *

at tmp = create component:
    pins:
        1: "A1"
        2: "A2"
        3: "A3"
`;

        const bare = await runScript(definition + `
at label("in")
wire right 100
to tmp pin "A1"

at:
    "A2": wire left 100 add label("X")
    "A3": wire left 100 add label("Y")
`);

        const explicit = await runScript(definition + `
at label("in")
wire right 100
to tmp pin "A1"

at tmp:
    "A2": wire left 100 add label("X")
    "A3": wire left 100 add label("Y")
`);

        expect(bare.hasError).toEqual(false);
        expect(explicit.hasError).toEqual(false);
        expect(orderNets(bare.componentPinNets)).toStrictEqual(orderNets(explicit.componentPinNets));
    });
});

describe('graphic pre: block tests', () => {
    test('pre: wrong block name is an error', async () => {
        const message = await runScriptExpectError(`
def mk():
    return create component:
        pins: 1
        display: create graphic (params):
            foo:
                x = 1
            label: "a", 0, 0

c = mk()
at c pin 1
`);
        expect(message).toContain('Invalid graphic command for pre expression');
    });

    test('pre: block outside a graphic is a syntax error', async () => {
        const { hasError } = await runScript(`
pre:
    x = 1
`);
        expect(hasError).toEqual(true);
    });

    test('pre: is an ordinary identifier outside a block', async () => {
        const { hasError } = await runScript(`
pre = 1
x = pre + 1
`);
        expect(hasError).toEqual(false);
    });
});

describe('imported file paths', () => {
    const importDir = '__tests__/testData/parseData/importPaths/';

    async function renderImports(name: string) {
        const inputPath = `${importDir}${name}`;
        const environment = getTestEnvironment();
        await environment.prepareSVGEnvironment();
        return await renderScript(readFileSync(inputPath, { encoding: 'utf8' }), [], {
            dumpNets: false,
            dumpData: false,
            showStats: false,
            environment,
            inputPath,
        });
    }

    test('returns direct and transitive imports', async () => {
        const result = await renderImports('script20.cst');

        expect(result.errors.map(e => e.message)).toStrictEqual([]);
        expect(result.importedFiles).toStrictEqual([
            `${importDir}script20-import1.cst`,
            `${importDir}script20-import2.cst`,
        ]);
    });

    test('returns imports when the render has errors', async () => {
        const result = await renderImports('script21.cst');

        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.importedFiles).toStrictEqual([
            `${importDir}script20-import1.cst`,
            `${importDir}script20-import2.cst`,
        ]);
    });
});

describe('function redefinition', () => {
    // As in Python, a later def replaces the earlier one without a warning.
    test.each([
        ['last definition is used',
            'def f():\n    return 1\n\ndef f():\n    return 2\n\nprint(f())\n',
            ['2']],
        ['each call uses the latest definition so far',
            'def f():\n    return 1\n\nprint(f())\n\ndef f():\n    return 2\n\nprint(f())\n',
            ['1', '2']],
    ])('%s', async (_description, script, expected) => {
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toBe(false);
        expect(visitor.printStream).toStrictEqual(expected);
        expect(visitor.getWarnings()).toEqual([]);
    });
});

describe('import function precedence', () => {
    // shared() returns 1 in lib_a and 2 in lib_b; only_a() = 10, only_b() = 20.
    const scriptPath = '__tests__/testData/parseData/importPrecedence/main.cst';

    async function run(script: string): Promise<string[]> {
        const { hasError, visitor } = await runScript(script, scriptPath);
        expect(hasError).toBe(false);
        return visitor.printStream;
    }

    test('later wildcard import overrides earlier one', async () => {
        expect(await run(`
from "lib_a" import *
from "lib_b" import *
print(shared())
`)).toStrictEqual(['2']);
    });

    test('reversed import order picks the other library', async () => {
        expect(await run(`
from "lib_b" import *
from "lib_a" import *
print(shared())
`)).toStrictEqual(['1']);
    });

    test('functions only in the earlier import still resolve', async () => {
        expect(await run(`
from "lib_a" import *
from "lib_b" import *
print(only_a())
print(only_b())
`)).toStrictEqual(['10', '20']);
    });

    test('later specific import overrides earlier wildcard import', async () => {
        expect(await run(`
from "lib_a" import *
from "lib_b" import shared
print(shared())
`)).toStrictEqual(['2']);
    });

    test('later specific import without the name does not override', async () => {
        expect(await run(`
from "lib_a" import shared
from "lib_b" import only_b
print(shared())
`)).toStrictEqual(['1']);
    });

    test('local definition takes precedence over imports', async () => {
        expect(await run(`
from "lib_a" import *
from "lib_b" import *
def shared():
    return 3
print(shared())
`)).toStrictEqual(['3']);
    });

    test('re-importing a library moves it after later imports', async () => {
        expect(await run(`
import "lib_a"
from "lib_b" import *
from "lib_a" import shared
print(shared())
print(lib_a.only_a())
print(only_b())
`)).toStrictEqual(['1', '10', '20']);
    });

    // Known limitation: Python would resolve shared() to lib_b here.
    test('precedence is per library, not per name', async () => {
        expect(await run(`
from "lib_a" import shared
from "lib_b" import *
from "lib_a" import only_a
print(shared())
`)).toStrictEqual(['2']);
    });

    test('a namespace-only re-import also moves the library', async () => {
        expect(await run(`
from "lib_a" import *
from "lib_b" import *
import "lib_a"
print(shared())
`)).toStrictEqual(['2']);
    });
});

// This tests that an error is generated at the right position for
// overlapping connections
`
from "std" import *
import { async } from '../src/sizing';
v5v = supply("5v")
gnd = dgnd()

c1 = cap(100n)

at v5v
wire down 20
branch:
    wire down 20
    add c1
    wire down 20
    to gnd

wire down 40    # error should be here
to c1 pin 1
`

describe('graphic table: block tests', () => {
    const wrap = (body: string): string => `
def mk():
    return create component:
        pins: 1
        display: create graphic (params):
${body.split('\n').map(l => '            ' + l).join('\n')}

c = mk()
at c pin 1
`;

    test('wrong command name with a block is an error', async () => {
        const message = await runScriptExpectError(wrap(
            'foo: 0, 0, col_widths=[100]\n    row: "a"'));
        expect(message).toContain('Invalid graphic command with a block: foo');
    });

    test('non row/header command inside a table is an error', async () => {
        const message = await runScriptExpectError(wrap(
            'table: 0, 0, col_widths=[100]\n    label: "a", 0, 0'));
        expect(message).toContain('Only `row`, `header` and `markdown` are allowed inside a table');
    });

    test('missing col_widths is an error', async () => {
        const message = await runScriptExpectError(wrap(
            'table: 0, 0\n    row: "a"'));
        expect(message).toContain('`col_widths` is required');
    });

    test('unknown table keyword is an error', async () => {
        const message = await runScriptExpectError(wrap(
            'table: 0, 0, col_widths=[100], bogus=1\n    row: "a"'));
        expect(message).toContain('Unknown table parameter: bogus');
    });

    test('too many cells in a row is an error', async () => {
        const message = await runScriptExpectError(wrap(
            'table: 0, 0, col_widths=[100]\n    row: "a", "b"'));
        expect(message).toContain('Too many cells in row');
    });

    test('table: outside a graphic is a syntax error', async () => {
        const { hasError } = await runScript(`
table: 0, 0, col_widths=[100]
    row: "a"
`);
        expect(hasError).toEqual(true);
    });

    test('table is an ordinary identifier', async () => {
        const { hasError } = await runScript(`
table = 1
x = table + 1
`);
        expect(hasError).toEqual(false);
    });
});

describe('parseMarkdownTable', () => {
    test('valid table', () => {
        const result = parseMarkdownTable('\n| A | B |\n|---|---|\n| 1 | 2 |\n');
        expect(result.header).toEqual(['A', 'B']);
        expect(result.rows).toEqual([['1', '2']]);
    });

    test('alignment mapping', () => {
        const result = parseMarkdownTable('|a|b|c|d|\n|:--|:-:|--:|---|');
        expect(result.align).toEqual(['left', 'center', 'right', undefined]);
    });

    test('missing separator throws', () => {
        expect(() => parseMarkdownTable('| A | B |')).toThrow(/separator/);
    });

    test('bad separator cell throws with line number', () => {
        expect(() => parseMarkdownTable('| A | B |\n|---|abc|')).toThrow(/line 2/);
    });

    test('extra cells throws', () => {
        expect(() => parseMarkdownTable('| A |\n|---|\n| 1 | 2 |')).toThrow(/line 3/);
    });

    test('short row is padded', () => {
        const result = parseMarkdownTable('| A | B | C |\n|---|---|---|\n| 1 |');
        expect(result.rows).toEqual([['1', '', '']]);
    });

    test('escaped pipe', () => {
        const result = parseMarkdownTable('| A |\n|---|\n| x\\|y |');
        expect(result.rows).toEqual([['x|y']]);
    });

    test('no trailing pipe', () => {
        const result = parseMarkdownTable('| A | B\n|---|---\n| 1 | 2');
        expect(result.header).toEqual(['A', 'B']);
        expect(result.rows).toEqual([['1', '2']]);
    });

    test('no outer pipes', () => {
        const result = parseMarkdownTable('A | B\n:-- | --:\n1 | 2');
        expect(result.header).toEqual(['A', 'B']);
        expect(result.align).toEqual(['left', 'right']);
        expect(result.rows).toEqual([['1', '2']]);
    });

    test('header and separator need a pipe', () => {
        expect(() => parseMarkdownTable('A\n---')).toThrow(/line 1/);
    });
});

describe('resolveValuesInTemplateWith', () => {
    const values: Record<string, unknown> = {
        a: 'Hello', n: 5, flag: true, num: numeric('10k')
    };
    const lookup = (name: string) => values[name];

    test.each([
        ['string value', '{a} world', 'Hello world'],
        ['number and boolean', '{n}/{flag}', '5/true'],
        ['numeric value uses display string', 'R={num}', 'R=10k'],
        ['several names in one string', '{a}-{n}-{a}', 'Hello-5-Hello'],
        ['unknown name is left as written', '{missing} {a}', '{missing} Hello'],
        ['non-identifier content is left as written', '{a + n}', '{a + n}'],
        ['no placeholders', 'plain text', 'plain text'],
        ['unmatched brace', '{a', '{a'],
    ])('%s', (_name, template, expected) => {
        expect(resolveValuesInTemplateWith(lookup, template)).toEqual(expected);
    });
});

describe('ClassComponent.getFirstCtxReference', () => {
    const MAKE = `def make():
    return create component:
        type: "res"
        pins: 2
`;

    async function getInstance(body: string) {
        const { hasError, visitor } = await runScript(MAKE + body, undefined, { skipAnnotation: true });
        expect(hasError).toEqual(false);
        const instances = Array.from(visitor.dumpInstances().entries())
            .filter(([name]) => name !== '--root').map(([, inst]) => inst);
        expect(instances.length).toEqual(1);
        return instances[0];
    }

    test('inline created and added: single graph reference', async () => {
        const inst = await getInstance(`add create component:
    type: "res"
    pins: 2
`);
        const ref = inst.getFirstCtxReference(true);
        expect(ref).not.toBeNull();
        expect(ref!.ctx instanceof Assignment_exprContext).toEqual(false);
        expect(inst.getFirstCtxReference(false)).toBe(ref);
    });

    test('assigned then used: graphOnly skips the assignment', async () => {
        const inst = await getInstance(`R1 = make()\nadd R1\n`);
        expect(inst.getFirstCtxReference(false)!.ctx instanceof Assignment_exprContext).toEqual(true);
        const graphRef = inst.getFirstCtxReference(true);
        expect(graphRef).not.toBeNull();
        expect(graphRef!.ctx instanceof Assignment_exprContext).toEqual(false);
    });

    test('assigned then used twice: graphOnly returns the first use', async () => {
        const inst = await getInstance(`R1 = make()\nat R1 pin 1\nwire right 20\nadd R1\n`);
        const first = inst.getFirstCtxReference(true)!;
        const nonAssign = inst.ctxReferences.filter(r => !(r.ctx instanceof Assignment_exprContext));
        expect(nonAssign.length).toBeGreaterThanOrEqual(2);
        expect(first).toBe(nonAssign[0]);
        expect(first).not.toBe(nonAssign[1]);
    });

    test('assigned but never used', async () => {
        const inst = await getInstance(`R1 = make()\n`);
        expect(inst.getFirstCtxReference(true)).toBeNull();
        expect(inst.getFirstCtxReference(false)!.ctx instanceof Assignment_exprContext).toEqual(true);
    });

    test('empty ctxReferences returns null', () => {
        const inst = new ClassComponent('X', 2);
        expect(inst.ctxReferences.length).toEqual(0);
        expect(inst.getFirstCtxReference(true)).toBeNull();
        expect(inst.getFirstCtxReference(false)).toBeNull();
    });
});
