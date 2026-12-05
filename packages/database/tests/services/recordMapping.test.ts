import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookService } from '../../src/services/books/bookService';
import { CommentService } from '../../src/services/books/commentService';
import * as executor from '../../src/core/execution';

const mocks = vi.hoisted(() => ({
    db: {},
    getDatabase: vi.fn()
}));

vi.mock('../../src/core/database', () => ({
    DatabaseManager: {
        getInstance: () => ({
            getDatabase: mocks.getDatabase
        })
    }
}));

vi.mock('../../src/core/execution', () => ({
    executeSelect: vi.fn(),
    executeUpdate: vi.fn()
}));

describe('服务输出键名映射（plugin-sql 返回 snake_case，消费方用 camelCase）', () => {
    beforeEach(() => {
        mocks.getDatabase.mockResolvedValue(mocks.db);
        vi.mocked(executor.executeSelect).mockReset();
    });

    it('BookService.getById 将 snake_case 行映射为 camelCase 并反序列化 JSON', async () => {
        vi.mocked(executor.executeSelect).mockResolvedValue([
            {
                id: 1,
                uuid: 'u-1',
                path: '/a.epub',
                title: 'A',
                format: 'epub',
                storage_type: 'filesystem',
                owner_id: 'local',
                upload_policy: 'local',
                content_hash: null,
                current_progress: '{"location":"epubcfi(/6/4)"}',
                reader_settings: '{"fontSize":18}',
                last_read_at: 1700000000,
                created_at: 100,
                updated_at: 200,
                deleted_at: null
            }
        ]);

        const result = await BookService.getById(1);

        expect(result.success).toBe(true);
        const book = result.data!;
        expect(book.uuid).toBe('u-1');
        expect(book.storageType).toBe('filesystem');
        expect(book.ownerId).toBe('local');
        expect(book.uploadPolicy).toBe('local');
        expect(book.currentProgress).toEqual({ location: 'epubcfi(/6/4)' });
        expect(book.readerSettings).toEqual({ fontSize: 18 });
        expect(book.lastReadAt).toBe(1700000000);
        expect(book.updatedAt).toBe(200);
        expect(book.deletedAt).toBeNull();
        expect((book as Record<string, unknown>).current_progress).toBeUndefined();
        expect((book as Record<string, unknown>).storage_type).toBeUndefined();
    });

    it('CommentService.list 将 snake_case 行映射为 camelCase', async () => {
        vi.mocked(executor.executeSelect).mockResolvedValue([
            {
                id: 1,
                uuid: 'c-1',
                external_id: 'foliate-id',
                book_id: 7,
                owner_id: 'local',
                content: 'note',
                comment_type: 'highlight',
                position_info: '{"cfi":"epubcfi(/6/4!/2)"}',
                selected_text: 'selected',
                color: '#ffeb3b',
                tags: '[]',
                is_private: 1,
                created_at: 100,
                updated_at: 200,
                deleted_at: null
            }
        ]);

        const result = await CommentService.list({ bookId: 7 });

        expect(result.success).toBe(true);
        const comment = result.data![0];
        expect(comment.uuid).toBe('c-1');
        expect(comment.externalId).toBe('foliate-id');
        expect(comment.bookId).toBe(7);
        expect(comment.commentType).toBe('highlight');
        expect(comment.positionInfo).toEqual({ cfi: 'epubcfi(/6/4!/2)' });
        expect(comment.selectedText).toBe('selected');
        expect(comment.isPrivate).toBe(1);
        expect(comment.createdAt).toBe(100);
        expect((comment as Record<string, unknown>).comment_type).toBeUndefined();
        expect((comment as Record<string, unknown>).position_info).toBeUndefined();
    });

    it('JSON 字段为 null 时按配置回退默认值（camelCase 键）', async () => {
        vi.mocked(executor.executeSelect).mockResolvedValue([
            {
                id: 1,
                uuid: 'u-1',
                path: '/a.epub',
                title: 'A',
                format: 'epub',
                storage_type: 'filesystem',
                current_progress: null,
                reader_settings: null,
                created_at: 100,
                updated_at: 200,
                deleted_at: null
            }
        ]);

        const result = await BookService.getById(1);
        const book = result.data!;
        expect(book.currentProgress).toEqual({});
        expect(book.readerSettings).toBeNull();
    });
});
