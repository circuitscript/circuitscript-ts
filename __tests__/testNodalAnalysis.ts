import { calculateNetResistance, calculateNodeVoltages, calculateNodeVoltagesLegacy,
    calculateNodeVoltagesV2 } from '../src/render/nodal-analysis.js';
import { RuntimeExecutionError } from '../src/errors.js';
import { HighImpedanceValue, numeric, NumericValue } from '../src/objects/NumericValue.js';
import { PinId } from '../src/objects/PinDefinition.js';
import { ClassComponent } from '../src/objects/ClassComponent.js';
import { Net } from '../src/objects/Net.js';
import { NetMap } from '../src/objects/NetMap.js';
import { runScript } from './helpers.js';
import { WarningCode } from '../src/objects/warnings.js';

const TOLERANCE = 1e-3;

function expectClose(actual: number, expected: number): void {
    expect(Math.abs(actual - expected)).toBeLessThan(TOLERANCE);
}

// Strips the common leading-whitespace indentation template literals pick
// up from being nested inside test functions - the language is
// indentation-sensitive, so a script's own indentation must start at
// column 0.
function dedent(script: string): string {
    const lines = script.split('\n').filter((_, index, arr) =>
        !(index === 0 && arr[index].trim() === '') && !(index === arr.length - 1 && arr[index].trim() === ''));
    const indents = lines.filter(line => line.trim() !== '').map(line => line.match(/^ */)![0].length);
    const minIndent = Math.min(...indents);
    return lines.map(line => line.slice(minIndent)).join('\n');
}

async function buildNetwork(script: string): Promise<{
    netMap: NetMap,
    net: (varName: string, pin: number) => Net,
    component: (varName: string) => ClassComponent,
}> {
    const { hasError, visitor } = await runScript(dedent(script));
    expect(hasError).toEqual(false);

    const scope = visitor.getScope();
    const netMap = scope.netMap;

    const component = (varName: string): ClassComponent =>
        scope.variables.get(varName) as ClassComponent;

    const net = (varName: string, pin: number): Net =>
        netMap.get(component(varName), PinId.from(pin))!;

    return { netMap, net, component };
}

// A simple OUT -> R1 -> CHECK -> R2 -> GND divider, used by several tests
// below. OUT has no direct resistor to GND (only a path to CHECK), which
// is exactly the case the Step 1.2 sourceDegree pruning fix exists for.
const DIVIDER_SCRIPT = `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")

    r1 = res(10k)
    r2 = res(10k)

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd
`;

