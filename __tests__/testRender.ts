import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, 
    unlinkSync } from 'fs';
import PDFDocument from "pdfkit";
import crypto from 'crypto';

import { generatePdfOutput, generateSvgOutput, renderSheetsToSVG } from "../src/render/render.js";
import { compareSvgToFile, getTestEnvironment, orderNets, parseNets, renderCommon, runScript,
    runScriptExpectError } from "./helpers.js";
import { renderScript } from "../src/pipeline.js";
import { defaultZoomScale } from '../src/globals.js';
import { Logger } from '../src/logger.js';
import { getStylesFromDocument } from '../src/styles.js';
import { WarningCode } from '../src/objects/warnings.js';

const mainPath = '__tests__/testData/renderData/';

describe('Render tests', () => {

    test.each([
        ['script1.cst', 'variant and branch rendering'],
        ['script2.cst', 'simple function'],
        ['script3.cst', 'simple frame'],
        ['script4.cst', 'drawing functions for graphics'],
        ['script5.cst', 'drawing 180 deg flipped components'],
        ['script6.cst', 'join command'],
        ['script7.cst', 'parallel command'],
        ['script8.cst', 'point block command'],
        ['script9.cst', 'start immediately with `add component` command'],
        ['script10.cst', 'start immediately with `wire` command'],
        ['script11.cst', 'flipx and flipy parameters'],
        ['script12.cst', 'flipx, flipy, angle parameters with multiple components'],
        ['script13.cst', 'anchor modifier'],

        ['script14.cst', 'text graphic expression'],
        ['script15.cst', 'component follows wire orientation'],
        ['script16.cst', 'component with defined pin follows wire orientation'],
        ['script17.cst', 'component with arc graphic expr'],

        // Check that the correct pin positions are generated for
        // custom drawn symbols
        ['script18.cst', 'symbol custom with pin position'],

        ['script19.cst', 'ports (in, out, io, any)'],

        ['script20.cst', 'module with ports'],

        ['script21.cst', 'decimal places causing issues with junctions and layout'],

        ['script22.cst', 'catch repeated nodes in the origin nodes list'],

        ['script23.cst', 'multiple sheet commands'],
        ['script24.cst', 'single sheet command'],
        ['script25.cst', 'test blank spaces at start and end in symbol custom'],

        ['script26.cst', 'for command in graphics expr'],
        ['script27.cst', 'label angle check'],
        ['script28.cst', 'component width and height prop'],

        ['script29.cst', 'frame direction arrange row to next line'],
        ['script30.cst', 'frame direction arrange column to next line'],

        ['script31.cst', 'branch within function'],

        ['script32.cst', 'complex wire merging and intersections'],
        ['script33.cst', 'maintain current component through multiple branch levels'],
        
        ['script34.cst', 'node1--node2 and node2--node1 should not be the same'],
        ['script35.cst', 'pin_only=true hides pin id and name (equivalent to display_id=false, display_name=false)'],
        
        ['script36.cst', 'data expression parsing in pin selection'],
        ['script37.cst', 'rendering circle in symbol'],
        ['script38.cst', 'net graphical properties, multi net component references same net'],
        ['script39.cst', 'Path blocks nested within for loop'],
        ['script40.cst', 'Test correct graph when `at` block contains `point` path block'],
        ['script41.cst', 'string and number Pin Ids for create component'],
        ['script42.cst', 'extract PinIds from create component `display` prop'],
        ['script43.cst', 'do not move non-copy component in frame'],
        
        // Refdes generation related
        ['script44.cst', 'refdes within for and while loop'],
        ['script45.cst', 'refdes within functions'],
        ['script46.cst', 'refdes in at blocks'],
        ['script48.cst', 'refdes number for repeated function calls'],

        // Refdes annotation parsing
        ['script47.cst', 'refdes annotation parsing: script44.cst with changed refdes and annotations'],
        ['script49.cst', 'refdes annotation parsing: script45.cst with changed refdes and annotations'],
        ['script50.cst', 'refdes annotation parsing: script46.cst with changed refdes and annotations'],
        ['script51.cst', 'refdes annotation parsing: script48.cst with changed refdes and annotations'],
        ['script52.cst', 'refdes annotation parsing with repeated annotations'],

        // import syntax forms
        ['script53.cst', 'import syntax forms'],
        ['script54.cst', 'repeated specific imports'],
        ['script55.cst', 'specific imports followed by wildcard import'],

        // multi-unit components
        ['script56.cst', 'multi-unit component'],
        ['script57.cst', 'multi-unit component with pins expansion'],
        ['script58.cst', 'multi-unit component with arrange property'],

        // multi-file schematic with refdes loaded from external file
        ['script59/main.cst', 'multi file refdes with refdes from external file', 'script59'],

        ['script60.cst', 'grid style none'],
        ['script61.cst', 'grid color red'],

        ['script62.cst', 'label net color and properties'],
        ['script63.cst', 'document background color, line color and line width'],

        ['script64.cst', 'proper exit of path block levels'],

        // frame title alignment
        ['script65.cst', 'title alignment parameter in frame'],

        // frame alignment options for single and multi lines
        ['script66.cst', 'frame row direction alignment options, single line'],
        ['script67.cst', 'frame column direction alignment options, single line'],
        ['script68.cst', 'frame row direction alignment options, multi line'],
        ['script69.cst', 'frame column direction alignment options, multi line'],

        // wire direction after branch statement
        ['script70.cst', 'wire direction after branch and parallel statements'],

        ['script71.cst', 'single line expressions in at block'],

        ['script72.cst', 'nested point path block'],

        ['script73.cst', 'blank frames or sheets are still accepted'],
        ['script74.cst', 'title color, bold and italic font style'],
        ['script75.cst', 'different path block join styles'],
        ['script76.cst', 'flip:y works properly with wire direction.'],
        ['script77.cst', 'wire expression with different direction symbols'],
        ['script78.cst', 'Pin selection using pin name'],
        ['script79.cst', 'correct label text alignment (anchor, vanchor) for different angles and flipxy'],
        ['script80.cst', 'brackets in properties and drawing commands are handled properly'],
        ['script81.cst', 'double dot syntax works for assignment'],
        ['script82.cst', 'netclass properties set via double dot syntax after creation'],
        ['script83.cst', 'pin type short-forms normalize to canonical forms'],
        ['script84.cst', 'all std.cst components rendered'],
        ['script85.cst', 'Pin order declaration does not affect the next pin selected'],
        ['script86.cst', 'Multiple pin ids/keys in the at command block.'],
        ['script87.cst', 'Multiple keys in the create components pins assignment.'],
        ['script88.cst', 'String literal syntax for points'],
        ['script89.cst', 'Graphical path commands for m and l'],
        ['script90.cst', 'Bus creation and nets linking through buses'],
        ['script91.cst', 'multiple buses'],
        ['script92.cst', 'Custom symbol with stroke and fill color for light/dark mode'],
        ['script93.cst', 'multi-line text with newlines and blank-space lines renders correctly (regression)'],
        ['script94.cst', 'named var= custom color hooks, alongside a plain dark= only color'],

        ['script98.cst',  'arrange entries reference pins by name on all four sides'],
        ['script99.cst',  'arrange list mixes pin ids, pin names and blank slots'],
        ['script100.cst', 'pin referenced by both id and name is de-duplicated'],
        ['script103.cst', 'pin spacing in bus definition'],
        ['script104.cst', 'Labels on buses'],
        ['script105.cst', 'Labels on buses, label created first.'],
        ['script106.cst', 'frame row/column header syntax with titles (nested)'],
        ['script107.cst', 'frame body title overrides header title'],
        ['script108.cst', 'frame layout modifier and property overrides'],
        ['script109.cst', 'sheet row/column header syntax'],
        ['script110.cst', 'graphic if / else if / else branches'],
        ['script111.cst', 'Label function direction arrow'],

        // bare at: block
        ['script118.cst', 'bare at: block continues from current component'],
        ['script119.cst', 'bare at: block variants'],

        // graphic pre: block
        ['script123.cst', 'graphic pre: block assignments feed later commands'],
        ['script124.cst', 'When parent scope net is merged with higher priority child scope net.'],
        ['script125.cst', 'Different ways to set the label anchor parameter'],
        ['script126.cst', 'Parent scope net merged with higher priority child scope net, using different label instances'],

        // imports script127-import.cst from the same folder
        ['script127.cst', 'sheet closes the active frame properly'],

        ['script128.cst', 'Label function font_size and color parameters'],
        ['script134.cst', 'Label font_size override is written as inline style'],
        ['script135.cst', 'Colliding generated child scope nets are renamed'],
        ['script136.cst', 'wire auto-orientation keeps the connected pin on the wire with user flips'],
        ['script130.cst', 'Graphic table: command'],
        ['script140.cst', 'Graphic table: markdown command'],
        ['script141.cst', 'Graphic table: markdown cells expand params templates'],
        ['script142.cst', 'Handle placeholder refdes at incorrect position and show warning'],
        ['script143.cst', 'module without ports property'],
        ['script144.cst', 'continue wire from last location in module contains'],
        ['script138.cst', 'bare graphic with subtype no_connect, reused twice'],
        ['script139.cst', 'bare graphic with subtype text'],
        ['script145.cst', 'text() anchor parameter, left and right'],
        ['script146.cst', 'multiple instances of same bus net drawn is drawn correctly'],
        ['script147.cst', 'SymbolCustom refdes and mpn label placement params'],

        ['script131.cst', 'place_default frame param: unplaced parts, nets and ground still drawn'],

        ['script149.cst', 'pin names with {} placeholder are auto-numbered'],
        ['script150.cst', 'component modifiers apply to create graphic components'],
        ['script151.cst', 'component pin_length prop']

    ])('render - %s (%s)', async (scriptPath, title, extra = "") => {
        const { sheetFrames, documentVariable, componentPinNets } = await renderCommon(mainPath + scriptPath);

        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames, 
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        let useSvgPath = scriptPath;
        if (extra !== ""){
            useSvgPath = extra;
        }

        const netFileBase = useSvgPath.endsWith('.cst') ? useSvgPath.slice(0, -'.cst'.length) : useSvgPath;
        const expectedNets = parseNets(
            readFileSync(mainPath + "nets/" + netFileBase + ".cst.net", { encoding: 'utf8' }));
        expect(orderNets(componentPinNets)).toStrictEqual(orderNets(expectedNets));

        const expectedSvgOutput = readFileSync(mainPath + "svgs/" + useSvgPath + ".svg", { encoding: 'utf8' });
        const doPixelCheck = false;

        const usePixelCheck = doPixelCheck && svgOutput !== expectedSvgOutput;
        let pixelCheckOk = true;

        if (usePixelCheck){
            const expectedSvgPath = `${mainPath}svgs/${useSvgPath}.svg`;
            console.log("run manual pixel check: " + useSvgPath);
            const pixCompare = compareSvgToFile(expectedSvgPath, svgOutput);

            // const outputDiff = pixCompare.diffPng;
            // writeFileSync(`${expectedSvgPath}-diff.png`, outputDiff);
            // writeFileSync(`${expectedSvgPath}-img1.png`, PNG.sync.write(pixCompare.img1));
            // writeFileSync(`${expectedSvgPath}-img2.png`, PNG.sync.write(pixCompare.img2));

            pixelCheckOk = pixCompare.numDiffPixels >= 0 && pixCompare.numDiffPixels < 10;
        }

        expect(pixelCheckOk).toBe(true);
        // Exact match is skipped only when the pixel check is used instead
        expect(usePixelCheck ? expectedSvgOutput : svgOutput).toEqual(expectedSvgOutput);

        // Do not spit out all the differences
        expect(usePixelCheck || svgOutput === expectedSvgOutput).toEqual(true);
    });

    test('pdf output', async () => {
        const scriptPath = 'script1.cst';
        
        const targetFolder = mainPath + "pdfs/";
        const targetPdf = targetFolder + scriptPath + ".pdf";

        if (!existsSync(targetFolder)){
            mkdirSync(targetFolder);
        }

        // Remove the original file first
        if (existsSync(targetPdf)) {
            unlinkSync(targetPdf);
        }

        // First, generate the PDF
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + scriptPath);

        const documentStyles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames, 
            new Logger(), documentVariable, documentStyles);

        // Full ISO time string is given, because the CI server might
        // have a different timezone
        const useDate = new Date("2024-10-31T16:00:00.000Z");

        const sheetSize = "A4";
        const doc = new PDFDocument({
            layout: 'landscape',
            size: sheetSize,
            info: {
                CreationDate: useDate,
            }
        });

        generatePdfOutput(doc, svgCanvas, sheetSize, false, documentStyles, 1);
        const outputStream = createWriteStream(targetPdf);
        doc.pipe(outputStream);
        doc.end();

        // Wait for stream to finish
        await new Promise(resolve => {
            outputStream.on('finish', () => {
                resolve();
            });
        });

        expect(existsSync(targetPdf)).toEqual(true);

        // Done creating PDF, now generate the md5 hash for comparison
        const hash = crypto.createHash('md5');
        hash.setEncoding('hex');

        const result = await new Promise(resolve => {
            const fd = createReadStream(targetPdf);

            fd.on('end', () => {
                hash.end();
                resolve(hash.read());
            });

            fd.pipe(hash);
        });

        // Use file hash to verify that files are the same.
        expect(result).toEqual('f437ead12a430d5e85e9412ce961d35b');
    });

    test('text newline handling - svg height regression', async () => {
        const scriptPath = 'script93.cst';

        const { sheetFrames, documentVariable } = await renderCommon(mainPath + scriptPath);
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames, 
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        const widthMatch = svgOutput.match(/width="([\d.]+)"/);
        const heightMatch = svgOutput.match(/height="([\d.]+)"/);

        expect(widthMatch).not.toBeNull();
        expect(heightMatch).not.toBeNull();

        const width = Number(widthMatch![1]);
        const height = Number(heightMatch![1]);

        // Values captured once the multi-line text height regression (`.plain()` not
        // measuring `\n`-separated lines) is fixed. A height regression that collapses
        // the 6-line text block back down will fail this bound.
        expect(width).toBeCloseTo(335.9776364, 1);
        expect(height).toBeCloseTo(265.062356717, 1);
    });

    test('graphic if / else if / else labels render per branch', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script110.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);
        const count = (text: string): number => svgOutput.split(text).length - 1;

        const rendered = [
            'IF_ONE', 'ELIF_TWO', 'ELIF_THREE', 'ELSE_OTHER',
            'IFONLY_SHOWN', 'IFELSE_TRUE', 'IFELSE_FALSE',
            'FIRST_ELIF_A', 'MULTI_ONE', 'MULTI_ELSE',
            'UNDECL_ELSE', 'UNDECL2_ELSE',
            'LOOP_IF', 'LOOP_ELIF', 'LOOP_ELSE'
        ];
        for (const label of rendered) {
            expect(svgOutput).toContain(label);
            expect(count(label)).toBe(1);
        }

        const notRendered = [
            'FIRST_IF', 'FIRST_ELIF_B', 'FIRST_ELSE',
            'UNDECL_IF', 'UNDECL2_IF', 'UNDECL2_ELIF'
        ];
        for (const label of notRendered) {
            expect(svgOutput).not.toContain(label);
        }
    });

    test('sheet_Ax revision/title defaults with per-sheet overrides', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script148.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);
        const count = (text: string): number => svgOutput.split(text).length - 1;

        expect(count('Rev: R2')).toBe(2);
        expect(count('Rev: R5')).toBe(1);
        expect(count('DOC_TITLE')).toBe(2);
        expect(count('SHEET_ONE')).toBe(1);
        expect(svgOutput).not.toContain('Sheet title');
        expect(svgOutput).not.toContain('Rev: V1');
    });

    test('sheet_Ax date default with per-sheet overrides', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'scriptSheetDate.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);
        const count = (text: string): number => svgOutput.split(text).length - 1;

        expect(count('Date: 2026-12-31')).toBe(1);
        expect(count('Date: 2027-01-15')).toBe(1);
        expect(count('Date: ')).toBe(2);
    });

    test('every sheet_Ax accepts revision, title and date and keeps defaults', async () => {
        const environment = getTestEnvironment();
        await environment.prepareSVGEnvironment();

        const render = (sheetCall: string) => renderScript(
            `from "std" import *\n\ndocument.sheet_type = ${sheetCall}\ngnd = dgnd()\n\nsheet:\n    at gnd\n    wire down 100\n    to gnd\n`,
            [], {
                dumpNets: false, dumpData: false, showStats: false,
                environment, inputPath: 'scratch.cst',
            });

        for (const size of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']) {
            const result = await render(
                `sheet_${size}(revision="RX_${size}", title="T_${size}", date="D_${size}")`);
            expect(result.errors.length).toBe(0);
            expect(result.outputReturn).toContain(`Rev: RX_${size}`);
            expect(result.outputReturn).toContain(`T_${size}`);
            expect(result.outputReturn).toContain(`Date: D_${size}`);
            expect(result.outputReturn).toContain(`Size: ${size}`);
        }

        // Positional revision, previously ignored by sheet_A6
        const positional = await render('sheet_A6("R2")');
        expect(positional.errors.length).toBe(0);
        expect(positional.outputReturn).toContain('Rev: R2');

        const result = await render('sheet_A4()');
        expect(result.errors.length).toBe(0);
        expect(result.outputReturn).toContain('Rev: V1');
        expect(result.outputReturn).toContain('Sheet title');
        expect(result.outputReturn).not.toContain('Date: ');
    });

    test('graphic pre: block variables drive later commands', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script123.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);
        const count = (text: string): number => svgOutput.split(text).length - 1;

        const rendered = [
            'PRE_BASIC', 'PRE_PARAM_A', 'PRE_PARAM_B',
            'PRE_IF_1', 'PRE_IF_2', 'PRE_IF_3', 'PRE_FOR', 'PRE_GATE_ON',
            'PRE_TWICE_2', 'PRE_CALL_5',
            'A_OUT', 'A_IN', 'A_IO', 'A_NONE'
        ];
        for (const label of rendered) {
            expect(count(label)).toBe(1);
        }
        expect(svgOutput).not.toContain('PRE_GATE_OFF');

        // Label offset (translate x, y) of the group wrapping the label text.
        const offset = (label: string): [number, number] => {
            const match = new RegExp(
                `matrix\\(1,0,0,1,([-\\d.e]+),([-\\d.e]+)\\)"><text[^>]*><tspan[^>]*>${label}</tspan>`
            ).exec(svgOutput);
            expect(match).not.toBeNull();
            return [Number(match![1]), Number(match![2])];
        };

        // Default label y is -10 units (-0.354); offset = 40 gives -1.116.
        expect(offset('PRE_BASIC')).toEqual([0, -1.116]);
        expect(offset('PRE_PARAM_A')).toEqual([0, -0.354]);
        // x = 10, 20, 30 selected by the if chain in pre:
        expect(offset('PRE_IF_1')[0]).toBeCloseTo(-0.254, 5);
        expect(offset('PRE_IF_2')[0]).toBeCloseTo(-0.508, 5);
        expect(offset('PRE_IF_3')[0]).toBeCloseTo(-0.762, 5);
        // total = 0 + 1 + 2 = 3, so x = 3 units
        expect(offset('PRE_FOR')[0]).toBeCloseTo(-0.0762, 5);
        // text_arrow_offset is -20 for out / in / io and 0 without an arrow
        expect(offset('A_OUT')[0]).toBeCloseTo(0.508, 5);
        expect(offset('A_IN')[0]).toBeCloseTo(0.508, 5);
        expect(offset('A_IO')[0]).toBeCloseTo(0.508, 5);
        expect(offset('A_NONE')[0]).toBe(0);

        // Arrow graphics: out 1, in 1, io 3 (two heads and a line), none 0.
        expect(count('class="graphicLine')).toBe(5);
    });

    test('label font_size and color parameters', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script128.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        // font-size of the <text> element wrapping a given label
        const fontSize = (label: string): number => {
            const match = new RegExp(
                `<text[^>]*font-size="([\\d.]+)"[^>]*><tspan[^>]*>${label}</tspan>`).exec(svgOutput);
            expect(match).not.toBeNull();
            return Number(match![1]);
        };

        expect(fontSize('big2')).toBeGreaterThan(fontSize('default1'));
        expect(fontSize('small3')).toBeLessThan(fontSize('default1'));
        expect(fontSize('both5')).toBeGreaterThan(fontSize('default1'));
        expect(fontSize('pos6')).toBeLessThan(fontSize('default1'));

        // font_size overrides must be inline styles, since the class rule wins over attributes
        const hasInlineFontSize = (label: string): boolean =>
            new RegExp(`<text[^>]*style="[^"]*font-size[^"]*"[^>]*><tspan[^>]*>${label}</tspan>`)
                .test(svgOutput);
        expect(hasInlineFontSize('big2')).toBe(true);
        expect(hasInlineFontSize('small3')).toBe(true);
        expect(hasInlineFontSize('default1')).toBe(false);

        // default labels keep the themed color, overridden labels use the literal color
        expect(svgOutput).toContain('var(--cs-label-color)');
        expect(svgOutput).toContain('red');
        expect(svgOutput).toContain('blue');
        expect(svgOutput).toContain('green');

        // text(): color applies, font_size still applies
        expect(fontSize('text red')).toEqual(fontSize('text default'));
        expect(fontSize('text big blue')).toBeGreaterThan(fontSize('text default'));

        // net() and supply(): font_size and color
        expect(fontSize('NETBIG')).toBeGreaterThan(fontSize('NETDEF'));
        expect(fontSize('SUPSMALL')).toBeLessThan(fontSize('SUPDEF'));
        expect(fontSize('SUPDEF')).toEqual(fontSize('NETDEF'));
    });

    test('var= custom color compiles to var(--cs-<name>) with a :root declaration', async () => {
        const scriptPath = 'script94.cst';

        const { sheetFrames, documentVariable } = await renderCommon(mainPath + scriptPath);
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames, 
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        expect(svgOutput).toContain('var(--cs-my-line)');
        expect(svgOutput).toContain('--cs-my-line:light-dark(blue, red);');

        expect(svgOutput).toContain('var(--cs-my-text)');
        expect(svgOutput).toContain('--cs-my-text:light-dark(purple, pink);');

        // fill uses dark= only (no var=) - stays an inline light-dark(), unchanged
        expect(svgOutput).toContain('light-dark(green, orange)');
        expect(svgOutput).not.toContain('--cs-my-fill');
    });

    // PDF-safe color resolution (no light-dark()/var() surviving into the
    // PDF-bound SVG) is covered separately in testRenderPdfColors.ts, which
    // mocks svg-to-pdfkit to inspect the string handed to it - doing that
    // here would break this file's 'pdf output' MD5 hash test below.

    test('the old bare two-positional-value color syntax throws a clear error', async () => {
        const scriptPath = 'script95.cst';

        await expect(renderCommon(mainPath + scriptPath)).rejects.toThrow();
    });

    test('var= colliding with a built-in theme variable name throws', async () => {
        const scriptPath = 'script96.cst';

        const { sheetFrames, documentVariable } = await renderCommon(mainPath + scriptPath);
        const styles = getStylesFromDocument(documentVariable);

        expect(() => renderSheetsToSVG(sheetFrames, new Logger(), documentVariable, styles)).toThrow();
    });

    test('arrange entries resolved cleanly by name emit no arrange warnings', async () => {
        const scriptPath = mainPath + 'script98.cst';
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);

        const messages = visitor.getWarnings().map(warning => warning.message);
        expect(messages).not.toContainEqual(
            expect.stringMatching(/arrange property/));
        expect(messages).not.toContainEqual(
            expect.stringMatching(/does not match pin definition/));
    });

    test('arrange entry matching no pin id or name throws', async () => {
        const scriptPath = mainPath + 'script101.cst';
        const message = await runScriptExpectError(
            readFileSync(scriptPath, { encoding: 'utf8' }));

        expect(message).toContain('Could not find pin MISSING');
    });

    test('pin referenced by both id and name warns as a duplicate', async () => {
        const scriptPath = mainPath + 'script100.cst';
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);

        const messages = visitor.getWarnings().map(warning => warning.message);
        expect(messages).toContainEqual(
            expect.stringContaining('specified more than once in arrange property'));
    });

    test('unknown frame property name warns instead of being silently dropped', async () => {
        const scriptPath = mainPath + 'script102.cst';
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);

        const messages = visitor.getWarnings().map(warning => warning.message);
        expect(messages).toContainEqual(
            expect.stringContaining('Unknown frame property "..widht"'));
        expect(messages).toContainEqual(
            expect.stringContaining('Unknown frame property "..dirction"'));
    });

    test.each(['script3.cst', 'script23.cst'])(
        'valid frame/sheet property names do not warn (%s)', async (fixture) => {
        const scriptPath = mainPath + fixture;
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);

        const messages = visitor.getWarnings().map(warning => warning.message);
        expect(messages).not.toContainEqual(
            expect.stringMatching(/Unknown frame property/));
    });

    test('graphic table: header text is bold and row text is not', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script130.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        const textTag = (label: string): string => {
            const match = new RegExp(
                `<text[^>]*>(?:(?!</text>)[\\s\\S])*?>${label}</tspan>`).exec(svgOutput);
            expect(match).not.toBeNull();
            return match![0];
        };

        expect(textTag('TBL_Ref')).toMatch(/font-weight="bold"/);
        expect(textTag('TBL_R1')).not.toMatch(/font-weight="bold"/);
        expect(textTag('TBL_Plain')).not.toMatch(/font-weight="bold"/);
        expect(svgOutput).toContain('TBL_C3');
    });

    test('graphic table: markdown header is bold and columns follow alignment', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script140.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        const textTag = (label: string): string => {
            const match = new RegExp(
                `<text[^>]*>(?:(?!</text>)[\\s\\S])*?>${label}</tspan>`).exec(svgOutput);
            expect(match).not.toBeNull();
            return match![0];
        };

        expect(textTag('MD_Ref')).toMatch(/font-weight="bold"/);
        expect(textTag('MD_R1')).not.toMatch(/font-weight="bold"/);
        expect(textTag('MD_10k')).toMatch(/text-anchor="middle"/);
        expect(textTag('MD_2')).toMatch(/text-anchor="end"/);
        expect(textTag('MD_R1')).not.toMatch(/text-anchor="(middle|end)"/);
        expect(svgOutput).toContain('MX_a|b');
    });

    test('graphic table: markdown cells expand {name} from graphic params', async () => {
        const { sheetFrames, documentVariable } = await renderCommon(mainPath + 'script141.cst');
        const styles = getStylesFromDocument(documentVariable);
        const { canvas: svgCanvas } = renderSheetsToSVG(sheetFrames,
            new Logger(), documentVariable, styles);
        const svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);

        expect(svgOutput).toContain('TP_10k');
        expect(svgOutput).toContain('TP_a|b');
        expect(svgOutput).toContain('TP_loc');
        expect(svgOutput).toContain('>5</tspan>');
        expect(svgOutput).toContain('TP_top');
        expect(svgOutput).toContain('>10k</tspan>');
        // params take precedence over a local with the same name
        expect(svgOutput).toContain('PAR_shared');
        expect(svgOutput).not.toContain('LOC_shared');
        // non-text locals and unknown names are left as written
        expect(svgOutput).toContain('{local_list}');
        expect(svgOutput).toContain('{unknown}');
        expect(svgOutput).not.toContain('{part}');
        expect(svgOutput).not.toContain('{local_tag}');
    });

    test.each([
        ['no separator row', '"\n| A | B |\n"', /separator/],
        ['too many cells', '"\n| A | B |\n|---|---|\n| 1 | 2 | 3 |\n"', /Too many cells/],
        ['non-string argument', '5', /single string argument/],
    ])('graphic table: malformed markdown (%s) throws', async (_name, arg, pattern) => {
        const script = `def mk():
    return create graphic (params):
        table: 0, 50, col_widths=[200, 200]
            markdown: ${arg}

c = mk()
at c pin 1
wire left 100
`;
        const message = await runScriptExpectError(script);
        expect(message).toMatch(pattern);
    });

    test.each([
        ['refdes_anchor', '"middle"', 'Invalid refdes_anchor'],
        ['mpn_anchor', '"middle"', 'Invalid mpn_anchor'],
        ['mpn_offsetx', '"abc"', 'Invalid numeric value'],
        ['refdes_offsety', '"abc"', 'Invalid numeric value'],
        ['refdes_angle', '45', 'Invalid refdes_angle'],
        ['mpn_angle', '"abc"', 'Invalid mpn_angle'],
    ])('label placement param %s: %s is rejected at creation', async (key, value, expected) => {
        const message = await runScriptExpectError(`
at create component:
    pins: 2
    arrange:
        left: 1, 2
    params:
        ${key}: ${value}
`);
        expect(message).toContain(expected);
    });

    test('place_default marks only non-net parts as unplaced', async () => {
        const scriptPath = mainPath + 'script131.cst';
        const { visitor } = await runScript(readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        const places = new Map<string, unknown[]>();
        visitor.getScope().getInstances().forEach(inst => {
            const key = inst.typeProp ?? '';
            places.set(key, [...(places.get(key) ?? []), inst.parameters.get('place')]);
        });
        expect([...places.get('res')!].sort()).toEqual([false, undefined]);
        expect(places.get('net')!.every(p => p === undefined)).toBe(true);
    });

    test('place_default with a non-boolean value throws', async () => {
        const message = await runScriptExpectError(
            readFileSync(mainPath + 'script132.cst', { encoding: 'utf8' }));
        expect(message).toMatch(/oolean/);
    });

    test('misspelt place_default warns as an unknown frame property', async () => {
        const scriptPath = mainPath + 'script133.cst';
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);
        expect(visitor.getWarnings().map(warning => warning.message)).toContainEqual(
            expect.stringContaining('Unknown frame property "..place_defualt"'));
    });

    test('placeholder refdes at a non-creation position warns to use a normal refdes', async () => {
        const scriptPath = mainPath + 'script142.cst';
        const { hasError, visitor } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);
        expect(visitor.getWarnings().map(warning => warning.message)).toContainEqual(
            expect.stringContaining("Placeholder refdes 'R33_'"));
        expect(visitor.getWarnings().map(warning => warning.message)).toContainEqual(
            expect.stringContaining("Change it to 'R33'"));
    });

    test('wire after module contains continues from the last location inside the module', async () => {
        const scriptPath = mainPath + 'script144.cst';
        const { hasError, componentPinNets } = await runScript(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath);

        expect(hasError).toEqual(false);

        // Inner 1k pin 2 is the last location in the module, outer 2k pin 1 continues from it
        const netOf = (instancePattern: RegExp, pin: number) =>
            componentPinNets.find(([, instance, p]) => instancePattern.test(instance) && p === pin)?.[0];

        const innerNet = netOf(/^--\..*res-\d+\.COMP-\d+-1k$/, 2);
        const outerNet = netOf(/^res-\d+\.COMP-\d+-2k$/, 1);
        expect(innerNet).toBeDefined();
        expect(outerNet).toEqual(innerNet);
    });

    test('contains on a non-module component', async () => {
        const script = `
from "std" import *
R1 = res(1k)
at R1.contains
`;
        const { hasError } = await runScript(script);
        expect(hasError).toEqual(true);
    });

    test('generated net rename throws when the attempt limit is exhausted', async () => {
        const scriptPath = mainPath + 'script135.cst';
        const message = await runScriptExpectError(
            readFileSync(scriptPath, { encoding: 'utf8' }), scriptPath, 0);
        expect(message).toContain('Unable to find an unused name');
        expect(message).toContain('after 0 attempts');
    });

    test('generated net rename succeeds with a limit of 1 attempt', async () => {
        const scriptPath = mainPath + 'script135.cst';
        const script = readFileSync(scriptPath, { encoding: 'utf8' });
        const { componentPinNets: defaultNets } = await runScript(script, scriptPath);
        const { hasError, componentPinNets } = await runScript(script, scriptPath,
            { maxNetRenameAttempts: 1 });
        expect(hasError).toEqual(false);
        expect(orderNets(componentPinNets)).toStrictEqual(orderNets(defaultNets));
    });
});

