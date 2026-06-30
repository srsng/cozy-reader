import { describe, expect, it } from 'vitest';
import * as kernel from './index';

describe('interaction kernel public api', () => {
    it('exposes the core interaction subsystems', () => {
        expect(typeof kernel.CommandService).toBe('function');
        expect(typeof kernel.CommandRouter).toBe('function');
        expect(typeof kernel.MenuService).toBe('function');
        expect(typeof kernel.KeybindingManager).toBe('function');
        expect(typeof kernel.ContextKeyService).toBe('function');
    });

    it('does not expose reader-specific categories from the global kernel api', () => {
        expect(kernel.MenuId).not.toHaveProperty('Reader');
        expect(kernel.KeybindingCategory).not.toHaveProperty('Reader');
    });
});