describe('calculateNodeVoltages - drive constraints', () => {

    test('solves a simple resistor divider for the driving voltage (also exercises the sourceDegree pruning fix, since OUT has no direct resistor to GND)', async () => {
        const { netMap, net } = await buildNetwork(DIVIDER_SCRIPT);

        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);
        const target = 1;

        const { netVoltages } = calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: target },
        ]);

        // (Vout - target) / R1 = target / R2, with R1 == R2 => Vout = 2 * target
        expectClose(netVoltages.get(outNet)!, 2 * target);
        expectClose(netVoltages.get(checkNet)!, target);
    });

    test('throws when driveNet has zero resistor edges anywhere (fully dangling)', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()
            out_pin = net("OUT")

            r2 = res(10k)

            at out_pin
            wire right 10

            at r2 pin 1
            wire right 10

            at r2 pin 2
            wire down 100
            to gnd
        `);

        const outNet = net('out_pin', 1);
        const checkNet = net('r2', 1);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);

        expect(() => calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 1 },
        ])).toThrow(new RuntimeExecutionError('drive() output net has no electrical connection to the rest of the circuit'));
    });

    test('resolves a drive constraint that is the only voltage reference in its component (floating reference)', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            out_pin = net("OUT")
            r1 = res(10k)

            at out_pin
            wire right 100
            to r1 pin 1

            at r1 pin 2
            wire right 10
        `);

        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);

        const voltages = new Map<Net, NumericValue>();
        const target = 2.5;

        const { netVoltages } = calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: target },
        ]);

        // Isolated loop: no current can flow anywhere else, so both nets
        // settle at the same, target voltage.
        expectClose(netVoltages.get(outNet)!, target);
        expectClose(netVoltages.get(checkNet)!, target);
    });

    test('throws when two drive constraints in the same component target the same net', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()

            r1 = res(10k)
            r2 = res(10k)
            r3 = res(10k)

            at r1 pin 1
            wire right 10

            at r2 pin 1
            wire right 10

            at r1 pin 2
            wire right 10
            to r3 pin 1

            at r2 pin 2
            wire right 10
            to r3 pin 1

            at r3 pin 2
            wire down 100
            to gnd
        `);

        const outNet1 = net('r1', 1);
        const outNet2 = net('r2', 1);
        const checkNet = net('r3', 1);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);

        expect(() => calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet1, targetNet: checkNet, targetValue: 1 },
            { driveNet: outNet2, targetNet: checkNet, targetValue: 2 },
        ])).toThrow(new RuntimeExecutionError('conflicting drive() constraints on the same net'));
    });

    test('throws when driving a net already fixed to a known voltage directly', async () => {
        const { netMap, net } = await buildNetwork(DIVIDER_SCRIPT);

        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([
            [gndNet, numeric(0)],
            [outNet, numeric(5)],
        ]);

        expect(() => calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 1 },
        ])).toThrow(new RuntimeExecutionError('drive() target/output net is already fixed to a known voltage'));
    });

    test('throws when driveNet only becomes known via voltage-source propagation within the same solve', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()
            out_pin = net("OUT")
            fixed_pin = net("FIXED")

            r1 = res(10k)
            r2 = res(10k)

            at out_pin
            wire right 100
            to r1 pin 1

            at fixed_pin
            wire right 10

            at r1 pin 2
            wire right 100
            to r2 pin 1

            at r2 pin 2
            wire down 100
            to gnd
        `);

        const fixedNet = net('fixed_pin', 1);
        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([
            [gndNet, numeric(0)],
            [fixedNet, numeric(5)],
        ]);

        // A zero-diff voltage-source edge propagates fixedNet's known
        // voltage onto outNet before the drive-constraint validation runs.
        expect(() => calculateNodeVoltages(netMap, voltages, [
            { net1: fixedNet, net2: outNet, diff: 0 },
        ], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 1 },
        ])).toThrow(new RuntimeExecutionError('drive() target/output net is already fixed to a known voltage'));
    });

    test('throws the already-known-net error even when every net in the circuit is already known (unknownIndices.length === 0 early return)', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()
            r1 = res(10k)

            at r1 pin 1
            wire right 10

            at r1 pin 2
            wire down 100
            to gnd
        `);

        const outNet = net('r1', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([
            [gndNet, numeric(0)],
            [outNet, numeric(5)],
        ]);

        expect(() => calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 1 },
        ])).toThrow(new RuntimeExecutionError('drive() target/output net is already fixed to a known voltage'));
    });

    test('does not false-positive a conflict across two electrically independent components reusing the same driveNet/targetNet pattern', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()

            out_a = net("OUTA")
            out_b = net("OUTB")

            r1a = res(10k)
            r2a = res(10k)

            r1b = res(10k)
            r2b = res(10k)

            at out_a
            wire right 100
            to r1a pin 1

            at r1a pin 2
            wire right 100
            to r2a pin 1

            at r2a pin 2
            wire down 100
            to gnd

            at out_b
            wire right 100
            to r1b pin 1

            at r1b pin 2
            wire right 100
            to r2b pin 1

            at r2b pin 2
            wire down 100
            to gnd
        `);

        const outNetA = net('out_a', 1);
        const checkNetA = net('r1a', 2);
        const outNetB = net('out_b', 1);
        const checkNetB = net('r1b', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);

        const { netVoltages } = calculateNodeVoltages(netMap, voltages, [], [
            { driveNet: outNetA, targetNet: checkNetA, targetValue: 1 },
            { driveNet: outNetB, targetNet: checkNetB, targetValue: 3 },
        ]);

        expectClose(netVoltages.get(outNetA)!, 2 * 1);
        expectClose(netVoltages.get(outNetB)!, 2 * 3);
    });
});

// Zero-ohm short: r1 has value 0, folding out_pin and mid_pin into one
// representative net before the divider (r2) sets the voltage.
const ZERO_OHM_SHORT_SCRIPT = `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")
    mid_pin = net("MID")

    r1 = res(0)
    r2 = res(10k)

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 10
    to mid_pin

    at mid_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd
`;

