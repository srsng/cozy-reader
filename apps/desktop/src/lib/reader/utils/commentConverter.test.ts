import { describe, expect, it } from 'vitest';
import type { Comment } from '@cozy-reader/database';
import { commentToBookNote, bookNoteToComment } from './commentConverter';
import type { BookNote } from '../types';

function createComment(overrides: Partial<Comment> = {}): Comment {
    return {
        id: 1,
        uuid: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
        externalId: 'foliate-internal-id',
        bookId: 7,
        ownerId: 'local',
        content: 'note text',
        commentType: 'highlight',
        positionInfo: { cfi: 'epubcfi(/6/4!/4/2)' },
        selectedText: 'selected',
        color: '#ffeb3b',
        tags: [],
        isPrivate: true,
        createdAt: 100,
        updatedAt: 200,
        deletedAt: null,
        ...overrides
    } as Comment;
}

describe('commentConverter 身份映射', () => {
    it('commentToBookNote 以 uuid 为身份，忽略 externalId', () => {
        const note = commentToBookNote(createComment());
        expect(note.id).toBe('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
        expect(note.id).not.toBe('foliate-internal-id');
        expect(note.id).not.toBe('1');
    });

    it('externalId 不同但 uuid 相同时身份稳定', () => {
        const a = commentToBookNote(createComment({ externalId: 'x' }));
        const b = commentToBookNote(createComment({ externalId: 'y' }));
        expect(a.id).toBe(b.id);
    });

    it('bookNoteToComment 将 note.id 写入 uuid', () => {
        const note: BookNote = {
            id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
            type: 'highlight',
            cfi: 'epubcfi(/6/4!/4/2)',
            text: 'selected',
            note: 'note text',
            color: '#ffeb3b',
            createdAt: 100,
            updatedAt: 200
        };
        const comment = bookNoteToComment(note, 7);
        expect(comment.uuid).toBe(note.id);
        expect(comment.bookId).toBe(7);
    });

    it('往返转换保持身份不变', () => {
        const original = createComment();
        const note = commentToBookNote(original);
        const back = bookNoteToComment(note, original.bookId);
        expect(back.uuid).toBe(original.uuid);
    });
});

describe('commentConverter 位置映射', () => {
    it('旧形状 bare cfi 读取升级为 locator', () => {
        const note = commentToBookNote(createComment());
        expect(note.cfi).toBe('epubcfi(/6/4!/4/2)');
        expect(note.locator).toEqual({ kind: 'epub-cfi', cfi: 'epubcfi(/6/4!/4/2)' });
    });

    it('新形状 locator+quote 完整保留', () => {
        const quote = { exact: 'selected', prefix: 'before', suffix: 'after' };
        const note = commentToBookNote(
            createComment({
                positionInfo: { locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote } }
            })
        );
        expect(note.locator).toEqual({ kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote });
        expect(note.quote).toEqual(quote);
        expect(note.cfi).toBe('epubcfi(/6/4)');
    });

    it('bookNoteToComment 写入 locator（含 quote）', () => {
        const quote = { exact: 'selected', prefix: 'b', suffix: 'a' };
        const note: BookNote = {
            id: 'c-1',
            type: 'highlight',
            cfi: 'epubcfi(/6/4)',
            locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote },
            quote,
            text: 'selected',
            note: '',
            createdAt: 1,
            updatedAt: 2
        };
        const comment = bookNoteToComment(note, 7);
        expect(comment.positionInfo).toEqual({
            locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote }
        });
    });

    it('仅有 cfi+quote 时构造 locator', () => {
        const note: BookNote = {
            id: 'c-1',
            type: 'highlight',
            cfi: 'epubcfi(/6/4)',
            quote: { exact: 'selected' },
            text: 'selected',
            note: '',
            createdAt: 1,
            updatedAt: 2
        };
        const comment = bookNoteToComment(note, 7);
        expect(comment.positionInfo).toEqual({
            locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote: { exact: 'selected' } }
        });
    });

    it('往返转换保持 locator 不变', () => {
        const quote = { exact: 'selected', prefix: 'b', suffix: 'a' };
        const original = createComment({
            positionInfo: { locator: { kind: 'epub-cfi', cfi: 'epubcfi(/6/4)', quote } }
        });
        const note = commentToBookNote(original);
        const back = bookNoteToComment(note, original.bookId);
        expect(back.positionInfo).toEqual(original.positionInfo);
    });
});
