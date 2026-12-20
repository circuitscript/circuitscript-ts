/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "path";

import { CommonTokenStream, ParserRuleContext, RecognitionException } from "antlr4ng";
import { DefaultPostAnnotationCallback } from "./annotate/DefaultPostAnnotationCallback.js";
import { ScriptContext } from "./antlr/CircuitScriptParser.js";
import { OnErrorHandler, BaseVisitor, ImportFileResult } from "./BaseVisitor.js";
import { generateBom, generateBomCSV, saveBomOutputCsv } from "./BomGeneration.js";
import { NodeScriptEnvironment } from "./environment/environment.js";
import { defaultZoomScale, GlobalDocumentName, FrameType, RefdesAssignmentMode } from "./globals.js";
import { NetGraph, collectUnplacedPinWarnings } from "./render/graph.js";
import { ScriptOptions, RenderScriptReturn } from "./helpers.js";
import type { BomWarnings } from "./helpers.js";
import { LayoutEngine } from "./render/layout.js";
import { Logger } from "./logger.js";
import { ClassComponent } from "./objects/ClassComponent.js";
import { formatScenarioResults } from "./objects/Scenario.js";
import { Frame, FrameParamKeys } from "./objects/Frame.js";
import { FrameAction, SequenceAction } from "./objects/ExecutionScope.js";
import { ComponentPinNet, DocumentVariable, ImportedLibrary } from "./objects/types.js";
import { parseFileWithVisitor } from "./parser.js";
import { KiCadNetListOutputHandler, ParseOutputHandler } from "./render/KiCadNetListOutputHandler.js";
import { KiCadSchOutputHandler, KiCadVersion } from "./render/KiCadSchOutputHandler.js";
import { renderSheetsToSVG, generateSvgOutput, generatePdfOutput,
    clonePlainCanvas, applyInteractiveMarkup } from "./render/render.js";
import { generateComponentMetadata, type ComponentMeta, generateFrameMetadata, type FrameMeta } from "./render/generateOutputMetadata.js";
import { generateHtmlOutput } from "./render/html/generateHtmlOutput.js";
import { slimInteractiveSvg, moveTextAttributesToCss } from "./render/html/slimSvg.js";
import { ERCReportItem, ERCSeverity, EvaluateERCRules } from "./rules-check/rules.js";
import { assertDefined, getOrThrow, generateDebugSequenceAction,
    sequenceActionString, SimpleStopwatch} from "./utils.js";
import { WarningCode, WarningStage } from "./objects/warnings.js";
import type { WarnLogger } from "./objects/WarnLogger.js";
import { ParserVisitor } from "./visitor.js";
import { getStylesFromDocument } from "./styles.js";
import { BaseError, RuntimeExecutionError, ParseSyntaxError, ParseError, 
    RenderError, AutoWireFailedError, 
    AutoWireFailedError_} from "./errors.js";
import { NgSpiceNetListOutputHandler } from "./render/NgSpiceNetListOutputHandler.js";

export async function renderScript(scriptData: string, outputPaths: string[],
    options: ScriptOptions): Promise<RenderScriptReturn> {

    const kiCadVersion = options.kiCadVersion === '10' ? KiCadVersion.V10 : KiCadVersion.V9;
    const env = options.environment;

    const parseHandlers = [
        new KiCadNetListOutputHandler(),
        new KiCadSchOutputHandler(kiCadVersion, env.getPackageVersion()),
        new NgSpiceNetListOutputHandler(),
    ];

    return renderScriptCustom(scriptData, outputPaths, options, parseHandlers,
        [DefaultPostAnnotationCallback]);
}

