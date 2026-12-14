import { afterEach, describe, expect, it, vi } from 'vitest';
import { read_file_to_string } from '$lib/apis/fs';
import { documentEngines } from './documentEngine';
import { DocumentService } from '../services/DocumentService';

vi.mock('$lib/apis/fs', () => ({ read_file_to_string: vi.fn() }));
vi.mock('$lib/platform/assetUrl', () => ({ resolveAssetUrl: vi.fn() }));

describe('阅读文档引擎', () => {
    const remote = { kind: 'url' as const, url: 'https://example.test/api/books/id/file' };

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('本地文本通过宿主读取，使用端口返回的路径', async () => {
        vi.mocked(read_file_to_string).mockResolvedValueOnce('正文');
        const doc = await documentEngines.text.open(
            { kind: 'local-path', path: 'actual.md' },
            new AbortController().signal,
            'original.md'
        );
        expect(read_file_to_string).toHaveBeenCalledWith({ path: 'actual.md' });
        expect(doc).toMatchObject({ kind: 'text', content: '正文' });
    });

    it('远程文本读取书库 URL，并传递会话取消信号', async () => {
        const fetchFile = vi.fn().mockResolvedValue(new Response('远程正文'));
        vi.stubGlobal('fetch', fetchFile);
        const { signal } = new AbortController();
        const doc = await documentEngines.text.open(remote, signal, 'book.md');
        expect(fetchFile).toHaveBeenCalledWith(remote.url, { signal });
        expect(doc).toMatchObject({ kind: 'text', content: '远程正文' });
        expect(read_file_to_string).not.toHaveBeenCalled();
    });

    it('空白文件也是有效文本，已取消的会话不启动请求', async () => {
        const controller = new AbortController();
        const file = new File([], 'empty.txt');
        const doc = await documentEngines.text.open(
            { kind: 'file', file },
            controller.signal,
            file.name
        );
        expect(doc).toMatchObject({ kind: 'text', content: '' });
        const fetchFile = vi.fn();
        vi.stubGlobal('fetch', fetchFile);
        controller.abort();
        await expect(
            documentEngines.text.open(remote, controller.signal, file.name)
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetchFile).not.toHaveBeenCalled();
    });

    it('远程请求失败时不渲染错误页面，下载二进制文件时保留扩展名', async () => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce(new Response('missing', { status: 404 }))
                .mockResolvedValueOnce(new Response('book'))
        );
        const { signal } = new AbortController();
        await expect(documentEngines.text.open(remote, signal, 'book.md')).rejects.toThrow('404');
        const file = await new DocumentService().resolveFile(remote, signal, 'D:\\books\\阅读.cbz');
        expect(file.name).toBe('阅读.cbz');
    });
});
