// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { reanchorByQuote } from './reanchor';

function makeDoc(bodyHtml: string): Document {
    document.body.innerHTML = bodyHtml;
    return document;
}

describe('reanchorByQuote 三级重锚定', () => {
    it('quote.exact 全文搜索命中', () => {
        const doc = makeDoc('<p>前言</p><p>目标句子在这里</p><p>后记</p>');
        const result = reanchorByQuote(doc, { exact: '目标句子在这里' });
        expect(result.status).toBe('quote');
        if (result.status === 'quote') {
            expect(result.range.toString()).toBe('目标句子在这里');
        }
    });

    it('exact 跨节点匹配', () => {
        const doc = makeDoc('<p>目标<b>句子</b>在这里</p>');
        const result = reanchorByQuote(doc, { exact: '目标句子在这里' });
        expect(result.status).toBe('quote');
    });

    it('exact 失败时 prefix 模糊匹配命中', () => {
        const doc = makeDoc('<p>前文锚点目标句子在这里</p>');
        const result = reanchorByQuote(doc, {
            exact: '目标句子在那裡',
            prefix: '前文锚点'
        });
        expect(result.status).toBe('fuzzy');
    });

    it('完全找不到时标记 orphaned', () => {
        const doc = makeDoc('<p>无关内容</p>');
        const result = reanchorByQuote(doc, { exact: '不存在的句子' });
        expect(result.status).toBe('orphaned');
    });

    it('空 exact 返回 orphaned', () => {
        const doc = makeDoc('<p>内容</p>');
        expect(reanchorByQuote(doc, { exact: '' }).status).toBe('orphaned');
    });

    it('忽略 script/style 内容', () => {
        const doc = makeDoc('<script>目标句子在这里</script><p>正文</p>');
        const result = reanchorByQuote(doc, { exact: '目标句子在这里' });
        expect(result.status).toBe('orphaned');
    });

    it('归一化空白后匹配', () => {
        const doc = makeDoc('<p>目标   句子\n在这里</p>');
        const result = reanchorByQuote(doc, { exact: '目标 句子 在这里' });
        expect(result.status).toBe('quote');
    });
});
