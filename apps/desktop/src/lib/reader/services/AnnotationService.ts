/**
 * AnnotationService - 注释服务
 * 提供高亮、书签、笔记的 CRUD 操作
 */

import type { FoliateViewElement, BookNote } from '../types';
import { bookDataStore } from '../stores/bookDataStore';
import { getPorts } from '$lib/domain';
import type { AnnotationOp } from '$lib/domain';
import { commentToBookNote } from '../utils/commentConverter';
import { reanchorByQuote } from '../utils/reanchor';
import { cfiOf, epubCfiLocator } from '../utils/locator';

/**
 * 注释服务类
 */
export class AnnotationService {
    /**
     * 添加注释（高亮/书签/笔记）
     * @param view foliate-view 实例
     * @param note 笔记对象
     * @returns 添加结果，包含索引和标签
     */
    async addAnnotation(
        view: FoliateViewElement,
        note: BookNote
    ): Promise<{ index: number; label: string }> {
        try {
            // 使用 foliate-view 的 addAnnotation API
            const result = await view.addAnnotation(note);
            return result;
        } catch (error) {
            console.error('Failed to add annotation:', error);
            throw error;
        }
    }

    /**
     * 删除注释
     * @param view foliate-view 实例
     * @param note 笔记对象
     */
    async removeAnnotation(view: FoliateViewElement, note: BookNote): Promise<void> {
        try {
            await view.deleteAnnotation(note);
        } catch (error) {
            console.error('Failed to remove annotation:', error);
            throw error;
        }
    }

    /**
     * 从数据库加载注释（经领域端口）
     * @param bookKey 书籍键
     */
    async loadAnnotationsFromDatabase(bookKey: string): Promise<void> {
        const bookData = bookDataStore.getBookData(bookKey);
        if (!bookData?.book) {
            console.warn('No book data found for loading annotations:', bookKey);
            return;
        }

        try {
            const snap = await getPorts().annotations.snapshot(bookData.book.uuid);
            const booknotes = snap.annotations
                .filter((comment) => !comment.deletedAt)
                .map((comment) => commentToBookNote(comment, bookData.config?.bookHash));

            // 更新 BookDataStore 作为运行时缓存
            bookDataStore.updateBooknotes(bookKey, booknotes);
        } catch (error) {
            console.error('Failed to load annotations from database:', error);
        }
    }

    /**
     * 应用批注操作并同步运行时读模型（全量替换）。
     */
    private async applyAndSync(bookKey: string, bookUuid: string, op: AnnotationOp): Promise<void> {
        const snap = await getPorts().annotations.applyOp(bookUuid, op);
        const bookData = bookDataStore.getBookData(bookKey);
        const booknotes = snap.annotations
            .filter((comment) => !comment.deletedAt)
            .map((comment) => commentToBookNote(comment, bookData?.config?.bookHash));
        bookDataStore.updateBooknotes(bookKey, booknotes);
    }

    private noteLocator(note: BookNote): import('$lib/domain').Locator {
        return note.locator ?? epubCfiLocator(note.cfi, note.quote);
    }

    /**
     * 获取所有注释（从运行时读模型）
     * @param bookKey 书籍键
     * @returns 笔记列表
     */
    getAnnotations(bookKey: string): BookNote[] {
        return bookDataStore.getBooknotes(bookKey);
    }

    /**
     * 保存注释到数据库
     * @param bookKey 书籍键
     * @param note 笔记对象
     */
    async saveAnnotation(bookKey: string, note: BookNote): Promise<void> {
        try {
            const bookData = bookDataStore.getBookData(bookKey);
            if (!bookData?.book) {
                console.warn('No book data found for saving annotation:', bookKey);
                return;
            }

            const bookUuid = bookData.book.uuid;
            const exists = bookDataStore
                .getBooknotes(bookKey)
                .some((item) => item.id === note.id && !item.deletedAt);

            if (note.id && exists) {
                await this.applyAndSync(bookKey, bookUuid, {
                    op: 'update',
                    uuid: note.id,
                    patch: {
                        content: note.note,
                        commentType: note.type,
                        locator: this.noteLocator(note),
                        selectedText: note.text,
                        color: note.color
                    }
                });
            } else {
                await this.applyAndSync(bookKey, bookUuid, {
                    op: 'add',
                    uuid: note.id,
                    commentType: note.type,
                    locator: this.noteLocator(note),
                    quote: note.quote,
                    selectedText: note.text,
                    content: note.note,
                    color: note.color
                });
            }
        } catch (error) {
            console.error('Failed to save annotation:', error);
            throw error;
        }
    }

    /**
     * 更新注释
     * @param bookKey 书籍键
     * @param noteId 笔记 uuid
     * @param updates 更新内容
     */
    async updateAnnotation(
        bookKey: string,
        noteId: string,
        updates: Partial<BookNote>
    ): Promise<void> {
        try {
            const bookData = bookDataStore.getBookData(bookKey);
            if (!bookData?.book) {
                console.warn('No book data found for updating annotation:', bookKey);
                return;
            }

            const booknotes = bookDataStore.getBooknotes(bookKey);
            const existingNote = booknotes.find((item) => item.id === noteId && !item.deletedAt);

            if (!existingNote) {
                console.warn('Annotation not found:', noteId);
                return;
            }

            const updatedNote: BookNote = {
                ...existingNote,
                ...updates,
                updatedAt: Date.now()
            };

            await this.applyAndSync(bookKey, bookData.book.uuid, {
                op: 'update',
                uuid: noteId,
                patch: {
                    content: updatedNote.note,
                    commentType: updatedNote.type,
                    locator: this.noteLocator(updatedNote),
                    selectedText: updatedNote.text,
                    color: updatedNote.color
                }
            });
        } catch (error) {
            console.error('Failed to update annotation:', error);
            throw error;
        }
    }

