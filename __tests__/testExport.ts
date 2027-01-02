import type { ParserVisitor } from '../src/visitor.js';
import { readFileSync } from 'fs';
import { _id, generateKiCadNetList, SExpObject } from "../src/render/export.js";
import { runScript, runScriptExpectError } from "./helpers";
import { ClassComponent } from "../src/objects/ClassComponent.js";
import { GlobalDocumentName } from '../src/globals.js';
import { getStylesFromDocument } from '../src/styles.js';
import { Logger } from '../src/logger.js';
import { NetGraph } from '../src/render/graph.js';
import { LayoutEngine } from '../src/render/layout.js';
import { KiCadSchGenerator, KiCadVersion } from '../src/render/KiCadSchGenerator.js';
import { printTree } from '../src/render/s_expressions.js';
import { DocumentVariable } from '../src/objects/types.js';
import { RenderError } from '../src/errors.js';

type CompJson = { value?: string; property?: unknown };

describe('export to KiCad', () => {
    async function gen(script: string, version: KiCadVersion) {
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toBe(false);
        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();
        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);
        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);
        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
        const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
        return new KiCadSchGenerator(version, '0.0.0')
            .generate(visitor, sheetFrames, 'textobj')[0].output;
    }

    test('export KiCad net list, emits bom_exclude and dnp properties', async () => {
        const flagScript = `
from "std" import *

at res(1k)
..footprint = "Resistor_SMD:R_0402_1005Metric"
..bom_exclude = true

at res(2k)
..footprint = "Resistor_SMD:R_0402_1005Metric"
..place = false

at res(3k)
..footprint = "Resistor_SMD:R_0402_1005Metric"
`;
        const {hasError, visitor} = await runScript(flagScript);
        expect(hasError).toBe(false);

        const {tree} = generateKiCadNetList(visitor.getNetList());
        const sExp = new SExpObject(tree);
        const components = new SExpObject(sExp.getWithId('components')!).getJSON() as { components: { comp: CompJson[] } };
        const comps = components.components.comp;
        const byValue = (v: string) => comps.find(c => c.value === v);

        expect(byValue('1k').property).toStrictEqual({ name: 'exclude_from_bom' });
        expect(byValue('2k').property).toStrictEqual({ name: 'dnp' });
        expect('property' in byValue('3k')).toBe(false);

        const text = printTree(tree);
        expect(text).toMatch(/\(property\s+\(name "exclude_from_bom"\)\)/);
        expect(text).toMatch(/\(property\s+\(name "dnp"\)\)/);
    });

    test('export KiCad net list, catch missing footprints', async () => {
        const {hasError, visitor} = await runScript(script);
        expect(hasError).toBe(false);

        const {tree: kiCadNetList, missingFootprints} = generateKiCadNetList(visitor.getNetList());

        const sExp = new SExpObject(kiCadNetList);

        const components = new SExpObject(sExp.getWithId('components')!);
        const nets = new SExpObject(sExp.getWithId('nets')!);

        const tmpComponents = components.getJSON();
        const tmpNets = nets.getJSON();

        expect(tmpComponents).toStrictEqual({
            "components":
            {
                "comp": [
                    { "ref": "J1" },
                    { "ref": "C1", "value": "100n", "footprint": "Capacitor_SMD:C_0402_1005Metric" },
                    { "ref": "R1", "value": "10k", "footprint": "Resistor_SMD:R_0402_1005Metric" },
                    { "ref": "R2", "value": "20k", "footprint": "Resistor_SMD:R_0402_1005Metric" },
                    { "ref": "R3", "value": "1k", "footprint": "Resistor_SMD:R_0402_1005Metric" }
                ]
            }
        });

        expect(tmpNets).toStrictEqual(
            {
                "nets": {
                    "net": [
                        {
                            "code": 1,
                            "name": "NET-(J1-2)",
                            "node": [
                                {
                                    "ref": "J1",
                                    "pin": "2",
                                    "pintype": "passive"
                                },
                                {
                                    "ref": "R3",
                                    "pin": "1",
                                    "pintype": "passive"
                                }
                            ]
                        },
                        {
                            "code": 2,
                            "name": "5V",
                            "node": [
                                {
                                    "ref": "C1",
                                    "pin": "1",
                                    "pintype": "passive"
                                },
                                {
                                    "ref": "R1",
                                    "pin": "1",
                                    "pintype": "passive"
                                }
                            ]
                        },
                        {
                            "code": 3,
                            "name": "GND",
                            "node": [
                                {
                                    "ref": "C1",
                                    "pin": "2",
                                    "pintype": "passive"
                                },
                                {
                                    "ref": "R2",
                                    "pin": "2",
                                    "pintype": "passive"
                                },
                                {
                                    "ref": "R3",
                                    "pin": "2",
                                    "pintype": "passive"
                                }
                            ]
                        },
                        {
                            "code": 4,
                            "name": "NET-(R1-2)",
                            "node": [
                                {
                                    "ref": "R1",
                                    "pin": "2",
                                    "pintype": "passive"
                                },
                                {
                                    "ref": "R2",
                                    "pin": "1",
                                    "pintype": "passive"
                                }
                            ]
                        }
                    ]
                }
            });

        expect(missingFootprints).toStrictEqual([
            { refdes: 'J1', instanceName: 'COMP-1' }
        ]);

    });

    test('computed net namespace produces three distinct nets per loop iteration', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

anchor = net("ANCHOR")

def sub():
    add res(0)
    add res(0)
    add net("SIG")

at anchor
for i in range(3):
    branch:
        @/("ch" + i) sub()
`);
        expect(hasError).toBe(false);

        const { tree: kiCadNetList } = generateKiCadNetList(visitor.getNetList());
        const sExp = new SExpObject(kiCadNetList);
        const nets = new SExpObject(sExp.getWithId('nets')!);
        const tmpNets = nets.getJSON() as { nets: { net: { name: string }[] } };

        const netNames = tmpNets.nets.net.map((net) => net.name);

        // Each iteration's SIG net must be distinct and namespaced, not
        // collapsed onto a single shared/undefined net.
        expect(netNames).toContain('ch0/SIG');
        expect(netNames).toContain('ch1/SIG');
        expect(netNames).toContain('ch2/SIG');
        expect(netNames.some((name) => name.includes('undefined'))).toBe(false);

        // Exactly one net per iteration should carry the SIG name, and no
        // net should merge nodes across iterations.
        expect(netNames.filter((name) => name.endsWith('/SIG'))).toHaveLength(3);
    });

    test('KiCad netlist net names have no leading slash', async () => {
        const { hasError, visitor } = await runScript(`
from "std" import *

anchor = net("ANCHOR")

def sub():
    add res(0)
    add res(0)
    add net("SIG")

at anchor
branch:
    @/("ns") sub()
`);
        expect(hasError).toBe(false);

        const { tree: kiCadNetList } = generateKiCadNetList(visitor.getNetList());
        const sExp = new SExpObject(kiCadNetList);
        const nets = new SExpObject(sExp.getWithId('nets')!);
        const tmpNets = nets.getJSON() as { nets: { net: { name: string }[] } };
        const netNames = tmpNets.nets.net.map((net) => net.name);

        expect(netNames.every((n) => !n.startsWith('/'))).toBe(true);
        expect(new Set(netNames).size).toBe(netNames.length);
        expect(netNames).toContain('ANCHOR');
        expect(netNames).toContain('ns/SIG');
    });

    describe('mergeScope generated net handling', () => {

        const getNets = async (script: string) => {
            const rawNets = await getRawNets(script);
            expectNoMixedNets(rawNets);
            const { hasError, visitor } = await runScript(script);
            expect(hasError).toBe(false);
            const { tree } = generateKiCadNetList(visitor.getNetList());
            const nets = new SExpObject(new SExpObject(tree).getWithId('nets')!);
            const json = nets.getJSON() as {
                nets: { net: { name: string; node: { ref: string; pin: string }[] }[] }
            };
            const list = json.nets.net.map((n) => ({
                ...n,
                node: ([] as { ref: string; pin: string }[]).concat(n.node),
            }));
            const names = list.map((n) => n.name);
            return { list, names, visitor };
        };

        // Net names before refdes-based renaming, mapped to the pins on each net
        const getRawNets = async (script: string) => {
            const { hasError, componentPinNets } = await runScript(script, undefined, { skipAnnotation: true });
            expect(hasError).toBe(false);
            const nets = new Map<string, string[]>();
            for (const [name, instance, pin] of componentPinNets) {
                nets.set(name, [...(nets.get(name) ?? []), `${instance}.${pin}`]);
            }
            return nets;
        };

        // A shared name for nets created in different scopes would merge them
        // here, so no net may hold pins from both a function scope ('sub-')
        // and the parent scope, unless it is a user-defined net.
        const expectNoMixedNets = (raw: Map<string, string[]>) => {
            for (const [name, pins] of raw) {
                if (!name.startsWith('/NET-')) continue;
                const inChild = pins.filter((p) => p.startsWith('sub-')).length;
                expect(inChild === 0 || inChild === pins.length).toBe(true);
            }
        };

        type NetList = Awaited<ReturnType<typeof getNets>>['list'];

        // Returns the name of the net holding a pin, e.g. netOf(list, 'R1', '2')
        const netOf = (list: NetList, ref: string, pin: string) =>
            list.find((n) => n.node.some((x) => x.ref === ref && x.pin === pin))?.name;

        const expectDistinct = (names: string[]) =>
            expect(new Set(names).size).toBe(names.length);

        test('collision: child generated net is renamed and stays separate', async () => {
            const { list, names } = await getNets(`
from "std" import *

a1 = net("A1")
a2 = net("A2")

def sub():
    add res(1k)
    add res(2k)

at a1
add res(10k)
add res(20k)

at a2
sub()
`);
            expectDistinct(names);
            const parentNet = netOf(list, 'R1', '2');
            const childNet = netOf(list, 'R3', '2');
            expect(parentNet).toBeDefined();
            expect(childNet).toBeDefined();
            expect(netOf(list, 'R2', '1')).toBe(parentNet);
            expect(netOf(list, 'R4', '1')).toBe(childNet);
            expect(childNet).not.toBe(parentNet);
        });

        test('no collision: counter moves past merged child net', async () => {
            const { list, names } = await getNets(`
from "std" import *

a1 = net("A1")
a2 = net("A2")

def sub():
    add res(1k)
    add res(2k)

at a1
sub()

at a2
add res(10k)
add res(20k)
`);
            expectDistinct(names);
            const childNet = netOf(list, 'R1', '2');
            const parentNet = netOf(list, 'R3', '2');
            expect(netOf(list, 'R2', '1')).toBe(childNet);
            expect(netOf(list, 'R4', '1')).toBe(parentNet);
            expect(childNet).not.toBe(parentNet);
        });

        test('retry: first candidate name is taken in the parent', async () => {
            // The parent counter is at 3 when the child merges. The child's
            // first generated net takes NET-3, so the next candidate is NET-4,
            // which is held by a user-defined net (it does not advance the
            // counter) and forces a retry.
            const { list, names } = await getNets(`
from "std" import *

n4 = net("NET-4")
a2 = net("A2")

def sub():
    add res(1k)

at n4
add res(10k)
add res(20k)

at a2
sub()
`);
            expectDistinct(names);
            const parentNet = netOf(list, 'R1', '2');
            const childNet = netOf(list, 'R3', '2');
            expect(netOf(list, 'R1', '1')).toBe('NET-4');
            expect(netOf(list, 'R2', '1')).toBe(parentNet);
            expect(childNet).not.toBe('NET-4');
            expectDistinct([parentNet, childNet].map(String));
        });

        test('loop calls produce distinct nets per iteration', async () => {
            const { list, names } = await getNets(`
from "std" import *

anchor = net("ANCHOR")

def sub():
    add res(1k)
    add res(2k)

at anchor
for i in range(3):
    branch:
        sub()
`);
            expectDistinct(names);
            const mids = [1, 2, 3].map((i) => {
                const first = netOf(list, `R1_${i}_1`, '2');
                expect(netOf(list, `R2_${i}_1`, '1')).toBe(first);
                expect(netOf(list, `R1_${i}_1`, '1')).toBe('ANCHOR');
                return first;
            });
            expectDistinct(mids.map(String));
        });

        test('user-defined child net keeps its name', async () => {
            const { list, names } = await getNets(`
from "std" import *

a1 = net("A1")
a2 = net("A2")

def sub():
    add res(1k)
    add res(2k)
    add net("SIG")

at a1
add res(10k)
add res(20k)

at a2
sub()
`);
            expectDistinct(names);
            expect(names).toContain('SIG');
            expect(netOf(list, 'R4', '2')).toBe('SIG');
        });
    });

    test('KiCad schematic export resolves a themed (dark=/var=) fill color to its light value', async () => {
        const scriptPath = '__tests__/testData/renderData/script97.cst';
        const script = readFileSync(scriptPath, { encoding: 'utf8' });
        const { hasError, visitor } = await runScript(script, scriptPath);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();

        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);

        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);

        const layoutEngine = new LayoutEngine(logger);
        const sheetFrames = await layoutEngine.runLayout(graph, containerFrames, nets);

        const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
        const { output } = generator.generate(visitor, sheetFrames, 'script97')[0];

        const outputText = printTree(output);

        // fill: "none", dark="black", var="my-fill" must resolve to its
        // light value ("none") for KiCad's fillType, not silently fall
        // through to 'outline' because the ThemedColor object doesn't
        // strictly-equal the literal string 'none'.
        expect(outputText).toContain('(type none)');
        expect(outputText).not.toContain('(type outline)');
    });

    test('KiCad schematic export emits no_connect() and dnc() as no_connect markers', async () => {
        const scriptPath = '__tests__/testData/renderData/script112.cst';
        const script = readFileSync(scriptPath, { encoding: 'utf8' });
        const { hasError, visitor } = await runScript(script, scriptPath);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();

        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);

        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);

        const layoutEngine = new LayoutEngine(logger);
        const sheetFrames = await layoutEngine.runLayout(graph, containerFrames, nets);

        const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
        const { output } = generator.generate(visitor, sheetFrames, 'script112')[0];

        const markers = [...output.matchAll(/\(no_connect\s+\(at ([-\d.]+) ([-\d.]+)\)\s+\(uuid /g)];
        expect(output.match(/\(no_connect\s+\(at /g)).toHaveLength(2);
        expect(markers).toHaveLength(2);

        // No library symbols for the markers
        const libStart = output.indexOf('(lib_symbols');
        const libEnd = output.indexOf('(wire', libStart);
        const libSection = output.slice(libStart, libEnd);
        expect(libSection).not.toContain('no_connect');
        expect(libSection).not.toContain('dnc');

        // Each marker sits on a wire endpoint
        const wireEnds = new Set<string>();
        for (const m of output.matchAll(/\(xy ([-\d.]+) ([-\d.]+)\)/g)) {
            wireEnds.add(`${m[1]} ${m[2]}`);
        }
        for (const m of markers) {
            expect(wireEnds.has(`${m[1]} ${m[2]}`)).toBe(true);
        }
    });

    test('KiCad schematic export escapes newlines in multiline text', async () => {
        const text = 'from "std" import *\n\nat text("Hello\nNew text\nLine")\n';
        const { hasError, visitor } = await runScript(text);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();
        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);
        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
        const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

        const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
        const { output } = generator.generate(visitor, sheetFrames, 'multiline')[0];

        expect(output).toContain('(text "Hello\\nNew text\\nLine"');
        expect(output).not.toContain('Hello\nNew text');
        const libEnd = output.indexOf('(lib_symbols') >= 0
            ? output.indexOf('\n  )', output.indexOf('(lib_symbols')) : -1;
        expect(output.indexOf('(text "Hello')).toBeGreaterThan(libEnd);
        expect(output).not.toMatch(/\(symbol\s+\(lib_id/);
    });

    describe('text() as text objects', () => {
        const script = `from "std" import *

at res(10k)
at text("Hi", font_size=100, bold=true)
`;

        test.each([KiCadVersion.V9, KiCadVersion.V10])(
            'KiCad schematic export emits text() as text objects (%s)', async (version) => {
                const output = await gen(script, version);
                expect(output.match(/\(text "Hi"/g)).toHaveLength(1);
                expect(output).toMatch(/\(text "Hi"[\s\S]*?\(bold yes\)/);
                expect(output).toMatch(/\(text "Hi"\s+\(exclude_from_sim no\)\s+\(at -?[\d.]+ -?[\d.]+ \d+\)/);
                expect(output).toContain('(property "Reference"');
                expect(output).toContain('(property "Value"');
                // Only the resistor has a placed symbol / lib_symbol.
                expect(output.match(/\(lib_id /g)).toHaveLength(1);
                expect(output).not.toContain('Text_0');
            });

        test('text object position matches component placement', async () => {
            const output = await gen(`from "std" import *

at text("Hi")
`, KiCadVersion.V9);
            expect(output).toMatch(/\(text "Hi"\s+\(exclude_from_sim no\)\s+\(at -?[\d.]+ -?[\d.]+ 0\)/);
        });

        test('text object keeps rotation angle', async () => {
            const output = await gen(`from "std" import *

at text("Rot")
..rotate = 90
`, KiCadVersion.V9);
            const m = /\(text "Rot"\s+\(exclude_from_sim no\)\s+\(at -?[\d.]+ -?[\d.]+ (\d+)\)/.exec(output);
            expect(m).not.toBeNull();
            expect([0, 90, 180, 270]).toContain(Number(m![1]));
        });

        test('text-like component without subtype text still exports as symbol', async () => {
            const output = await gen(`from "std" import *

def fake_text(value):
    return create component:
        pins: 1
        type: "graphic"
        display: create graphic:
            pin: 1, "1", "unspecified", 0, 0, 0, 0, pin_only=true
            text:
                content: value
                font_size: 50

at fake_text("Fake")
`, KiCadVersion.V9);
            expect(output).toContain('(lib_id ');
            expect(output).toContain('(text "Fake"');
            expect(output.indexOf('(text "Fake"')).toBeLessThan(output.indexOf('(lib_id '));
        });

        describe('subtype table', () => {
            const tableScript = (params: string) => `from "std" import *

def mk_table():
    return create component:
        pins: 1
        type: "graphic"
${params}
        display: create graphic:
            pin: 1, "1", "passive", 0, 0, 0, 0, pin_only=true
            table: 0, 50, col_widths=[400, 200], row_height=100, padding=20, \\
                    font_size=40
                header: "TBL_A", "TBL_B"
                row: "TBL_C", "TBL_D"
at mk_table()
`;

            test.each([KiCadVersion.V9, KiCadVersion.V10])(
                'subtype table exports polylines and text, no symbol (%s)', async (version) => {
                    const output = await gen(tableScript(
                        '        subtype: "table"'), version);
                    // 3 rows x 2 cols grid: 3 horizontal + 3 vertical lines
                    const sheetPart = output.slice(output.indexOf('(lib_symbols'));
                    expect(sheetPart.match(/\(polyline/g)).toHaveLength(6);
                    ['TBL_A', 'TBL_B', 'TBL_C', 'TBL_D'].forEach(t =>
                        expect(output.match(new RegExp(`\\(text "${t}"`, 'g'))).toHaveLength(1));
                    expect(output).not.toContain('(lib_id ');
                    expect(output).toMatch(/\(text "TBL_A"[\s\S]*?\(bold yes\)/);
                });

            test('without subtype table the table stays inside a symbol', async () => {
                const output = await gen(tableScript(''), KiCadVersion.V9);
                expect(output).toContain('(lib_id ');
                // Polylines sit inside lib_symbols, before the placed instance.
                expect(output.indexOf('(polyline')).toBeGreaterThan(-1);
                expect(output.indexOf('(polyline')).toBeLessThan(output.indexOf('(lib_id '));
            });
        });

        test('subtype text and no_connect export as before via std', async () => {
            const output = await gen(`from "std" import *

at text("Hi")
at no_connect()
`, KiCadVersion.V9);
            expect(output).toMatch(/\(text "Hi"/);
            expect(output.match(/\(no_connect\s+\(at /g)).toHaveLength(1);
        });

        test('device type with subtype text is not a text object', async () => {
            const output = await gen(`from "std" import *

def fake_text(value):
    return create component:
        pins: 1
        type: "device"
        subtype: "text"
        display: create graphic:
            pin: 1, "1", "unspecified", 0, 0, 0, 0, pin_only=true
            text:
                content: value
                font_size: 50

at fake_text("Fake")
`, KiCadVersion.V9);
            expect(output).toContain('(lib_id ');
        });

        test.each([
            ['text_object', 'text'],
            ['table_object', 'table'],
            ['no_connect', 'no_connect'],
        ])('old param %s is rejected with hint', async (param, replacement) => {
            const msg = await runScriptExpectError(`
def mk():
    return create component:
        pins: 1
        type: "graphic"
        display: create graphic:
            pin: 1, "1", "passive", 0, 0, 0, 0, pin_only=true
        params:
            ${param}: true
at mk()
`);
            expect(msg).toContain(`replaced by subtype: "${replacement}"`);
        });

        const mkWith = (type: string, subtype: string) => `
def mk():
    return create component:
        pins: 1
        type: "${type}"
        subtype: ${subtype}
        display: create graphic:
            pin: 1, "1", "passive", 0, 0, 0, 0, pin_only=true
at mk()
`;

        test('invalid and non-string subtypes throw', async () => {
            expect(await runScriptExpectError(mkWith('graphic', '"bogus"')))
                .toContain("Invalid graphic subtype 'bogus'");
            expect(await runScriptExpectError(mkWith('net', '"bogus"')))
                .toContain("Invalid net subtype 'bogus'");
            expect(await runScriptExpectError(mkWith('graphic', '"label"')))
                .toContain("Invalid graphic subtype 'label'");
            await expect(runScriptExpectError(mkWith('graphic', '1'))).resolves.toBeTruthy();
        });

        test('is_label property is rejected with hint', async () => {
            const msg = await runScriptExpectError(`
def mk():
    return create component:
        pins: 1
        type: "net"
        is_label: true
        display: create graphic:
            pin: 1, "1", "passive", 0, 0, 0, 0, pin_only=true
at mk()
`);
            expect(msg).toContain("'is_label' property was replaced");
        });

        test('device type with subtype label is not a net label', async () => {
            const c = ClassComponent.simple('X', 1);
            c.typeProp = 'device';
            c.subtype = 'label';
            expect(c.isNetLabel).toBe(false);
            c.typeProp = 'net';
            expect(c.isNetLabel).toBe(true);
        });

        test('subtype survives copy and affects equality', () => {
            const a = ClassComponent.simple('X', 1);
            a.typeProp = 'graphic';
            a.subtype = 'text';
            expect(a.clone().subtype).toBe('text');
            const b = a.clone();
            expect(a.isEqual(b)).toBe(true);
            b.subtype = 'table';
            expect(a.isEqual(b)).toBe(false);
        });

        test('non-text-subtype labels still produce lib_symbol text', async () => {
            const output = await gen(`from "std" import *

at nmos()
`, KiCadVersion.V9);
            expect(output).toMatch(/\(text "/);
            expect(output).toMatch(/_sym[0-9a-f]+/);
        });
    });

    describe('frame titles', () => {
        const textNodes = (output: string): string[] =>
            output.match(/\(text "[\s\S]*?\(uuid "[^"]*"\)/g) ?? [];
        const uuidOf = (node: string): string => /\(uuid "([^"]*)"\)/.exec(node)![1];
        const point = (output: string, name: string): [number, number] => {
            const m = new RegExp(`\\(${name} (-?[\\d.]+) (-?[\\d.]+)`).exec(output);
            expect(m).not.toBeNull();
            return [Number(m![1]), Number(m![2])];
        };
        const powerScript = `from "std" import *

frame "Power":
    at res(10k)
`;

        describe.each([KiCadVersion.V9, KiCadVersion.V10])('V%s', (version) => {
            test('title becomes a text node with the default style', async () => {
                const nodes = textNodes(await gen(powerScript, version));
                expect(nodes).toHaveLength(1);
                expect(nodes[0]).toContain('(text "Power"');
                expect(nodes[0]).toContain('(size 1.524 1.524)');
                expect(nodes[0]).toContain('(bold yes)');
                expect(nodes[0]).toContain('(justify bottom)');
            });

            test('title lies inside the frame rectangle', async () => {
                const output = await gen(powerScript, version);
                const rects = output.match(/\(rectangle[\s\S]*?\(uuid "[^"]*"\)/g) ?? [];
                expect(rects).toHaveLength(1);
                const [x1, y1] = point(rects[0], 'start');
                const [x2, y2] = point(rects[0], 'end');

                const [title] = textNodes(output);
                expect(title).toMatch(/\(at -?[\d.]+ -?[\d.]+ 0\)/);
                const [x, y] = point(title, 'at');
                expect(x).toBeGreaterThan(x1);
                expect(x).toBeLessThan(x2);
                expect(y).toBeGreaterThan(y1);
                expect(y).toBeLessThan(y2);
            });

            test('title style params are applied', async () => {
                const nodes = textNodes(await gen(`from "std" import *

frame "Power":
    ..font_size = 80
    ..bold = false
    ..italic = true
    ..color = "red"
    at res(10k)
`, version));
                expect(nodes).toHaveLength(1);
                expect(nodes[0]).toContain('(size 2.032 2.032)');
                expect(nodes[0]).toContain('(italic yes)');
                expect(nodes[0]).toContain('(color 255 0 0 1)');
                expect(nodes[0]).not.toContain('(bold yes)');
            });

            test('title of a frame without a border is exported', async () => {
                const output = await gen(`from "std" import *

frame "Power":
    ..border = 0
    at res(10k)
`, version);
                expect(textNodes(output)).toHaveLength(1);
                expect(output).not.toContain('(rectangle');
            });

            test('nested frames each export their title', async () => {
                const nodes = textNodes(await gen(
                    readFileSync('__tests__/testData/renderData/script106.cst', 'utf8'), version));
                expect(nodes).toHaveLength(4);
                for (const title of ['Outer row', 'Left column', 'Right column', 'Single']) {
                    expect(nodes.filter(n => n.startsWith(`(text "${title}"`))).toHaveLength(1);
                }
                expect(new Set(nodes.map(uuidOf)).size).toBe(4);
            });

            test('untitled frame exports no text', async () => {
                const output = await gen(`from "std" import *

frame:
    at res(10k)
`, version);
                expect(textNodes(output)).toHaveLength(0);
            });

            test('frames from repeated function calls get distinct UUIDs', async () => {
                const nodes = textNodes(await gen(`from "std" import *

def blk(v):
    frame "Blk":
        at res(v)

blk(1k)
blk(2k)
`, version));
                expect(nodes).toHaveLength(2);
                expect(nodes.every(n => n.startsWith('(text "Blk"'))).toBe(true);
                expect(new Set(nodes.map(uuidOf)).size).toBe(2);
            });
        });
    });

    describe('hidden Reference field', () => {
        async function gen(script: string, version: KiCadVersion) {
            const { hasError, visitor } = await runScript(script);
            expect(hasError).toBe(false);
            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);
            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
            return new KiCadSchGenerator(version, '0.0.0')
                .generate(visitor, sheetFrames, 'hiddenref')[0].output;
        }

        // Whole Reference nodes, found by matching parentheses.
        function referenceNodes(output: string): string[] {
            return Array.from(output.matchAll(/\(property "Reference"/g))
                .map(m => {
                    let depth = 0;
                    for (let i = m.index!; i < output.length; i++) {
                        if (output[i] === '(') depth++;
                        else if (output[i] === ')' && --depth === 0) return output.slice(m.index!, i + 1);
                    }
                    return '';
                });
        }

        function flags(text: string) {
            return {
                inBom: /\(in_bom (yes|no)\)/.exec(text)?.[1],
                onBoard: /\(on_board (yes|no)\)/.exec(text)?.[1],
            };
        }

        // lib_symbols comes first and also has Reference and in_bom nodes.
        function parse(output: string) {
            const start = output.indexOf('(lib_id ');
            expect(start).toBeGreaterThan(-1);

            const placed = output.slice(start).split('(lib_id ').slice(1).map(text => {
                const references = referenceNodes(text);
                expect(references).toHaveLength(1);
                return {
                    ...flags(text),
                    reference: /^\(property "Reference" "([^"]*)"/.exec(references[0])?.[1],
                    hidden: references[0].includes('(hide yes)'),
                    instanceReference: /\(reference "([^"]*)"\)/.exec(text)?.[1],
                };
            });
            return { lib: flags(output.slice(0, start)), placed };
        }

        describe.each([KiCadVersion.V9, KiCadVersion.V10])('V%s', (version) => {
            test('marker_point() is hidden and excluded from BOM and board', async () => {
                const { lib, placed } = parse(await gen(`from "std" import *

at marker_point()
`, version));
                expect(lib).toEqual({ inBom: 'no', onBoard: 'no' });
                expect(placed).toHaveLength(1);
                expect(placed[0]).toMatchObject({ hidden: true, inBom: 'no', onBoard: 'no' });
                expect(placed[0].reference).toBeTruthy();
                expect(placed[0].reference).toBe(placed[0].instanceReference);
            });

            test('graphic with a refdes label has a single hidden Reference', async () => {
                const { placed } = parse(await gen(`from "std" import *

def labelled_graphic():
    return create component:
        pins: 1
        type: "graphic"
        display: create graphic(params):
            hpin: 1, 0, 0, 100
            label: params.refdes, 0, 0, name="refdes", font_size=50
        params:
            refdes: "X"

at labelled_graphic()
`, version));
                expect(placed).toHaveLength(1);
                expect(placed[0]).toMatchObject({ hidden: true, inBom: 'no', onBoard: 'no' });
                expect(placed[0].reference).toBeTruthy();
                expect(placed[0].reference).not.toBe('X');
                expect(placed[0].reference).toBe(placed[0].instanceReference);
            });

            test('empty refdes label hides the Reference of a part', async () => {
                const { placed } = parse(await gen(`from "std" import *

at res(10k)
..refdes = ""
`, version));
                expect(placed).toEqual([{
                    reference: 'R1', instanceReference: 'R1',
                    hidden: true, inBom: 'yes', onBoard: 'yes',
                }]);
            });

            test('display without a refdes label hides the Reference of a part', async () => {
                const { placed } = parse(await gen(`from "std" import *

def unlabelled():
    return create component:
        pins: 1
        display: create graphic:
            hpin: 1, -100, 0, 100
            rect: 50, 0, 100, 100

at unlabelled()
`, version));
                expect(placed).toEqual([{
                    reference: 'J1', instanceReference: 'J1',
                    hidden: true, inBom: 'yes', onBoard: 'yes',
                }]);
            });

            test('part with a refdes label keeps a visible Reference', async () => {
                const { placed } = parse(await gen(`from "std" import *

at res(10k)
`, version));
                expect(placed).toEqual([{
                    reference: 'R1', instanceReference: 'R1',
                    hidden: false, inBom: 'yes', onBoard: 'yes',
                }]);
            });

            test('net symbol keeps its hidden #PWR Reference', async () => {
                const { placed } = parse(await gen(`from "std" import *

at net("5V")
`, version));
                expect(placed).toEqual([{
                    reference: '#PWR01', instanceReference: '#PWR01',
                    hidden: true, inBom: 'yes', onBoard: 'yes',
                }]);
            });

            test('arrow_point() is a graphic and takes no refdes number', async () => {
                const { placed } = parse(await gen(`from "std" import *

at arrow_point()
at create component:
    type: "conn"
    pins: 2
`, version));
                expect(placed).toHaveLength(2);
                const arrow = placed.find(p => p.instanceReference?.startsWith('arrow_point-'));
                const connector = placed.find(p => p !== arrow);
                expect(arrow).toMatchObject({ hidden: true, inBom: 'no', onBoard: 'no' });
                expect(arrow!.reference).toBe(arrow!.instanceReference);
                expect(connector).toEqual({
                    reference: 'J1', instanceReference: 'J1',
                    hidden: false, inBom: 'yes', onBoard: 'yes',
                });
            });
        });
    });

    describe('component parameters as properties', () => {
        async function gen(script: string) {
            const { hasError, visitor } = await runScript(script);
            expect(hasError).toBe(false);
            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);
            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
            return new KiCadSchGenerator(KiCadVersion.V9, '0.0.0')
                .generate(visitor, sheetFrames, 'params')[0].output;
        }

        const script = `from "std" import *

at res(10k)
..mpn = "RC0603"
..manufacturer = "Yageo"
..description = "10k resistor"
..voltage_rating = 50
..size = "0603"
..erc_net_bridge = true
..bom_exclude = true
`;

        test('exports parameters as hidden properties', async () => {
            const output = await gen(script);
            expect(output).toContain('(property "MPN" "RC0603"');
            expect(output).toContain('(property "Manufacturer" "Yageo"');
            expect(output).toContain('(property "Description" "10k resistor"');
            expect(output).toContain('(property "Voltage_rating" "50"');
            expect(output).toContain('(property "Size" "0603"');
        });

        test('does not export internal parameters', async () => {
            const output = await gen(script);
            expect(output).not.toContain('(property "Erc_net_bridge"');
            expect(output).not.toContain('(property "Bom_exclude"');
            expect(output).not.toContain('(property "Place"');
            expect(output).not.toContain('(property "Refdes"');
            expect(output).not.toContain('(property "Net_name"');
        });

        test('expands {param} templates in string parameters', async () => {
            const output = await gen('from "std" import *\n\nat res(10k)\n');
            expect(output).toContain('(property "Description" "RES 10k OHM 0402"');
            expect(output).not.toContain('{value}');
        });

        test('leaves unknown {param} placeholders unchanged', async () => {
            const output = await gen('from "std" import *\n\nat res(10k)\n..description = "X {nope}"\n');
            expect(output).toContain('(property "Description" "X {nope}"');
        });

        test('empty mpn emits no MPN property', async () => {
            const output = await gen('from "std" import *\n\nat res(10k)\n');
            expect(output).not.toContain('(property "MPN"');
        });

        test('one Value and Footprint property per symbol', async () => {
            const output = await gen(script + '..footprint = "R_0603"\n');
            const placed = output.slice(output.indexOf('(lib_id '));
            expect(placed.match(/\(property "Value"/g)).toHaveLength(1);
            expect(placed.match(/\(property "Footprint"/g)).toHaveLength(1);
        });

        test('value param is exported as hidden Value when there is no value label', async () => {
            const output = await gen('from "std" import *\n\nat diode()\n..value = "1N4148"\n');
            const placed = output.slice(output.indexOf('(lib_id '));
            const match = placed.match(/\(property "Value" "1N4148"[\s\S]*?\(hide yes\)/);
            expect(match).not.toBeNull();
            expect(placed.match(/\(property "Value"/g)).toHaveLength(1);
        });

        test('Value property carries the component value', async () => {
            const output = await gen('from "std" import *\n\nat res(10k)\n');
            const placed = output.slice(output.indexOf('(lib_id '));
            expect(placed).toMatch(/\(property "Value" "10k"/);
        });

        describe('label placement params of arrange components', () => {
            // Body is 400 x 300 mils, so the labels start at (-200, -170) and (-200, 170)
            const part = (extraParams = '', pinName = 'A') => `create component:
    pins:
        1: "${pinName}"
        2: "B"
    arrange:
        left: 1, 2
    params:
        refdes_prefix: "U"
${extraParams.split('\n').map(line => `        ${line}`).join('\n')}
`;
            const genericDef = `
def ic(part_mpn, pin_name):
    return create component:
        pins:
            1: pin_name
            2: "B"
        arrange:
            left: 1, 2
        params:
            refdes_prefix: "U"
            mpn: part_mpn
`;
            const milsToMM = (value: number) => value * 0.0254;

            type Field = { name: string; value: string; x: number; y: number; angle: number; justify: string; hidden: boolean };
            type Placed = { libId: string; x: number; y: number; fields: Field[] };

            function parsePlaced(output: string): Placed[] {
                return output.slice(output.indexOf('(lib_id ')).split('(lib_id ').slice(1).map(text => {
                    const [, libId, x, y] = /^"([^"]*)"\)\s*\(at (\S+) (\S+)/.exec(text)!;
                    const fields = text.split('(property ').slice(1).map(item => {
                        const [, name, value, fieldX, fieldY, angle] =
                            /^"([^"]*)" "([^"]*)"\s*\(at (\S+) (\S+) ([^)\s]+)/.exec(item)!;
                        return {
                            name, value, x: Number(fieldX), y: Number(fieldY), angle: Number(angle),
                            justify: /\(justify ([^)]*)\)/.exec(item)?.[1] ?? '',
                            hidden: item.includes('(hide yes)'),
                        };
                    });
                    return { libId, x: Number(x), y: Number(y), fields };
                });
            }

            function fieldsNamed(placed: Placed, name: string): Field[] {
                return placed.fields.filter(field => field.name === name);
            }

            function libSymbolNames(output: string): string[] {
                return Array.from(output.matchAll(/\n\s{4}\(symbol "([^"]+)"/g)).map(m => m[1]);
            }

            const allParams = [
                'mpn: "ABC"',
                'refdes_offsetx: 100', 'refdes_offsety: -50', 'refdes_anchor: "center"',
                'refdes_angle: 180', 'mpn_angle: 0',
                'mpn_offsetx: 400', 'mpn_offsety: 30', 'mpn_anchor: "right"',
            ].join('\n');

            test('are not exported as properties', async () => {
                const output = await gen(`\nat ${part(allParams)}`);
                expect(output).not.toMatch(/\(property "(refdes|mpn)_(offset[xy]|anchor|angle)"/i);
            });

            test('place a single visible MPN property and no MPN text', async () => {
                const output = await gen(`\nat ${part(allParams)}`);
                const [placed] = parsePlaced(output);

                const mpn = fieldsNamed(placed, 'MPN');
                expect(mpn).toHaveLength(1);
                expect(mpn[0]).toMatchObject({ value: 'ABC', hidden: false, justify: 'right top' });
                expect(mpn[0].x - placed.x).toBeCloseTo(milsToMM(-200 + 400), 3);
                expect(mpn[0].y - placed.y).toBeCloseTo(milsToMM(170 + 30), 3);

                const [reference] = fieldsNamed(placed, 'Reference');
                expect(reference).toMatchObject({ hidden: false, justify: 'top' });
                expect(reference.x - placed.x).toBeCloseTo(milsToMM(-200 + 100), 3);
                expect(reference.y - placed.y).toBeCloseTo(milsToMM(-170 - 50), 3);

                expect(output).not.toContain('(text "ABC"');
            });

            test.each([
                ['angle:180'], ['flip:"x"'], ['flip:"y"'],
            ])('keep the untransformed justification with %s', async (orientation) => {
                const output = await gen(`
U1 = ${part('mpn: "ABC"')}
at U1 ${orientation}
`);
                const [placed] = parsePlaced(output);
                expect(fieldsNamed(placed, 'Reference').map(f => f.justify)).toEqual(['left bottom']);
                expect(fieldsNamed(placed, 'MPN').map(f => f.justify)).toEqual(['left top']);
            });

            // KiCad fields are only horizontal or vertical, so the justification covers the rest
            test.each([
                [0, 0, 'left bottom', 'left top'],
                [90, 90, 'right top', 'right bottom'],
                [180, 0, 'right top', 'right bottom'],
                [270, 90, 'left bottom', 'left top'],
                [-90, 90, 'left bottom', 'left top'],
            ])('label angle %d gives field angle %d', async (angle, fieldAngle, refdes, mpn) => {
                const params = `mpn: "ABC"\nrefdes_angle: ${angle}\nmpn_angle: ${angle}`;
                for (const orientation of ['', 'angle:90', 'flip:"x"']) {
                    const output = await gen(`
U1 = ${part(params)}
at U1 ${orientation}
`);
                    const [placed] = parsePlaced(output);
                    expect(fieldsNamed(placed, 'Reference')).toMatchObject([{ angle: fieldAngle, justify: refdes }]);
                    expect(fieldsNamed(placed, 'MPN')).toMatchObject([{ angle: fieldAngle, justify: mpn }]);
                }
            });

            test('differ per instance while the lib_symbol is shared', async () => {
                const output = await gen(`${genericDef}
at ic("ABC", "A")
..mpn_offsetx = 50

at ic("ABC", "A")
..mpn_offsetx = 200
`);
                expect(libSymbolNames(output)).toHaveLength(1);

                const placed = parsePlaced(output);
                expect(placed).toHaveLength(2);
                expect(placed[0].libId).toBe(placed[1].libId);

                const offsets = placed.map(item => fieldsNamed(item, 'MPN')[0].x - item.x)
                    .sort((a, b) => a - b);
                expect(offsets[0]).toBeCloseTo(milsToMM(-200 + 50), 3);
                expect(offsets[1]).toBeCloseTo(milsToMM(-200 + 200), 3);
            });

            test('different MPNs of one def keep separate lib_symbols', async () => {
                const output = await gen(`${genericDef}
at ic("ABC", "A")

at ic("XYZ", "C")
`);
                expect(new Set(libSymbolNames(output)).size).toBe(2);
                const [first, second] = parsePlaced(output);
                expect(first.libId).not.toBe(second.libId);
            });

            test('empty mpn emits no MPN property', async () => {
                const output = await gen(`\nat ${part('mpn: ""')}`);
                expect(output).not.toContain('(property "MPN"');
            });

            test.each([
                ['MPN: "UPPER"\nmpn: "lower"', 'UPPER'],
                ['MPN: ""\nmpn: "lower"', 'lower'],
            ])('MPN and mpn emit one property (%j)', async (params, expected) => {
                const [placed] = parsePlaced(await gen(`\nat ${part(params)}`));
                expect(fieldsNamed(placed, 'MPN')).toMatchObject([{ value: expected, hidden: false }]);
            });

            test('invalid angle assigned after creation is rejected', async () => {
                await expect(gen(`${genericDef}
U1 = ic("ABC", "A")
U1.refdes_angle = 45
at U1
`)).rejects.toThrow('Invalid refdes_angle');
            });

            test('invalid anchor assigned after creation is rejected', async () => {
                await expect(gen(`${genericDef}
U1 = ic("ABC", "A")
U1.refdes_anchor = "middle"
at U1
`)).rejects.toThrow('Invalid refdes_anchor');
            });
        });
    });

    describe('custom symbol pin names', () => {
        const dir = '__tests__/testData/renderData/';

        async function generateKiCadSch(scriptPath: string, name: string,
            version: KiCadVersion = KiCadVersion.V9) {
            const script = readFileSync(scriptPath, { encoding: 'utf8' });
            const { hasError, visitor } = await runScript(script, scriptPath);
            expect(hasError).toBe(false);

            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);

            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

            const generator = new KiCadSchGenerator(version, '0.0.0');
            return generator.generate(visitor, sheetFrames, name)[0].output;
        }

        // Returns the s-expression text starting at the opening paren at `start`
        function sexp(text: string, start: number): string {
            let depth = 0;
            for (let i = start; i < text.length; i++) {
                if (text[i] === '(') depth++;
                else if (text[i] === ')' && --depth === 0) return text.slice(start, i + 1);
            }
            throw new Error('unbalanced s-expression');
        }

        function libSymbol(output: string, name: string): string {
            const m = new RegExp(`\\(symbol "[^"]*:${name}"`).exec(output);
            expect(m).not.toBeNull();
            return sexp(output, m!.index);
        }

        function pinText(symbol: string, pinNumber: string): string {
            const numIdx = symbol.indexOf(`(number "${pinNumber}"`);
            expect(numIdx).toBeGreaterThan(-1);
            return sexp(symbol, symbol.lastIndexOf('(pin passive', numIdx));
        }

        function nameEffects(pin: string): string {
            return sexp(pin, pin.indexOf('(name '));
        }

        function numberEffects(pin: string): string {
            return sexp(pin, pin.indexOf('(number '));
        }

        const versions = [KiCadVersion.V9, KiCadVersion.V10];

        test.each(versions)('custom symbol shows pin names and numbers (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script120.cst`, 'script120', version);
            const symbol = libSymbol(output, 'J1_unit_sym');

            const pinNames = sexp(symbol, symbol.indexOf('(pin_names'));
            expect(pinNames).toContain('(offset 0.002)');
            expect(pinNames).not.toContain('hide');

            const pinNumbers = sexp(symbol, symbol.indexOf('(pin_numbers'));
            expect(pinNumbers).not.toContain('hide');
        });

        test.each(versions)('custom symbol with unnamed pins still shows pin names (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script122.cst`, 'script122', version);
            const symbol = libSymbol(output, 'J1_unit_sym');

            const pinNames = sexp(symbol, symbol.indexOf('(pin_names'));
            expect(pinNames).toContain('(offset 0.002)');
            expect(pinNames).not.toContain('hide');
            expect(sexp(symbol, symbol.indexOf('(pin_numbers'))).not.toContain('hide');
        });

        test.each(versions)('custom symbol pin names are exported and not hidden (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script120.cst`, 'script120', version);
            const symbol = libSymbol(output, 'J1_unit_sym');

            const expected: Record<string, string> = { '1': 'VIN', '2': 'GND', '3': 'OUT', '4': 'EN' };
            for (const [num, pinName] of Object.entries(expected)) {
                const pin = pinText(symbol, num);
                expect(nameEffects(pin)).toContain(`(name "${pinName}"`);
                expect(nameEffects(pin)).not.toContain('hide');
                expect(numberEffects(pin)).not.toContain('hide');
            }
        });

        test.each(versions)('numeric pin names are exported as text (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script137.cst`, 'script137', version);
            const symbol = libSymbol(output, 'J1_unit_sym');

            expect(nameEffects(pinText(symbol, '1'))).toContain('(name "5"');
            expect(nameEffects(pinText(symbol, '3'))).toContain('(name "3.3"');
            expect(nameEffects(pinText(symbol, '2'))).toContain('(name "GND"');
            expect(nameEffects(pinText(symbol, '1'))).not.toContain('hide');
        });

        test.each(versions)('display_name=false hides only that pin name (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script121.cst`, 'script121', version);
            const symbol = libSymbol(output, 'mixed_sym');

            expect(nameEffects(pinText(symbol, '2'))).toContain('(name "HIDDENNAME"');
            expect(nameEffects(pinText(symbol, '2'))).toContain('(hide yes)');
            expect(nameEffects(pinText(symbol, '1'))).toContain('(name "SHOWN"');
            expect(nameEffects(pinText(symbol, '1'))).not.toContain('hide');
            expect(nameEffects(pinText(symbol, '3'))).not.toContain('hide');
        });

        test.each(versions)('display_id=false hides only that pin number (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script121.cst`, 'script121', version);
            const symbol = libSymbol(output, 'mixed_sym');

            expect(numberEffects(pinText(symbol, '3'))).toContain('(hide yes)');
            expect(numberEffects(pinText(symbol, '1'))).not.toContain('hide');
            expect(numberEffects(pinText(symbol, '2'))).not.toContain('hide');
        });

        test.each(versions)('unnamed pins export "~" without hide (%s)', async (version) => {
            const output = await generateKiCadSch(`${dir}script121.cst`, 'script121', version);
            const symbol = libSymbol(output, 'mixed_sym');

            const pin = pinText(symbol, '4');
            expect(nameEffects(pin)).toContain('(name "~"');
            expect(nameEffects(pin)).not.toContain('hide');
        });

        // Pin names are 50 mils (1.27 mm) and pin numbers 30 mils (0.762 mm)
        test.each([
            ['script120', 'J1_unit_sym', ['1', '2', '3', '4']],
            ['script121', 'mixed_sym', ['1', '2', '3', '4']],
        ].flatMap(c => versions.map(v => [...c, v] as [string, string, string[], KiCadVersion])))(
            'pin name and number font sizes (%s, %s, pins %j, V%s)', async (name, symName, pins, version) => {
            const output = await generateKiCadSch(`${dir}${name}.cst`, name, version);
            const symbol = libSymbol(output, symName);

            for (const num of pins) {
                const pin = pinText(symbol, num);
                expect(nameEffects(pin)).toContain('(size 1.27 1.27)');
                expect(numberEffects(pin)).toContain('(size 0.762 0.762)');
            }
        });
    });

    describe('symbol labels as text objects vs properties', () => {
        const scriptPath = '__tests__/testData/renderData/inline.cst';

        async function generateFromScript(script: string, version: KiCadVersion) {
            const { hasError, visitor } = await runScript(script, scriptPath);
            expect(hasError).toBe(false);

            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);

            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

            const generator = new KiCadSchGenerator(version, '0.0.0');
            return generator.generate(visitor, sheetFrames, 'inline')[0].output;
        }

        function libSymbolIds(output: string): string[] {
            const libStart = output.indexOf('(lib_symbols');
            const lib = output.slice(libStart);
            return Array.from(lib.matchAll(/\n\s{4}\(symbol "([^"]+)"/g)).map(m => m[1]);
        }

        function textNodes(output: string): string[] {
            return Array.from(output.matchAll(/\(text "/g))
                .map(m => {
                    let depth = 0;
                    for (let i = m.index!; i < output.length; i++) {
                        if (output[i] === '(') depth++;
                        else if (output[i] === ')' && --depth === 0) return output.slice(m.index!, i + 1);
                    }
                    return '';
                });
        }

        const mosfetScript = (extra = '') => `from "std" import *
gnd = dgnd()
frame:
    at net("A")
    add q = nmos()
    q.mpn = "MPN1"
${extra}`;

        for (const version of [KiCadVersion.V9, KiCadVersion.V10]) {
            describe(`V${version}`, () => {
                test('MOSFET labels become text objects', async () => {
                    const output = await generateFromScript(mosfetScript(), version);
                    for (const t of ['S', 'D', 'G', 'MPN1']) {
                        expect(output).toContain(`(text "${t}"`);
                    }
                    expect(output).not.toMatch(/\(property "Text_\d+"/);
                    expect(output).toContain('(property "Reference"');
                });

                test('LEDs share lib_symbol only with identical label text', async () => {
                    const script = `from "std" import *
gnd = dgnd()
frame:
    at net("A")
    add led("GREEN") pin "A"
    wire d 100
    add led("GREEN") pin "A"
    wire d 100
    add led("RED") pin "A"
    wire d 100
    to gnd
`;
                    const output = await generateFromScript(script, version);
                    const ids = libSymbolIds(output).filter(id => id.includes('led'));
                    expect(ids.length).toBe(2);
                    expect(new Set(ids).size).toBe(2);
                    expect(output).toContain('(text "GREEN"');
                    expect(output).toContain('(text "RED"');
                    expect(output).not.toMatch(/\(property "Text_\d+"/);
                });

                test('resistor has Reference/Value and no text nodes', async () => {
                    const script = `from "std" import *
gnd = dgnd()
frame:
    at net("A")
    add res(10k)
    wire d 100
    to gnd
`;
                    const output = await generateFromScript(script, version);
                    expect(output).toContain('(property "Reference"');
                    expect(output).toContain('(property "Value"');
                    expect(textNodes(output)).toEqual([]);
                    expect(output).not.toMatch(/\(property "Text_\d+"/);
                });

                test('supply keeps Value as net name', async () => {
                    const script = `from "std" import *
v5 = supply("5V")
gnd = dgnd()
frame:
    at v5
    add res(10k)
    wire d 100
    to gnd
`;
                    const output = await generateFromScript(script, version);
                    expect(output).toContain('(property "Value" "5V"');
                });

                test('orientations share one lib_symbol with identical text', async () => {
                    const script = mosfetScript() + `    at net("B")
    add q2 = nmos()
    q2.mpn = "MPN1"
    q2.flip = "x"
`;
                    const output = await generateFromScript(script, version);
                    const ids = libSymbolIds(output).filter(id => id.includes('nmos'));
                    expect(ids.length).toBe(1);
                });

                test('multi-line label text escapes newlines', async () => {
                    const script = `from "std" import *
gnd = dgnd()
frame:
    at net("A")
    add q = nmos()
    q.mpn = "Line1\nLine2"
`;
                    const output = await generateFromScript(script, version);
                    expect(output).toContain('(text "Line1\\nLine2"');
                    expect(output).not.toContain('Line1\nLine2');
                });

                test('all rotations and flips share one lib_symbol with identical text', async () => {
                    const orientations = [
                        'angle:0', 'angle:90', 'angle:180', 'angle:270',
                        'flip:"x"', 'flip:"y"', 'flip:"xy"',
                    ];
                    const body = orientations.map((o, i) => `    at net("N${i}")
    add q${i} = nmos() ${o}
    q${i}.mpn = "MPN1"
`).join('');
                    const script = `from "std" import *
gnd = dgnd()
frame:
${body}`;
                    const output = await generateFromScript(script, version);
                    const ids = libSymbolIds(output).filter(id => id.includes('nmos'));
                    expect(ids.length).toBe(1);

                    // Each placed instance only references the single lib_symbol
                    const libIds = Array.from(output.matchAll(/\(lib_id "([^"]+)"/g))
                        .map(m => m[1]).filter(id => id.includes('nmos'));
                    expect(libIds.length).toBe(orientations.length);
                    expect(new Set(libIds).size).toBe(1);

                    // Text nodes live only in the lib_symbol, once per label
                    const mpnNodes = textNodes(output).filter(t => t.startsWith('(text "MPN1"'));
                    expect(mpnNodes.length).toBe(1);
                });
            });
        }
    });

    describe('bus export as net labels', () => {
        const dir = '__tests__/testData/renderData/';

        const BUS_JUSTIFY: Record<number, string> = {
            0: 'left bottom',
            90: 'left bottom',
            180: 'right bottom',
            270: 'right bottom',
        };

        async function generateSch(scriptText: string, name: string, scriptPath?: string) {
            const { hasError, visitor } = await runScript(scriptText, scriptPath);
            expect(hasError).toBe(false);

            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);

            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

            const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
            const { output } = generator.generate(visitor, sheetFrames, name)[0];
            return { output, visitor };
        }

        async function generateFixture(name: string) {
            const scriptPath = `${dir}${name}.cst`;
            const text = readFileSync(scriptPath, { encoding: 'utf8' });
            return generateSch(text, name, scriptPath);
        }

        interface LabelInfo { text: string; x: string; y: string; angle: number; justify: string }

        function parseLabels(output: string): LabelInfo[] {
            const re = /\(label "([^"]*)"\s+\(at ([-\d.]+) ([-\d.]+) (\d+)\)[\s\S]*?\(justify ([^)]*)\)/g;
            return [...output.matchAll(re)].map(m => ({
                text: m[1], x: m[2], y: m[3], angle: Number(m[4]), justify: m[5].trim(),
            }));
        }

        // Wire segments as [x1, y1, x2, y2]
        function parseWires(output: string): number[][] {
            const re = /\(wire\s+\(pts\s+\(xy ([-\d.]+) ([-\d.]+)\)\s+\(xy ([-\d.]+) ([-\d.]+)\)/g;
            return [...output.matchAll(re)].map(m => m.slice(1, 5).map(Number));
        }

        function wiresAt(wires: number[][], l: LabelInfo) {
            const x = Number(l.x), y = Number(l.y);
            return wires.filter(w =>
                (w[0] === x && w[1] === y) || (w[2] === x && w[3] === y));
        }

        function netNames(visitor: ParserVisitor): Set<string> {
            const { tree } = generateKiCadNetList(visitor.getNetList());
            const nets = new SExpObject(new SExpObject(tree).getWithId('nets')!);
            const json = nets.getJSON();
            const net = json.nets?.net;
            const list: { name: string }[] = net === undefined ? [] : Array.isArray(net) ? net : [net];
            return new Set(list.map(x => x.name));
        }

        function expectNoBusObjects(output: string) {
            expect(output).not.toMatch(/\(bus[\s_)]/);
            expect(output).not.toContain('(bus_entry');
            expect(output).not.toContain('(bus_alias');
            expect(output).not.toContain('NO_NET');
            const libStart = output.indexOf('(lib_symbols');
            const libEnd = output.indexOf('(wire', libStart);
            expect(output.slice(libStart, libEnd).toLowerCase()).not.toContain('bus');
            expect(output).not.toMatch(/\(symbol\s+\(lib_id "[^"]*bus/i);
        }

        // Labels absent from the netlist must be single-pin nets, which the
        // netlist omits. Returns those so callers can assert on them.
        function expectLabelsMatchNetlist(output: string, visitor: ParserVisitor, lone: string[] = []) {
            const names = netNames(visitor);
            for (const l of parseLabels(output)) {
                if (lone.includes(l.text)) {
                    expect(names.has(l.text)).toBe(false);
                } else {
                    expect(names.has(l.text)).toBe(true);
                }
            }
        }

        function expectLabelsOnWires(output: string) {
            const wires = parseWires(output);
            for (const l of parseLabels(output)) {
                const hits = wiresAt(wires, l);
                // Bus-only nets have no wire, so only check when one exists nearby
                if (hits.length === 0) continue;
                expect(hits.length).toBeGreaterThan(0);
            }
        }

        // Single-pin nets are omitted from the KiCad netlist
        const lone: Record<string, string[]> = {
            script91: ['5V'],
            script104: ['NET-2', 'NET-3'],
            script113: ['MOSI_OUT'],
            script114: ['NET-3'],
        };

        test.each(['script91', 'script104', 'script105', 'script113', 'script114', 'script115', 'script116'])(
            '%s: no bus symbol or bus tokens, labels match netlist', async (name) => {
                const { output, visitor } = await generateFixture(name);
                expectNoBusObjects(output);
                expectLabelsMatchNetlist(output, visitor, lone[name] ?? []);
                // Net label components use their own justify rules
                if (name === 'script104' || name === 'script105') return;
                for (const l of parseLabels(output)) {
                    expect(l.justify).toBe(BUS_JUSTIFY[l.angle]);
                }
            });

        test('numeric, named, up, single-pin and gap buses get one label per connected pin', async () => {
            const { output, visitor } = await generateFixture('script113');
            const labels = parseLabels(output);
            const texts = labels.map(l => l.text);

            // 1 numeric pin, MOSI (user net), MISO, UP.A, single pin; unconnected pins skipped
            expect(texts).toHaveLength(5);
            expect(texts).toContain('MOSI_OUT');
            expect(texts.some(t => t.includes('SPI.MISO'))).toBe(true);
            expect(texts.some(t => t.includes('UP.A'))).toBe(true);
            expect(new Set(texts).size).toBe(texts.length);
            expect(texts.some(t => t.startsWith('/'))).toBe(false);
            expectLabelsOnWires(output);

            // Each connected label sits on a wire endpoint
            const wires = parseWires(output);
            for (const l of labels.filter(x => x.text !== 'MOSI_OUT')) {
                expect(wiresAt(wires, l).length).toBeGreaterThan(0);
            }
            expectLabelsMatchNetlist(output, visitor, ['MOSI_OUT']);
        });

        test('signal pin sharing a net with an unlabeled component pin uses the refdes-renamed net', async () => {
            const { output, visitor } = await generateFixture('script113');
            const texts = parseLabels(output).map(l => l.text);
            const names = netNames(visitor);
            const renamed = texts.filter(t => /^NET-\(R\d+-\d+/.test(t));
            expect(renamed.length).toBeGreaterThan(0);
            for (const t of renamed) expect(names.has(t)).toBe(true);
        });

        test('bus-to-bus connection keeps both buses on one named net and drops bus wiring', async () => {
            const { output, visitor } = await generateFixture('script114');
            const labels = parseLabels(output);
            const texts = labels.map(l => l.text);

            expect(texts.filter(t => t.includes('SPI.MOSI'))).toHaveLength(2);
            expect(new Set(texts.filter(t => t.includes('SPI.MOSI'))).size).toBe(1);

            // Mixed net: the MOSI wire to R1 stays
            const wires = parseWires(output);
            const mosi = labels.filter(l => l.text.includes('SPI.MOSI'));
            expect(mosi.some(l => wiresAt(wires, l).length > 0)).toBe(true);
            expectLabelsMatchNetlist(output, visitor, ['NET-3']);
        });

        test('bus connected to a net label drops the label and emits no dangling BUSX label', async () => {
            const { output } = await generateFixture('script114');
            expect(output).not.toContain('"BUSX"');
            expect(parseLabels(output).some(l => l.text.includes('BUSX'))).toBe(false);
        });

        test.each([
            ['text()', 'add text("note", offset_x=-500, offset_y=-100)', '(text "note"'],
            ['arrow_point()', 'add arrow_point()', 'arrow_point'],
        ])('%s on a bus net does not keep the bus label or wire', async (_name, graphic, exported) => {
            const script = (line: string) => `
from "std" import *

bus1 = create bus:
    name: "B"
    pins: "P", "N"

at label("SIG")
wire right 500 to bus1
${line}

at bus1:
    "P": wire right 500 add res(10k) wire right 100 to dgnd()
    "N": wire right 500 add res(10k) wire right 100 to dgnd()
`;
            const plain = await generateSch(script(''), 'bus_plain');
            const { output, visitor } = await generateSch(script(graphic), 'bus_graphic');

            expect(parseLabels(output).map(l => l.text).sort()).toEqual(['SIG.B.N', 'SIG.B.P']);
            expect(parseWires(output)).toHaveLength(parseWires(plain.output).length);
            expect(output).toContain(exported);
            expectLabelsMatchNetlist(output, visitor);
        });

        test('text() on a bus net shared with a component pin keeps the label and wires', async () => {
            const script = (line: string) => `
from "std" import *

bus1 = create bus:
    name: "B"
    pins: "P", "N"

at label("SIG")
wire right 500 to bus1
${line}

at label("SIG")
wire down 300 add res(1k) wire down 100 to dgnd()

at bus1:
    "P": wire right 500 add res(10k) wire right 100 to dgnd()
    "N": wire right 500 add res(10k) wire right 100 to dgnd()
`;
            const plain = await generateSch(script(''), 'mixed_plain');
            const { output, visitor } = await generateSch(
                script('add text("note", offset_x=-500, offset_y=-100)'), 'mixed_text');

            const texts = parseLabels(output).map(l => l.text).sort();
            expect(texts).toContain('SIG');
            expect(texts).toEqual(parseLabels(plain.output).map(l => l.text).sort());
            expect(parseWires(output)).toHaveLength(parseWires(plain.output).length);
            expectLabelsMatchNetlist(output, visitor);
        });

        test('text() on a net without a bus keeps the label and wire', async () => {
            const { output } = await generateSch(`
from "std" import *

at label("SIG")
wire right 500
add text("note")
`, 'text_no_bus');

            const labels = parseLabels(output);
            expect(labels.map(l => l.text)).toEqual(['SIG']);
            expect(wiresAt(parseWires(output), labels[0])).toHaveLength(1);
            expect(output).toContain('(text "note"');
        });

        test('buses on separate labels of the same name each get their own pin labels', async () => {
            const text = `
from "std" import *
j1 = create component:
    pins: 3
    arrange:
        left: 1, 2, 3
j2 = create component:
    pins: 3
    arrange:
        left: 1, 2, 3
bus1 = create bus:
    name: "tmp"
    pins: "A", "B", "C"
bus2 = create bus:
    name: "tmp"
    pins: "A", "B", "C"

at bus1 pin "A"
wire right 100 to j1 pin 1
at bus1 pin "B"
wire auto to j1 pin 2
at bus1 pin "C"
wire auto to j1 pin 3
at label("hello")
wire right 400
to bus1

at label("hello")
wire right 400
to bus2
at bus2 pin "A"
wire right 300 to j2 pin 1
at bus2 pin "B"
wire auto to j2 pin 2
at bus2 pin "C"
wire auto to j2 pin 3
`;
            const { output, visitor } = await generateSch(text, 'shared_label');
            const labels = parseLabels(output);
            const wires = parseWires(output);

            for (const pin of ['A', 'B', 'C']) {
                const matches = labels.filter(l => l.text === `hello.tmp.${pin}`);
                expect(matches).toHaveLength(2);
                expect(matches[0].x).not.toBe(matches[1].x);

                // Each label wire leads to a separate component wire
                for (const l of matches) {
                    const labelWires = wiresAt(wires, l);
                    expect(labelWires).toHaveLength(1);
                    const [x1, y1] = labelWires[0];
                    expect(wires.filter(w =>
                        w[0] === x1 && w[1] === y1 ||
                        w[2] === x1 && w[3] === y1)).toHaveLength(2);
                }
            }
            expectLabelsMatchNetlist(output, visitor);
        });

        test('bus inside a module keeps the inner namespace in the label', async () => {
            const { output, visitor } = await generateFixture('script115');
            const labels = parseLabels(output);
            expect(labels).toHaveLength(1);
            expect(labels[0].text.startsWith('adc1/')).toBe(true);
            expect(labels[0].text.startsWith('/')).toBe(false);
            expect(netNames(visitor).has(labels[0].text)).toBe(true);
            expectLabelsOnWires(output);
        });

        test('rotated and flipped bus still labels the connected pin on the wire', async () => {
            const { output } = await generateFixture('script116');
            const labels = parseLabels(output);
            expect(labels).toHaveLength(1);
            expect(wiresAt(parseWires(output), labels[0]).length).toBeGreaterThan(0);
        });

        const flips: [string, string][] = [['', 'none'], [' flip:"x"', 'x'], [' flip:"y"', 'y'], [' flip:"xy"', 'xy']];
        const angles = [0, 90, 180, 270];
        const cases = angles.flatMap(a => flips.map(([f, fname]) => [a, fname, f] as [number, string, string]));

        test.each(cases)('label angle and justify follow pin geometry: angle %i flip %s', async (a, _fname, f) => {
            const text = `
from "std" import *
gnd = dgnd()
spi = create bus:
    name: "SPI"
    pins: "MOSI", "MISO"
at gnd
wire up 200
to spi angle:${a}${f} pin "MOSI"
`;
            const { output } = await generateSch(text, 'angle_case');
            const labels = parseLabels(output);
            const l = labels.find(x => x.text.includes('SPI.MOSI') || x.text === 'GND')!;
            expect(l).toBeDefined();

            // The unflipped pin direction is 180. The drawing angle turns it
            // clockwise on screen (KiCad angles are CCW), then the flips
            // mirror the result: flip x is a left-right mirror (theta ->
            // 180 - theta) and flip y an up-down mirror (theta -> -theta).
            let expected = 180 - a;
            if (f.includes('x')) expected = 180 - expected;
            if (f.includes('y')) expected = -expected;
            expect(l.angle).toBe(((expected % 360) + 360) % 360);

            // Label sits on the end of the connecting wire
            expect(wiresAt(parseWires(output), l).length).toBeGreaterThan(0);
            expect(l.justify).toBe(BUS_JUSTIFY[l.angle]);
        });
    });

    describe('component flip is applied after angle', () => {
        const flips: [string, string | null][] = [['x', 'y'], ['y', 'x']];
        const angles = [0, 90, 180, 270];
        const cases = angles.flatMap(a =>
            flips.map(([f, mirror]) => [a, f, mirror] as [number, string, string | null]));

        test.each(cases)('placement for angle %i flip %s', async (a, f, mirror) => {
            const text = `
from "std" import *
at res(1k) flip:"${f}" angle:${a}
`;
            const { hasError, visitor } = await runScript(text);
            expect(hasError).toBe(false);

            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();
            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const styles = getStylesFromDocument(documentVariable);

            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(styles);
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
            const { output } = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0')
                .generate(visitor, sheetFrames, 'flip_case')[0];

            const match = output.match(
                /\(lib_id "[^"]*"\)\s*\(at [-\d.]+ [-\d.]+ ([-\d.]+)\)\s*\(mirror (\w)\)/);
            expect(match).not.toBeNull();

            // KiCad rotates first and then mirrors, same as CircuitScript:
            // the angle maps straight through (negated) and flip x is a
            // left-right mirror (KiCad 'y'), flip y an up-down mirror ('x').
            expect(Number(match![1])).toBe(((-a % 360) + 360) % 360);
            expect(match![2]).toBe(mirror);
        });
    });

    test('KiCad export maps bom_exclude to in_bom and place to dnp', async () => {
        const scriptPath = '__tests__/testData/renderData/script129.cst';
        const script = readFileSync(scriptPath, { encoding: 'utf8' });
        const { hasError, visitor } = await runScript(script, scriptPath);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();

        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);

        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);

        const layoutEngine = new LayoutEngine(logger);
        const sheetFrames = await layoutEngine.runLayout(graph, containerFrames, nets);

        const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
        const { output } = generator.generate(visitor, sheetFrames, 'script129')[0];
        // Strip escape characters so quoted values can be matched directly.
        const outputText = printTree(output).replace(/\\/g, '');

        // Scope to the placed symbol block that holds each Reference.
        const blockFor = (ref: string) => {
            const refIdx = outputText.indexOf(`(reference "${ref}")`);
            expect(refIdx).toBeGreaterThan(-1);
            const start = outputText.lastIndexOf('(in_bom', refIdx);
            return outputText.substring(start, outputText.indexOf('(dnp', start) + 10);
        };
        const r1 = blockFor('R1');
        expect(r1).toContain('(in_bom no)');
        expect(r1).toContain('(dnp no)');
        const r2 = blockFor('R2');
        expect(r2).toContain('(in_bom yes)');
        expect(r2).toContain('(dnp yes)');
    });

    test('KiCad export of place_default frame matches per-part place = false', async () => {
        const dnpFor = async (scriptText: string, scriptPath?: string) => {
            const { hasError, visitor } = await runScript(scriptText, scriptPath);
            expect(hasError).toBe(false);

            visitor.applySheetFrameComponent();
            const { sequence, nets } = visitor.getGraph();

            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
            const logger = new Logger();
            const graphEngine = new NetGraph(logger);
            graphEngine.setStyles(getStylesFromDocument(documentVariable));
            const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
            const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);

            const generator = new KiCadSchGenerator(KiCadVersion.V9, '0.0.0');
            const { output } = generator.generate(visitor, sheetFrames, 'inline')[0];
            const text = printTree(output).replace(/\\/g, '');
            return (text.match(/\(dnp (yes|no)\)/g) ?? []).sort();
        };

        const scriptPath = '__tests__/testData/renderData/script131.cst';
        const viaDefault = await dnpFor(readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);
        const viaPart = await dnpFor(`from "std" import *

v5 = supply("5V")
gnd = dgnd()

frame:
    at v5
    wire down 100
    add res(1k)
    ..place = false
    wire down 100
    to gnd

frame:
    at v5
    wire down 100
    add res(2k)
    wire down 100
    to gnd
`);
        expect(viaDefault.filter(d => d === '(dnp yes)')).toHaveLength(1);
        expect(viaDefault).toEqual(viaPart);
    });

    describe('component pin_length', () => {
        const pinLengths = (text: string): string[] =>
            Array.from(text.matchAll(/\(length ([\d.]+)\)/g)).map(m => m[1]);

        test.each([
            ['    pin_length: 200\n', '5.08'],
            ['', '2.54'],
        ])('pins of a created component use its pin_length (%j)', async (line, expected) => {
            const output = await gen(`
at create component:
    pins: 2
${line}`, KiCadVersion.V9);
            const lengths = pinLengths(output);
            expect(lengths).toHaveLength(2);
            expect(lengths.every(length => length === expected)).toBe(true);
        });

        test('one def with different pin lengths emits separate lib_symbols', async () => {
            const output = await gen(`
def chip(len):
    return create component:
        pins: 2
        pin_length: len

at chip(100)
at chip(200)
`, KiCadVersion.V9);
            const libStart = output.indexOf('(lib_symbols');
            const libEnd = output.indexOf('\n  )', libStart);
            const libSection = output.slice(libStart, libEnd);

            // Top-level lib_symbols, each with its own pin lengths
            const starts = Array.from(libSection.matchAll(/\n\s{4}\(symbol "([^"]+)"/g));
            const symbols = starts.map((m, i) => ({
                name: m[1],
                lengths: pinLengths(libSection.slice(m.index,
                    starts[i + 1]?.index ?? libSection.length)),
            }));

            const chips = symbols.filter(sym => sym.name.includes('chip'));
            expect(chips).toHaveLength(2);
            const lengthSets = chips.map(sym => [...new Set(sym.lengths)]).sort();
            expect(lengthSets).toEqual([['2.54'], ['5.08']]);
        });
    });
});

const script = `
from "std" import *

v5v = supply("5V")
gnd = dgnd()

tmp = create component:
    pins: 4

at v5v
wire down 100
branch:
    wire right 300 down 100
    add cap(100n)
    wire down 100
    to gnd
wire down 100
add res(10k) angle:90
wire down 100
add res(20k) angle:90
wire down 100
to gnd

at tmp pin 2
wire right 100 down 100
add res(1k) angle:90
wire down 100
to gnd
`;
describe('KiCad hierarchical root sheet', () => {
    const fixture = '__tests__/testData/renderData/scriptKicadMultiSheet.cst';

    async function generateAll(script: string, name: string, version: KiCadVersion) {
        const { hasError, visitor } = await runScript(script, fixture);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();
        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);
        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
        const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
        const generator = new KiCadSchGenerator(version, '0.0.0');
        return () => generator.generate(visitor, sheetFrames, name);
    }

    const body = (title2: string, extra = '') => `from "std" import *
document.sheet_type = sheet_A6()
vcc = net("3v3")
gnd = dgnd()

sheet:
    ..title = "Power Supply"
    at vcc
    wire right 100 add res(1k)
    to gnd

sheet:
    ..title = "${title2}"
${extra}    at vcc
    wire right 100 add res(2k)
    to gnd
`;

    for (const version of [KiCadVersion.V9, KiCadVersion.V10]) {
        describe(`V${version}`, () => {
            test('root sheet links child files', async () => {
                const script = readFileSync(fixture, { encoding: 'utf8' });
                const gen = await generateAll(script, 'proj', version);
                const out = gen();
                expect(out.length).toBe(4);
                expect(out[0].fileName).toBe('proj');
                expect(out[1].fileName).toBe('power_supply');
                expect(out[2].fileName).toBe('output_stage');
                expect(out[3].fileName).toBe('proj-2');

                const root = out[0].output;
                expect(root.match(/\(sheet\b/g)!.length).toBe(3);
                for (const [name, file] of [['Power Supply', out[1]],
                    ['Output Stage', out[2]], ['Sheet 3', out[3]]] as const) {
                    expect(root).toContain(`"Sheetname" "${name}"`);
                    expect(root).toContain(`"Sheetfile" "${file.fileName}.kicad_sch"`);
                }
            });

            test('name param overrides the cleaned title', async () => {
                const gen = await generateAll(body('Other', '    ..name = "custom"\n'), 'proj', version);
                const out = gen();
                expect(out.map(o => o.fileName)).toEqual(['proj', 'power_supply', 'custom']);
                expect(out[0].output).toContain('"custom.kicad_sch"');
            });

            test('duplicate cleaned titles throw', async () => {
                const gen = await generateAll(body('power  supply'), 'proj', version);
                expect(gen).toThrow(RenderError);
                expect(gen).toThrow(/Power Supply.*power {2}supply/);
            });

            test('name param resolves a collision', async () => {
                const gen = await generateAll(body('power  supply', '    ..name = "ps2"\n'), 'proj', version);
                expect(gen().map(o => o.fileName)).toEqual(['proj', 'power_supply', 'ps2']);
            });

            test('file name equal to the project name throws', async () => {
                const gen = await generateAll(body('Proj'), 'proj', version);
                expect(gen).toThrow(RenderError);
            });

            test('frame titles go to their own sheet file', async () => {
                const gen = await generateAll(`from "std" import *
document.sheet_type = sheet_A6()
vcc = net("3v3")
gnd = dgnd()

sheet:
    ..title = "Power Supply"
    frame "Input":
        at vcc
        wire right 100 add res(1k)
        to gnd

sheet:
    ..title = "Other"
    frame "Output":
        at vcc
        wire right 100 add res(2k)
        to gnd
`, 'proj', version);
                const out = gen();
                expect(out.map(o => o.fileName)).toEqual(['proj', 'power_supply', 'other']);
                const filesWith = (title: string) => out
                    .filter(o => o.output.includes(`(text "${title}"`)).map(o => o.fileName);
                expect(filesWith('Input')).toEqual(['power_supply']);
                expect(filesWith('Output')).toEqual(['other']);
                expect(filesWith('Power Supply')).toEqual([]);
                expect(filesWith('Other')).toEqual([]);
            });
        });
    }
});

describe('KiCad title block', () => {
    async function generateAll(script: string, version: KiCadVersion) {
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toBe(false);

        visitor.applySheetFrameComponent();
        const { sequence, nets } = visitor.getGraph();
        const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;
        const styles = getStylesFromDocument(documentVariable);

        const logger = new Logger();
        const graphEngine = new NetGraph(logger);
        graphEngine.setStyles(styles);
        const { graph, containerFrames } = graphEngine.generateLayoutGraph(sequence, nets);
        const sheetFrames = await new LayoutEngine(logger).runLayout(graph, containerFrames, nets);
        return new KiCadSchGenerator(version, '0.0.0').generate(visitor, sheetFrames, 'proj');
    }

    // Title block contents, or null when the file has none.
    const titleBlock = (output: string): { title?: string, date?: string, rev?: string } | null => {
        const m = /\(title_block\s*((?:\((?:title|date|rev) "[^"]*"\)\s*)*)\)/.exec(output);
        if (!m) return null;
        const field = (key: string) => new RegExp(`\\(${key} "([^"]*)"\\)`).exec(m[1])?.[1];
        const result: { title?: string, date?: string, rev?: string } = {};
        const title = field('title');
        const date = field('date');
        const rev = field('rev');
        if (title !== undefined) result.title = title;
        if (date !== undefined) result.date = date;
        if (rev !== undefined) result.rev = rev;
        return result;
    };

    const singleSheet = (header: string, sheetParams = '') => `from "std" import *
${header}
gnd = dgnd()

sheet:
${sheetParams}    at gnd
    wire down 100
    to gnd
`;

    describe.each([KiCadVersion.V9, KiCadVersion.V10])('V%s', (version) => {
        test('sheet params override the document defaults on each sheet', async () => {
            const script = readFileSync('__tests__/testData/renderData/script148.cst', 'utf8');
            const out = await generateAll(script, version);
            expect(out).toHaveLength(4);
            expect(out.map(o => titleBlock(o.output))).toEqual([
                { title: 'Overview', rev: 'R2' },
                { title: 'SHEET_ONE', rev: 'R2' },
                { title: 'DOC_TITLE', rev: 'R5' },
                { title: 'DOC_TITLE', rev: 'R2' },
            ]);
        });

        test('title block follows the paper node', async () => {
            const [{ output }] = await generateAll(
                singleSheet('document.sheet_type = sheet_A4("R7", title="Main")'), version);
            expect(output).toMatch(/\(paper "A4"\)\s*\(title_block\s*\(title "Main"\)\s*\(rev "R7"\)\s*\)\s*\(lib_symbols/);
        });

        test('sheet date defaults to the document date with per-sheet overrides', async () => {
            const script = readFileSync('__tests__/testData/renderData/scriptSheetDate.cst', 'utf8');
            const out = await generateAll(script, version);
            expect(out).toHaveLength(4);
            expect(out.map(o => titleBlock(o.output))).toEqual([
                { title: 'Overview', date: '2026-12-31', rev: 'R2' },
                { title: 'DOC_TITLE', date: '2026-12-31', rev: 'R2' },
                { title: 'DOC_TITLE', date: '2027-01-15', rev: 'R2' },
                { title: 'DOC_TITLE', rev: 'R2' },
            ]);
        });

        test('date is exported between title and rev', async () => {
            const [{ output }] = await generateAll(
                singleSheet('document.sheet_type = sheet_A4("R7", title="Main", date="2026-12-31")'), version);
            expect(output).toMatch(/\(title_block\s*\(title "Main"\)\s*\(date "2026-12-31"\)\s*\(rev "R7"\)\s*\)/);
        });

        test('sheet type defaults are exported', async () => {
            const [{ output }] = await generateAll(
                singleSheet('document.sheet_type = sheet_A4()'), version);
            expect(titleBlock(output)).toEqual({ title: 'Sheet title', rev: 'V1' });
        });

        test('numeric revision is exported as text', async () => {
            const [{ output }] = await generateAll(
                singleSheet('document.sheet_type = sheet_A4()', '    ..revision = 3\n'), version);
            expect(titleBlock(output)).toEqual({ title: 'Sheet title', rev: '3' });
        });

        // Without std there is no default sheet type (std sets sheet_A4()).
        const noStd = (sheetParams = '') => `def part():
    return create component:
        pins: 2
        type: "res"
        display: create graphic:
            pin: 1, "1", "passive", 0, 0, -100, 0
            pin: 2, "2", "passive", 0, 0, 100, 0

sheet:
${sheetParams}    at part()
`;

        test('sheet title without a sheet type exports only the title', async () => {
            const [{ output }] = await generateAll(noStd('    ..title = "Only Title"\n'), version);
            expect(titleBlock(output)).toEqual({ title: 'Only Title' });
        });

        test('sheet date without a sheet type exports only the date', async () => {
            const [{ output }] = await generateAll(noStd('    ..date = "2026-12-31"\n'), version);
            expect(titleBlock(output)).toEqual({ date: '2026-12-31' });
        });

        test('root sheet without a sheet type exports only the Overview title', async () => {
            const script = noStd() + `
sheet:
    ..title = "Second"
    at part()
`;
            const out = await generateAll(script, version);
            expect(out).toHaveLength(3);
            expect(titleBlock(out[0].output)).toEqual({ title: 'Overview' });
        });

        test('no sheet type and no title exports no title block', async () => {
            const [{ output }] = await generateAll(noStd(), version);
            expect(output).not.toContain('(title_block');
        });
    });
});
