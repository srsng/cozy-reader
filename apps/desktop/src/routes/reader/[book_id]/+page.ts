import { error } from '@sveltejs/kit';
import { getPorts } from '$lib/domain';
import { selectRenderer } from '$lib/reader/engine/selectRenderer';

export const prerender = false;

export async function load({ params }) {
    const bookId = params.book_id;

    try {
        // 1. 按 uuid 查询书籍信息（对外稳定身份）
        const book = await getPorts().library.getBook(bookId);

        // 如果记录不存在，抛出 404 错误
        if (!book) {
            throw error(404, {
                message: `未找到指定书籍ID: ${bookId}`
            });
        }

        if (!book.path) {
            throw error(400, {
                message: '书籍文件路径无效'
            });
        }

        try {
            const renderer = await selectRenderer(book);
            return { book_id: bookId, book, filePath: book.path, renderer };
        } catch (infoErr: any) {
            throw error(500, {
                message: `获取文件信息失败: ${infoErr.message || infoErr}`
            });
        }
    } catch (err: any) {
        // 如果是已经抛出的error，直接重新抛出
        if (err.status) {
            throw err;
        }

        // 其他未知错误
        throw error(500, {
            message: `加载书籍时出错: ${err.message || err}`
        });
    }
}
