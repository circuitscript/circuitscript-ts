/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, test } from '@jest/globals';
import { PinNameNumberer } from '../src/objects/PinNameTemplate.js';
import { WarningCode } from '../src/objects/warnings.js';
import { ScriptTest, expectInlineScriptTest, runScript, runScriptExpectError,
    runScriptExpectErrorObject } from './helpers.js';

describe('PinNameNumberer', () => {
    test('numbers repeated templates from 1', () => {
        const numberer = new PinNameNumberer();
        expect(numberer.expand('VDD_{}')).toBe('VDD_1');
        expect(numberer.expand('VDD_{}')).toBe('VDD_2');
        expect(numberer.expand('VDD_{}')).toBe('VDD_3');
    });

    test('keeps a separate counter per template', () => {
        const numberer = new PinNameNumberer();
        expect(numberer.expand('VDD_{}')).toBe('VDD_1');
        expect(numberer.expand('VDDIO_{}')).toBe('VDDIO_1');
        expect(numberer.expand('VDD_{}')).toBe('VDD_2');
    });

    test('placeholder in the middle or at the start', () => {
        const numberer = new PinNameNumberer();
        expect(numberer.expand('P{}_EN')).toBe('P1_EN');
        expect(numberer.expand('{}V')).toBe('1V');
    });

    test('plain names are unchanged and use no counter', () => {
        const numberer = new PinNameNumberer();
        for (const name of ['GND', 'CS#', 'WR*', '{x}', '{', '']) {
            expect(numberer.expand(name)).toBe(name);
            expect(numberer.expand(name)).toBe(name);
        }
        expect(numberer.expand('GND_{}')).toBe('GND_1');
    });

    test('two placeholders is an error', () => {
        const numberer = new PinNameNumberer();
        expect(() => numberer.expand('V{}{}')).toThrow('may contain only one');
    });

    test('isTemplate', () => {
        expect(PinNameNumberer.isTemplate('VDD_{}')).toBe(true);
        expect(PinNameNumberer.isTemplate('GND')).toBe(false);
        expect(PinNameNumberer.isTemplate('{x}')).toBe(false);
        expect(PinNameNumberer.isTemplate(null)).toBe(false);
        expect(PinNameNumberer.isTemplate(5)).toBe(false);
    });
});

