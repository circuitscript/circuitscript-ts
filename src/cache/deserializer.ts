/*
 * Copyright 2023 Liu Weihao
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ExecutionContext } from '../execute.js';
import { Logger } from '../logger.js';
import { CFunctionEntry, ImportedLibrary } from '../objects/types.js';
import { ImportFileResult } from '../BaseVisitor.js';
import { LibraryCacheIR, SerializedExpression, SerializedFunctionDef } from './types.js';
import { RuntimeExecutionError } from '../errors.js';

/**
 * Deserializes a cached library IR back into an ImportedLibrary.
 *
 * @param ir            - The cached IR to restore
 * @param name          - Library name (import identifier, no extension)
 * @param libraryNamespace  - Namespace string for the library
 * @param filePathUsed  - Absolute file path of the library file
 * @param importContext     - The ExecutionContext created for this import
 * @param parseAndVisit     - Callback that runs lex+parse+visit on text and
 *                            fills importContext.scope with the parsed functions
 * @param logger            - Logger for messages emitted while deserializing
 */
export function deserializeLibraryScope(
    ir: LibraryCacheIR,
    name: string,
    libraryNamespace: string,
    filePathUsed: string,
    importContext: ExecutionContext,
    parseAndVisit: (miniScript: string, lineOffset: number) => ImportFileResult,

    enterContext: () => ExecutionContext,
    exitContext: () => void,

    libraryFileHash: string,
    log: (...params: unknown[]) => void,
): ImportedLibrary {

    // Build the ImportedLibrary — tree/tokens are not available from cache
    const importedLibrary = new ImportedLibrary(
        name,
        libraryNamespace,
        filePathUsed,
        null, null,
        importContext,
        libraryFileHash
    );

    // Handle imports first.
    enterContext();
    for (const importStatement of ir.imports) {
        const [line, , statement] = importStatement;
        parseAndVisit(statement, line - 1);
    }

    const sequence = parseImportSequence(ir);
    for(const seq of sequence){
        const [type, item] = seq;

        if (type === 'function') {
            const func = item;
            const { name, uniqueId } = func;
            log(`import seq ${type}: ${name}`);

            const functionEntry = importContext.createFunctionLazyLoaded(
                importContext.namespace, name, uniqueId, filePathUsed);

            functionEntry.lazyLoader = (funcEntry: CFunctionEntry) => {
                importContext.log(`loading lazy function ${name}`);

                // If execute is null, then the function is not loaded yet.
                if (functionEntry.execute === null) {
                    // Enter previously created library context
                    const lazyLoadedContext = enterContext();

                    /* When parsed, the function will have a new CFunctionEntry
                    * for the same symbol name, because the createFunction 
                    * method re-creates functions. Use a defined property to 
                    * track this. */
                    lazyLoadedContext.trackFirstDefinedFunction = true;

                    // Line offset is needed to correctly position the code chunk.
                    // Needed to ensure correct refdes annotations.
                    const [line, , sourceText] = func.sourceText;
                    const { tokens, tree } = parseAndVisit(sourceText, line - 1);

                    importedLibrary.referencedTokens.push([tokens, tree]);

                    exitContext();

                    if (lazyLoadedContext.firstDefinedFunction !== null){
                        // Update the original library function entry.
                        functionEntry.tokens = tokens;
                        functionEntry.tree = tree;
                        functionEntry.execute = lazyLoadedContext.firstDefinedFunction.execute;
                    } else {
                        throw new RuntimeExecutionError(`Failed to load library function: ${name}`);
                    }

                    lazyLoadedContext.trackFirstDefinedFunction = false;
                    lazyLoadedContext.firstDefinedFunction = null;
                }

                // Update the funcEntry accordingly so that it no longer
                // has the lazy state.
                funcEntry.execute = functionEntry.execute;
                funcEntry.tokens = functionEntry.tokens;
                funcEntry.tree = functionEntry.tree;
            }
        } else if(type === 'top'){  
            const [line, col, sourceText] = item as SerializedExpression;
            const {tokens, tree} = parseAndVisit(sourceText, line - 1);
            importedLibrary.referencedTokens.push([tokens, tree]);
        }
    }

    exitContext();

    return importedLibrary;
}

function parseImportSequence(cacheIr: LibraryCacheIR): (['function', SerializedFunctionDef] | ['top', SerializedExpression])[] {
    const sequence = [];
    cacheIr.functions.forEach(item => {
        const [line, column] = item.sourceText;
        sequence.push([line, column, 'function', item]);
    });

    cacheIr.topLevel.forEach(item => {
        const [line, column] = item;
        sequence.push([line, column, 'top', item]);
    });

    sequence.sort((a, b) => {
        const [lineA, colA] = a;
        const [lineB, colB] = b;

        if (lineA < lineB) {
            return -1;
        } else if (lineA > lineB) {
            return 1;
        } else {
            if (colA < colB) {
                return -1;
            } else if (colA > colB) {
                return 1;
            } else {
                return 0;
            }
        }
    });

    return sequence.map(item => {
        return [item[2], item[3]];
    })
}