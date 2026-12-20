import { jest } from '@jest/globals';
import { mkdirSync, readFileSync } from 'fs';
import { CharStream, CommonTokenStream, ParserRuleContext, ParseTree } from 'antlr4ng';
import { getTestEnvironment, runScript } from './helpers';
import { renderScriptCustom } from '../src/pipeline.js';
import { RenderError } from '../src/errors.js';
import { KiCadNetListOutputHandler, ParseOutputHandler } from '../src/render/KiCadNetListOutputHandler.js';
import { KiCadSchOutputHandler } from '../src/render/KiCadSchOutputHandler.js';
import { KiCadVersion } from '../src/render/KiCadSchGenerator.js';
import { MainLexer } from '../src/lexer.js';
import { CircuitScriptParser } from '../src/antlr/CircuitScriptParser.js';
import { getLinePositionAsString } from '../src/utils.js';
import {
    ctxToWarningPosition, formatWarningPosition, formatWarnings, PipelineWarning,
    sortAndDedupeWarnings, WarningCode, WarningStage
} from '../src/objects/warnings.js';
import { WarnLogger, WarningHandling } from '../src/objects/WarnLogger.js';

const tmpFolder = '__tests__/tmp';
const renderPath = '__tests__/testData/renderData/';
const warningsPath = '__tests__/testData/warningsData/';

async function render(path: string, outputPaths: string[] = [],
    parseHandlers: ParseOutputHandler[] = [], extraOptions: Record<string, unknown> = {}) {
    const environment = getTestEnvironment();
    await environment.prepareSVGEnvironment();
    return renderScriptCustom(readFileSync(path, { encoding: 'utf8' }), outputPaths, {
        dumpNets: false,
        dumpData: false,
        showStats: false,
        environment,
        inputPath: path,
        ...extraOptions,
    }, parseHandlers, []);
}

function byCode(warnings: PipelineWarning[], code: WarningCode): PipelineWarning[] {
    return warnings.filter(w => w.code === code);
}

