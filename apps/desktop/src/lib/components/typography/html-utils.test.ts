import { describe, expect, it } from 'vitest';
import { stripMediaAutoplay } from './html-utils';

describe('stripMediaAutoplay', () => {
    it('strips bare autoplay and adds preload metadata', () => {
        const result = stripMediaAutoplay('<video src="a.mp4" controls autoplay muted></video>');

        expect(result).toBe('<video src="a.mp4" controls muted preload="metadata"></video>');
    });

    it('strips valued autoplay in double and single quotes', () => {
        expect(stripMediaAutoplay('<video autoplay="autoplay" src="a.mp4"></video>')).toBe(
            '<video src="a.mp4" preload="metadata"></video>'
        );
        expect(stripMediaAutoplay("<audio autoplay='true' src='a.mp3'></audio>")).toBe(
            '<audio src=\'a.mp3\' preload="metadata"></audio>'
        );
    });

    it('handles uppercase tags and attributes', () => {
        const result = stripMediaAutoplay('<VIDEO AUTOPLAY SRC="a.mp4"></VIDEO>');

        expect(result).not.toMatch(/autoplay/i);
        expect(result).toContain('preload="metadata"');
    });

    it('keeps existing preload untouched', () => {
        const result = stripMediaAutoplay('<video src="a.mp4" preload="auto" autoplay></video>');

        expect(result).toBe('<video src="a.mp4" preload="auto"></video>');
    });

    it('handles self-closing media tags', () => {
        const result = stripMediaAutoplay('<video src="a.mp4" autoplay />');

        expect(result).not.toMatch(/autoplay/i);
        expect(result).toContain('preload="metadata"');
    });

    it('does not touch autoplay-like text outside media open tags', () => {
        const raw = '<p>autoplay 属性说明</p><div data-autoplay="x">autoplay</div>';

        expect(stripMediaAutoplay(raw)).toBe(raw);
    });

    it('does not strip autoplay inside quoted attribute values of other attrs', () => {
        const raw = '<video title="autoplay demo" src="a.mp4" autoplay></video>';

        expect(stripMediaAutoplay(raw)).toBe(
            '<video title="autoplay demo" src="a.mp4" preload="metadata"></video>'
        );
    });

    it('handles attribute values containing > without truncating the tag', () => {
        const raw = '<video title="a>b" src="a.mp4" autoplay></video>';

        expect(stripMediaAutoplay(raw)).toBe(
            '<video title="a>b" src="a.mp4" preload="metadata"></video>'
        );
    });

    it('processes multiple media tags in one raw block', () => {
        const raw = '<video src="a.mp4" autoplay></video>\n<audio src="b.mp3" autoplay></audio>';
        const result = stripMediaAutoplay(raw);

        expect(result).not.toMatch(/autoplay/i);
        expect(result.match(/preload="metadata"/g)).toHaveLength(2);
    });

    it('leaves raw without media tags unchanged', () => {
        const raw = '<div class="note">hello</div>';

        expect(stripMediaAutoplay(raw)).toBe(raw);
    });

    it('does not corrupt src or title values containing the word autoplay', () => {
        const raw = '<video src="my autoplay clip.mp4" title="autoplay demo" autoplay></video>';

        expect(stripMediaAutoplay(raw)).toBe(
            '<video src="my autoplay clip.mp4" title="autoplay demo" preload="metadata"></video>'
        );
    });

    it('does not touch hyphenated custom elements like video-player', () => {
        const raw = '<video-player autoplay src="x"></video-player>';

        expect(stripMediaAutoplay(raw)).toBe(raw);
    });

    it('handles unquoted attribute values containing apostrophes', () => {
        const raw = "<video title=it's src=a.mp4 autoplay></video>";
        const result = stripMediaAutoplay(raw);

        expect(result).toContain("title=it's");
        expect(result).not.toMatch(/\sautoplay[\s>]/i);
        expect(result).toContain('preload="metadata"');
    });

    it('does not mistake preload inside another attribute value for a real preload attr', () => {
        const raw = '<video title="preload=auto" src="a.mp4"></video>';
        const result = stripMediaAutoplay(raw);

        expect(result).toContain('title="preload=auto"');
        expect(result).toContain('preload="metadata"');
    });
});
