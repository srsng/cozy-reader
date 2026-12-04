import { describe, expect, it } from 'vitest';
import type { Tokens } from 'marked';
import { lexMarkdown } from './math';
import {
    splitMergedHtmlToken,
    tokenizeDetailsBlock,
    tokenizeMediaBlock,
    type DetailsToken,
    type MediaToken
} from './html-blocks';

function htmlToken(raw: string, pre = false): Tokens.HTML {
    return { type: 'html', block: true, raw, text: raw, pre };
}

function blockTypes(content: string): string[] {
    return lexMarkdown(content).map((token) => token.type);
}

describe('splitMergedHtmlToken', () => {
    it('splits two top-level divs separated by a single newline', () => {
        const pieces = splitMergedHtmlToken(
            htmlToken('<div>第一个块</div>\n<div>第二个块</div>\n')
        );

        expect(pieces).toHaveLength(2);
        expect(pieces[0].raw).toBe('<div>第一个块</div>\n');
        expect(pieces[1].raw).toBe('<div>第二个块</div>\n');
    });

    it('keeps nested tags in a single token', () => {
        const raw = '<div>\n<span>x</span>\n</div>\n';

        expect(splitMergedHtmlToken(htmlToken(raw))).toHaveLength(1);
    });

    it('does not split inside pre/script/style/textarea raw content', () => {
        const raw = '<pre>\n<div>a</div>\n<div>b</div>\n</pre>\n';

        expect(splitMergedHtmlToken(htmlToken(raw, true))).toHaveLength(1);
    });

    it('does not split on block tags inside comments', () => {
        const raw = '<div>\n<!-- <div>fake</div> -->\n</div>\n<div>after</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces).toHaveLength(2);
        expect(pieces[0].raw).toContain('<!-- <div>fake</div> -->');
        expect(pieces[1].raw).toBe('<div>after</div>\n');
    });

    it('does not split when next line is plain text', () => {
        const raw = '<div>a</div>\ntext line\n';

        expect(splitMergedHtmlToken(htmlToken(raw))).toHaveLength(1);
    });

    it('splits three consecutive blocks', () => {
        const raw = '<div>a</div>\n<section>b</section>\n<div>c</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces.map((piece) => piece.raw)).toEqual([
            '<div>a</div>\n',
            '<section>b</section>\n',
            '<div>c</div>\n'
        ]);
    });

    it('splits void tags starting their own line', () => {
        const raw = '<div>a</div>\n<hr>\n<img src="x.png">\n<div>b</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces.map((piece) => piece.raw)).toEqual([
            '<div>a</div>\n',
            '<hr>\n',
            '<img src="x.png">\n',
            '<div>b</div>\n'
        ]);
    });

    it('splits a type-7 custom element alone on its line', () => {
        const raw = '<div>a</div>\n<my-widget data-x="1">\n</my-widget>\n<div>b</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces.map((piece) => piece.raw)).toEqual([
            '<div>a</div>\n',
            '<my-widget data-x="1">\n</my-widget>\n',
            '<div>b</div>\n'
        ]);
    });

    it('does not split a non-block tag line that carries content', () => {
        const pieces = splitMergedHtmlToken(htmlToken('<div>a</div>\n<my-widget>x</my-widget>\n'));

        expect(pieces).toHaveLength(1);
    });

    it('allows 0-3 spaces indentation for the next block start', () => {
        const pieces = splitMergedHtmlToken(htmlToken('<div>a</div>\n   <hr>\n'));

        expect(pieces.map((piece) => piece.raw)).toEqual(['<div>a</div>\n', '   <hr>\n']);
    });

    it('does not split a 4-space indented tag line', () => {
        const pieces = splitMergedHtmlToken(htmlToken('<div>a</div>\n    <hr>\n'));

        expect(pieces).toHaveLength(1);
    });

    it('does not split when attribute values contain fake tags', () => {
        const raw = '<div title="</div><div>">a</div>\n';

        expect(splitMergedHtmlToken(htmlToken(raw))).toHaveLength(1);
    });

    it('splits blocks after a nested raw-content tag closes', () => {
        const raw = '<div>\n<pre>\n<div>x</div>\n</pre>\n</div>\n<div>after</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces).toHaveLength(2);
        expect(pieces[1].raw).toBe('<div>after</div>\n');
    });

    it('gives up splitting on stray closing tags (malformed structure)', () => {
        const raw = '<div>a</div>\n</span>\n<div>b</div>\n';

        expect(splitMergedHtmlToken(htmlToken(raw))).toHaveLength(1);
    });

    it('does not split on block tags inside CDATA sections', () => {
        const raw = '<div><![CDATA[<div>fake</div>]]></div>\n<div>after</div>\n';
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces).toHaveLength(2);
        expect(pieces[0].raw).toContain('<![CDATA[<div>fake</div>]]>');
    });

    it('does not split on block tags inside unclosed comments', () => {
        const raw = '<div>a\n<!-- unclosed <div>b</div>\n';

        expect(splitMergedHtmlToken(htmlToken(raw))).toHaveLength(1);
    });

    it('handles unquoted attribute values containing apostrophes', () => {
        const raw = "<div title=it's>a</div>\n<div>b</div>\n";
        const pieces = splitMergedHtmlToken(htmlToken(raw));

        expect(pieces).toHaveLength(2);
        expect(pieces[0].raw).toBe("<div title=it's>a</div>\n");
    });
});

