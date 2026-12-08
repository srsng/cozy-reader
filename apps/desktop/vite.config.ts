import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
    server: {
        port: 13210,
        strictPort: true,
        watch: {
            ignored: ['**/project.inlang/.lix/**']
        }
    },
    optimizeDeps: {
        exclude: ['ratex-wasm', 'ratex-wasm/ratex-formula']
    },
    plugins: [
        tailwindcss(),
        sveltekit(),
        paraglideVitePlugin({
            project: './project.inlang',
            outdir: './src/lib/paraglide',
            strategy: ['url', 'cookie', 'baseLocale'],
            emitTsDeclarations: true
        })
    ],
    resolve: {
        alias: {
            '@pdfjs/pdf.mjs': path.resolve(
                __dirname,
                '../../packages/foliate-js/vendor/pdfjs/pdf.mjs'
            )
        }
    }
});
