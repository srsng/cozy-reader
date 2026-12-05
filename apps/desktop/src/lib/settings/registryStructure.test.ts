import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const settingsDir = dirname(fileURLToPath(import.meta.url));
const registryFiles = readdirSync(settingsDir)
    .filter((file) => /^registry.*\.ts$/.test(file) && !file.endsWith('.test.ts'))
    .map((file) => join(settingsDir, file));

const forbiddenPatterns: Array<[string, RegExp]> = [
    ['WORKBENCH', /\bWORKBENCH\b/],
    ['CommandService', /\bCommandService\b/],
    ['Writable<UserSettings>', /Writable<UserSettings>/],
    ['Tauri API', /@tauri/],
    ['DOM API', /\bdocument\.|\bwindow\./],
    ['ContextKeyService', /\bContextKeyService\b/],
    ['interaction kernel', /\$lib\/interaction/],
    ['settings barrel', /from '\$lib\/settings'/],
    ['commandPortAdapter', /commandPortAdapter/]
];

describe('settings registry purity', () => {
    it('covers all registry implementation files', () => {
        expect(registryFiles.length).toBeGreaterThanOrEqual(3);
    });

    for (const [label, pattern] of forbiddenPatterns) {
        it(`does not depend on ${label}`, () => {
            const violations = registryFiles.flatMap((file) => {
                const content = readFileSync(file, 'utf8');
                return pattern.test(content) ? [resolve(file)] : [];
            });

            expect(violations).toEqual([]);
        });
    }

    it('does not provide runtime registerSetting', () => {
        for (const file of registryFiles) {
            expect(readFileSync(file, 'utf8')).not.toMatch(/registerSetting\s*\(/);
        }
    });
});