// A chain of three zero-ohm resistors shorting four distinct nets
// (a_pin - b_pin - c_pin - d_pin) together, then a divider off the end of
// the chain, exercising a multi-net (3+) transitive-short group.
const TRANSITIVE_SHORT_CHAIN_SCRIPT = `
    from "std" import *
    gnd = dgnd()
    a_pin = net("A")
    b_pin = net("B")
    c_pin = net("C")
    d_pin = net("D")

    r0 = res(0)
    r0b = res(0)
    r0c = res(0)
    r2 = res(10k)

    at a_pin
    wire right 10
    to r0 pin 1

    at r0 pin 2
    wire right 10
    to b_pin

    at b_pin
    wire right 10
    to r0b pin 1

    at r0b pin 2
    wire right 10
    to c_pin

    at c_pin
    wire right 10
    to r0c pin 1

    at r0c pin 2
    wire right 10
    to d_pin

    at d_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd
`;

// A diode-style forward-drop clamp between two otherwise-unknown nets,
// folded into the linear system as a voltage-source (MNA) edge.
const VOLTAGE_SOURCE_CLAMP_SCRIPT = `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")
    clamp_pin = net("CLAMP")

    r1 = res(10k)
    r2 = res(10k)

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 10
    to clamp_pin

    at clamp_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd
`;

