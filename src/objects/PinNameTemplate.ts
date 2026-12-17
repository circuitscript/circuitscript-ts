/*
 * Copyright 2023 Liu Weihao
 * 
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { RuntimeExecutionError } from "../errors.js";

const Placeholder = '{}';

/* Expands "{}" in pin names to a running number per template. */
export class PinNameNumberer {
    private counters = new Map<string, number>();

    /** Returns the expanded name; names without "{}" are returned unchanged. */
    expand(name: string): string {
        const count = name.split(Placeholder).length - 1;
        if (count === 0) {
            return name;
        }

        if (count > 1) {
            throw new RuntimeExecutionError(
                `Pin name '${name}' may contain only one '{}' placeholder`);
        }

        const n = (this.counters.get(name) ?? 0) + 1;
        this.counters.set(name, n);
        return name.replace(Placeholder, String(n));
    }

    /** True if `name` is a string containing "{}". */
    static isTemplate(name: unknown): boolean {
        return typeof name === 'string' && name.includes(Placeholder);
    }
}