describe('tokenizeDetailsBlock', () => {
    it('captures details with internal blank lines as one token', () => {
        const src = '<details>\n<summary>s</summary>\n\ncontent\n\n</details>\n';
        const token = tokenizeDetailsBlock(src) as DetailsToken;

        expect(token.type).toBe('details');
        expect(token.raw).toBe(src);
    });

    it('handles nested details by depth counting', () => {
        const src =
            '<details>\n<summary>outer</summary>\n<details>\n<summary>inner</summary>\nx\n</details>\n</details>\n';
        const token = tokenizeDetailsBlock(src) as DetailsToken;

        expect(token.raw).toBe(src);
    });

    it('returns undefined for unclosed details (falls back to built-in)', () => {
        expect(tokenizeDetailsBlock('<details>\n<summary>s</summary>\n')).toBeUndefined();
    });

    it('returns undefined for non-details source', () => {
        expect(tokenizeDetailsBlock('<div>x</div>\n')).toBeUndefined();
    });
});

describe('tokenizeMediaBlock', () => {
    it('captures single-line video as one block token', () => {
        const src = '<video src="a.mp4" controls autoplay></video>\n';
        const token = tokenizeMediaBlock(src) as MediaToken;

        expect(token.type).toBe('media');
        expect(token.raw).toBe(src);
    });

    it('captures multiline video and audio', () => {
        const video = '<video\n  src="a.mp4"\n  controls\n></video>\n';
        const audio = '<audio src="a.mp3" controls></audio>\n';

        expect((tokenizeMediaBlock(video) as MediaToken).raw).toBe(video);
        expect((tokenizeMediaBlock(audio) as MediaToken).raw).toBe(audio);
    });

    it('captures video with source children', () => {
        const src = '<video controls>\n<source src="a.mp4" type="video/mp4">\n</video>\n';

        expect((tokenizeMediaBlock(src) as MediaToken).raw).toBe(src);
    });

    it('returns undefined for unclosed video', () => {
        expect(tokenizeMediaBlock('<video src="a.mp4">\n')).toBeUndefined();
    });

    it('tolerates 0-3 space indentation like CommonMark html blocks', () => {
        const src = '  <video src="a.mp4" controls></video>\n';

        expect((tokenizeMediaBlock(src) as MediaToken).raw).toBe(src);
    });

    it('ignores fake closing tags inside quoted attribute values', () => {
        const src =
            '<details>\n<summary>s</summary>\n<div title="</details>">x</div>\n</details>\n';
        const token = tokenizeDetailsBlock(src) as DetailsToken;

        expect(token.raw).toBe(src);
    });

    it('ignores details literals inside fenced code and inline code', () => {
        const fenced =
            '<details>\n<summary>s</summary>\n\n```\n<details>fake</details>\n```\n\n</details>\n';
        const inline = '<details>\n<summary>`<details>`</summary>\n\nx\n\n</details>\n';

        expect((tokenizeDetailsBlock(fenced) as DetailsToken).raw).toBe(fenced);
        expect((tokenizeDetailsBlock(inline) as DetailsToken).raw).toBe(inline);
    });
});