describe('Component pin_length property', () => {
    const componentWith = (pinLength: string): string => `
a = create component:
    pins: 2
    pin_length: ${pinLength}

at a
`;

    test.each(['0', '-100', '0.00001'])('pin_length: %s is rejected', async (value) => {
        const message = await runScriptExpectError(componentWith(value));
        expect(message).toContain("'pin_length'");
    });

    test('non-numeric pin_length in a unit block is rejected', async () => {
        const message = await runScriptExpectError(`
a = create component:
    unit:
        pins: 2
        pin_length: "a"

at a
`);
        expect(message).toContain("'pin_length'");
    });

    test('non-numeric top-level pin_length is rejected', async () => {
        const message = await runScriptExpectError(componentWith('"a"'));
        expect(message).toContain('Invalid numeric value');
    });

    const offGridWarnings = async (script: string) => {
        const { hasError, visitor } = await runScript(script);
        expect(hasError).toBe(false);
        return visitor.getWarnings()
            .filter(w => w.code === WarningCode.ComponentPinLengthOffGrid);
    };

    test('pin_length that is not a multiple of 50 warns', async () => {
        expect(await offGridWarnings(componentWith('75'))).toHaveLength(1);
    });

    test.each(['200', '50'])('pin_length: %s does not warn', async (value) => {
        expect(await offGridWarnings(componentWith(value))).toHaveLength(0);
    });

    test('off-grid pin_length warns once per unit that sets it', async () => {
        expect(await offGridWarnings(`
a = create component:
    unit:
        pins: 2
        pin_length: 75
    unit:
        pins: 2
        pin_length: 100

at a
`)).toHaveLength(1);
    });

    const moduleScript = (pinLengthLine: string): string => `from "std" import *

vcc = supply("VCC")
gnd = dgnd()

tmp = create module:
    width: 1000
    height: 700
${pinLengthLine}
    ports:
        left:  [1], "signal_a", "signal_c"
        right: [1], "signal_d"
        top:    [3], "signal_b"
        bottom: [3], "signal_e"

    contains:
        at port("signal_a") flip:"x"
        wire right 100 down 100
        add res(1k)

        wire down 100

        branch:
            wire right 100
            add port("signal_e", "output")

        wire down 100
        add res(2k)

        wire down 100 right 100
        to port("signal_c", "any")

        at port("signal_b", "io")
        wire right 100
        add res(3k)
        wire right 100
        to port("signal_d", "io")

at vcc
wire down 100 right 300
to tmp pin "signal_a"

at tmp pin "signal_c"
wire left 300 down 100
to gnd

at tmp pin "signal_e"
wire down 100
add res(5k)
wire down 100
to gnd

at label("input")
wire right 300 down 100
to tmp pin "signal_b"

at tmp pin "signal_d"
wire right 300
add label("output")
`;

    test('off-grid pin_length on a module does not warn', async () => {
        expect(await offGridWarnings(moduleScript('    pin_length: 75'))).toHaveLength(0);
    });

    test('pin_length does not change a module drawing', async () => {
        const environment = getTestEnvironment();
        await environment.prepareSVGEnvironment();

        const render = (script: string) => renderScript(script, [], {
            dumpNets: false, dumpData: false, showStats: false,
            environment, inputPath: 'scratch.cst',
        });

        const plain = await render(moduleScript(''));
        const withPinLength = await render(moduleScript('    pin_length: 200'));
        expect(plain.errors.length).toBe(0);
        expect(withPinLength.errors.length).toBe(0);
        expect(withPinLength.outputReturn).toBe(plain.outputReturn);
    });
});
