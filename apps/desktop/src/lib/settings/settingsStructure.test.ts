import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const settingsDir = dirname(fileURLToPath(import.meta.url));
const libRoot = resolve(settingsDir, '..');

const pureCoreFiles = [
    'Base.ts',
    'Theme.ts',
    'Layout.ts',
    'layoutLegacy.ts',
    'Keybindings.ts',
    'background.ts',
    'user-settings.ts',
    'commandPort.ts'
].map((file) => join(settingsDir, file));

const registryFiles = readdirSync(settingsDir)
    .filter((file) => /^registry.*\.ts$/.test(file) && !file.endsWith('.test.ts'))
    .map((file) => join(settingsDir, file));

const adapterFile = join(settingsDir, 'commandPortAdapter.ts');

function collectTsFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return collectTsFiles(path);
        if (!entry.isFile() || !/\.(ts|svelte)$/.test(entry.name)) return [];
        if (entry.name.endsWith('.test.ts')) return [];
        return [path];
    });
}

describe('settings module structure', () => {
    it('keeps pure core files free of runtime/platform/store dependencies', () => {
        const forbidden =
            /\$lib\/interaction\/(workbench|contributions)|\$lib\/components|\$lib\/stores|\$lib\/state|svelte\/store|@tauri|mode-watcher|\bdocument\.|\bwindow\.(?![a-zA-Z])/;
        const violations = pureCoreFiles.flatMap((file) => {
            const content = readFileSync(file, 'utf8');
            return forbidden.test(content) ? [file] : [];
        });

        expect(violations).toEqual([]);
    });

    it('allows only commandPortAdapter to touch the Svelte settings store', () => {
        const storePattern = /svelte\/store|Writable<UserSettings>/;
        const violations = [...pureCoreFiles, ...registryFiles].flatMap((file) => {
            const content = readFileSync(file, 'utf8');
            return storePattern.test(content) ? [file] : [];
        });

        expect(violations).toEqual([]);
        expect(readFileSync(adapterFile, 'utf8')).toMatch(storePattern);
    });

    it('does not let pure core or registry import commandPortAdapter', () => {
        const importPattern = /from\s+'[^']*commandPortAdapter'/;
        for (const file of [...pureCoreFiles, ...registryFiles]) {
            expect(readFileSync(file, 'utf8')).not.toMatch(importPattern);
        }
    });

    it('keeps interaction contributions free of wide runtime stores', () => {
        const contributionsRoot = join(libRoot, 'interaction/contributions');
        const forbidden =
            /Writable<UserSettings>|Writable<AppState>|context\.userSettings|context\.appState/;
        const violations = collectTsFiles(contributionsRoot).flatMap((file) => {
            const content = readFileSync(file, 'utf8');
            return forbidden.test(content) ? [file] : [];
        });

        expect(violations).toEqual([]);
    });

    it('keeps runtime components free of interaction contribution helpers', () => {
        const runtimeRoot = join(libRoot, 'components/runtime');
        const forbidden =
            /from '\$lib\/interaction\/contributions'|from "\$lib\/interaction\/contributions"/;
        const violations = collectTsFiles(runtimeRoot).flatMap((file) => {
            const content = readFileSync(file, 'utf8');
            return forbidden.test(content) ? [file] : [];
        });

        expect(violations).toEqual([]);
    });

    it('keeps settings Layout free of titlebar contribution knowledge', () => {
        const content = readFileSync(join(settingsDir, 'Layout.ts'), 'utf8');
        expect(content).not.toContain('DefaultTitleBarConfig');
        expect(content).not.toContain('titleBarContributionDefaultIconIds');
        expect(content).not.toContain('navigate.home');
        expect(content).not.toContain('window.close');
    });

    it('does not re-export settings-registry from the settings barrel', () => {
        const content = readFileSync(join(settingsDir, 'index.ts'), 'utf8');
        expect(content).not.toContain('settings-registry');
    });

    it('keeps settings.json merge from synthesizing contribution layouts', () => {
        const content = readFileSync(join(settingsDir, 'user-settings.ts'), 'utf8');
        expect(content).toContain(
            'migrateTitleBarConfig(savedConfig?.layout?.layoutConfigs?.titlebar)'
        );
        expect(content).not.toContain('DefaultTitleBarConfig');
    });
});
