import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentFile = fileURLToPath(import.meta.url);
const readerRoot = resolve(dirname(currentFile));
const sourceExtensions = new Set(['.svelte', '.ts', '.js']);

function collectImplementationFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name);
        if (entry.isDirectory()) return collectImplementationFiles(path);
        if (!entry.isFile() || !sourceExtensions.has(extname(entry.name))) return [];
        if (path === currentFile) return [];
        if (entry.name.endsWith('.test.ts')) return [];
        return [path];
    });
}

function relative(file: string): string {
    return file.slice(readerRoot.length + 1).replace(/\\/g, '/');
}

describe('reader 身份结构约束', () => {
    const files = collectImplementationFiles(readerRoot);

    it('禁止从 bookKey 反解数字 id（parseInt + split 连字符）', () => {
        const offenders = files.filter((file) => {
            const source = readFileSync(file, 'utf-8');
            return /parseInt\([^)]*split\(\s*['"`]-['"`]\s*\)/.test(source);
        });
        expect(offenders.map(relative)).toEqual([]);
    });

    it('禁止用连字符分割 bookKey 提取身份', () => {
        const offenders = files.filter((file) => {
            const source = readFileSync(file, 'utf-8');
            return /\b(?:bookKey|key|bookIdStr)\.split\(\s*['"`]-['"`]\s*\)/.test(source);
        });
        expect(offenders.map(relative)).toEqual([]);
    });

    it('禁止以数字 id 拼接 bookKey（应由 makeBookKey 用 uuid 生成）', () => {
        const offenders = files.filter((file) => {
            const source = readFileSync(file, 'utf-8');
            return /\$\{(?:book\.id|data\.book\.id|id)\}-\$\{/.test(source);
        });
        expect(offenders.map(relative)).toEqual([]);
    });
});

describe('reader 单一真相结构约束', () => {
    const files = collectImplementationFiles(readerRoot);

    it('BookConfig 类型不含进度/批注字段（进度真相=books.currentProgress，批注真相=comments 表）', () => {
        const typesSource = readFileSync(resolve(readerRoot, 'types.ts'), 'utf-8');
        const bookConfigMatch = typesSource.match(/export interface BookConfig \{[\s\S]*?\n\}/);
        expect(bookConfigMatch).not.toBeNull();
        const body = bookConfigMatch![0];
        expect(body).not.toMatch(/\blocation\s*[?:]/);
        expect(body).not.toMatch(/\bprogress\s*[?:]/);
        expect(body).not.toMatch(/\bbooknotes\s*[?:]/);
        expect(body).not.toMatch(/\blocator\s*[?:]/);
    });

    it('禁止从 BookConfig 读取批注（config.booknotes）', () => {
        const offenders = files.filter((file) => {
            const source = readFileSync(file, 'utf-8');
            return /config\??\.booknotes/.test(source);
        });
        expect(offenders.map(relative)).toEqual([]);
    });

    it('setProgress 不再向 bookConfig 写进度（无 scheduleBookConfigSave 于 setProgress）', () => {
        const storeSource = readFileSync(resolve(readerRoot, 'stores/readerStore.ts'), 'utf-8');
        const setProgressMatch = storeSource.match(/setProgress\([\s\S]*?\n    \}\n/);
        expect(setProgressMatch).not.toBeNull();
        expect(setProgressMatch![0]).not.toContain('scheduleBookConfigSave');
    });
});
