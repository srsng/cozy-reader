import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentFile = fileURLToPath(import.meta.url);
const srcRoot = resolve(dirname(currentFile), '..');
const sourceExtensions = new Set(['.ts', '.svelte', '.js']);

function collectFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name);
        if (entry.isDirectory()) {
            // paraglide 为生成产物，不参与约束
            if (entry.name === 'paraglide') return [];
            return collectFiles(path);
        }
        if (!entry.isFile() || !sourceExtensions.has(extname(entry.name))) return [];
        if (entry.name.includes('.test.')) return [];
        return [path];
    });
}

function relative(file: string): string {
    return file.slice(srcRoot.length + 1).replace(/\\/g, '/');
}

describe('宿主可移植性结构约束', () => {
    const files = collectFiles(srcRoot);

    it('禁止顶层 import Tauri 运行时模块（浏览器 import 即崩）', () => {
        // 只允许 import type 与动态 import()；顶层值导入必须改动态
        const topLevelRuntime = /^\s*import\s+(?!type\b)[^;]*?from\s+['"]@tauri-apps\//m;
        const offenders = files.filter((file) => topLevelRuntime.test(readFileSync(file, 'utf-8')));
        expect(offenders.map(relative)).toEqual([]);
    });

    it('宿主探测只有一处实现（platform/host.ts）', () => {
        const offenders = files.filter((file) => {
            if (relative(file) === 'platform/host.ts') return false;
            return /'__TAURI_INTERNALS__' in window/.test(readFileSync(file, 'utf-8'));
        });
        expect(offenders.map(relative)).toEqual([]);
    });
});