describe('calculateNodeVoltages - legacy vs V2 parity', () => {
    function expectParity(
        netVoltagesA: Map<Net, number>,
        netVoltagesB: Map<Net, number>,
    ): void {
        expect(netVoltagesA.size).toEqual(netVoltagesB.size);
        for (const [net, voltage] of netVoltagesA) {
            expect(netVoltagesB.has(net)).toEqual(true);
            expectClose(netVoltagesB.get(net)!, voltage);
        }
    }

    test('simple resistor divider driven to a target voltage', async () => {
        const { netMap, net } = await buildNetwork(DIVIDER_SCRIPT);
        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');
        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);
        const constraints = [{ driveNet: outNet, targetNet: checkNet, targetValue: 1 }];

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], constraints);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], constraints);

        expectParity(legacy.netVoltages, v2.netVoltages);
    });

    test('drive constraint that is the only voltage reference in its component (floating reference)', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            out_pin = net("OUT")
            r1 = res(10k)

            at out_pin
            wire right 100
            to r1 pin 1

            at r1 pin 2
            wire right 10
        `);

        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const voltages = new Map<Net, NumericValue>();

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 2.5 },
        ]);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], [
            { driveNet: outNet, targetNet: checkNet, targetValue: 2.5 },
        ]);

        expectParity(legacy.netVoltages, v2.netVoltages);
    });

    test('two electrically independent components each with their own drive constraint', async () => {
        const { netMap, net } = await buildNetwork(`
            from "std" import *
            gnd = dgnd()

            out_a = net("OUTA")
            out_b = net("OUTB")

            r1a = res(10k)
            r2a = res(10k)

            r1b = res(10k)
            r2b = res(10k)

            at out_a
            wire right 100
            to r1a pin 1

            at r1a pin 2
            wire right 100
            to r2a pin 1

            at r2a pin 2
            wire down 100
            to gnd

            at out_b
            wire right 100
            to r1b pin 1

            at r1b pin 2
            wire right 100
            to r2b pin 1

            at r2b pin 2
            wire down 100
            to gnd
        `);

        const outNetA = net('out_a', 1);
        const checkNetA = net('r1a', 2);
        const outNetB = net('out_b', 1);
        const checkNetB = net('r1b', 2);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);
        const constraints = [
            { driveNet: outNetA, targetNet: checkNetA, targetValue: 1 },
            { driveNet: outNetB, targetNet: checkNetB, targetValue: 3 },
        ];

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], constraints);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], constraints);

        expectParity(legacy.netVoltages, v2.netVoltages);
    });

    test('zero-ohm short merges two nets into one representative before solving', async () => {
        const { netMap, net } = await buildNetwork(ZERO_OHM_SHORT_SCRIPT);

        const outNet = net('out_pin', 1);
        const gndNet = netMap.getNetWithName('GND');
        const voltages = new Map<Net, NumericValue>([
            [gndNet, numeric(0)],
            [outNet, numeric(5)],
        ]);

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], []);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], []);

        expectParity(legacy.netVoltages, v2.netVoltages);

        const midNet = net('r1', 2);
        expectClose(legacy.netVoltages.get(midNet)!, 5);
        expectClose(v2.netVoltages.get(midNet)!, 5);
    });

    test('multi-net (3+) transitive short chain merges into a single representative', async () => {
        const { netMap, net } = await buildNetwork(TRANSITIVE_SHORT_CHAIN_SCRIPT);

        const aNet = net('a_pin', 1);
        const gndNet = netMap.getNetWithName('GND');
        const voltages = new Map<Net, NumericValue>([
            [gndNet, numeric(0)],
            [aNet, numeric(5)],
        ]);

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], []);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], []);

        expectParity(legacy.netVoltages, v2.netVoltages);

        const dNet = net('r0c', 2);
        expectClose(legacy.netVoltages.get(dNet)!, 5);
        expectClose(v2.netVoltages.get(dNet)!, 5);
    });

    test('voltage-source (diode-clamp style) constraint between two otherwise-unknown nets', async () => {
        const { netMap, net } = await buildNetwork(VOLTAGE_SOURCE_CLAMP_SCRIPT);

        const outNet = net('out_pin', 1);
        const clampNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');
        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);
        const voltageSources = [{ net1: outNet, net2: clampNet, diff: 0.7 }];

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, voltageSources, []);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, voltageSources, []);

        expectParity(legacy.netVoltages, v2.netVoltages);
    });

    test('the exported calculateNodeVoltages wrapper matches the legacy implementation', async () => {
        const { netMap, net } = await buildNetwork(DIVIDER_SCRIPT);

        const outNet = net('out_pin', 1);
        const checkNet = net('r1', 2);
        const gndNet = netMap.getNetWithName('GND');
        const voltages = new Map<Net, NumericValue>([[gndNet, numeric(0)]]);
        const constraints = [{ driveNet: outNet, targetNet: checkNet, targetValue: 1 }];

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], constraints);
        const wrapped = calculateNodeVoltages(netMap, voltages, [], constraints);

        expectParity(legacy.netVoltages, wrapped.netVoltages);
    });
});

describe('calculateNodeVoltages - warnings', () => {
    test('reports nodal-gnd-not-set and nodal-floating-nets when GND is high impedance', async () => {
        const { netMap } = await buildNetwork(DIVIDER_SCRIPT);
        const gndNet = netMap.getNetWithName('GND');

        const voltages = new Map<Net, NumericValue | HighImpedanceValue>([
            [gndNet, new HighImpedanceValue()],
        ]);
        const codes: WarningCode[] = [];
        calculateNodeVoltagesV2(netMap, voltages, [], [], code => codes.push(code));

        expect(codes).toContain(WarningCode.NodalGndNotSet);
        // with no reference voltage the whole divider is a floating island
        expect(codes).toContain(WarningCode.NodalFloatingNets);
    });
});

// Same as ZERO_OHM_SHORT_SCRIPT, but r1 is not placed (DNP), so OUT and
// MID must stay separate nodes.
const ZERO_OHM_UNPLACED_SCRIPT = `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")
    mid_pin = net("MID")

    r1 = res(0)
    r1.place = false
    r2 = res(10k)

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 10
    to mid_pin

    at mid_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd
`;

// OUT -> r1 (10k) -> CHECK -> r2 (10k) -> GND, with r3 (10k) also from
// CHECK to GND and its place param set to `r3Place`.
function parallelDividerScript(r3Place: boolean): string {
    return `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")
    check_pin = net("CHECK")

    r1 = res(10k)
    r2 = res(10k)
    r3 = res(10k)
    r3.place = ${r3Place}

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 10
    to check_pin

    at check_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd

    at check_pin
    wire down 100
    to r3 pin 1

    at r3 pin 2
    wire down 100
    to gnd
`;
}

describe('calculateNodeVoltages - unplaced (place = false) resistors', () => {
    const fixedOutAndGnd = (netMap: NetMap, outNet: Net): Map<Net, NumericValue> =>
        new Map<Net, NumericValue>([
            [netMap.getNetWithName('GND')!, numeric(0)],
            [outNet, numeric(5)],
        ]);

    test('zero-ohm resistor with place = false does not merge its nets', async () => {
        const { netMap, net } = await buildNetwork(ZERO_OHM_UNPLACED_SCRIPT);

        const outNet = net('out_pin', 1);
        const midNet = net('r1', 2);
        const voltages = fixedOutAndGnd(netMap, outNet);

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], []);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], []);

        const { representativeOf } = v2.conductance;
        expect(representativeOf.get(midNet) === representativeOf.get(outNet)).toEqual(false);

        // With r1 open, MID only sees r2 to GND
        expectClose(legacy.netVoltages.get(midNet)!, 0);
        expectClose(v2.netVoltages.get(midNet)!, 0);
    });

    test.each([
        { place: true, expected: 5 / 3 },   // r2 || r3 = 5k: 5V * 5k / 15k
        { place: false, expected: 2.5 },    // r3 open: plain 10k/10k divider
    ])('nonzero parallel resistor with place = $place gives CHECK = $expected V', async ({ place, expected }) => {
        const { netMap, net } = await buildNetwork(parallelDividerScript(place));

        const checkNet = net('r1', 2);
        const voltages = fixedOutAndGnd(netMap, net('out_pin', 1));

        const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], []);
        const v2 = calculateNodeVoltagesV2(netMap, voltages, [], []);

        expectClose(legacy.netVoltages.get(checkNet)!, expected);
        expectClose(v2.netVoltages.get(checkNet)!, expected);
    });

    test.each([
        { place: true, expected: 10000 / 3 },   // r1 || r2 || r3
        { place: false, expected: 5000 },       // r1 || r2
    ])('resistance() at CHECK with parallel resistor place = $place is $expected ohm', async ({ place, expected }) => {
        const { netMap, net } = await buildNetwork(parallelDividerScript(place));

        const checkNet = net('r1', 2);
        const voltages = fixedOutAndGnd(netMap, net('out_pin', 1));
        const { conductance } = calculateNodeVoltages(netMap, voltages);

        expectClose(calculateNetResistance(conductance, checkNet, voltages), expected);
    });
});

// Same circuit as parallelDividerScript, but r3 is placed inside a frame
// whose place_default is `placeDefault`; r3 has no place param of its own.
function frameParallelDividerScript(placeDefault: boolean): string {
    return `
    from "std" import *
    gnd = dgnd()
    out_pin = net("OUT")
    check_pin = net("CHECK")

    r1 = res(10k)
    r2 = res(10k)

    at out_pin
    wire right 100
    to r1 pin 1

    at r1 pin 2
    wire right 10
    to check_pin

    at check_pin
    wire right 100
    to r2 pin 1

    at r2 pin 2
    wire down 100
    to gnd

    frame:
        ..place_default = ${placeDefault}
        at check_pin
        wire down 100
        add r3 = res(10k)
        wire down 100
        to gnd
`;
}

describe('calculateNodeVoltages - resistors unplaced by frame place_default', () => {
    test.each([
        { placeDefault: true, expectedPlace: undefined, expectedV: 5 / 3, expectedR: 10000 / 3 },
        { placeDefault: false, expectedPlace: false, expectedV: 2.5, expectedR: 5000 },
    ])('place_default = $placeDefault gives CHECK = $expectedV V and $expectedR ohm',
        async ({ placeDefault, expectedPlace, expectedV, expectedR }) => {
            const { netMap, net, component } = await buildNetwork(frameParallelDividerScript(placeDefault));

            // place comes only from the frame default, set during execution
            expect(component('r3').parameters.get('place')).toBe(expectedPlace);

            const checkNet = net('r1', 2);
            const voltages = new Map<Net, NumericValue>([
                [netMap.getNetWithName('GND')!, numeric(0)],
                [net('out_pin', 1), numeric(5)],
            ]);

            const legacy = calculateNodeVoltagesLegacy(netMap, voltages, [], []);
            const v2 = calculateNodeVoltagesV2(netMap, voltages, [], []);
            expectClose(legacy.netVoltages.get(checkNet)!, expectedV);
            expectClose(v2.netVoltages.get(checkNet)!, expectedV);

            const { conductance } = calculateNodeVoltages(netMap, voltages);
            expectClose(calculateNetResistance(conductance, checkNet, voltages), expectedR);
        });
});
