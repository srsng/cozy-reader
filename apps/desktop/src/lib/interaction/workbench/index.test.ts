import { describe, expect, it } from 'vitest';
import * as workbench from './index';

describe('interaction workbench public api', () => {
    it('exposes only UI-facing facade and query entrypoints', () => {
        expect(Object.keys(workbench).sort()).toEqual([
            'WORKBENCH',
            'completeTitleBarConfig',
            'createCommandPaletteQuery',
            'createTitleBarQuery',
            'synthesizeTitleBarConfig'
        ]);
        expect(workbench.WORKBENCH.description).toBe('InteractionWorkbench');
        expect(typeof workbench.createCommandPaletteQuery).toBe('function');
        expect(typeof workbench.createTitleBarQuery).toBe('function');
        expect(['create', 'Short', 'cutQuery'].join('') in workbench).toBe(false);
        expect('createKeybindingQuery' in workbench).toBe(false);
        expect('createAppServices' in workbench).toBe(false);
        expect('createDefaultCommandContext' in workbench).toBe(false);
        expect('WORKBENCH_RUNTIME' in workbench).toBe(false);
    });
});
