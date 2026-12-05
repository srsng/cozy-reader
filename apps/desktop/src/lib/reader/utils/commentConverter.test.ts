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
