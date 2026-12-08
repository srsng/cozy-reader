import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentFile = fileURLToPath(import.meta.url);
const domainRoot = resolve(dirname(currentFile));
const sourceExtensions = new Set(['.ts', '.js']);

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
    return file.slice(domainRoot.length + 1).replace(/\\/g, '/');
}

describe('domain 层结构约束', () => {
    const files = collectImplementationFiles(domainRoot);
    // 端口接口层必须宿主无关；适配器层允许经 ipc 封装调用宿主
    const portFiles = files.filter((file) => relative(file).startsWith('ports/'));

    it('端口层禁止依赖 Tauri（@tauri-apps/）', () => {
        const offenders = portFiles.filter((file) =>
            /@tauri-apps\//.test(readFileSync(file, 'utf-8'))
        );
        expect(offenders.map(relative)).toEqual([]);
    });

    it('端口层禁止依赖 HTTP/fetch（远程适配器阶段 3 才引入）', () => {
        const offenders = portFiles.filter((file) => {
            const source = readFileSync(file, 'utf-8');
            return /\bfetch\(|new WebSocket|XMLHttpRequest/.test(source);
        });
        expect(offenders.map(relative)).toEqual([]);
    });

    it('端口接口文件只含类型与接口，无运行时实现', () => {
        const portsIndex = readFileSync(resolve(domainRoot, 'ports/index.ts'), 'utf-8');
        expect(portsIndex).not.toMatch(/\bclass\b/);
        expect(portsIndex).not.toMatch(/\bfunction\b/);
    });

    it('适配器不直连服务层（BookService/CommentService 只允许本地过渡适配器）', () => {
        const offenders = files.filter((file) => {
            const rel = relative(file);
            if (rel === 'adapters/local.ts') return false;
            return /\b(?:BookService|CommentService)\./.test(readFileSync(file, 'utf-8'));
        });
        expect(offenders.map(relative)).toEqual([]);
    });

    it('核心适配器经 ipc 封装调用，不直接 import @tauri-apps', () => {
        const coreAdapter = readFileSync(resolve(domainRoot, 'adapters/core.ts'), 'utf-8');
        expect(coreAdapter).not.toMatch(/@tauri-apps\//);
        expect(coreAdapter).toMatch(/from '\$lib\/backend\/ipc'/);
    });

    it('远程适配器只用 HTTP，不依赖 Tauri（web 端可运行）', () => {
        const remote = readFileSync(resolve(domainRoot, 'adapters/remote.ts'), 'utf-8');
        expect(remote).not.toMatch(/@tauri-apps\//);
        expect(remote).not.toMatch(/\$lib\/backend\/ipc/);
        expect(remote).toMatch(/\bfetch\(/);
    });
});
