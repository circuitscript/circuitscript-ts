/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { NodeScriptEnvironment } from './environment/environment.js';

// Matches: import "<name>"  (import_simple)
const IMPORT_SIMPLE_RE = /^import\s+"([^"]+)"/;
// Matches: from "<name>" import ...  (import_specific_or_all)
const IMPORT_FROM_RE = /^from\s+"([^"]*)"\s+import\b/;

/**
 * Extracts the import library names from the leading import statements in a .cst file's content.
 * Only scans lines until the first non-import, non-blank line (matching parser grammar behaviour).
 */
export function extractImportNames(fileData: string): string[] {
    const names: string[] = [];
    for (const rawLine of fileData.split('\n')) {
        const line = rawLine.trim();
        if (line === '' || line.startsWith('//') || line.startsWith('#')) continue;
        const simple = IMPORT_SIMPLE_RE.exec(line);
        if (simple) { names.push(simple[1]); continue; }
        const from = IMPORT_FROM_RE.exec(line);
        if (from) { names.push(from[1]); continue; }
        // First non-import expression — stop scanning
        break;
    }
    return names;
}

/**
 * Candidate filepaths for an import name, in lookup order: relative to
 * fromFile (as a path relative to cwd), then the default libs directory.
 */
export function getImportCandidatePaths(name: string,
    environment: NodeScriptEnvironment, fromFile: string): string[] {
    // Accept both with or without the .cst ending
    const useName = name.endsWith('.cst') ? name : name + '.cst';
    const absPath = environment.join(environment.getDirPath(fromFile), useName);
    const relPath = environment.relative(environment.getCurrentDirectory(), absPath);
    return [relPath, environment.getRelativeToDefaultLibs(useName)];
}

/**
 * Library name for an import string: leading `./` and a trailing `.cst`
 * removed, folders kept (`./lib` -> `lib`, `sub/main.cst` -> `sub/main`).
 */
export function getImportBindingName(name: string): string {
    let trimmed = name.trim();
    while (trimmed.startsWith('./')) {
        trimmed = trimmed.slice('./'.length);
    }
    
    const result = trimmed.endsWith('.cst') 
        ? trimmed.slice(0, -'.cst'.length) : trimmed;
    return result.replaceAll("/", ".");
}

export function getLibraryId(
    importPath: string,
    basePath: string,
    environment: NodeScriptEnvironment): string {

    const dir1 = environment.dirname(basePath);
    const dir2 = environment.dirname(importPath);
    const relative = environment.relative(dir1, dir2);

    if (relative.startsWith('.')){
        return environment.basename(importPath, '.cst');
    } else {
        const importPathFilename = environment.basename(importPath, '.cst');
        return environment.join(relative, importPathFilename).replaceAll('/', '.');
    }

}

/**
 * Resolves an import library name to filepath.
 * Searches relative to the current file first, then in the default libs directory.
 * If the import is relative to the current file, then a relative path is 
 * returned. Otherwise, an absolute file path is returned.
 * Returns null if the file cannot be found.
 */
async function resolveImportPath(
    name: string,
    environment: NodeScriptEnvironment
): Promise<string | null> {
    const candidates = getImportCandidatePaths(name, environment,
        environment.getCurrentFile());

    for (const candidate of candidates) {
        if (await environment.exists(candidate)) {
            return candidate;
        }
    }

    return null;
}

/**
 * Recursively resolves all transitive import filepaths starting from a root file.
 * Returns a deduplicated list of all resolved import filepaths in traversal order.
 */
export async function resolveAllImportFilepaths(
    rootFilePath: string | null,
    scriptData: string | null,
    environment: NodeScriptEnvironment
): Promise<{ filepaths: string[]; contents: Map<string, string> }> {
    const visited = new Set<string>();
    const result: string[] = [];
    const contents = new Map<string, string>();

    async function walk(filePath: string | null, passedInScriptData?: string | null): Promise<void> {
                if (filePath !== undefined && filePath !== null && filePath !== ''){
            if (visited.has(filePath)) return;

            visited.add(filePath);
        }

        let fileData: string;
        if (passedInScriptData === undefined || passedInScriptData === null) {
            try {
                                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- script data is only omitted for file-backed scripts
                                fileData = await environment.readFile(filePath!, { encoding: 'utf8' });
            } catch {
                                return;
            }
            if (filePath) {
                contents.set(filePath, fileData);
            }
        } else {
            fileData = passedInScriptData;
        }

        if (fileData) {
            const importNames = extractImportNames(fileData);
                        const savedFile = environment.getCurrentFile();

            if (filePath) {
                environment.setCurrentFile(filePath);
            }

            for (const name of importNames) {
                const resolvedPath = await resolveImportPath(name, environment);
                                if (resolvedPath) {
                    result.push(resolvedPath);
                    await walk(resolvedPath);
                }
            }

            if (filePath) {
                environment.setCurrentFile(savedFile);
            }
        }
    }

    await walk(rootFilePath, scriptData);

    // Is there some order?
    const uniqueResults = new Set(result);
    return { filepaths: Array.from(uniqueResults), contents };
}