describe('lexMarkdown html block integration', () => {
    it('renders two single-newline divs as two html tokens', () => {
        const tokens = lexMarkdown('<div>第一个块</div>\n<div>第二个块</div>\n');

        expect(tokens.filter((token) => token.type === 'html')).toHaveLength(2);
    });

    it('keeps details with blank lines as a single details token', () => {
        const tokens = lexMarkdown(
            '<details>\n<summary>点击展开详情</summary>\n\n折叠内容。\n\n</details>\n'
        );
        const details = tokens.filter((token) => token.type === 'details');

        expect(details).toHaveLength(1);
        expect(details[0].raw).toContain('折叠内容。');
        expect(details[0].raw).toContain('</details>');
    });

    it('keeps details followed by div as separate tokens', () => {
        const types = blockTypes(
            '<details>\n<summary>s</summary>\n\nx\n\n</details>\n<div>after</div>\n'
        );

        expect(types).toContain('details');
        expect(types).toContain('html');
    });

    it('captures video as a single media token instead of broken inline tags', () => {
        const tokens = lexMarkdown(
            '<video src="./imgs/sample-video.mp4" controls autoplay muted width="320"></video>\n'
        );
        const media = tokens.filter((token) => token.type === 'media');

        expect(media).toHaveLength(1);
        expect(tokens.some((token) => token.type === 'paragraph')).toBe(false);
    });

    it('does not extract media or details from fenced code', () => {
        const tokens = lexMarkdown(
            '```html\n<video src="a.mp4" autoplay></video>\n<details>\n<summary>s</summary>\n</details>\n```\n'
        );

        expect(tokens).toHaveLength(1);
        expect(tokens[0].type).toBe('code');
    });

    it('maps a standalone hr html block to an hr token', () => {
        expect(blockTypes('<hr>\n')).toEqual(['hr']);
        expect(blockTypes('<hr class="x" />\n')).toEqual(['hr']);
    });

    it('splits div/hr/div into independent tokens', () => {
        expect(blockTypes('<div>a</div>\n<hr>\n<div>b</div>\n')).toEqual(['html', 'hr', 'html']);
    });

    it('keeps hr nested inside a block as html', () => {
        expect(blockTypes('<div>\n<hr>\n</div>\n')).toEqual(['html']);
    });

    it('keeps nested div structure intact', () => {
        const tokens = lexMarkdown('<div>\n<span>x</span>\n</div>\n');
        const html = tokens.filter((token) => token.type === 'html');

        expect(html).toHaveLength(1);
        expect(html[0].raw).toContain('<span>x</span>');
    });

    it('does not duplicate tail pieces when lexer re-consumes remaining src', () => {
        const tokens = lexMarkdown('<div>a</div>\n<div>b</div>\n<div>c</div>\n');
        const html = tokens.filter((token) => token.type === 'html');

        expect(html.map((token) => token.raw)).toEqual([
            '<div>a</div>\n',
            '<div>b</div>\n',
            '<div>c</div>\n'
        ]);
    });

    it('captures indented details with blank lines as one token', () => {
        const tokens = lexMarkdown(
            '  <details>\n  <summary>s</summary>\n\n  content\n\n  </details>\n'
        );
        const details = tokens.filter((token) => token.type === 'details');

        expect(details).toHaveLength(1);
        expect(details[0].raw).toContain('content');
        expect(details[0].raw).toContain('</details>');
    });

    it('breaks paragraph for video after a text line (start function)', () => {
        const tokens = lexMarkdown('some text\n<video src="a.mp4" controls></video>\n');

        expect(tokens.map((token) => token.type)).toEqual(['paragraph', 'media']);
    });

    it('splits divs after a top-level pre block', () => {
        const tokens = lexMarkdown('<pre>\ncode\n</pre>\n<div>a</div>\n<div>b</div>\n');
        const html = tokens.filter((token) => token.type === 'html');

        expect(html).toHaveLength(3);
    });

    it('keeps details with fenced code literal inside as one token', () => {
        const tokens = lexMarkdown(
            '<details>\n<summary>s</summary>\n\n```\n<details>fake</details>\n```\n\n</details>\n'
        );
        const details = tokens.filter((token) => token.type === 'details');

        expect(details).toHaveLength(1);
        expect(details[0].raw.endsWith('</details>\n')).toBe(true);
    });
});
