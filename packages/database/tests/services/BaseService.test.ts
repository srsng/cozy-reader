import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BaseService, type BaseServiceConfig } from '../../src/services/BaseService';
import { DatabaseError } from '../../src/core/errors';
import * as executor from '../../src/core/execution';
import { setDatabaseLogger } from '../../src/core/logging';
import type { BaseQueryOptions } from '../../src/core/types';

// 与 bookService.test.ts 相同的隔离策略：只 mock core/database 与 core/execution，
// core/query、core/validation、core/serialization 走真实实现，
// 以便断言 BaseService 最终交给执行层的真实 SQL 与参数结构。
const mocks = vi.hoisted(() => ({
    db: {},
    getDatabase: vi.fn()
}));

const logger = {
    warn: vi.fn(),
    error: vi.fn()
};

vi.mock('../../src/core/database', () => ({
    DatabaseManager: {
        getInstance: () => ({
            getDatabase: mocks.getDatabase
        })
    }
}));

vi.mock('../../src/core/execution', () => ({
    executeSelect: vi.fn(),
    executeUpdate: vi.fn()
}));

type ItemRecord = Record<string, unknown>;

interface ItemNew {
    title?: string;
    count?: number;
}

interface ItemUpdate {
    title?: string;
    count?: number;
    /** 模拟子类产出白名单之外的字段 */
    hacked?: string;
    /** 模拟子类产出格式非法的更新子句 */
    rawClause?: string;
}

interface ItemQueryOptions extends BaseQueryOptions {
    status?: string;
}

function createBaseConfig(): BaseServiceConfig<ItemRecord> {
    return {
        databaseName: 'books',
        tableName: 'items',
        defaultSortField: 'created_at',
        sortFieldMap: { title: 'title', createdAt: 'created_at' },
        allowedUpdateFields: ['title', 'count'],
        jsonFields: [
            { fieldName: 'meta', defaultValue: { level: 0 } },
            { fieldName: 'tags', defaultValue: [], nullable: true }
        ]
    };
}

/** 最小具体子类，用于实例化抽象基类并驱动各受保护钩子 */
class TestService extends BaseService<ItemRecord, ItemNew, ItemUpdate, ItemQueryOptions> {
    constructor(overrides: Partial<BaseServiceConfig<ItemRecord>> = {}) {
        super({ ...createBaseConfig(), ...overrides });
    }

    protected buildInsertFields(input: ItemNew) {
        const fields: string[] = [];
        const values: unknown[] = [];
        if (input.title !== undefined) {
            fields.push('title');
            values.push(input.title);
        }
        if (input.count !== undefined) {
            fields.push('count');
            values.push(input.count);
        }
        return { fields, values };
    }

    protected buildUpdateFields(input: ItemUpdate, updates: string[], params: unknown[]) {
        if (input.title !== undefined) {
            updates.push('title = ?');
            params.push(input.title);
        }
        if (input.count !== undefined) {
            updates.push('count = ?');
            params.push(input.count);
        }
        if (input.hacked !== undefined) {
            updates.push('hacked = ?');
            params.push(input.hacked);
        }
        if (input.rawClause !== undefined) {
            updates.push(input.rawClause);
            params.push('raw');
        }
    }

    protected buildFilterConditions(
        options: ItemQueryOptions | undefined,
        conditions: string[],
        params: unknown[]
    ) {
        if (options?.status !== undefined) {
            conditions.push('status = ?');
            params.push(options.status);
        }
    }
}

/** 模拟 plugin-sql 返回的原始数据库行（snake_case 键） */
function createItemRow(overrides: ItemRecord = {}): ItemRecord {
    return {
        id: 1,
        title: 'Item',
        count: 0,
        status: 'active',
        created_at: 100,
        deleted_at: null,
        meta: '{"level":2}',
        tags: '["a","b"]',
        ...overrides
    };
}

/** 服务输出记录（camelCase 键，JSON 字段已反序列化） */
function createItemRecord(overrides: ItemRecord = {}): ItemRecord {
    return {
        id: 1,
        title: 'Item',
        count: 0,
        status: 'active',
        createdAt: 100,
        deletedAt: null,
        meta: '{"level":2}',
        tags: '["a","b"]',
        ...overrides
    };
}