describe('Auto-numbered pin names in scripts', () => {
    test('pins: entries', async () => {
        await expectInlineScriptTest('pins: entries', new ScriptTest(`
tmp = create component:
    pins:
        1: "VDD_{}", "power_input"
        2: "PA0"
        5: "VDD_{}", "power_input"
        9: "VDD_{}", "power_input"

print(pins_match(tmp, "VDD_2"))
print(pins_match(tmp, "VDD_3"))
print(has_pin(tmp, "VDD"))
`, ['[5]', '[9]', 'false']));
    });

    test('3-element and 1-element array forms with arrange', async () => {
        await expectInlineScriptTest('array forms', new ScriptTest(`
tmp = create component:
    pins:
        1: ["VDD_{}", "power_input", "VCC"]
        2: ["VDD_{}"]
    arrange:
        left: "VDD_1", "VDD_2"

print(pins_match(tmp, "VDD_2"))
print(pins_match(tmp, "VDD_1"))
`, ['[2]', '[1]']));
    });

    test('numbering continues across units', async () => {
        await expectInlineScriptTest('units', new ScriptTest(`
tmp = create component:
    unit:
        pins:
            1: "GND_{}"
            2: "A"
    unit:
        pins:
            3: "GND_{}"
            4: "B"

print(pins_match(tmp, "GND_1"))
print(pins_match(tmp, "GND_2"))
`, ['[1]', '[3]']));
    });

    test('display: hpin commands', async () => {
        await expectInlineScriptTest('display hpin', new ScriptTest(`
tmp = create component:
    display: create graphic:
        crect: 0, 0, 100, 200
        hpin: 1, "VDD_{}", -150, -50, 100
        hpin: 2, "VDD_{}", -150, 50, 100

print(pins_match(tmp, "VDD_1"))
print(pins_match(tmp, "VDD_2"))
`, ['[1]', '[2]']));
    });

    test('shared display graphic numbers each component separately', async () => {
        await expectInlineScriptTest('shared display', new ScriptTest(`
G = create graphic:
    crect: 0, 0, 100, 200
    hpin: 1, "VDD_{}", -150, -50, 100
    hpin: 2, "VDD_{}", -150, 50, 100

a = create component:
    display: G

b = create component:
    display: G

print(pins_match(a, "VDD_1"))
print(pins_match(a, "VDD_2"))
print(pins_match(b, "VDD_1"))
print(pins_match(b, "VDD_2"))
`, ['[1]', '[2]', '[1]', '[2]']));
    });

    test('grouped keys', async () => {
        await expectInlineScriptTest('grouped keys', new ScriptTest(`
tmp = create component:
    pins:
        1, 5, 9: "VDD_{}", "power_input"
        2: "PA0"

print(pins_match(tmp, "VDD_1"))
print(pins_match(tmp, "VDD_2"))
print(pins_match(tmp, "VDD_3"))
`, ['[1]', '[5]', '[9]']));
    });

    test('# is not a placeholder', async () => {
        await expectInlineScriptTest('literal #', new ScriptTest(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "CS#"

print(has_pin(tmp, "CS#"))
`, ['true']));
    });
});

describe('Shared display graphic labels', () => {
    test('each component keeps its own expanded labels', async () => {
        /* G numbers differently per component; without the per-unit clone
           of `display`, B's labels would overwrite A's. */
        const { hasError, visitor } = await runScript(`
G = create graphic (params):
    crect: 0, 0, 100, 200
    if params.x == 1:
        hpin: 1, "VDD_{}", -150, -50, 100
    hpin: 2, "VDD_{}", -150, 50, 100

A = create component:
    display: G
    params:
        x: 1

B = create component:
    display: G
    params:
        x: 0

at A
wire right 100
to B pin 2
`);
        expect(hasError).toBe(false);

        const labelsByPinCount = new Map<number, [string, string][]>();
        for (const [, instance] of visitor.dumpInstances()) {
            const display = instance.getUnit().displayProp;
            if (display === null || display.pinNameOverrides.size === 0) {
                continue;
            }
            labelsByPinCount.set(instance.getUnit().pins.size,
                Array.from(display.pinNameOverrides.entries()));
        }

        // A has pins 1 and 2, B only pin 2
        expect(labelsByPinCount.get(2)).toEqual([['int-1', 'VDD_1'], ['int-2', 'VDD_2']]);
        expect(labelsByPinCount.get(1)).toEqual([['int-2', 'VDD_1']]);
    });
});

describe('Auto-numbered pin name errors', () => {
    test('two placeholders', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        1: "V{}{}"
        2: "A"
`);
        expect(message).toContain("may contain only one '{}' placeholder");
    });

    test('generated name clashes with a string pin id', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        "VDD_1": "X"
        2: "VDD_{}"
`);
        expect(message).toContain('is already used by pin');
    });

    test('generated name clashes with an explicit name', async () => {
        const script = `
tmp = create component:
    pins:
        1: "VDD_1"
        2: "VDD_{}"
`;
        const message = await runScriptExpectError(script);
        expect(message).toContain('is already used by pin');

        const err = await runScriptExpectErrorObject(script);
        expect(err.message).toContain('is already used by pin');
        expect(err.startToken).toBeDefined();
    });

    test('generated name clashes with an alt name', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        1: "A", "passive", "VDD_1"
        2: "VDD_{}"
`);
        expect(message).toContain('is already used by pin');
    });

    test('generated name clashes through display: hpin commands', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    display: create graphic:
        crect: 0, 0, 100, 200
        hpin: 1, "VDD_1", -150, -50, 100
        hpin: 2, "VDD_{}", -150, 50, 100
`);
        expect(message).toContain('is already used by pin');
    });

    test('base name does not resolve', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "VDD_{}"

at tmp pin "VDD"
wire right 100
`);
        // Existing message for an unknown pin reference
        expect(message).toContain('Invalid pin number VDD');
    });

    test('arrange: with the base name fails validation', async () => {
        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "VDD_{}"
    arrange:
        left: "VDD", "VDD_1"
`);
        expect(message).toContain('Could not find pin');
    });
});

describe('Auto-numbered pin names in arrange', () => {
    test('arrange: uses the numbered names', async () => {
        const { hasError, visitor } = await runScript(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "VDD_{}"
        3: "VDD_{}"
    arrange:
        left: "VDD_1"
        right: "VDD_2", "VDD_3"

at tmp pin "VDD_2"
wire right 100
`);
        expect(hasError).toBe(false);
        const unknown = visitor.getWarnings()
            .filter(w => w.code === WarningCode.ArrangePinUnknown);
        expect(unknown).toHaveLength(0);
    });

    test('single numbered name on a side', async () => {
        const { hasError, visitor } = await runScript(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "B"
    arrange:
        left: "VDD_1"
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(hasError).toBe(false);
        const unknown = visitor.getWarnings()
            .filter(w => w.code === WarningCode.ArrangePinUnknown);
        expect(unknown).toHaveLength(0);
    });

    test('single base name on a side fails validation', async () => {
        const err = await runScriptExpectErrorObject(`
tmp = create component:
    pins:
        1: "VDD_{}"
        2: "B"
    arrange:
        left: "VDD"
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(err.message).toContain('Could not find pin VDD');
        // The `left:` line
        expect(err.startToken.line).toBe(7);
    });

    test('single plain name on a side', async () => {
        const { hasError } = await runScript(`
tmp = create component:
    pins:
        1: "A"
        2: "B"
    arrange:
        left: "A"
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(hasError).toBe(false);

        const message = await runScriptExpectError(`
tmp = create component:
    pins:
        1: "A"
        2: "B"
    arrange:
        left: "C"
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(message).toContain('Could not find pin C');
    });

    test('same single name on two sides warns', async () => {
        const { hasError, visitor } = await runScript(`
tmp = create component:
    pins:
        1: "A"
        2: "B"
    arrange:
        left: "A"
        right: "A"

at tmp pin 2
wire right 100
`);
        expect(hasError).toBe(false);
        const duplicates = visitor.getWarnings()
            .filter(w => w.code === WarningCode.ArrangePinDuplicate);
        // The runtime check adds its own warning, so the count is not asserted
        expect(duplicates.map(w => w.message))
            .toContain('Pin A specified more than once');
    });

    test('single string pin id on a side', async () => {
        const { hasError } = await runScript(`
tmp = create component:
    pins:
        "PA": "X"
        2: "B"
    arrange:
        left: "PA"
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(hasError).toBe(false);
    });

    test('empty string on a side only warns', async () => {
        const { hasError, visitor } = await runScript(`
tmp = create component:
    pins:
        1: "A"
        2: "B"
    arrange:
        left: ""
        right: "B"

at tmp pin 2
wire right 100
`);
        expect(hasError).toBe(false);
        const unknown = visitor.getWarnings()
            .filter(w => w.code === WarningCode.ArrangePinUnknown);
        expect(unknown.length).toBeGreaterThan(0);
    });
});
