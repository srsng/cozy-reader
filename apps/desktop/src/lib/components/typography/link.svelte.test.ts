import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Link from './link.svelte';

describe('Typography link', () => {
    it('renders as a selectable inline anchor', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://openai.com',
                children: createRawSnippet(() => ({
                    render: () => 'OpenAI'
                }))
            }
        });

        expect(body).toContain('<a href="https://openai.com"');
        expect(body).toContain('OpenAI');
        expect(body).not.toContain('<button');
        expect(body).not.toContain('select-none');
        expect(body).not.toContain('inline-flex');
        expect(body).toContain('text-primary');
        expect(body).toContain('underline-offset-4');
        expect(body).toContain('hover:underline');
        expect(body).toContain('text-muted-foreground');
        expect(body).toContain('size-3');
        expect(body).toContain('align-[0.1em]');
        expect(body).not.toContain('text-secondary');
        expect(body).not.toContain('after:');
        expect(body).not.toContain('align-text-bottom');
        expect(body).not.toContain('align-middle');
        expect(body).not.toContain('<span class="relative inline');
        expect(body).not.toContain('<span class="min-w-0 break-words">');
    });

    it('renders badge image links without prefix icon and underline styles', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://example.com',
                tokens: [{ type: 'image', text: 'badge' }],
                children: createRawSnippet(() => ({
                    render: () => '<img src="https://img.shields.io/badge/demo" alt="badge">'
                }))
            }
        });

        expect(body).toContain('<a href="https://example.com"');
        expect(body).toContain('<img src="https://img.shields.io/badge/demo"');
        expect(body).not.toContain('size-3');
        expect(body).not.toContain('text-primary');
        expect(body).not.toContain('hover:underline');
        expect(body).not.toContain('underline-offset-4');
    });

    it('keeps default link styles for mixed image-and-text children', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://example.com',
                tokens: [
                    { type: 'image', text: 'badge' },
                    { type: 'text', text: '说明文字' }
                ],
                children: createRawSnippet(() => ({
                    render: () =>
                        '<img src="https://img.shields.io/badge/demo" alt="badge">说明文字'
                }))
            }
        });

        expect(body).toContain('size-3');
        expect(body).toContain('text-primary');
        expect(body).toContain('hover:underline');
    });

    it('detects inline html image tokens as badges', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://example.com',
                tokens: [
                    {
                        type: 'html',
                        raw: '<img src="https://img.shields.io/badge/demo" alt="badge">'
                    }
                ],
                children: createRawSnippet(() => ({
                    render: () => '<img src="https://img.shields.io/badge/demo" alt="badge">'
                }))
            }
        });

        expect(body).not.toContain('size-3');
        expect(body).not.toContain('hover:underline');
    });

    it('keeps default link styles for non-image html children', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://example.com',
                tokens: [{ type: 'html', raw: '<span>图标</span>' }],
                children: createRawSnippet(() => ({
                    render: () => '<span>图标</span>'
                }))
            }
        });

        expect(body).toContain('size-3');
        expect(body).toContain('hover:underline');
    });

    it('ignores whitespace-only text tokens when detecting badge links', () => {
        const { body } = render(Link, {
            props: {
                href: 'https://example.com',
                tokens: [
                    { type: 'text', text: ' ' },
                    { type: 'image', text: 'badge' },
                    { type: 'text', text: '\n' }
                ],
                children: createRawSnippet(() => ({
                    render: () => '<img src="https://img.shields.io/badge/demo" alt="badge">'
                }))
            }
        });

        expect(body).not.toContain('size-3');
        expect(body).not.toContain('hover:underline');
    });
});