    /**
     * 删除注释（软删除）
     * @param bookKey 书籍键
     * @param noteId 笔记 uuid
     */
    async deleteAnnotation(bookKey: string, noteId: string): Promise<void> {
        try {
            const bookData = bookDataStore.getBookData(bookKey);
            if (!bookData?.book) {
                console.warn('No book data found for deleting annotation:', bookKey);
                return;
            }

            await this.applyAndSync(bookKey, bookData.book.uuid, { op: 'delete', uuid: noteId });
        } catch (error) {
            console.error('Failed to delete annotation:', error);
            throw error;
        }
    }

    /**
     * 根据 CFI 获取注释
     * @param bookKey 书籍键
     * @param cfi CFI 位置
     * @returns 匹配的笔记列表
     */
    getAnnotationsByCFI(bookKey: string, cfi: string): BookNote[] {
        const annotations = this.getAnnotations(bookKey);
        return annotations.filter((item) => item.cfi === cfi && !item.deletedAt);
    }

    /**
     * 根据类型获取注释
     * @param bookKey 书籍键
     * @param type 笔记类型
     * @returns 匹配的笔记列表
     */
    getAnnotationsByType(bookKey: string, type: BookNote['type']): BookNote[] {
        const annotations = this.getAnnotations(bookKey);
        return annotations.filter((item) => item.type === type && !item.deletedAt);
    }

    /**
     * 渲染批注到 view，并对 CFI 失效的批注按 quote 重锚定。
     * 三级 fallback：CFI 精确命中 → quote.exact 搜索 → prefix/suffix 模糊 → orphaned。
     * 重锚定成功的新 CFI 回写数据库；失败标记 orphaned 而非静默丢弃。
     */
    async renderAnnotations(bookKey: string, view: FoliateViewElement): Promise<void> {
        const notes = this.getAnnotations(bookKey).filter((n) => !n.deletedAt);
        const bookData = bookDataStore.getBookData(bookKey);
        const bookUuid = bookData?.book?.uuid;
        const updated: BookNote[] = [];

        for (const note of notes) {
            let cfi = cfiOf(note.locator) ?? note.cfi;
            let resolved = cfi ? this.tryResolve(view, cfi) : null;

            if (!resolved && note.quote) {
                const doc = this.docForCfi(view, cfi);
                if (doc) {
                    const result = reanchorByQuote(doc, note.quote);
                    if (result.status !== 'orphaned') {
                        const index = this.indexForDoc(view, doc);
                        if (index !== null) {
                            const newCfi = view.getCFI(index, result.range);
                            if (newCfi) {
                                cfi = newCfi;
                                resolved = this.tryResolve(view, newCfi);
                                const reanchored: BookNote = {
                                    ...note,
                                    cfi: newCfi,
                                    locator: { kind: 'epub-cfi', cfi: newCfi, quote: note.quote },
                                    orphaned: false
                                };
                                updated.push(reanchored);
                                if (bookUuid) {
                                    await this.persistReanchor(bookUuid, reanchored);
                                }
                                Object.assign(note, reanchored);
                            }
                        }
                    } else {
                        note.orphaned = true;
                    }
                }
            }

            if (resolved && cfi) {
                try {
                    await view.addAnnotation({ ...note, value: cfi });
                } catch (error) {
                    console.error('Failed to render annotation:', note.id, error);
                }
            }
        }

        if (updated.length > 0) {
            bookDataStore.updateBooknotes(bookKey, this.getAnnotations(bookKey));
        }
    }

    private tryResolve(
        view: FoliateViewElement,
        cfi: string
    ): { index: number; anchor: (doc: Document) => Range | Node } | null {
        try {
            return view.resolveCFI(cfi) ?? null;
        } catch {
            return null;
        }
    }

    private docForCfi(view: FoliateViewElement, cfi: string | null): Document | null {
        if (!cfi) return view.getContents()[0]?.doc ?? null;
        const resolved = this.tryResolve(view, cfi);
        if (!resolved) return view.getContents()[0]?.doc ?? null;
        return view.getContents().find((c) => c.index === resolved.index)?.doc ?? null;
    }

    private indexForDoc(view: FoliateViewElement, doc: Document): number | null {
        const content = view.getContents().find((c) => c.doc === doc);
        return content?.index ?? null;
    }

    private async persistReanchor(bookUuid: string, note: BookNote): Promise<void> {
        try {
            await getPorts().annotations.applyOp(bookUuid, {
                op: 'update',
                uuid: note.id,
                patch: { locator: this.noteLocator(note) }
            });
        } catch (error) {
            console.error('Failed to persist reanchored annotation:', note.id, error);
        }
    }
}

// 导出单例实例
export const annotationService = new AnnotationService();