const GET_BY_ID_SQL = 'SELECT * FROM items WHERE id = ? AND deleted_at IS NULL';

describe('BaseService', () => {
    let service: TestService;

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getDatabase.mockResolvedValue(mocks.db);
        setDatabaseLogger(logger);
        vi.mocked(executor.executeUpdate).mockResolvedValue({
            rowsAffected: 1,
            lastInsertId: 42
        });
        vi.mocked(executor.executeSelect).mockResolvedValue([createItemRow()]);
        service = new TestService();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        setDatabaseLogger(undefined);
    });

    describe('getDatabase 委托', () => {
        it('应通过 DatabaseManager 获取配置指定的数据库连接', async () => {
            await service.getById(1);

            expect(mocks.getDatabase).toHaveBeenCalledTimes(1);
            expect(mocks.getDatabase).toHaveBeenCalledWith('books');
            expect(vi.mocked(executor.executeSelect).mock.calls[0][0]).toBe(mocks.db);
        });

        it('获取连接失败时应包装为失败结果且不执行查询', async () => {
            mocks.getDatabase.mockRejectedValueOnce(
                new DatabaseError('connection lost', 'OPERATION_FAILED')
            );

            const result = await service.getById(1);

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] connection lost');
            expect(result.code).toBe('OPERATION_FAILED');
            expect(executor.executeSelect).not.toHaveBeenCalled();
        });
    });

    describe('getById', () => {
        it('默认应过滤软删除记录并反序列化 JSON 字段', async () => {
            const result = await service.getById(1);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                GET_BY_ID_SQL,
                [1],
                {
                    operationName: 'items.getById'
                }
            );
            expect(result).toEqual({
                success: true,
                data: createItemRecord({ meta: { level: 2 }, tags: ['a', 'b'] })
            });
        });

        it('includeDeleted 为 true 时应使用 1=1 放行已删除记录', async () => {
            await service.getById(1, true);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE id = ? AND 1=1',
                [1],
                { operationName: 'items.getById' }
            );
        });

        it('记录不存在时应返回 RECORD_NOT_FOUND', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([]);

            const result = await service.getById(9);

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] items with id 9 not found');
            expect(result.code).toBe('RECORD_NOT_FOUND');
        });

        it('查询结果不是记录对象时应返回 OPERATION_FAILED', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([null]);

            const result = await service.getById(1);

            expect(result.success).toBe(false);
            expect(result.error).toBe(
                '[books] Invalid record type: expected Record<string, unknown>'
            );
            expect(result.code).toBe('OPERATION_FAILED');
        });
    });

    describe('create', () => {
        it('应构造 INSERT 语句并按 lastInsertId 回查新记录', async () => {
            const result = await service.create({ title: 'New', count: 3 });

            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'INSERT INTO items (title, count) VALUES (?, ?)',
                ['New', 3],
                { operationName: 'items.create' }
            );
            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                GET_BY_ID_SQL,
                [42],
                {
                    operationName: 'items.getById'
                }
            );
            expect(result.success).toBe(true);
            expect(result.data).toEqual(createItemRecord({ meta: { level: 2 }, tags: ['a', 'b'] }));
        });

        it('无可插入字段时应返回 MISSING_REQUIRED_FIELDS 且不执行写入', async () => {
            const result = await service.create({});

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] No fields to insert for table items');
            expect(result.code).toBe('MISSING_REQUIRED_FIELDS');
            expect(executor.executeUpdate).not.toHaveBeenCalled();
            expect(executor.executeSelect).not.toHaveBeenCalled();
        });
    });

    describe('update', () => {
        it('应构造 UPDATE 子句、追加 id 参数并回查记录', async () => {
            const result = await service.update(1, { title: 'Renamed', count: 9 });

            expect(executor.executeUpdate).toHaveBeenCalledTimes(1);
            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'UPDATE items SET title = ?, count = ? WHERE id = ? AND deleted_at IS NULL',
                ['Renamed', 9, 1],
                { operationName: 'items.update' }
            );
            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                GET_BY_ID_SQL,
                [1],
                {
                    operationName: 'items.getById'
                }
            );
            expect(result.success).toBe(true);
        });

        it('无更新字段时应直接回查且不执行 UPDATE', async () => {
            const result = await service.update(1, {});

            expect(executor.executeUpdate).not.toHaveBeenCalled();
            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                GET_BY_ID_SQL,
                [1],
                {
                    operationName: 'items.getById'
                }
            );
            expect(result.success).toBe(true);
            expect(result.data).toEqual(createItemRecord({ meta: { level: 2 }, tags: ['a', 'b'] }));
        });

        it('白名单之外的字段应被拒绝并包装为 OPERATION_FAILED', async () => {
            const result = await service.update(1, { hacked: 'x' });

            expect(result.success).toBe(false);
            expect(result.error).toBe(
                '[books] Invalid field name in update: Field "hacked" is not allowed. Allowed fields: title, count'
            );
            expect(result.code).toBe('OPERATION_FAILED');
            expect(result.cause).toBeInstanceOf(DatabaseError);
            expect(executor.executeUpdate).not.toHaveBeenCalled();
            expect(executor.executeSelect).not.toHaveBeenCalled();
        });

        it('格式非法的更新子句应被拒绝且不执行写入', async () => {
            const result = await service.update(1, {
                rawClause: 'title = ?; DROP TABLE items; --'
            });

            expect(result.success).toBe(false);
            expect(result.error).toBe(
                '[books] Invalid field name in update: Invalid update clause format: title = ?; DROP TABLE items; --'
            );
            expect(result.code).toBe('OPERATION_FAILED');
            expect(executor.executeUpdate).not.toHaveBeenCalled();
        });
    });

    describe('list 查询组装', () => {
        it('无选项时应使用软删过滤与默认排序且不生成分页', async () => {
            const result = await service.list();

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE deleted_at IS NULL ORDER BY created_at DESC',
                [],
                { operationName: 'items.list' }
            );
            expect(result.success).toBe(true);
            expect(result.data).toEqual([
                createItemRecord({ meta: { level: 2 }, tags: ['a', 'b'] })
            ]);
        });

        it('应按 软删条件 -> 筛选 -> 排序映射 -> 分页 的顺序组装 SQL 与参数', async () => {
            await service.list({
                status: 'active',
                sortBy: 'title',
                sortOrder: 'asc',
                limit: 10,
                offset: 20
            });

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE deleted_at IS NULL AND status = ? ORDER BY title ASC LIMIT ? OFFSET ?',
                ['active', 10, 20],
                { operationName: 'items.list' }
            );
        });

        it('includeDeleted 为 true 时软删条件应为 1=1 且保留筛选条件', async () => {
            await service.list({ status: 'active' }, true);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE 1=1 AND status = ? ORDER BY created_at DESC',
                ['active'],
                { operationName: 'items.list' }
            );
        });

        it('未知 sortBy 应回退默认排序字段', async () => {
            await service.list({ sortBy: 'unknownField', sortOrder: 'asc' });

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE deleted_at IS NULL ORDER BY created_at ASC',
                [],
                { operationName: 'items.list' }
            );
        });

        it('仅有 offset 或 limit 非正数时不应生成分页子句', async () => {
            await service.list({ offset: 5 });
            await service.list({ limit: 0, offset: 5 });

            const expectedSql =
                'SELECT * FROM items WHERE deleted_at IS NULL ORDER BY created_at DESC';
            expect(executor.executeSelect).toHaveBeenNthCalledWith(
                1,
                mocks.db,
                'books',
                expectedSql,
                [],
                { operationName: 'items.list' }
            );
            expect(executor.executeSelect).toHaveBeenNthCalledWith(
                2,
                mocks.db,
                'books',
                expectedSql,
                [],
                { operationName: 'items.list' }
            );
        });

        it('应对每条记录反序列化 JSON 字段且非法 JSON 回退默认值', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: 'broken-json' }),
                createItemRow({ id: 2, meta: '{"level":7}' })
            ]);

            const result = await service.list();

            expect(result.success).toBe(true);
            expect(result.data).toEqual([
                createItemRecord({ meta: { level: 0 }, tags: ['a', 'b'] }),
                createItemRecord({ id: 2, meta: { level: 7 }, tags: ['a', 'b'] })
            ]);
        });
    });

    describe('getCount', () => {
        it('应构造 COUNT 查询并应用筛选条件，忽略排序与分页选项', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ count: 7 }]);

            const result = await service.getCount({
                status: 'active',
                sortBy: 'title',
                limit: 5,
                offset: 2
            });

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT COUNT(*) as count FROM items WHERE deleted_at IS NULL AND status = ?',
                ['active'],
                { operationName: 'items.getCount' }
            );
            expect(result).toEqual({ success: true, data: 7 });
        });

        it('includeDeleted 为 true 时应统计全部记录', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ count: 3 }]);

            const result = await service.getCount(undefined, true);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT COUNT(*) as count FROM items WHERE 1=1',
                [],
                { operationName: 'items.getCount' }
            );
            expect(result).toEqual({ success: true, data: 3 });
        });

        it('空结果集时当前实现会抛 TypeError 并包装为 UNKNOWN_ERROR', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([]);

            const result = await service.getCount();

            expect(result.success).toBe(false);
            expect(result.code).toBe('UNKNOWN_ERROR');
            expect(result.cause).toBeInstanceOf(TypeError);
        });
    });

    describe('softDelete', () => {
        it('应写入秒级时间戳并限定未删除记录', async () => {
            vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_123);

            const result = await service.softDelete(7);

            expect(result).toEqual({ success: true, data: undefined });
            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'UPDATE items SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL',
                [1_700_000_000, 7],
                { operationName: 'softDelete:items' }
            );
        });

        it('rowsAffected 为 0 时应返回 RECORD_NOT_FOUND', async () => {
            vi.mocked(executor.executeUpdate).mockResolvedValueOnce({
                rowsAffected: 0,
                lastInsertId: 0
            });

            const result = await service.softDelete(7);

            expect(result.success).toBe(false);
            expect(result.error).toBe(
                '[books] Record with id 7 not found or already deleted in table items'
            );
            expect(result.code).toBe('RECORD_NOT_FOUND');
        });
    });

    describe('hardDelete', () => {
        it('应执行物理删除（operationName 被 core/query 覆盖为 hardDelete:表名）', async () => {
            const result = await service.hardDelete(7);

            expect(result).toEqual({ success: true, data: undefined });
            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'DELETE FROM items WHERE id = ?',
                [7],
                { operationName: 'hardDelete:items' }
            );
        });

        it('rowsAffected 为 0 时应返回 RECORD_NOT_FOUND', async () => {
            vi.mocked(executor.executeUpdate).mockResolvedValueOnce({
                rowsAffected: 0,
                lastInsertId: 0
            });

            const result = await service.hardDelete(7);

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] Record with id 7 not found in table items');
            expect(result.code).toBe('RECORD_NOT_FOUND');
        });
    });

    describe('restore', () => {
        it('应清空软删除列并回查恢复后的记录', async () => {
            const result = await service.restore(7);

            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'UPDATE items SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL',
                [7],
                { operationName: 'restore:items' }
            );
            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                GET_BY_ID_SQL,
                [7],
                {
                    operationName: 'items.getById'
                }
            );
            expect(result.success).toBe(true);
            expect(result.data).toEqual(createItemRecord({ meta: { level: 2 }, tags: ['a', 'b'] }));
        });

        it('rowsAffected 为 0 时应返回 RECORD_NOT_FOUND 且不回查', async () => {
            vi.mocked(executor.executeUpdate).mockResolvedValueOnce({
                rowsAffected: 0,
                lastInsertId: 0
            });

            const result = await service.restore(7);

            expect(result.success).toBe(false);
            expect(result.error).toBe(
                '[books] Record with id 7 not found or not deleted in table items'
            );
            expect(result.code).toBe('RECORD_NOT_FOUND');
            expect(executor.executeSelect).not.toHaveBeenCalled();
        });
    });

    describe('isDeleted', () => {
        it('软删除列非零时应返回 true（operationName 由 BaseService 传入值生效）', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ deleted_at: 123 }]);

            const result = await service.isDeleted(7);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT deleted_at as deleted_at FROM items WHERE id = ?',
                [7],
                { operationName: 'items.isDeleted' }
            );
            expect(result).toEqual({ success: true, data: true });
        });

        it('软删除列为 null 时应返回 false', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ deleted_at: null }]);

            const result = await service.isDeleted(7);

            expect(result).toEqual({ success: true, data: false });
        });

        it('软删除列为 0 时当前实现视为未删除', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ deleted_at: 0 }]);

            const result = await service.isDeleted(7);

            expect(result).toEqual({ success: true, data: false });
        });

        it('记录不存在时应返回 RECORD_NOT_FOUND', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([]);

            const result = await service.isDeleted(7);

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] Record with id 7 not found in table items');
            expect(result.code).toBe('RECORD_NOT_FOUND');
        });
    });

    describe('自定义软删除列', () => {
        it('getById 与 softDelete 的 SQL 应使用配置的列名', async () => {
            const custom = new TestService({ softDeleteColumn: 'removed_at' });

            await custom.getById(1);
            await custom.softDelete(7);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT * FROM items WHERE id = ? AND removed_at IS NULL',
                [1],
                { operationName: 'items.getById' }
            );
            expect(executor.executeUpdate).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'UPDATE items SET removed_at = ? WHERE id = ? AND removed_at IS NULL',
                [expect.any(Number), 7],
                { operationName: 'softDelete:items' }
            );
        });

        it('isDeleted 应查询自定义列并别名 deleted_at', async () => {
            const custom = new TestService({ softDeleteColumn: 'removed_at' });
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([{ deleted_at: 5 }]);

            const result = await custom.isDeleted(7);

            expect(executor.executeSelect).toHaveBeenCalledWith(
                mocks.db,
                'books',
                'SELECT removed_at as deleted_at FROM items WHERE id = ?',
                [7],
                { operationName: 'items.isDeleted' }
            );
            expect(result).toEqual({ success: true, data: true });
        });

        it('非法列名应被校验拒绝且不执行写入', async () => {
            const invalid = new TestService({ softDeleteColumn: 'bad column' });

            const result = await invalid.softDelete(7);

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] Invalid column name: bad column');
            expect(result.code).toBe('OPERATION_FAILED');
            expect(executor.executeUpdate).not.toHaveBeenCalled();
        });
    });

    describe('JSON 字段反序列化与记录校验', () => {
        it('null 值应按 nullable 配置保留或回退默认值', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: null, tags: null })
            ]);

            const result = await service.getById(1);

            expect(result.data).toEqual(createItemRecord({ meta: { level: 0 }, tags: null }));
        });

        it('缺失字段应使用默认值', async () => {
            const row = createItemRow();
            delete row.meta;
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([row]);

            const result = await service.getById(1);

            expect(result.data).toEqual(createItemRecord({ meta: { level: 0 }, tags: ['a', 'b'] }));
        });

        it('非法 JSON 与空字符串应回退默认值', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: 'not-json', tags: '' })
            ]);

            const result = await service.getById(1);

            expect(result.data).toEqual(createItemRecord({ meta: { level: 0 }, tags: [] }));
        });

        it('非字符串值应记录警告并保留原值', async () => {
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: { level: 9 }, tags: 42 })
            ]);

            const result = await service.getById(1);

            expect(result.data).toEqual(createItemRecord({ meta: { level: 9 }, tags: 42 }));
            expect(logger.warn).toHaveBeenCalledWith(
                'Unexpected type for JSON field meta: expected string, got object. Using original value.'
            );
            expect(logger.warn).toHaveBeenCalledWith(
                'Unexpected type for JSON field tags: expected string, got number. Using original value.'
            );
        });

        it('JSON 字段 schema 校验失败时应回退默认值', async () => {
            const schemaService = new TestService({
                jsonFields: [
                    {
                        fieldName: 'meta',
                        defaultValue: { level: 0 },
                        schema: z.object({ level: z.number() })
                    }
                ]
            });
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: '{"level":"high"}' })
            ]);

            const invalid = await schemaService.getById(1);
            expect(invalid.data).toEqual(createItemRecord({ meta: { level: 0 } }));

            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ meta: '{"level":3}' })
            ]);

            const valid = await schemaService.getById(1);
            expect(valid.data).toEqual(createItemRecord({ meta: { level: 3 } }));
        });

        it('未配置 jsonFields 时应原样返回记录', async () => {
            const plain = new TestService({ jsonFields: [] });

            const result = await plain.getById(1);

            expect(result.data).toEqual(createItemRecord());
        });

        it('配置 recordSchema 时应对记录做运行时校验', async () => {
            const schemaService = new TestService({
                jsonFields: [],
                recordSchema: z.object({ id: z.number(), title: z.string() })
            });

            const result = await schemaService.getById(1);

            expect(result.data).toEqual({ id: 1, title: 'Item' });
        });

        it('recordSchema 校验失败时应返回 OPERATION_FAILED', async () => {
            const strict = new TestService({
                jsonFields: [],
                recordSchema: z.object({ title: z.string() })
            });
            vi.mocked(executor.executeSelect).mockResolvedValueOnce([
                createItemRow({ title: 123 })
            ]);

            const result = await strict.getById(1);

            expect(result.success).toBe(false);
            expect(result.code).toBe('OPERATION_FAILED');
            expect(result.error).toContain('[books] Record validation failed');
            expect(result.cause).toBeInstanceOf(DatabaseError);
        });

        it('recordSchema 应在 JSON 反序列化之后执行', async () => {
            const combined = new TestService({
                recordSchema: z.object({
                    id: z.number(),
                    meta: z.object({ level: z.number() })
                })
            });

            const result = await combined.getById(1);

            expect(result.data).toEqual({ id: 1, meta: { level: 2 } });
        });
    });

    describe('错误处理', () => {
        it('普通 Error 应包装为 UNKNOWN_ERROR 并保留 cause', async () => {
            const failure = new Error('boom');
            vi.mocked(executor.executeSelect).mockRejectedValueOnce(failure);

            const result = await service.getById(1);

            expect(result).toEqual({
                success: false,
                error: '[books] boom',
                code: 'UNKNOWN_ERROR',
                cause: failure
            });
        });

        it('DatabaseError 应保留原始错误码', async () => {
            const failure = new DatabaseError('query exploded', 'QUERY_FAILED');
            vi.mocked(executor.executeSelect).mockRejectedValueOnce(failure);

            const result = await service.getById(1);

            expect(result).toEqual({
                success: false,
                error: '[books] query exploded',
                code: 'QUERY_FAILED',
                cause: failure
            });
        });

        it('非 Error 抛出物应规范化为 Error 后包装', async () => {
            vi.mocked(executor.executeUpdate).mockRejectedValueOnce('raw failure');

            const result = await service.update(1, { title: 'x' });

            expect(result.success).toBe(false);
            expect(result.error).toBe('[books] raw failure');
            expect(result.code).toBe('UNKNOWN_ERROR');
            expect(result.cause).toBeInstanceOf(Error);
            expect((result.cause as Error).message).toBe('raw failure');
        });

        it('静态 handleError 应直接委托 core/errors 的包装逻辑', () => {
            const dbError = new DatabaseError('boom', 'QUERY_FAILED');

            expect(BaseService.handleError(dbError, 'books')).toEqual({
                success: false,
                error: '[books] boom',
                code: 'QUERY_FAILED',
                cause: dbError
            });

            const normalized = BaseService.handleError('oops', 'books');
            expect(normalized.success).toBe(false);
            expect(normalized.error).toBe('[books] oops');
            expect(normalized.code).toBe('UNKNOWN_ERROR');
            expect(normalized.cause).toBeInstanceOf(Error);
        });
    });
});
