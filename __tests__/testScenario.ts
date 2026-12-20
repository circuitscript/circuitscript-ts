import { readFileSync } from 'fs';
import { renderScenarioCommon, runScript, runScriptExpectError } from './helpers.js';

const mainPath = '__tests__/testData/scenarioData/';

describe('Scenario tests', () => {
    test.each([
        ['script1.cst', 'behavior-gated switch, all scenarios pass'],
        ['script2.cst', 'behavior-gated switch, one scenario fails'],
        ['script3.cst', 'drive() constraint, alone and alongside a concurrent short()'],
        ['script4.cst', 'set_voltage_diff() and two-arg voltage()'],
        ['script5.cst', 'set_pull()'],
        ['script6.cst', 'open() and is_z() on a floating pin'],
        ['script7.cst', 'resistance() and resistance_net()'],
        ['script8.cst', 'voltage_net()'],
        ['script9.cst', 'instance-level behavior override sets a fixed voltage drop'],
        ['script10.cst', 'behavior_set replaces create-time behavior and instance override'],
    ])('scenario - %s (%s)', async (scriptPath, _title) => {
        const { svgOutput, scenarioResultsText } = await renderScenarioCommon(mainPath + scriptPath);

        const expectedSvgOutput = readFileSync(mainPath + 'svgs/' + scriptPath + '.svg', { encoding: 'utf8' });
        expect(svgOutput).toEqual(expectedSvgOutput);

        const expectedResultsText = readFileSync(mainPath + 'results/' + scriptPath + '.results.txt', { encoding: 'utf8' });
        expect(scenarioResultsText).toEqual(expectedResultsText);
    });
});

describe('Scenario error paths', () => {
    const minimalCircuit = `
from "std" import *

v5 = supply("5V")
gnd = dgnd()

at v5
wire right 100
add res(1k)
wire right 100
to gnd
`;

    test('nested scenarios are rejected', async () => {
        const script = `${minimalCircuit}
create scenario "Outer":
    set_voltage(v5, 5)
    create scenario "Inner":
        set_voltage(v5, 5)
`;

        const message = await runScriptExpectError(script);
        expect(message).toMatch(/Nested scenarios not allowed/);
    });

    test('calling evaluate() twice throws', async () => {
        const script = `${minimalCircuit}
create scenario "Double evaluate":
    set_voltage(v5, 5)
    evaluate()
    evaluate()
`;

        const message = await runScriptExpectError(script);
        expect(message).toMatch(/evaluate: already called/);
    });

    test('calling expect() before evaluate() throws', async () => {
        const script = `${minimalCircuit}
create scenario "Expect before evaluate":
    set_voltage(v5, 5)
    expect(voltage(v5) == 5)
`;

        const message = await runScriptExpectError(script);
        expect(message).toMatch(/expect: evaluate\(\) has not been called/);
    });

    test('resistance_net() on a net not found throws', async () => {
        const script = `${minimalCircuit}
create scenario "Unknown net":
    evaluate()
    expect(resistance_net("NOT_A_REAL_NET") > 0)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/resistance_net: net not found/);
    });

    test('resistance() on a directly driven net throws', async () => {
        const script = `${minimalCircuit}
create scenario "Driven net":
    set_voltage(v5, 5)
    evaluate()
    expect(resistance(v5) > 0)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/resistance: net is directly driven/);
    });

    test('resistance() before evaluate() throws', async () => {
        const script = `${minimalCircuit}
create scenario "Before evaluate":
    expect(resistance(v5) > 0)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/resistance: evaluate\(\) has not been called/);
    });

    test('behavior_set() with one argument throws', async () => {
        const script = `${minimalCircuit}
behavior_set(v5)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: expected 2 arguments/);
    });

    test('behavior_set() on a non-component throws', async () => {
        const script = `${minimalCircuit}
b = create behavior:
    set_voltage_diff(1, 2, 1.0)
behavior_set(1, b)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: first argument must be a component/);
    });

    test('behavior_set() with a non-behavior throws', async () => {
        const script = `${minimalCircuit}
behavior_set(v5, 5)
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: second argument must be a behavior/);
    });

    test('behavior_set() inside scenario throws', async () => {
        const script = `${minimalCircuit}
b = create behavior:
    set_voltage_diff(1, 2, 1.0)

create scenario "behavior_set inside scenario":
    behavior_set(v5, b)
    evaluate()
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: cannot be called inside a scenario/);
    });

    test('behavior_set() from a def called inside scenario throws', async () => {
        const script = `${minimalCircuit}
b = create behavior:
    set_voltage_diff(1, 2, 1.0)

def swap_behavior():
    behavior_set(v5, b)

create scenario "behavior_set from def in scenario":
    swap_behavior()
    evaluate()
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: cannot be called inside a scenario/);
    });

    test('behavior_set() from a behavior block throws', async () => {
        const script = `${minimalCircuit}
b = create behavior:
    set_voltage_diff(1, 2, 1.0)

sw = create component:
    pins:
        1: "A"
        2: "B"
    arrange:
        left: "A"
        right: "B"
    behavior: create behavior:
        behavior_set(v5, b)

at v5
wire down 100
add sw pin "A"
wire down 100
to gnd

create scenario "behavior_set from behavior block":
    set_voltage(v5, 5)
    evaluate()
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(/behavior_set: cannot be called inside a scenario/);
    });
});

describe('Scenario with frame place_default', () => {
    /* r3 sits in a frame with the given place_default and has no place param
       of its own. The scenario runs during execution, so resistance_net()
       only sees r3 as open if the default was applied when r3 was placed. */
    const script = (placeDefault: boolean): string => `
from "std" import *

gnd = dgnd()
out_pin = net("OUT")
check_pin = net("CHECK")

at out_pin
wire right 100
add res(10k)
wire right 100
to check_pin

at check_pin
wire down 100
add res(10k)
wire down 100
to gnd

frame:
    ..place_default = ${placeDefault}
    at check_pin
    wire right 100 down 100
    add res(10k)
    wire down 100
    to gnd

create scenario "CHECK resistance":
    set_voltage(out_pin, 5)
    evaluate()
    expect(4999 < resistance_net("CHECK") < 5001)
`;

    test.each([
        { placeDefault: false, finalPass: true },   // r1 || r2 = 5k
        { placeDefault: true, finalPass: false },   // r1 || r2 || r3 = 3.33k
    ])('resistance_net() with place_default = $placeDefault passes = $finalPass',
        async ({ placeDefault, finalPass }) => {
            const { hasError, visitor } = await runScript(script(placeDefault));
            expect(hasError).toBe(false);
            expect(visitor.scenarios).toHaveLength(1);
            expect(visitor.scenarios[0].finalPass).toBe(finalPass);
        });
});
