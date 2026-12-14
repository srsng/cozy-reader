import { beforeEach, expect, it, vi } from 'vitest';
import { getFileInfo } from '$lib/apis/fs';
import { isTauriHost } from '$lib/platform/host';
import { selectRenderer } from './selectRenderer';

vi.mock('$lib/apis/fs', () => ({ getFileInfo: vi.fn() }));
vi.mock('$lib/platform/host', () => ({ isTauriHost: vi.fn() }));

beforeEach(() => {
    vi.clearAllMocks();
});

it.each([
    ['book.MD', 'epub', 'text'],
    ['book.markdown', 'pdf', 'text'],
    ['book.txt', 'epub', 'text'],
    ['book.html', 'epub', 'text'],
    ['book.HTM', 'epub', 'text'],
    ['book.epub', 'txt', 'foliate'],
    ['dir.v1\\book', 'MD', 'text']
])('web selects by path then format for %s', async (path, format, expected) => {
    vi.mocked(isTauriHost).mockReturnValue(false);
    await expect(selectRenderer({ path, format })).resolves.toBe(expected);
    expect(getFileInfo).not.toHaveBeenCalled();
});

it.each([
    ['book.pdf', 'text/plain', true, 'text'],
    ['book.md', 'application/pdf', false, 'foliate'],
    ['book.md', 'application/octet-stream', false, 'text']
] as const)('desktop checks %s against %s', async (path, mime_type, is_text, expected) => {
    vi.mocked(isTauriHost).mockReturnValue(true);
    vi.mocked(getFileInfo).mockResolvedValue({ path, mime_type, is_text, format: '', size: 1n });
    await expect(selectRenderer({ path, format: null })).resolves.toBe(expected);
});
