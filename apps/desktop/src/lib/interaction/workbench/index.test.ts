import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as workbench from './index';

const currentFile = fileURLToPath(import.meta.url);
const publicBarrelPath = resolve(dirname(currentFile), 'index.ts');

describe('interaction workbench public api', () => {
    it('exposes only UI-facing facade and query entrypoints', () => {
        expect(Object.keys(workbench).sort()).toEqual([
            'WORKBENCH',
            'createCommandPaletteQuery',
            'createShortcutQuery',
            'createTitleBarQuery'
        ]);
        expect(workbench.WORKBENCH.description).toBe('InteractionWorkbench');
        expect(typeof workbench.createCommandPaletteQuery).toBe('function');
        expect(typeof workbench.createShortcutQuery).toBe('function');
        expect(typeof workbench.createTitleBarQuery).toBe('function');
        expect('createAppServices' in workbench).toBe(false);
        expect('createDefaultCommandContext' in workbench).toBe(false);
        expect('WORKBENCH_RUNTIME' in workbench).toBe(false);
    });
});