// TODO: have a unifying way to hook callbacks into different parts of the render flow.
export async function renderScriptCustom(scriptData: string, outputPaths: string[],
    options: ScriptOptions, parseHandlers: ParseOutputHandler[],

    postAnnotationCallbacks: (
        (options: ScriptOptions, 
            scriptData: string,
            tree: ScriptContext,
            tokens:CommonTokenStream, 
            componentLinks:Map<ParserRuleContext, ClassComponent>,
            componentNamespaceLinks: Map<ParserRuleContext, string>,
            importedLibraries: ImportedLibrary[],
            environment: NodeScriptEnvironment,
            warnLogger?: WarnLogger) => void)[]

): Promise<RenderScriptReturn> {

    const {
        dumpNets = false,
        dumpData = false,
        showStats = false,
        enableErc = false,
        enableBom = false,
        lexerDiagnostics = false,
        lexerVerbose = false,
        lexerTokens = false,
        lexerMapping = false,
        lexerSummary = false,

        inputPath = '',

        bomOutputPath = undefined,
        environment,

        outputReturnType = 'svg'
    } = options;
    
    const errors: BaseError[] = [];
    const onErrorHandler: OnErrorHandler =
        (message: string, context: ParserRuleContext, error?: unknown) => {
            if (error && error instanceof RuntimeExecutionError) {
                errors.push(error);
            } else if (error instanceof ParseSyntaxError) {
                errors.push(error);
            } else if (error && error instanceof RecognitionException) {
                if (context !== null) {
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- parser rule contexts always carry start/stop tokens
                    errors.push(new ParseSyntaxError(message, context.start!, context.stop!));
                } else {
                    if (error.recognizer) {
                        const recognizer = error.recognizer;
                        errors.push(new ParseSyntaxError(message, {
                            line: recognizer.currentTokenStartLine,
                            column: recognizer.currentTokenColumn
                        }));
                    } else {
                        errors.push(new ParseSyntaxError(message));
                    }
                }
            } else {
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- parser rule contexts always carry start/stop tokens
                errors.push(new ParseError(message, context.start!, context.stop!));
            }
        };

    const visitor = new ParserVisitor(true, onErrorHandler, environment);
    visitor.logger.enabled = dumpData;
    if (options.maxNetRenameAttempts !== undefined) {
        visitor.settings.maxNetRenameAttempts = options.maxNetRenameAttempts;
    }
    environment.setCurrentFile(inputPath);
    visitor.log(`current file: ${inputPath}`);

    if (options.updateSource) {
        // When source needs to be updated, disable reading from 
        // cache to load the full context.
        visitor.enableCachedImportsRead = false;
        visitor.enableCacheImports = false;

        // Allow cache to be updated still.
        visitor.enableCachedImportsWrite = true;
    }

    visitor.onImportFile = (visitor: BaseVisitor, filePath:string, 
        fileData: string, errorHandler, fileLineOffset=0)
        : ImportFileResult => {

        visitor.enterFile(filePath);

        // Clear the errors array.
        const numErrors = errors.length;

        const result =
            parseFileWithVisitor(visitor, fileData, {
                enableLexerDiagnostics: lexerDiagnostics,
                enableLexerVerbose: lexerVerbose,
                lineOffset: fileLineOffset,
            });

        const { throwError, tree, tokens } = result;
        let { hasError, hasParseError } = result;

        if (errors.length > numErrors) {
            // Some parsing errors...
            hasError = true;
            hasParseError = true;
        }

        visitor.exitFile();

        // Raise exception if there are errors in imported files
        if (hasError || hasParseError) {

            let importErrorMsg = "";
            if (throwError){
                importErrorMsg = ": " + throwError.message;
            }

            throw new ParseError(`Error parsing imported file: ${filePath}${importErrorMsg}`, undefined, undefined, filePath);
        }

        return { hasError, hasParseError, tree, tokens};
    }

    const dumpDirectory = environment.getRelativeToModule('/dump/');

    if (dumpData) {
        console.log('Dump data to:', dumpDirectory);
        if (!environment.existsSync(dumpDirectory)) {
            environment.mkdirSync(dumpDirectory);
        }
    }

    if (inputPath !== '') {
        // Set input path as the first file.
        visitor.enterFile(inputPath);
    }

    await visitor.resolveImportsAndLoad(inputPath, scriptData);
    const importedFiles = visitor.importedFilepaths;

    const { tree, parser, tokens, lexer,
        parserTimeTaken,
        lexerTimeTaken, throwError } = await parseFileWithVisitor(visitor, scriptData, {
            enableLexerDiagnostics: lexerDiagnostics,
            enableLexerVerbose: lexerVerbose,
            enableLexerTokenStream: lexerTokens !== false || lexerMapping !== false,
        });

    showStats && console.log('Lexing took:', lexerTimeTaken);
    showStats && console.log('Parsing took:', parserTimeTaken);

    // Print lexer diagnostics if enabled
    if (lexerDiagnostics && lexer.diagnosticCollector) {
        console.log('\n');

        // Print operation summary if requested
        if (lexerSummary) {
            lexer.diagnosticCollector.printLexerOperationSummary();
        }

        // Print token stream if requested
        if (lexerTokens !== false) {
            const limit = typeof lexerTokens === 'number' ? lexerTokens : undefined;
            lexer.diagnosticCollector.printTokenStream(limit);
        }

        // Print character-to-token mapping if requested
        if (lexerMapping !== false) {
            if (typeof lexerMapping === 'string') {
                // Parse line range like "1-10"
                const match = lexerMapping.match(/^(\d+)-(\d+)$/);
                if (match) {
                    const startLine = parseInt(match[1], 10);
                    const endLine = parseInt(match[2], 10);
                    lexer.diagnosticCollector.printCharacterToTokenMapping(startLine, endLine);
                } else {
                    console.log('Invalid line range format. Use format like "1-10"');
                }
            } else {
                // Print all lines
                lexer.diagnosticCollector.printCharacterToTokenMapping();
            }
        }

        // Always print the performance report
        lexer.diagnosticCollector.printReport();

        const recommendations = lexer.diagnosticCollector.getRecommendations();
        if (recommendations.length > 0) {
            console.log('Performance Recommendations:');
            recommendations.forEach((rec, idx) => {
                console.log(`  ${idx + 1}. ${rec}`);
            });
            console.log('');
        }
    }

    let dumpedNets: ComponentPinNet[] | undefined;

    let svgOutput = "";
    let htmlOutput: string | null = null;
    let componentMeta: ComponentMeta[] | null = null;
    let frameMeta: FrameMeta[] | null = null;
    let dataSvgOutput: string | null = null;
    let ercResults: ERCReportItem[] = [];
    let bomTable: string[][] | undefined;
    let bomWarnings: BomWarnings | undefined;

    // Attach warnings collected so far to any RenderError thrown below
    try {
        try {
            visitor.annotateComponents(options.simplifyRefdes ?? true,
                options.refdesMode ?? (options.indexedRefdes === false ? RefdesAssignmentMode.Flat : undefined));
            options = { ...options, refdesMode: visitor.getRefdesMode() };
        } catch (err) {
            throw new RenderError(`Error during component annotation: ${err}`, 'annotation');
        }

        const componentLinks = visitor.getComponentCtxLinks();
        const componentNamespaceLinks = visitor.getComponentNamespaceCtxLinks();

        const importedLibraries = visitor.getImportedLibraries();
        for (let i = 0; i < postAnnotationCallbacks.length; i++) {
            await postAnnotationCallbacks[i](options, scriptData, tree, 
                tokens, componentLinks, componentNamespaceLinks, 
                importedLibraries, environment, visitor.warnLogger);
        }

        visitor.cacheLibraries();

        if (dumpNets) {
            dumpedNets = visitor.dumpNets();
            // dumpedNets.forEach(item => console.log(item.join(" | ")));
        }

        dumpData && environment.writeFileSync(dumpDirectory + 'tree.lisp', tree.toStringTree(null, parser));
        dumpData && environment.writeFileSync(dumpDirectory + 'raw-parser.txt', visitor.logger.dump());

        if (throwError){
            errors.push(throwError);
        }

        visitor.printScenarioResults();

        if (errors.length === 0 && throwError === undefined){
            const { frameComponent } = visitor.applySheetFrameComponent();

            // await writeFile('dump/raw-netlist.json', JSON.stringify(visitor.dump2(), null, 2));

            const { sequence, nets } = visitor.getGraph();

            // If KiCad output is selected and no Sheet frame exists in the sequence,
            // wrap the entire sequence in an auto-generated Sheet frame.
            const isKiCadOutput = outputPaths.some(p => path.extname(p).substring(1) === 'kicad_sch') &&
                parseHandlers.some(h => h instanceof KiCadSchOutputHandler);

            // If is kicad output and there is not user defined sheet, then add
            // a sheet.
            if (isKiCadOutput) {
                const hasSheetFrame = sequence.some(
                    item => item[0] === SequenceAction.Frame && (item[1] as Frame).frameType === FrameType.Sheet
                );

                if (!hasSheetFrame) {
                    const autoFrame = new Frame(1, FrameType.Sheet);
                    sequence.unshift([SequenceAction.Frame, autoFrame, FrameAction.Enter]);
                    sequence.push([SequenceAction.Frame, autoFrame, FrameAction.Exit]);

                    autoFrame.parameters
                        .set(FrameParamKeys.SheetType, frameComponent)
                        .set(FrameParamKeys.SheetNumber, 1)
                        .set(FrameParamKeys.SheetTotal, 1);
                }
            }

            // const tmpInstances = visitor.getExecutor().scope.instances;
            // for (const [instanceName, instance] of tmpInstances){
            //     console.log(instanceName);
            //     console.log(instance.pinNets);
            // }

            const documentVariable = visitor.getBuiltInVariable(GlobalDocumentName) as unknown as DocumentVariable;

            if (enableBom) {
                const bomConfig = documentVariable.bom;
                // verbose only gates the `Total items:` line (CLI/export path).
                const verbose = !!bomOutputPath;
                const { bom: bomData, unplacedItems, missingValues } =
                    generateBom(bomConfig, visitor.getScope().getInstances(), verbose);
                // generateBomCSV keeps raw cell values (qty is a number).
                bomTable = generateBomCSV(bomData, bomConfig)
                    .map(row => row.map(cell => String(cell ?? '')));
                bomWarnings = {
                    unplacedItems: [...unplacedItems].sort(),
                    missingValues: Object.fromEntries(
                        [...missingValues].map(([k, v]) => [k, [...v].sort()])),
                };
                for (const [key, items] of Object.entries(bomWarnings.missingValues)) {
                    visitor.warnLogger.add(WarningStage.Bom, WarningCode.BomMissingValues,
                        `Missing values for parameters ${key}: ${items.join(', ')}`);
                }
                if (bomWarnings.unplacedItems.length > 0) {
                    visitor.warnLogger.add(WarningStage.Bom, WarningCode.BomNotPlaced,
                        `Not placed: ${bomWarnings.unplacedItems.join(', ')}`);
                }
                if (bomOutputPath) {
                    await saveBomOutputCsv(environment, bomTable, bomOutputPath);
                    console.log('Generated BOM file', bomOutputPath);
                }
            }

            const tmpSequence = generateDebugSequenceAction(sequence).map(item => sequenceActionString(item));
            dumpData && environment.writeFileSync(dumpDirectory + 'raw-sequence.txt', tmpSequence.join('\n'));

        
            try {
                // Track which output paths have been handled by a parse handler.
                const handledPaths = new Set<string>();

                // beforeRender phase: call handlers for each output path.
                for (const outPath of outputPaths) {
                    const ext = path.extname(outPath).substring(1);
                    for (const handler of parseHandlers) {
                        if (handler.beforeRender) {
                            const keepParsing = handler.parse(visitor, outPath, ext);
                            if (!keepParsing) {
                                handledPaths.add(outPath);
                                break;
                            }
                        }
                    }
                }

                const logger = new Logger(dumpData);
                const graphEngine = new NetGraph(logger);
                const layoutEngine = new LayoutEngine(logger, undefined, visitor.warnLogger);
                const layoutTimer = new SimpleStopwatch();

                const documentStyles = getStylesFromDocument(documentVariable);

                let sheetFrames;

                // Handlers that run in the beforeRender phase (e.g. the KiCad and
                // ngspice netlist writers) produce their output straight from the
                // visitor and never look at the laid-out sheets. If they satisfied
                // every requested output path there is nothing left downstream that
                // consumes sheetFrames, so the whole layout pass can be skipped.
                // ERC still needs the graph, and an empty outputPaths means the
                // caller wants the rendered SVG back.
                const layoutNeeded = enableErc || outputPaths.length === 0 ||
                    outputReturnType === 'html' || outputReturnType === 'data-svg' ||
                    outputPaths.some(p => !handledPaths.has(p));

                try {
                    graphEngine.setStyles(documentStyles);

                    if (layoutNeeded) {
                        const { graph, containerFrames } =
                            graphEngine.generateLayoutGraph(sequence, nets);

                        sheetFrames = layoutEngine.runLayout(graph,
                            containerFrames, nets);

                        if (enableErc) {
                            const documentRules = (documentVariable as DocumentVariable & { rules?: Record<string, string> }).rules as Record<string, string>;
                            ercResults = EvaluateERCRules(visitor, graph, nets, documentRules);

                            if (ercResults.length > 0) {

                                const severityOrder = [ERCSeverity.Error, ERCSeverity.Warning, ERCSeverity.Info];
                                // Array.sort is stable, so original order is kept within a severity
                                const displayErcResults = ercResults
                                    .filter(i => i.severity !== ERCSeverity.Off)
                                    .sort((a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity));

                                const errorCount = displayErcResults.filter(i => i.severity === ERCSeverity.Error).length;
                                const warningCount = displayErcResults.filter(i => i.severity === ERCSeverity.Warning).length;
                                const infoCount = displayErcResults.filter(i => i.severity === ERCSeverity.Info).length;
                                console.log(`ERC found ${errorCount} error(s), ${warningCount} warning(s), ${infoCount} info:`);

                                displayErcResults.forEach((item, index) => {
                                    let position = "";
                                    if (item.start){
                                        const file = item.filePath ? `${item.filePath}: ` : "";
                                        position = `${file}line ${item.start.line}, column: ${item.start.column}: `
                                    }
                                    const label = item.severity === ERCSeverity.Error ? '[Error]' :
                                        item.severity === ERCSeverity.Warning ? '[Warning]' : '[Info]';
                                    console.log(`${(index + 1).toString().padStart(3)}. ${label} ${position}${item.type} - ${item.message}`);
                                });
                            } else {
                                console.log('No ERC issues found');
                            }
                        }
                    }

                } catch (err) {
                    let useErr = err;
                    // This error is rewrapped to include ParserRuleContext info.
                    if (err instanceof AutoWireFailedError_){
                        const errCtx = getOrThrow(visitor.wireCtxLinks, err.wire, "wire context");
                        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- wire contexts always carry start/stop tokens
                        useErr = new AutoWireFailedError(err.message, errCtx.start!,
                            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- wire contexts always carry start/stop tokens
                            errCtx.stop!);
                    }

                    dumpData && environment.writeFileSync(dumpDirectory + 'raw-layout.txt', layoutEngine.logger.dump());
                    throw new RenderError(`Error during layout generation`,
                        'layout', {cause: useErr});
                } finally {
                    /* Runs whether layout ran, was skipped or threw. Unplaced pins
                       are read after annotation so messages use the final refdes. */
                    collectUnplacedPinWarnings(visitor.getScope().getInstances(), visitor.warnLogger);
                }

                showStats && console.log('Layout took:', layoutTimer.lap());

                dumpData && environment.writeFileSync(dumpDirectory + 'raw-layout.txt', layoutEngine.logger.dump());

                // afterRender phase: call handlers for each unhandled output path.
                for (const outPath of outputPaths) {
                    if (handledPaths.has(outPath)) continue;
                    const ext = path.extname(outPath).substring(1);
                    for (const handler of parseHandlers) {
                        if (handler.afterRender) {
                            const keepParsing = handler.parse(visitor, outPath, ext, sheetFrames);
                            if (!keepParsing) {
                                handledPaths.add(outPath);
                                break;
                            }
                        }
                    }
                }

                // Determine which paths still need SVG/PDF rendering.
                const remainingPaths = outputPaths.filter(p => !handledPaths.has(p));
                const htmlPaths = remainingPaths.filter(p => path.extname(p) === '.html');
                const wantsDataSvg = outputReturnType === 'html'
                    || outputReturnType === 'data-svg'
                    || htmlPaths.length > 0;

                if (remainingPaths.length > 0 || outputPaths.length === 0 || wantsDataSvg) {
                    // Getting here means something still needs the laid-out sheets,
                    // which is exactly what made layoutNeeded true above - so the
                    // layout pass did run and sheetFrames is populated.
                    const renderedSheets = assertDefined(sheetFrames, "Sheet frames missing after layout");

                    // The base SVG render is only needed for .svg/.pdf output, or
                    // when no output path was given and the caller wants the SVG
                    // string back. HTML output uses its own interactive render pass.
                    const needsBaseSvg = remainingPaths.some(p => {
                            const ext = path.extname(p).substring(1);
                            return ext === 'svg' || ext === 'pdf';
                        }) ||
                        (outputPaths.length === 0 && outputReturnType === 'svg');

                    const generateSvgTimer = new SimpleStopwatch();

                    const renderLogger = new Logger(dumpData);
                    let canvas;
                    let metadata;
                    try {
                        ({ canvas, metadata } = renderSheetsToSVG(renderedSheets,
                            renderLogger, documentVariable, documentStyles));
                    } catch (err) {
                        throw new RenderError(`Error during SVG generation: ${err}`, 'svg_generation');
                    }

                    showStats && console.log('Render took:', generateSvgTimer.lap());

                    dumpData && environment.writeFileSync(dumpDirectory + 'raw-render.txt', renderLogger.dump());

                    let svgCanvas;
                    if (needsBaseSvg) {
                        // Clone so applyInteractiveMarkup/generatePdfOutput can 
                        // mutate `canvas` without affecting this plain output.
                        svgCanvas = wantsDataSvg ? clonePlainCanvas(canvas) : canvas;
                        try {
                            svgOutput = generateSvgOutput(svgCanvas, defaultZoomScale);
                        } catch (err) {
                            throw new RenderError(`Error generating SVG output: ${err}`, 'svg_output');
                        }
                    }

                    if (wantsDataSvg) {
                        const interactiveTimer = new SimpleStopwatch();
                        try {
                            applyInteractiveMarkup(metadata); // mutates `canvas` in place
                            dataSvgOutput = slimInteractiveSvg(
                                generateSvgOutput(canvas, defaultZoomScale));
                        } catch (err) {
                            throw new RenderError(`Error during interactive SVG generation: ${err}`, 'svg_generation');
                        }

                        showStats && console.log('Interactive render took:', interactiveTimer.lap());

                        componentMeta = generateComponentMetadata(renderedSheets);
                        frameMeta = generateFrameMetadata(renderedSheets);
                        if (outputReturnType === 'html' || htmlPaths.length > 0) {
                            htmlOutput = generateHtmlOutput(moveTextAttributesToCss(dataSvgOutput),
                                componentMeta, frameMeta, environment,
                                inputPath ? path.dirname(inputPath) : null);
                        }
                    }

                    if (remainingPaths.length === 0) {
                        // No output paths — SVG string will be returned to caller.
                    } else {
                        let sheetSize = "A4";
                        let sheetSizeDefined = false;
                        if (frameComponent) {
                            sheetSize = frameComponent.getParam(FrameParamKeys.PaperSize);
                            sheetSizeDefined = true;
                        }

                        // pdfkit pulls in a large dependency tree (fontkit, brotli,
                        // png-js, restructure) that is only needed for .pdf output,
                        // so it is loaded on demand rather than at module scope.
                        let PDFDocument: typeof import('pdfkit') | undefined;
                        if (remainingPaths.some(p => path.extname(p) === '.pdf')) {
                            PDFDocument = (await import('pdfkit')).default;
                        }

                        for (const outPath of remainingPaths) {
                            const ext = path.extname(outPath).substring(1);
                            if (ext === 'svg') {
                                try {
                                    environment.writeFileSync(outPath, svgOutput);
                                } catch (err) {
                                    throw new RenderError(`Error writing SVG file: ${err}`, 'file_output');
                                }
                            } else if (ext === 'pdf') {
                                try {
                                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- PDFDocument is loaded by the environment before pdf output is requested
                                    const doc = new PDFDocument!({
                                        layout: 'landscape',
                                        size: sheetSize
                                    });
                                    const outputStream = environment.createWriteStream(outPath);

                                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- svgCanvas is built whenever svg/pdf output is requested
                                    generatePdfOutput(doc, svgCanvas!, sheetSize, sheetSizeDefined, documentStyles, 1);

                                    doc.pipe(outputStream);
                                    doc.end();
                                } catch (err) {
                                    throw new RenderError(`Error generating PDF file: ${err}`, 'pdf_output');
                                }
                            } else if (ext === 'html') {
                                try {
                                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- htmlOutput is built whenever html output is requested
                                    environment.writeFileSync(outPath, htmlOutput!);
                                } catch (err) {
                                    throw new RenderError(`Error generating HTML file: ${err}`, 'html_output');
                                }
                            } else {
                                throw new RenderError(`Invalid output format: ${ext}`, 'file_output');
                            }
                            console.log('Generated file', outPath);
                        }
                    }
                }
            } catch (err) {
                throw new RenderError(`Error during rendering: ${err}`,
                    'output_generation', {cause: err});
            }
        }
    } catch (err) {
        if (err instanceof RenderError) {
            err.warnings = visitor.warnLogger.finalize();
        }
        throw err;
    }

    let outputReturn: string;
    let outputExtra: ComponentMeta[] | null = null;
    let frameExtra: FrameMeta[] | null = null;

    if (outputReturnType === 'html') {
        outputReturn = htmlOutput ?? "";
    } else if (outputReturnType === 'data-svg') {
        outputReturn = dataSvgOutput ?? "";
        outputExtra = componentMeta;
        frameExtra = frameMeta;
    } else {
        outputReturn = svgOutput;
    }

    const results: RenderScriptReturn = {
        outputReturn, outputExtra, frameExtra, errors, importedFiles,
        warnings: visitor.warnLogger.finalize(),
    }

    if (enableErc && ercResults) {
        results.ercResults = ercResults;
    }

    if (bomTable) {
        results.bomTable = bomTable;
        results.bomWarnings = bomWarnings;
    }

    if (dumpedNets) {
        results.nets = dumpedNets;
    }

    if (visitor.scenarios.length > 0) {
        results.scenarioResults = formatScenarioResults(visitor.scenarios);
        results.scenarioFailureCount = visitor.scenarios.filter(s => !s.finalPass).length;
    }

    return results;
}