describe('pipeline warnings', () => {
    beforeAll(() => {
        mkdirSync(tmpFolder, { recursive: true });
    });

    describe('sortAndDedupeWarnings', () => {
        const pos = { line: 1, column: 1, endLine: 1, endColumn: 5 };

        test('removes duplicates and keeps entries that differ in fileName', () => {
            const a: PipelineWarning = { stage: WarningStage.Layout, code: WarningCode.LayoutPinMisaligned, message: 'm', position: pos };
            const result = sortAndDedupeWarnings([
                a,
                { ...a },
                { ...a, fileName: 'other.cst' },
            ]);
            expect(result).toHaveLength(2);
            expect(result[1].fileName).toEqual('other.cst');
        });

        test('orders by stage and keeps occurrence order within a stage', () => {
            const result = sortAndDedupeWarnings([
                { stage: WarningStage.Bom, code: WarningCode.BomNotPlaced, message: 'b1' },
                { stage: WarningStage.Layout, code: WarningCode.LayoutPinMisaligned, message: 'l1' },
                { stage: WarningStage.Execution, code: WarningCode.FunctionRedefined, message: 'e1' },
                { stage: WarningStage.Layout, code: WarningCode.LayoutPinMisaligned, message: 'l2' },
                { stage: WarningStage.Execution, code: WarningCode.FunctionRedefined, message: 'e2' },
            ]);
            expect(result.map(w => w.message)).toEqual(['e1', 'e2', 'l1', 'l2', 'b1']);
        });
    });

    describe('formatWarnings', () => {
        test('one line for a single warning, a list for several, stage printed once', () => {
            const text = formatWarnings([
                { stage: WarningStage.Execution, code: WarningCode.FunctionRedefined, message: 'e1' },
                {
                    stage: WarningStage.Layout, code: WarningCode.LayoutUnplacedPins, message: 'l1',
                    fileName: 'a.cst', position: { line: 11, column: 1, endLine: 11, endColumn: 11 },
                },
                { stage: WarningStage.Layout, code: WarningCode.LayoutPinMisaligned, message: 'l2' },
            ]);
            expect(text).toBe([
                'Execution: e1',
                'Layout:',
                '- l1 at a.cst:11:1-11:11',
                '- l2',
            ].join('\n'));
        });

        test('uses display labels for nodal analysis and BOM', () => {
            const text = formatWarnings([
                { stage: WarningStage.NodalAnalysis, code: WarningCode.NodalGndNotSet, message: 'n1' },
                { stage: WarningStage.Bom, code: WarningCode.BomNotPlaced, message: 'b1' },
            ]);
            expect(text).toBe('Nodal analysis: n1\nBOM: b1');
        });

        test('returns an empty string when there are no warnings', () => {
            expect(formatWarnings([])).toBe('');
        });
    });

    describe('WarnLogger', () => {
        test('add() stores entries in order and sets only the options given', () => {
            const warnLogger = new WarnLogger();
            warnLogger.add(WarningStage.Bom, WarningCode.BomNotPlaced, 'b1');
            warnLogger.add(WarningStage.Layout, WarningCode.LayoutUnplacedPins, 'l1', {
                fileName: 'a.cst', metadata: { pins: ['3'] },
            });

            expect(warnLogger.count).toBe(2);
            expect(warnLogger.getWarnings()).toEqual([
                { stage: WarningStage.Bom, code: WarningCode.BomNotPlaced, message: 'b1' },
                {
                    stage: WarningStage.Layout, code: WarningCode.LayoutUnplacedPins, message: 'l1',
                    fileName: 'a.cst', metadata: { pins: ['3'] },
                },
            ]);
        });

        test('finalize() sorts, dedupes and leaves the logged entries untouched', () => {
            const warnLogger = new WarnLogger();
            warnLogger.add(WarningStage.Bom, WarningCode.BomNotPlaced, 'b1');
            warnLogger.add(WarningStage.Execution, WarningCode.FunctionRedefined, 'e1');
            warnLogger.add(WarningStage.Execution, WarningCode.FunctionRedefined, 'e1');

            expect(warnLogger.finalize().map(w => w.message)).toEqual(['e1', 'b1']);
            expect(warnLogger.count).toBe(3);
            expect(warnLogger.getWarnings()[0].message).toBe('b1');
        });

        test('nodal-floating-nets is silenced by default but add() still returns the entry', () => {
            const warnLogger = new WarnLogger();
            const returned = warnLogger.add(WarningStage.NodalAnalysis, WarningCode.NodalFloatingNets, 'n1');
            warnLogger.add(WarningStage.NodalAnalysis, WarningCode.NodalGndNotSet, 'n2');

            expect(returned).toEqual({
                stage: WarningStage.NodalAnalysis, code: WarningCode.NodalFloatingNets, message: 'n1',
            });
            expect(warnLogger.getWarnings().map(w => w.code)).toEqual([WarningCode.NodalGndNotSet]);
            expect(warnLogger.finalize().map(w => w.code)).toEqual([WarningCode.NodalGndNotSet]);
        });

        test('options override the default handling per code and keep the other defaults', () => {
            const reportFloating = new WarnLogger({
                handling: { [WarningCode.NodalFloatingNets]: WarningHandling.Report },
            });
            reportFloating.add(WarningStage.NodalAnalysis, WarningCode.NodalFloatingNets, 'n1');
            expect(reportFloating.count).toBe(1);

            const silenceBom = new WarnLogger({
                handling: { [WarningCode.BomNotPlaced]: WarningHandling.Silence },
            });
            silenceBom.add(WarningStage.Bom, WarningCode.BomNotPlaced, 'b1');
            silenceBom.add(WarningStage.Bom, WarningCode.BomMissingValues, 'b2');
            silenceBom.add(WarningStage.NodalAnalysis, WarningCode.NodalFloatingNets, 'n1');
            expect(silenceBom.getWarnings().map(w => w.code)).toEqual([WarningCode.BomMissingValues]);
            expect(silenceBom.getHandling(WarningCode.NodalFloatingNets)).toBe(WarningHandling.Silence);
        });
    });

    test('nodal-floating-nets is raised by the solver but not returned from the pipeline', async () => {
        const addSpy = jest.spyOn(WarnLogger.prototype, 'add');
        try {
            const result = await render(`${warningsPath}nodalFloatingNets.cst`);
            const raisedCodes = addSpy.mock.calls.map(call => call[1]);
            expect(raisedCodes).toContain(WarningCode.NodalFloatingNets);
            expect(byCode(result.warnings, WarningCode.NodalFloatingNets)).toHaveLength(0);
        } finally {
            addSpy.mockRestore();
        }
    });

    describe('returned warnings have stage and code', () => {
        test('frame-unknown-property', async () => {
            const result = await render(`${renderPath}script102.cst`);
            const found = byCode(result.warnings, WarningCode.FrameUnknownProperty);
            expect(found.length).toBeGreaterThan(0);
            found.forEach(w => expect(w.stage).toEqual(WarningStage.Execution));
        });

        test('layout-unplaced-pins with metadata', async () => {
            const result = await render(`${warningsPath}unplacedPins.cst`);
            const found = byCode(result.warnings, WarningCode.LayoutUnplacedPins);
            expect(found).toHaveLength(1);

            const w = found[0];
            expect(w.stage).toEqual(WarningStage.Layout);
            expect(w.metadata).toBeDefined();
            const refdes = w.metadata!.refdes;
            expect(typeof refdes).toEqual('string');
            expect(w.metadata).toEqual({
                instanceName: 'COMP-1',
                refdes,
                // create component names its single unit 'unit'
                unitId: 'unit',
                pins: ['3'],
            });
            expect(w.message.startsWith(refdes as string)).toBe(true);
            expect(w.message.endsWith('has unplaced pins: 3')).toBe(true);
            expect(w.position).toBeDefined();
        });

        test('layout-unplaced-pins set only by layout', async () => {
            const result = await render(`${warningsPath}unplacedPinsNoWire.cst`);
            expect(byCode(result.warnings, WarningCode.LayoutUnplacedPins)).toHaveLength(1);
        });

        test('layout-unplaced-pins for instances created in a function', async () => {
            const result = await render(`${warningsPath}unplacedPinsInFunction.cst`);
            const found = byCode(result.warnings, WarningCode.LayoutUnplacedPins);
            expect(found).toHaveLength(2);
            expect(new Set(found.map(w => w.metadata!.refdes)).size).toEqual(2);
            expect(found.map(w => w.metadata!.instanceName).sort())
                .toEqual(['make-0.COMP-1', 'make-1.COMP-1']);
        });

        test('refdes-placeholder-not-indexed', async () => {
            const result = await render(`${renderPath}script142.cst`);
            const found = byCode(result.warnings, WarningCode.RefdesPlaceholderNotIndexed);
            expect(found.length).toBeGreaterThan(0);
            found.forEach(w => expect(w.stage).toEqual(WarningStage.Annotation));
        });

        test('function-redefined', async () => {
            const result = await render(`${warningsPath}functionRedefined.cst`);
            const found = byCode(result.warnings, WarningCode.FunctionRedefined);
            expect(found.length).toBeGreaterThan(0);
            found.forEach(w => expect(w.stage).toEqual(WarningStage.Execution));
        });

        test('copy-ignored points at the copy property and the component is not copied', async () => {
            const { visitor } = await runScript(
                readFileSync(`${warningsPath}copyIgnored.cst`, { encoding: 'utf8' }));
            const copies = [...visitor.dumpInstances().values()]
                .filter(i => i.typeProp === null && i._copyFrom !== null);
            expect(copies).toHaveLength(0);

            const result = await render(`${warningsPath}copyIgnored.cst`);
            const found = byCode(result.warnings, WarningCode.CopyIgnored);
            expect(found).toHaveLength(1);
            expect(found[0].stage).toEqual(WarningStage.Execution);
            expect(found[0].message).toContain("'copy' is only supported for components with type \"net\"");
            expect(found[0].position!.line).toBe(5);
            expect(found[0].fileName).toContain('copyIgnored.cst');
        });

        test.each([
            ['no type', '', 'true', 1],
            ['graphic', 'type: "graphic"', 'true', 1],
            ['numeric value', 'type: "res"', '1', 1],
            ['copy: false', 'type: "res"', 'false', 0],
            ['copy: 0', 'type: "res"', '0', 0],
            ['net', 'type: "net"', 'true', 0],
            ['net label', 'type: "net"\n    subtype: "label"', 'true', 0],
            ['net port', 'type: "net"\n    subtype: "port"', 'true', 0],
        ])('copy-ignored: %s', async (_name, typeLine, copy, count) => {
            const script = `c = create component:
    pins: 1
    copy: ${copy}
    ${typeLine}
    params:
        net_name: "N"

at c
wire right 100
add c
`;
            const { visitor } = await runScript(script);
            expect(byCode(visitor.warnLogger.finalize(), WarningCode.CopyIgnored)).toHaveLength(count);
            const copies = [...visitor.dumpInstances().values()].filter(i => i._copyFrom !== null);
            expect(copies).toHaveLength(typeLine.includes('"net"') ? 2 : 0);
        });

        test('copy-ignored is not raised by std components', async () => {
            const result = await render(`${renderPath}script84.cst`);
            expect(byCode(result.warnings, WarningCode.CopyIgnored)).toHaveLength(0);
        });
    });

    describe('component-namespace-annotation-invalid', () => {
        // The first call after this definition is on line 6
        const loadDef = 'from "std" import *\n\ndef load():\n    add res(1k)\n\n';
        const code = WarningCode.ComponentNamespaceAnnotationInvalid;

        test('name without an underscore is reported with the prefix used instead', async () => {
            const { hasError, visitor } = await runScript(loadDef + '@ load() #= U5\n@ load()\n');
            expect(hasError).toBe(false);
            const found = byCode(visitor.warnLogger.finalize(), code);
            expect(found).toHaveLength(1);
            expect(found[0].stage).toEqual(WarningStage.Execution);
            expect(found[0].message).toContain("'#= U5'");
            expect(found[0].message).toContain("'A1'");
            expect(found[0].position).toMatchObject({ line: 6, column: 10 });
        });

        test('name with an underscore is used without a warning', async () => {
            // With a single resistor the refdes is simplified to R1 and the prefix is lost
            const { hasError, visitor } = await runScript(loadDef + '@ load() #= _U5\n@ load()\n');
            expect(hasError).toBe(false);
            expect(byCode(visitor.warnLogger.finalize(), code)).toHaveLength(0);
            const refdes = visitor.getScope().getInstances()
                .filter(i => i.assignedRefDes !== null)
                .map(i => i.assignedRefDes!.toString());
            expect(refdes).toEqual(['U5R1_1', 'A1R1_2']);
        });

        test('empty comment is reported', async () => {
            const { hasError, visitor } = await runScript(loadDef + '@ load() #=\n');
            expect(hasError).toBe(false);
            const found = byCode(visitor.warnLogger.finalize(), code);
            expect(found).toHaveLength(1);
            expect(found[0].message).toContain("'#='");
        });

        test('call in a loop is reported once', async () => {
            const { hasError, visitor } = await runScript(
                loadDef + 'for i in range(2):\n    @ load() #= U5\n');
            expect(hasError).toBe(false);
            expect(visitor.getWarnings().filter(w => w.code === code)).toHaveLength(2);
            expect(byCode(visitor.warnLogger.finalize(), code)).toHaveLength(1);
        });
    });

    test('BOM warnings', async () => {
        const result = await render('__tests__/testData/bomData/script3.cst', [], [], { enableBom: true });
        const missing = byCode(result.warnings, WarningCode.BomMissingValues);
        const notPlaced = byCode(result.warnings, WarningCode.BomNotPlaced);
        expect(missing.some(w => w.message.includes('R2'))).toBe(true);
        expect(notPlaced).toHaveLength(1);
        expect(notPlaced[0].message).toContain('R3');
        [...missing, ...notPlaced].forEach(w => expect(w.stage).toEqual(WarningStage.Bom));
    });

    test('renderScriptCustom makes no console output', async () => {
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const result = await render(`${renderPath}script102.cst`);
            expect(result.warnings.length).toBeGreaterThan(0);
            expect(logSpy).not.toHaveBeenCalled();
            expect(warnSpy).not.toHaveBeenCalled();
            expect(errorSpy).not.toHaveBeenCalled();
        } finally {
            logSpy.mockRestore();
            warnSpy.mockRestore();
            errorSpy.mockRestore();
        }
    });

    describe('returned warnings are serialisable', () => {
        test('position replaces ctx', async () => {
            const result = await render(`${renderPath}script102.cst`);
            result.warnings.forEach(w => expect('ctx' in w).toBe(false));

            const w = byCode(result.warnings, WarningCode.FrameUnknownProperty)[0];
            expect(w.position).toBeDefined();
            const { line, column, endLine, endColumn } = w.position!;
            [line, column, endLine, endColumn].forEach(v => expect(typeof v).toEqual('number'));
            expect(() => JSON.stringify(result.warnings)).not.toThrow();
        });

        test('formatted position matches getLinePositionAsString', async () => {
            const path = `${renderPath}script102.cst`;
            const { visitor } = await runScript(readFileSync(path, { encoding: 'utf8' }), path);
            const withCtx = visitor.getWarnings().filter(w => w.ctx);
            expect(withCtx.length).toBeGreaterThan(0);
            withCtx.forEach(w => {
                expect(formatWarningPosition(ctxToWarningPosition(w.ctx!)!))
                    .toEqual(getLinePositionAsString(w.ctx!));
            });
        });

        test('formatted position matches for a multi-line ctx', () => {
            const script = readFileSync(`${warningsPath}unplacedPins.cst`, { encoding: 'utf8' });
            const lexer = new MainLexer(CharStream.fromString(script));
            const parser = new CircuitScriptParser(new CommonTokenStream(lexer));
            parser.removeErrorListeners();
            const tree = parser.script();

            const findMultiLine = (node: ParseTree): ParserRuleContext | null => {
                if (node instanceof ParserRuleContext && node.start && node.stop
                    && node.start.line !== node.stop.line && node.getText().includes('create')) {
                    return node;
                }
                for (let i = 0; i < node.getChildCount(); i++) {
                    const found = findMultiLine(node.getChild(i)!);
                    if (found) return found;
                }
                return null;
            };

            /* Search the statements below the root so the match is the
               `create component:` statement, not the whole script. */
            let ctx: ParserRuleContext | null = null;
            for (let i = 0; i < tree.getChildCount() && !ctx; i++) {
                ctx = findMultiLine(tree.getChild(i)!);
            }
            expect(ctx).not.toBeNull();
            expect(ctx!.start!.line).not.toEqual(ctx!.stop!.line);
            expect(formatWarningPosition(ctxToWarningPosition(ctx!)!))
                .toEqual(getLinePositionAsString(ctx!));
        });
    });

    test('thrown RenderError carries warnings', async () => {
        let caught: unknown;
        try {
            await render(`${renderPath}script102.cst`, [`${tmpFolder}/warnings-test.xyz`], []);
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(RenderError);
        const warnings = (caught as RenderError).warnings;
        expect(warnings).toBeDefined();
        const w = byCode(warnings!, WarningCode.FrameUnknownProperty)[0];
        expect(w).toBeDefined();
        expect(w.position).toBeDefined();
        expect('ctx' in w).toBe(false);
    });

    describe('layout-unplaced-pins without layout (.net output)', () => {
        test('single instance', async () => {
            const result = await render(`${warningsPath}unplacedPins.cst`,
                [`${tmpFolder}/unplaced.net`], [new KiCadNetListOutputHandler()]);
            const found = byCode(result.warnings, WarningCode.LayoutUnplacedPins);
            expect(found).toHaveLength(1);
            expect(found[0].metadata!.refdes).not.toBeNull();
        });

        test('layout is skipped: no wire means no unplaced-pin report', async () => {
            const result = await render(`${warningsPath}unplacedPinsNoWire.cst`,
                [`${tmpFolder}/unplaced-nowire.net`], [new KiCadNetListOutputHandler()]);
            expect(byCode(result.warnings, WarningCode.LayoutUnplacedPins)).toHaveLength(0);
        });

        test('instances created in a function', async () => {
            const result = await render(`${warningsPath}unplacedPinsInFunction.cst`,
                [`${tmpFolder}/unplaced-fn.net`], [new KiCadNetListOutputHandler()]);
            const found = byCode(result.warnings, WarningCode.LayoutUnplacedPins);
            expect(found).toHaveLength(2);
            expect(found.map(w => w.metadata!.instanceName).sort())
                .toEqual(['make-0.COMP-1', 'make-1.COMP-1']);

            const roundTrip = JSON.parse(JSON.stringify(result.warnings)) as PipelineWarning[];
            expect(byCode(roundTrip, WarningCode.LayoutUnplacedPins).map(w => w.metadata))
                .toEqual(found.map(w => w.metadata));
        });
    });

    test('export-missing-footprint for .kicad_sch', async () => {
        const environment = getTestEnvironment();
        const result = await render(`${warningsPath}noFootprint.cst`,
            [`${tmpFolder}/nofp.kicad_sch`],
            [new KiCadSchOutputHandler(KiCadVersion.V9, environment.getPackageVersion())]);
        const found = byCode(result.warnings, WarningCode.ExportMissingFootprint);
        expect(found).toHaveLength(1);
        expect(found[0].stage).toEqual(WarningStage.Export);
        expect(found[0].message.endsWith('(2 pins) has no footprint assigned')).toBe(true);
        expect(found[0].position).toBeDefined();
    });
});
