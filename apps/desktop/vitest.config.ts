import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
    plugins: [sveltekit()],
    test: {
        environment: 'node',
        include: ['src/**/*.{test,spec}.{ts,js}'],
        // 并行 worker 下模块 import 与真实异步链路会因资源竞争变慢，
        // 默认 5s 对重异步测试偏紧（曾致 readerStore 组 flaky 超时）。
        testTimeout: 20000,
        hookTimeout: 30000
    },
    ssr: {
        resolve: {
            conditions: ['svelte', 'module', 'node']
        }
    },
    resolve: {
        alias: {
            $lib: new URL('./src/lib', import.meta.url).pathname
        }
    }
});
