import { describe, expect, it } from 'vitest';
import { makeBookKey, parseBookUuid } from './bookKey';

const UUID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('bookKey', () => {
    it('makeBookKey 用 uuid 与 viewId 以冒号拼接', () => {
        expect(makeBookKey(UUID, 'view1')).toBe(`${UUID}:view1`);
    });

    it('parseBookUuid 还原 uuid（uuid 自身含连字符不受影响）', () => {
        expect(parseBookUuid(makeBookKey(UUID, 'view1'))).toBe(UUID);
    });

    it('viewId 为默认 random 串时正确解析', () => {
        const key = makeBookKey(UUID);
        expect(parseBookUuid(key)).toBe(UUID);
    });

    it('裸 uuid（无分隔符）原样返回', () => {
        expect(parseBookUuid(UUID)).toBe(UUID);
    });

    it('同一本书不同视图共享 uuid 前缀', () => {
        const k1 = makeBookKey(UUID, 'v1');
        const k2 = makeBookKey(UUID, 'v2');
        expect(parseBookUuid(k1)).toBe(parseBookUuid(k2));
        expect(k1).not.toBe(k2);
    });

    it('默认 viewId 唯一', () => {
        const k1 = makeBookKey(UUID);
        const k2 = makeBookKey(UUID);
        expect(k1).not.toBe(k2);
        expect(parseBookUuid(k1)).toBe(UUID);
    });
});
