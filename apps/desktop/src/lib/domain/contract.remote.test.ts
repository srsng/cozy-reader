import { verifyProgressSnapshot } from './progressContract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRemotePorts } from './adapters/remote';
import type { DomainPorts } from './ports';

/**
 * 契约套件跑第二份实现：远程适配器 → 真实 axum 服务端（Rust 核心）。
 * 这是端口可互换性的真正检验——同一断言，两份实现。
 * 需要 cargo build -p cozy-server 产物；缺失则跳过（CI 中先构建）。
 */
const serverBinary = resolve(
    process.cwd(),
    '../../target/debug/cozy-server' + (process.platform === 'win32' ? '.exe' : '')
);
const binaryExists = existsSync(serverBinary);

describe.skipIf(!binaryExists)('端口契约：远程适配器（真实服务端）', () => {
    let child: ChildProcess;
    let dataDir: string;
    let ports: DomainPorts;
    const port = 8791;
    const baseUrl = `http://127.0.0.1:${port}`;

    beforeAll(async () => {
        dataDir = mkdtempSync(join(tmpdir(), 'cozy-contract-'));
        child = spawn(serverBinary, [], {
            env: {
                ...process.env,
                COZY_BIND: `127.0.0.1:${port}`,
                COZY_DATA_DIR: dataDir,
                RUST_LOG: 'error'
            },
            stdio: 'ignore'
        });

        // 等待就绪
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
            try {
                const res = await fetch(`${baseUrl}/api/books`);
                if (res.ok) break;
            } catch {
                // 尚未监听
            }
            await new Promise((r) => setTimeout(r, 150));
        }
        ports = createRemotePorts({ baseUrl });
    }, 30000);

    afterAll(() => {
        child?.kill();
        if (dataDir) rmSync(dataDir, { recursive: true, force: true });
    });

    it('importBook 返回 uuid，getBook 可回查', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/a.epub' });
        expect(id).toBeTruthy();
        const book = await ports.library.getBook(id);
        expect(book?.path).toBe('/a.epub');
    });

    it('listBooks 不含软删除墓碑', async () => {
        const id1 = await ports.library.importBook({ kind: 'local-path', path: '/del.epub' });
        await ports.library.importBook({ kind: 'local-path', path: '/keep.epub' });
        await ports.library.removeBook(id1);
        const books = await ports.library.listBooks();
        expect(books.map((b) => b.uuid)).not.toContain(id1);
        expect(await ports.library.getBook(id1)).toBeNull();
    });

    it('getBookByPath 按路径回查', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/bypath.epub' });
        expect((await ports.library.getBookByPath('/bypath.epub'))?.uuid).toBe(id);
        expect(await ports.library.getBookByPath('/nope.epub')).toBeNull();
    });

    it('resolveFile 返回 url kind（web 整文件下载）', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/f.epub' });
        const source = await ports.library.resolveFile(id);
        expect(source.kind).toBe('url');
        if (source.kind === 'url') expect(source.url).toContain(`/api/books/${id}/file`);
    });

    it('完整快照替换展示字段，旧调用保留展示字段', () => verifyProgressSnapshot(ports));

    it('commitProgress 落盘 locator 并可回读', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/p.epub' });
        const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4!/2)' };
        await ports.progress.commitProgress(id, locator, 'test-device');
        const state = await ports.progress.getProgress(id);
        expect(state.locator).toEqual(locator);
        expect(state.lastReadAt).toBeGreaterThan(0);
    });

    it('批注 add/update/delete 全量替换语义', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/ann.epub' });
        const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4)' };

        const s1 = await ports.annotations.applyOp(id, {
            op: 'add',
            uuid: 'ann-1',
            commentType: 'highlight',
            locator,
            selectedText: 'text'
        });
        expect(s1.annotations).toHaveLength(1);

        const s2 = await ports.annotations.applyOp(id, {
            op: 'update',
            uuid: 'ann-1',
            patch: { content: 'note' }
        });
        expect(s2.annotations[0].content).toBe('note');
        expect(s2.seq).toBeGreaterThan(s1.seq);

        const s3 = await ports.annotations.applyOp(id, { op: 'delete', uuid: 'ann-1' });
        expect(s3.annotations).toHaveLength(0);
    });

    it('补丁三态：缺省不改、显式 null 清空', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/patch.epub' });
        await ports.library.updateBook(id, { author: 'Author' });
        await ports.library.updateBook(id, { title: 'New' });
        const kept = await ports.library.getBook(id);
        expect(kept?.title).toBe('New');
        expect(kept?.author).toBe('Author');

        await ports.library.updateBook(id, { author: null });
        expect((await ports.library.getBook(id))?.author).toBeNull();
    });

    it('批注补丁显式 null 清空 selectedText', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/null.epub' });
        await ports.annotations.applyOp(id, {
            op: 'add',
            uuid: 'a1',
            commentType: 'highlight',
            locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' },
            selectedText: 'text'
        });
        const snap = await ports.annotations.applyOp(id, {
            op: 'update',
            uuid: 'a1',
            patch: { selectedText: null }
        });
        expect(snap.annotations[0].selectedText).toBeNull();
        expect(snap.annotations[0].commentType).toBe('highlight');
    });

    it('每书设置读写往返', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/s.epub' });
        await ports.settings.setBookSettings(id, { fontSize: 18 });
        await ports.settings.setBookSettings(id, { theme: 'dark' });
        expect(await ports.settings.getBookSettings(id)).toEqual({
            fontSize: 18,
            theme: 'dark'
        });
    });

    it('跨书搜索（FTS5 中文二字词）', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/search.epub' });
        const client = createRemotePorts({ baseUrl });
        // 经 HTTP 索引章节
        await fetch(`${baseUrl}/api/books/${id}/sections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sectionIndex: 0,
                sectionLabel: '第一章',
                text: '图书馆里的幽灵公主'
            })
        });
        const hits = await client.search.searchLibrary({ query: '图书' });
        expect(hits.length).toBeGreaterThan(0);
        expect(hits.some((h) => h.bookId === id)).toBe(true);
    });

    it('web 导入链路：入库 → 置 cloud → 上传 → 下载还原', async () => {
        const id = await ports.library.importBook(
            { kind: 'local-path', path: 'uploaded.epub' },
            { title: 'Uploaded', format: 'epub' }
        );
        const bytes = new TextEncoder().encode('fake epub bytes');
        const file = new File([bytes], 'uploaded.epub', { type: 'application/epub+zip' });
        await ports.library.uploadBookFile(id, file);

        const book = await ports.library.getBook(id);
        expect(book?.uploadPolicy).toBe('cloud');
        expect(book?.format).toBe('epub');
        expect(book?.contentHash).toBeTruthy();

        const source = await ports.library.resolveFile(id);
        expect(source.kind).toBe('url');
        if (source.kind === 'url') {
            const res = await fetch(source.url);
            expect(res.ok).toBe(true);
            expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
        }
    });

    it('任务端口：提交 → 快照 → pending', async () => {
        const id = await ports.tasks.submit({ kind: 'import', bookId: 'b-task' });
        expect(id).toBeTruthy();
        const snap = await ports.tasks.snapshot();
        const task = snap.tasks.find((t) => t.id === id);
        expect(task?.state).toBe('queued');
        expect(task?.kind).toBe('import');
        const pending = await ports.tasks.pending();
        expect(pending.some((t) => t.id === id)).toBe(true);
    });

    it('索引产生 done 任务（失败可见机制）', async () => {
        const id = await ports.library.importBook({ kind: 'local-path', path: '/idx.epub' });
        await fetch(`${baseUrl}/api/books/${id}/sections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sectionIndex: 0, text: '索引内容' })
        });
        const snap = await ports.tasks.snapshot();
        const idx = snap.tasks.find((t) => t.kind === 'index' && t.bookId === id);
        expect(idx?.state).toBe('done');
    });

    it('不存在的书抛错（detailed error）', async () => {
        await expect(ports.library.getBook('missing')).resolves.toBeNull();
        await expect(
            ports.progress.commitProgress(
                'missing',
                { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' },
                'dev'
            )
        ).rejects.toThrow(/not found/i);
    });
});
