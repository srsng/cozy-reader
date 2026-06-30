import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentFile = fileURLToPath(import.meta.url);
const libRoot = resolve(dirname(currentFile), '..');
const srcRoot = resolve(libRoot, '..');
const sourceExtensions = new Set(['.svelte', '.ts', '.js']);
const runtimeTokenPattern = /\bWORKBENCH_RUNTIME\b/;
const rawTokenPattern = /\b(?:COMMAND_SERVICE|COMMAND_ROUTER|MENU_SERVICE|CONTEXT_KEY_SERVICE)\b/;
const rawTokenAllowedFiles = new Set([
    'lib/interaction/kernel/commands/commandRouter.ts',
    'lib/interaction/kernel/commands/commandService.ts',
    'lib/interaction/kernel/context/contextKeyService.ts',
    'lib/interaction/kernel/menus/menuService.ts'
]);
const runtimeTokenAllowedFiles = new Set([
    'routes/+layout.svelte',
    'routes/reader/+layout.svelte',
    'lib/components/runtime/AppStateRuntime.svelte',
    'lib/components/runtime/KeybindingRuntime.svelte',
    'lib/interaction/workbench/runtime/appServices.ts'
]);

/** 递归收集参与结构约束检查的源码文件。 */
function collectSourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name);

        if (entry.isDirectory()) return collectSourceFiles(path);
        if (!entry.isFile() || !sourceExtensions.has(extname(entry.name))) return [];
        if (path === currentFile) return [];
        return [path];
    });
}

/** 收集生产源码文件，排除测试文件。 */
function collectImplementationFiles(directory: string): string[] {
    return collectSourceFiles(directory).filter((file) => !file.endsWith('.test.ts'));
}

/** 转义字符串以便安全拼入正则表达式。 */
function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 将绝对路径转换为稳定的 src 相对路径。 */
function relativeSourceFile(file: string): string {
    return file.slice(srcRoot.length + 1).replace(/\\/g, '/');
}

describe('interaction remediation structure', () => {
    it('does not import reader modules from interaction implementation or tests', () => {
        const interactionRoot = resolve(libRoot, 'interaction');
        const readerPackageImport = '$lib/read' + 'er';
        const readerPathSegment = '/read' + 'er/';
        const readerImportPattern = new RegExp(
            `${escapeRegExp(readerPackageImport)}|${escapeRegExp(readerPathSegment)}`
        );
        const readerImports = collectSourceFiles(interactionRoot).flatMap((file) => {
            const content = readFileSync(file, 'utf8');

            return readerImportPattern.test(content) ? [file] : [];
        });

        expect(readerImports).toEqual([]);
    });

    it('does not import UI components from workbench implementation or tests', () => {
        const workbenchRoot = resolve(libRoot, 'interaction/workbench');
        const componentImportPattern = /\$lib\/components\//;
        const componentImports = collectSourceFiles(workbenchRoot).flatMap((file) => {
            const content = readFileSync(file, 'utf8');

            return componentImportPattern.test(content) ? [file] : [];
        });

        expect(componentImports).toEqual([]);
    });

    it('does not erase scoped command registration through appServices any casts', () => {
        const appServicesPath = resolve(libRoot, 'interaction/workbench/runtime/appServices.ts');
        const content = readFileSync(appServicesPath, 'utf8');

        expect(content).not.toContain('as any');
    });

    it('does not provide raw interaction service tokens from the root layout', () => {
        const rootLayoutPath = resolve(srcRoot, 'routes/+layout.svelte');
        const content = readFileSync(rootLayoutPath, 'utf8');

        expect(content).not.toMatch(rawTokenPattern);
        expect(content).toContain('provide(WORKBENCH, appServices.facade)');
        expect(content).toContain('provide(WORKBENCH_RUNTIME, appServices.runtime)');
    });

    it('does not expose app interaction services through root layout data', () => {
        const rootLoadPath = resolve(srcRoot, 'routes/+layout.ts');
        const content = readFileSync(rootLoadPath, 'utf8');

        expect(content).not.toContain('createAppServices');
        expect(content).not.toMatch(/\bappServices\b/);
    });

    it('keeps raw runtime tokens out of ordinary UI modules', () => {
        const forbiddenRawTokenUsages = collectImplementationFiles(srcRoot).flatMap((file) => {
            const relative = relativeSourceFile(file);
            if (rawTokenAllowedFiles.has(relative)) return [];

            const content = readFileSync(file, 'utf8');
            return rawTokenPattern.test(content) ? [relative] : [];
        });
        const forbiddenRuntimeTokenUsages = collectImplementationFiles(srcRoot).flatMap((file) => {
            const relative = relativeSourceFile(file);
            if (runtimeTokenAllowedFiles.has(relative)) return [];

            const content = readFileSync(file, 'utf8');
            return runtimeTokenPattern.test(content) ? [relative] : [];
        });

        expect(forbiddenRawTokenUsages).toEqual([]);
        expect(forbiddenRuntimeTokenUsages).toEqual([]);
    });
});
