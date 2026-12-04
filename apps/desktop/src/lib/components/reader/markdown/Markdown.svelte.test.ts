import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { MARKDOWN_RAW_TEXT_ATTRIBUTE } from './markdown-copy';
import Markdown from './Markdown.svelte';

function withoutSvelteComments(html: string): string {
    return html.replace(/<!--.*?-->/g, '');
}

function withoutSvelteCommentsAndWhitespace(html: string): string {
    return withoutSvelteComments(html).replace(/\s+/g, ' ');
}

function renderMarkdown(content: string) {
    return render(Markdown, {
        props: {
            content,
            filePath: 'D:\\books\\README.md'
        }
    });
}

describe('Markdown rendering', () => {
    it('renders fenced code blocks as pre/code markup', () => {
        const { body } = renderMarkdown('```ts\nconst answer = 42;\n```');

        expect(body).toContain('代码块');
        expect(body).toContain('ts');
        expect(body).toContain('<pre');
        expect(body).toContain('<code');
        expect(body).toContain('language-ts');
        expect(body).toContain('const answer = 42;');
    });

    it('renders fenced code blocks with line numbers and a copy button', () => {
        const { body } = renderMarkdown('```ts\nconst a = 1;\nconst b = 2;\n```');
        const normalizedBody = withoutSvelteCommentsAndWhitespace(body);

        expect(body).toContain('aria-label="复制代码"');
        expect(body).toContain('data-code-copy-button');
        expect(body).toContain('data-code-line-number');
        expect(normalizedBody).toMatch(/data-code-line-number[^>]*> ?1 ?<\/span>/);
        expect(normalizedBody).toMatch(/data-code-line-number[^>]*> ?2 ?<\/span>/);
        expect(body).toContain('const a = 1;');
        expect(body).toContain('const b = 2;');
    });

    it('renders unordered and ordered lists with visible marker styles', () => {
        const { body } = renderMarkdown('- item\n\n1. first');

        expect(body).toContain('<ul');
        expect(body).toContain('list-disc');
        expect(body).toContain('<ol');
        expect(body).toContain('list-decimal');
        expect(body).toContain('text-[1em]');
    });

    it('renders strikethrough text with a del element', () => {
        const { body } = renderMarkdown('This is ~~removed~~ text.');

        expect(body).toContain('<del>');
        expect(body).toContain('removed');
    });

    it('renders task list items with a checkbox', () => {
        const { body } = renderMarkdown('- [x] done');

        expect(body).toContain('<input');
        expect(body).toContain('type="checkbox"');
        expect(body).toContain('checked');
        expect(body).toContain('disabled');
        expect(body).toContain('done');
    });

    it('renders markdown tables with header and cell content', () => {
        const { body } = renderMarkdown('| Name | Value |\n| --- | ---: |\n| **A** | B |\n');

        expect(body).toContain('<table');
        expect(body).toContain('<th');
        expect(body).toContain('<td');
        expect(withoutSvelteCommentsAndWhitespace(body)).toMatch(/<strong[^>]*>.*A.*<\/strong>/);
        expect(body).toContain('B');
    });

    it('renders horizontal rules without leaking the raw marker text', () => {
        const { body } = renderMarkdown('###### H6 标题\n\n---\n');
        const normalizedBody = withoutSvelteCommentsAndWhitespace(body);

        expect(body).toContain('data-slot="separator"');
        expect(body).toContain('data-orientation="horizontal"');
        expect(normalizedBody).not.toContain('---');
    });

    it('wraps html tokens in a labeled block container', () => {
        const { body } = renderMarkdown('<div class="note">hello</div>');

        expect(body).toContain('data-html-block="true"');
        expect(body).toContain('HTML');
        expect(body).toContain('查看源码');
        expect(body).toContain('aria-label="切换到 HTML 源码视图"');
        expect(body).toContain('aria-pressed="false"');
        expect(body).toContain('class="note"');
        expect(body).toContain('hello');
        expect(body).not.toContain('查看预览');
    });

    it('renders math formulas with original markdown copy text', () => {
        const { body } = renderMarkdown('Before $a+b$ after.');

        expect(body).toContain('<canvas');
        expect(body).toContain(`${MARKDOWN_RAW_TEXT_ATTRIBUTE}="$a+b$"`);
    });

    it('renders links with copy metadata without leaking token internals as anchor attributes', () => {
        const { body } = renderMarkdown('[Visible](https://example.com "Official")');

        expect(body).toContain('href="https://example.com"');
        expect(body).toContain('title="Official"');
        expect(body).toContain('Visible');
        expect(body).toContain(
            `${MARKDOWN_RAW_TEXT_ATTRIBUTE}="[Visible](https://example.com &quot;Official&quot;)"`
        );
        expect(body).not.toContain('D:\\books\\README.md');
        expect(body).not.toContain('raw=');
        expect(body).not.toContain(' text="');
        expect(body).not.toContain('data-text=');
        expect(body).not.toContain('tokens=');
        expect(body).not.toContain('mdSrcPath');
        expect(body).not.toContain('mdsrcpath');
    });

    it('renders badge image links without prefix icon and underline styles', () => {
        const { body } = renderMarkdown(
            '[![示例徽标](https://img.shields.io/badge/demo-badge-blue)](https://example.com)'
        );

        expect(body).toContain('<a href="https://example.com"');
        expect(body).toContain('<img');
        expect(body).toContain('https://img.shields.io/badge/demo-badge-blue');
        expect(body).not.toContain('size-3');
        expect(body).not.toContain('hover:underline');
        expect(body).not.toContain('text-primary');
    });

    it('keeps prefix icon and underline for ordinary text links', () => {
        const { body } = renderMarkdown('[普通链接](https://example.com)');

        expect(body).toContain('size-3');
        expect(body).toContain('hover:underline');
        expect(body).toContain('text-primary');
    });

    it('strips autoplay from embedded media before inserting into DOM', () => {
        const { body } = renderMarkdown(
            '<video src="./imgs/sample-video.mp4" controls autoplay muted width="320"></video>'
        );

        // 正向断言渲染非空，避免 not.toMatch 在空输出下恒真
        expect(body).toContain('<video');
        expect(body).toContain('preload="metadata"');
        expect(body).toContain('controls');
        expect(body).not.toMatch(/autoplay/i);
    });

    it('renders simple video as native media element with resolved local src', () => {
        const { body } = renderMarkdown(
            '<video src="./imgs/sample-video.mp4" controls autoplay muted width="320"></video>'
        );

        expect(body).toContain('<video');
        expect(body).toContain('width="320"');
        // SSR 无 Tauri internals，src 应为相对 md 目录解析后的本地路径
        expect(body).toContain('src="D:\\books\\imgs\\sample-video.mp4"');
        expect(body).not.toContain('data-html-block');
    });

    it('falls back to html block for video with source children and strips autoplay', () => {
        const { body } = renderMarkdown(
            '<video controls autoplay>\n<source src="a.mp4" type="video/mp4">\n</video>'
        );

        // 回退路径必须真实渲染出 source 子标签，且 autoplay 被剥离
        expect(body).toContain('<source');
        expect(body).toContain('src="a.mp4"');
        expect(body).toContain('preload="metadata"');
        expect(body).not.toMatch(/autoplay/i);
    });

    it('renders two single-newline divs as separate html containers', () => {
        const { body } = renderMarkdown('<div>第一个块</div>\n<div>第二个块</div>');
        const containers = body.match(/data-html-block="true"/g) ?? [];

        expect(containers).toHaveLength(2);
        expect(body).toContain('第一个块');
        expect(body).toContain('第二个块');
    });

    it('renders a standalone hr html block as a separator instead of an html container', () => {
        const { body } = renderMarkdown('<hr>');

        expect(body).toContain('data-slot="separator"');
        expect(body).toContain('data-orientation="horizontal"');
        expect(body).not.toContain('data-html-block');
    });

    it('splits void tags between blocks into separate rendered blocks', () => {
        const { body } = renderMarkdown('<div>第一个块</div>\n<hr>\n<div>第二个块</div>');
        const containers = body.match(/data-html-block="true"/g) ?? [];

        expect(containers).toHaveLength(2);
        expect(body).toContain('data-slot="separator"');
        expect(body).toContain('第一个块');
        expect(body).toContain('第二个块');
    });

    it('renders markdown images inline so same-line badges stay on one line', () => {
        const { body } = renderMarkdown(
            '[![a](https://img.shields.io/badge/a-blue)](https://example.com/a) [![b](https://img.shields.io/badge/b-green)](https://example.com/b)'
        );
        const images = body.match(/<img[^>]*class="inline-block"/g) ?? [];

        expect(images).toHaveLength(2);
        expect(body).not.toContain('<br');
    });

    it('renders inline html image links without prefix icon or html container', () => {
        const { body } = renderMarkdown(
            '[<img src="https://img.shields.io/badge/demo-blue" alt="demo">](https://example.com)'
        );

        expect(body).toContain('<img');
        expect(body).not.toContain('size-3');
        expect(body).not.toContain('hover:underline');
        expect(body).not.toContain('data-html-block');
    });

    it('keeps details content inside the details element despite blank lines', () => {
        const { body } = renderMarkdown(
            '<details>\n<summary>点击展开详情</summary>\n\n折叠内容：一段文本。\n\n</details>'
        );

        // 整块捕获：details 子树完整且只出现一次，正文在元素内；
        // 断裂回退（开块/正文/闭块三段）时 details 内不会包含正文，断言失败
        const detailsMatches = body.match(/<details>[\s\S]*?<\/details>/g) ?? [];
        expect(detailsMatches).toHaveLength(1);
        expect(detailsMatches[0]).toContain('<summary>点击展开详情</summary>');
        expect(detailsMatches[0]).toContain('折叠内容：一段文本。');
        // 正文不应再出现在 details 子树之外（断裂时正文是独立段落）
        expect(body.indexOf('折叠内容')).toBeGreaterThan(body.indexOf('<details>'));
        expect(body.lastIndexOf('折叠内容')).toBeLessThan(body.indexOf('</details>'));
        // 不应退化为 html figure 容器
        expect(body).not.toContain('data-html-block');
    });

    it('renders nested details as a single captured block', () => {
        const { body } = renderMarkdown(
            '<details>\n<summary>outer</summary>\n<details>\n<summary>inner</summary>\nx\n</details>\n</details>'
        );
        const outerCount = (body.match(/<details>/g) ?? []).length;

        expect(outerCount).toBe(2);
        expect(body).toContain('inner');
    });
});
