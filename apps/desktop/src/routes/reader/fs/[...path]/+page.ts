import { redirect } from '@sveltejs/kit';
import { isSupportFormat } from '@cozy-reader/database';
import { getPorts } from '$lib/domain';
import { getReadBookUrl, RouteMap } from '$lib/utils/route.svelte.js';
import { page } from '$app/state';
import { toast } from 'svelte-sonner';

export const prerender = false;

function getSafeReturnTo(value: string | null): string {
    if (!value || !value.startsWith('/') || value.startsWith('//')) {
        return RouteMap.reader_home;
    }

    return value;
}

export async function load({ params }) {
    // 重构路径参数
    const pathSegments = params.path || [];
    const filePath = Array.isArray(pathSegments) ? pathSegments.join('/') : pathSegments;
    const returnTo = getSafeReturnTo(page.url.searchParams.get('returnTo'));
    console.log(filePath);

    if (!isSupportFormat(filePath)) {
        return {
            error: {
                type: 'unsupported_file',
                message: `不支持的文件类型`,
                filePath: filePath
            }
        };
    }

    try {
        // 检查书籍是否已存在
        const existingBook = await getPorts().library.getBookByPath(filePath);

        if (existingBook) {
            // 如果书籍已存在，直接重定向到该书籍页面
            if (page.url.searchParams.get('goRead')) {
                throw redirect(302, getReadBookUrl(existingBook.uuid));
            } else {
                toast.info('书籍已存在', {
                    description: `书籍标题: ${existingBook.title}`
                });
                throw redirect(302, returnTo);
            }
        }

        // 自动添加新书籍（经领域端口）
        const fileName = filePath.split(/[\/]/).pop() || 'Unknown';
        const title = fileName.replace(/\.md$/i, '');
        const bookUuid = await getPorts().library.importBook(
            { kind: 'local-path', path: filePath },
            { title }
        );

        if (page.url.searchParams.get('goRead')) {
            throw redirect(302, getReadBookUrl(bookUuid));
        } else {
            toast.info('书籍添加成功', {
                description: `书籍标题: ${title}`
            });
            throw redirect(302, returnTo);
        }
    } catch (error: any) {
        // 如果是重定向错误，直接抛出
        if (error.status === 302) {
            throw error;
        }

        // 其他错误，返回错误信息
        console.error('添加书籍时出错:', error);
        return {
            error: {
                type: 'unknown_error',
                message: `添加书籍失败: ${error.message || error}`,
                filePath: filePath
            }
        };
    }
}
