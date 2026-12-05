import { jest } from '@jest/globals';
import { execSync, spawnSync } from 'child_process';
import figlet from 'figlet';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'fs';
import { getTestEnvironment, loadScriptFromFile, readFile } from './helpers';
import { renderScriptCustom } from '../src/pipeline.js';

describe('test cli program', () => {
    const tmpFolder = '__tests__/tmp';
    const mainPath = '__tests__/testData/cliTest/';
    const renderPath = '__tests__/testData/renderData/';

    const baseCommandESM = 'dist/esm/main.js';
    const baseCommandCJS = 'dist/cjs/main.js';

    const baseCommand = `node ${baseCommandESM}`;

    describe('ERC output', () => {
        let ercOutput = '';

        beforeAll(() => {
            const cmd = `${baseCommand} ${mainPath}ercMixedSeverity.cst -x -e`;
            try {
                ercOutput = execSync(cmd, { stdio: 'pipe' }).toString();
            } catch (err) {
                // ERC errors give a non-zero exit code
                ercOutput = ((err as { stdout?: Buffer }).stdout ?? Buffer.from('')).toString();
            }
        });

        test('ERC header includes an info count', () => {
            expect(ercOutput).toMatch(/ERC found \d+ error\(s\), \d+ warning\(s\), \d+ info:/);
        });

        test('ERC results are ordered by severity', () => {
            const lines = ercOutput.split('\n');
            const firstOf = (label: string) => lines.findIndex(l => l.includes(label));
            const lastOf = (label: string) => lines.map(l => l.includes(label)).lastIndexOf(true);

            const firstError = firstOf('[Error]');
            const firstWarning = firstOf('[Warning]');
            const firstInfo = firstOf('[Info]');
            expect(firstError).toBeGreaterThanOrEqual(0);
            expect(firstWarning).toBeGreaterThanOrEqual(0);
            expect(firstInfo).toBeGreaterThanOrEqual(0);
            expect(firstError).toBeLessThan(firstWarning);
            expect(firstWarning).toBeLessThan(firstInfo);
            expect(lastOf('[Error]')).toBeLessThan(firstWarning);
            expect(lastOf('[Warning]')).toBeLessThan(firstInfo);
        });

        test('info results use the [Info] label', () => {
            expect(ercOutput).toContain('[Info]');
        });

        test('Off severity results are not displayed', () => {
            expect(ercOutput).not.toContain('POWER-NET-UNUSED');
        });
    });

    test('start program and display help', () => {
        const result = execSync(baseCommand).toString();

        const circuitscriptText = figlet.textSync('circuitscript', {
            font: 'Small Slant'
        });

        expect(result.includes(circuitscriptText)).toBe(true);
        
        const options =
            `Options:
  -V, --version                     output the version number
  -i, --input text <input text>     Input text directly
  -u, --update-source               Update source file with refdes annotation
  -j, --annotated-path [file-path]  Save annotated source file at given path
  -w, --watch                       Watch for file changes
  -n, --dump-nets                   Dump out net information
  -d, --dump-data                   Dump data during parsing
  -s, --stats                       Show stats during generation
  -x, --skip-output                 Skip output generation
  -e, --erc                         Enable ERC output
  -b, --bom [output-path]           Generate Bill of Materials in csv format
  --kicad-version <version>         KiCad schematic output version (9 or 10)
                                    (default: "9")
  --no-simplify-refdes              Disable simplification of single-instance
                                    indexed refdes (e.g. R1_1 → R1)
  --no-indexed-refdes               Disable indexed refdes for components in
                                    loops/functions; use running numbers
                                    instead (e.g. R1, R2 instead of R1_1, R1_2)
  --max-net-rename-attempts <n>     Max attempts to find an unused name for a
                                    colliding generated net (default 5000)
  --refdes-mode <mode>              Refdes mode for components in
                                    loops/functions: flat, indexed or
                                    indexed-flat (single counter per prefix,
                                    e.g. R1_1, R1_2, R1_3) (choices: "flat",
                                    "indexed", "indexed-flat")
  --o <fileName>                    Additional output paths, see below
                                    (default: [])
  -h, --help                        display help for command

Supported output formats (selected by output path extension):
  .svg         SVG schematic drawing
  .net         KiCad netlist file (for PCB import)
  .kicad_sch   KiCad schematic file
  .html        Interactive HTML viewer (pan/zoom, click-to-inspect)
  .pdf         PDF schematic drawing
  .cir         ngspice simulation netlist
`

        if (!result.includes(options)){
            console.log('failed comparison, got: ', result);
        }

        expect(result.includes(options)).toBe(true);
    });

    test.each([
        baseCommandESM,
        baseCommandCJS
    ])('pass in file and output directly: %s', (useCommand) => {
        const result = execSync('node ' + useCommand + ` ${renderPath}script1.cst`).toString();
        const expected = readFileSync(`${renderPath}svgs/script1.cst.svg`).toString();
        const isSimilar = result.trim() == expected;
        expect(isSimilar).toEqual(true);
    });

    test.each([false, true])('pass in file and output file (with stats: %s)', (withStatsFlag: boolean) => {
        const outputPath = '__tests__/tmp/result1.svg';
        if (existsSync(outputPath)) {
            unlinkSync(outputPath);
        }

        if (!existsSync(tmpFolder)) {
            mkdirSync(tmpFolder);
        }

        const statsFlag = withStatsFlag ? ' -s ' : '';

        const result = execSync(`${baseCommand} ${renderPath}script1.cst ${outputPath} ${statsFlag}`).toString();

        const outputFile = readFileSync(outputPath).toString();
        const expected = readFileSync(`${renderPath}svgs/script1.cst.svg`).toString();

        const isSimilar = outputFile.trim() == expected.trim();
        expect(isSimilar).toEqual(true);

        expect(
            result.includes('Lexing took:') &&
            result.includes('Parsing took:') &&
            result.includes('Layout took:') &&
            result.includes('Render took:')
        ).toBe(withStatsFlag);
    });

    test('generate pdf output', async () => {
        const folderPath = `${renderPath}pdfs/`;
        const outputPdf = `${folderPath}script1.cst.pdf`;

        if (existsSync(outputPdf)) {
            unlinkSync(outputPdf);
        }

        if (!existsSync(folderPath)){
            mkdirSync(folderPath);
        }

        execSync(baseCommand + ` ${renderPath}script1.cst ${outputPdf}`).toString();

        // A new pdf file should be created. Another test will be used
        // to test if the pdf generated is correct.
        expect(existsSync(outputPdf)).toEqual(true);
    });

    // Test that the generated annotation files matches the expected results.
    test.each([
        ['script44'],
        ['script45'],
        ['script46'],
    ])('generated annotations - %s', async (scriptName: string) => {
        
        const result = execSync(baseCommand + ` ${renderPath}${scriptName}.cst -xj ${mainPath}${scriptName}.annotated.cst`);
        const resultString = result.toString();

        const hasError = resultString.toLowerCase().indexOf('error') !== -1;
        expect(hasError).toEqual(false);

        const annotatedFile = await loadScriptFromFile(`${mainPath}${scriptName}.annotated.cst`);
        const expectedAnnotatedFile = await loadScriptFromFile(`${mainPath}${scriptName}.expected.annotated.cst`);
        expect(expectedAnnotatedFile).toEqual(annotatedFile);
    });

    // Test script taken from renderData/script59
    test('generate refdes external file', async () => {
        execSync(baseCommand + ` ${mainPath}script59/main.cst -xu`);

        // Check the generated refdes file (now named after main schematic file)
        const createdRefdesJson = await readFile(`${mainPath}script59/main.refdes.json`);
        const expectedRefdesJson = await readFile(`${mainPath}script59/main.expected.refdes.json`);

        const json1 = JSON.parse(createdRefdesJson);
        const json2 = JSON.parse(expectedRefdesJson);

        expect(JSON.stringify(json1)).toEqual(JSON.stringify(json2));
    });

    test('CLI direct text input and output', async () => {
        const textInput = `from "std" import *\n\nv5 = supply("5V")\ngnd = dgnd()\nat v5\nwire down 100\nadd res(10k)\nwire down 100\nto gnd`;
        const result = execSync(baseCommand + ` -i '${textInput}'`).toString();
        const expectedSvgOutput = await readFile(`${mainPath}/textInput.expected.svg`);

        if (result.trim() !== expectedSvgOutput.trim()){
            console.log("got result", result.trim());
        }
        
        expect(result.trim()).toEqual(expectedSvgOutput.trim());
    });

    describe('dump nets', () => {
        const netScript = `${mainPath}ercMixedSeverity.cst`;

        test('CLI -n prints net lines to stdout', () => {
            const result = execSync(`${baseCommand} ${netScript} -x -n`).toString();
            const netLines = result.split('\n').filter(l => l.includes(' | '));
            expect(netLines.length).toBeGreaterThan(0);
            netLines.forEach(line => {
                expect(line).toMatch(/^[^|]+( \| [^|]+)+$/);
            });
        });

        test('renderScriptCustom returns nets without console output', async () => {
            const environment = getTestEnvironment();
            await environment.prepareSVGEnvironment();
            const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
            try {
                const result = await renderScriptCustom(
                    readFileSync(netScript, { encoding: 'utf8' }), [], {
                        dumpNets: true, dumpData: false, showStats: false,
                        environment, inputPath: netScript,
                    }, [], []);
                expect(result.nets).toBeDefined();
                expect(result.nets!.length).toBeGreaterThan(0);
                expect(logSpy).not.toHaveBeenCalled();
            } finally {
                logSpy.mockRestore();
            }
        });
    });

    describe('warnings and errors on stderr', () => {
        beforeAll(() => {
            mkdirSync(tmpFolder, { recursive: true });
        });

        test('warnings go to stderr, not stdout', () => {
            const result = spawnSync('node', [baseCommandESM,
                `${renderPath}script102.cst`, `${tmpFolder}/warnings-cli.svg`], { encoding: 'utf8' });
            expect(result.stderr).toContain('Execution:');
            expect(result.stdout).not.toContain('Execution:');
        });

        test('render errors go to stderr, not stdout', () => {
            const result = spawnSync('node', [baseCommandESM,
                `${mainPath}syntaxError.cst`], { encoding: 'utf8' });
            expect(result.stderr).toContain('Render failed due to syntax or parsing errors');
            expect(result.stdout).not.toContain('Render failed due to syntax or parsing errors');
            expect(result.status).toEqual(1);
        });
    });

    describe('exit codes', () => {
        const rulesCheckPath = '__tests__/testData/rulesCheckData/';

        const runAndGetStatus = (cmd: string): number | undefined => {
            try {
                execSync(cmd, { stdio: 'pipe' });
                return 0;
            } catch (error) {
                return (error as { status?: number }).status;
            }
        };

        test('exits with status 1 on syntax error', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${mainPath}syntaxError.cst -x`);
            expect(status).toEqual(1);
        });

        test('exits with status 1 on failing scenario', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${mainPath}failingScenario.cst -x`);
            expect(status).toEqual(1);
        });

        test('exits with status 1 on ERC error when -e is used', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${rulesCheckPath}script6.cst -x -e`);
            expect(status).toEqual(1);
        });

        test('exits with status 0 on ERC error when -e is not used', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${rulesCheckPath}script6.cst -x`);
            expect(status).toEqual(0);
        });

        test('exits with status 0 with a custom --max-net-rename-attempts', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${renderPath}script135.cst -x --max-net-rename-attempts 10000`);
            expect(status).toEqual(0);
        });

        test.each(['0', 'abc', '5abc', '-3'])(
            'exits with status 1 on invalid --max-net-rename-attempts %s', (value) => {
            const status = runAndGetStatus(
                `${baseCommand} ${renderPath}script135.cst -x --max-net-rename-attempts=${value}`);
            expect(status).toEqual(1);
        });

        test('exits with status 0 on a clean script', () => {
            const status = runAndGetStatus(
                `${baseCommand} ${renderPath}script1.cst -x`);
            expect(status).toEqual(0);
        });
    });
});