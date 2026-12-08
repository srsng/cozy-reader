import { sqliteTable, integer, text, real, index, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { generateAllowedUpdateFields } from '../schema-utils';

export type BookStatus = 'not_started' | 'reading' | 'completed' | 'paused'; // 注意与status_check同步修改
export type CommentType = 'note' | 'highlight' | 'underline' | 'strike' | 'bookmark' | 'review'; // 注意与comment_type_check同步修改
export type StorageType = 'filesystem' | 'localstorage' | 'cloud' | 'database'; // 注意与storage_type_check同步修改
export type UploadPolicy = 'local' | 'cloud';

// 枚举类型定义
export const bookStatusEnum = ['not_started', 'reading', 'completed', 'paused'] as const; // 注意与status_check同步修改
export const commentTypeEnum = [
    'note',
    'highlight',
    'underline',
    'strike',
    'bookmark',
    'review'
] as const; // 注意与comment_type_check同步修改
export const storageTypeEnum = ['filesystem', 'localstorage', 'cloud', 'database'] as const; // 注意与storage_type_check同步修改
export const uploadPolicyEnum = ['local', 'cloud'] as const;

export const LOCAL_OWNER = 'local';

// Books 表（Drizzle Schema）
export const books = sqliteTable(
    'books',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        uuid: text('uuid')
            .notNull()
            .unique()
            .$defaultFn(() => uuidv7()),
        path: text('path').notNull(),
        title: text('title').notNull(),
        author: text('author'),
        format: text('format').notNull(),
        cover: text('cover'),
        storageType: text('storage_type', { enum: storageTypeEnum }).notNull(),
        ownerId: text('owner_id').notNull().default(LOCAL_OWNER),
        uploadPolicy: text('upload_policy', { enum: uploadPolicyEnum }).notNull().default('local'),
        contentHash: text('content_hash'),
        addedAt: integer('added_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        lastReadAt: integer('last_read_at'),
        currentProgress: text('current_progress', { mode: 'json' })
            .$type<ReadingProgress>()
            .notNull()
            .default({}),
        readerSettings: text('reader_settings', { mode: 'json' })
            .$type<Record<string, unknown>>()
            .default({}),
        totalCharacters: integer('total_characters').notNull().default(0),
        readCharacters: integer('read_characters').notNull().default(0),
        readingTime: integer('reading_time').notNull().default(0), // 单位：秒
        fileSize: integer('file_size').notNull().default(0),
        status: text('status', { enum: bookStatusEnum }).notNull().default('not_started'),
        tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
        rating: real('rating'),
        notes: text('notes'),
        createdAt: integer('created_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        updatedAt: integer('updated_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        deletedAt: integer('deleted_at')
    },
    (table) => [
        // CHECK 约束（使用 sql.raw() 直接写入枚举值，避免占位符问题）
        check(
            'status_check',
            sql.raw(`"books"."status" IN ('not_started', 'reading', 'completed', 'paused')`)
        ),
        check(
            'rating_check',
            sql`${table.rating} IS NULL OR (${table.rating} >= 0 AND ${table.rating} <= 5)`
        ),
        check('tags_json_check', sql`json_valid(${table.tags})`),
        check('current_progress_json_check', sql`json_valid(${table.currentProgress})`),
        check('reader_settings_json_check', sql`json_valid(${table.readerSettings})`),
        check(
            'books_constraints_check',
            sql`${table.totalCharacters} >= 0 AND ${table.readCharacters} >= 0 AND ${table.readCharacters} <= ${table.totalCharacters} AND ${table.fileSize} >= 0`
        ),
        check('upload_policy_check', sql.raw(`"books"."upload_policy" IN ('local', 'cloud')`)),

        // 索引
        index('idx_books_status').on(table.status),
        index('idx_books_added_at').on(table.addedAt),
        index('idx_books_last_read_at').on(table.lastReadAt),
        index('idx_books_title').on(table.title),
        index('idx_books_author').on(table.author),
        index('idx_books_deleted_at').on(table.deletedAt),
        index('idx_books_status_added_at').on(table.status, table.addedAt),
        index('idx_books_status_last_read_at').on(table.status, table.lastReadAt),
        index('idx_books_path').on(table.path),
        index('idx_books_owner_id').on(table.ownerId),
        index('idx_books_content_hash').on(table.contentHash)
    ]
);

// Reading Sessions 表
export const readingSessions = sqliteTable(
    'reading_sessions',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        bookId: integer('book_id')
            .notNull()
            .references(() => books.id, { onDelete: 'cascade' }),
        startTime: integer('start_time')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        endTime: integer('end_time'),
        duration: integer('duration').default(0), // 单位：秒
        startProgress: text('start_progress', { mode: 'json' }).$type<ReadingProgress | null>(),
        endProgress: text('end_progress', { mode: 'json' }).$type<ReadingProgress | null>(),
        charactersRead: integer('characters_read').default(0),
        createdAt: integer('created_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        deletedAt: integer('deleted_at')
    },
    (table) => [
        check(
            'reading_sessions_constraints_check',
            sql`${table.duration} >= 0 AND ${table.charactersRead} >= 0`
        ),
        index('idx_reading_sessions_book_id').on(table.bookId),
        index('idx_reading_sessions_start_time').on(table.startTime),
        index('idx_reading_sessions_deleted_at').on(table.deletedAt),
        index('idx_reading_sessions_book_start_time').on(table.bookId, table.startTime),
        index('idx_reading_sessions_book_end_time').on(table.bookId, table.endTime)
    ]
);

// Comments 表
export const comments = sqliteTable(
    'comments',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        uuid: text('uuid')
            .notNull()
            .unique()
            .$defaultFn(() => uuidv7()),
        externalId: text('external_id'),
        bookId: integer('book_id')
            .notNull()
            .references(() => books.id, { onDelete: 'cascade' }),
        ownerId: text('owner_id').notNull().default(LOCAL_OWNER),
        content: text('content').notNull(),
        commentType: text('comment_type', { enum: commentTypeEnum }).notNull().default('note'),
        positionInfo: text('position_info', { mode: 'json' }).$type<PositionInfo | null>(),
        selectedText: text('selected_text'),
        color: text('color').default('#ffeb3b'),
        tags: text('tags', { mode: 'json' }).$type<string[]>().default([]),
        isPrivate: integer('is_private', { mode: 'boolean' }).default(sql`1`),
        createdAt: integer('created_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        updatedAt: integer('updated_at')
            .notNull()
            .default(sql`(strftime('%s', 'now'))`),
        deletedAt: integer('deleted_at')
    },
    (table) => [
        check(
            'comment_type_check',
            sql.raw(
                `"comments"."comment_type" IN ('note', 'highlight', 'underline', 'strike', 'bookmark', 'review')`
            )
        ),
        check('comments_tags_json_check', sql`json_valid(${table.tags})`),
        check(
            'comments_position_info_json_check',
            sql`${table.positionInfo} IS NULL OR json_valid(${table.positionInfo})`
        ),
        index('idx_comments_book_id').on(table.bookId),
        index('idx_comments_type').on(table.commentType),
        index('idx_comments_created_at').on(table.createdAt),
        index('idx_comments_deleted_at').on(table.deletedAt),
        index('idx_comments_external_id').on(table.externalId), // 外部 ID 索引
        index('idx_comments_book_type_created').on(
            table.bookId,
            table.commentType,
            table.createdAt
        ),
        index('idx_comments_owner_id').on(table.ownerId)
    ]
);

/**
 * 同步操作日志：add/update/delete 操作流，字段级 LWW，按 owner 分区。
 * 不整本覆盖；定期 compaction 成 snapshot。
 */
export const syncOps = sqliteTable(
    'sync_ops',
    {
        seq: integer('seq').primaryKey({ autoIncrement: true }),
        ownerId: text('owner_id').notNull().default(LOCAL_OWNER),
        /** 操作来源设备（每安装一个 uuid） */
        device: text('device').notNull(),
        /** 聚合类型：book | annotation | progress | settings */
        aggregate: text('aggregate').notNull(),
        /** 聚合身份（书 uuid 或批注 uuid） */
        aggregateId: text('aggregate_id').notNull(),
        op: text('op', { enum: ['add', 'update', 'delete'] }).notNull(),
        /** 变更字段载荷（JSON）；delete 为 null */
        payload: text('payload', { mode: 'json' }).$type<Record<string, unknown> | null>(),
        /** 操作发生时间（毫秒，LWW 比较用） */
        ts: integer('ts').notNull()
    },
    (table) => [
        check('sync_ops_op_check', sql.raw(`"sync_ops"."op" IN ('add', 'update', 'delete')`)),
        check(
            'sync_ops_payload_json_check',
            sql`${table.payload} IS NULL OR json_valid(${table.payload})`
        ),
        index('idx_sync_ops_owner_seq').on(table.ownerId, table.seq),
        index('idx_sync_ops_aggregate').on(table.aggregate, table.aggregateId),
        index('idx_sync_ops_device').on(table.device)
    ]
);

/**
 * 每设备阅读位置：per-device lastLocator 与 global furthestLocator 分离，
 * 不互相覆盖（多端各自读到哪，与全书最远进度是两件事）。
 */
export const deviceProgress = sqliteTable(
    'device_progress',
    {
        ownerId: text('owner_id').notNull().default(LOCAL_OWNER),
        bookId: integer('book_id')
            .notNull()
            .references(() => books.id, { onDelete: 'cascade' }),
        device: text('device').notNull(),
        locator: text('locator', { mode: 'json' }).$type<Locator | null>(),
        updatedAt: integer('updated_at').notNull()
    },
    (table) => [
        index('idx_device_progress_book').on(table.bookId),
        index('idx_device_progress_owner_device').on(table.ownerId, table.device)
    ]
);

/**
 * 任务队列：导入/索引/TTS。任务状态即事件，失败可见，重启可恢复。
 */
export const tasks = sqliteTable(
    'tasks',
    {
        id: text('id').primaryKey(),
        ownerId: text('owner_id').notNull().default(LOCAL_OWNER),
        /** import | index | tts */
        kind: text('kind').notNull(),
        /** queued | running | done | failed */
        state: text('state', { enum: ['queued', 'running', 'done', 'failed'] })
            .notNull()
            .default('queued'),
        /** 关联书籍 uuid（可空：全局任务） */
        bookId: text('book_id'),
        /** 失败原因（detailed result，不静默吞错） */
        error: text('error'),
        /** 进度 0..1（可空表示未知） */
        progress: real('progress'),
        createdAt: integer('created_at').notNull(),
        updatedAt: integer('updated_at').notNull()
    },
    (table) => [
        check(
            'tasks_state_check',
            sql.raw(`"tasks"."state" IN ('queued', 'running', 'done', 'failed')`)
        ),
        index('idx_tasks_owner_state').on(table.ownerId, table.state),
        index('idx_tasks_book').on(table.bookId)
    ]
);

/**
 * W3C Web Annotation 风格文本选择器，用于 CFI 失效后的重锚定。
 */
export interface TextQuote {
    exact: string;
    prefix?: string;
    suffix?: string;
}

/**
 * 格式无关位置坐标，落盘与同步的唯一位置货币。
 * percentage/page 等是派生展示值，不是真相。
 */
export type Locator =
    | { kind: 'epub-cfi'; cfi: string; quote?: TextQuote }
    | { kind: 'pdf-page'; page: number; rect?: [number, number, number, number] }
    | { kind: 'text-offset'; chapter: string; offset: number; quote?: TextQuote }
    | { kind: 'comic-page'; page: number }
    | { kind: 'media-time'; chapter: string; seconds: number };

/**
 * 阅读进度落盘结构：locator 为真相，其余为派生展示值。
 * 旧字段保留一个迁移期做读取兼容，写入一律新形状。
 */
export interface ReadingProgress {
    locator?: Locator;
    /** 派生展示：章节标签 */
    sectionLabel?: string;
    /** 派生展示：章节 href */
    sectionHref?: string;
    /** 派生展示：章节索引 */
    sectionId?: number;
    /** 派生展示：当前页 */
    currentPage?: number;
    /** 派生展示：总页数 */
    totalPages?: number;
    /** 派生展示：百分比 */
    percentage?: number;
    /** 派生展示：章节进度 */
    section?: { current: number; next?: number; total: number };
    /** 派生展示：剩余时间（分钟） */
    timeinfo?: { section: number; total: number };
    /** @deprecated 旧形状，读取兼容用 */
    location?: string;
    /** @deprecated 旧形状，读取兼容用 */
    cfi?: string;
    /** @deprecated 旧形状，读取兼容用 */
    chapter?: number;
    /** @deprecated 旧形状，读取兼容用 */
    page?: number;
    /** @deprecated 旧形状，读取兼容用 */
    href?: string;
    /** @deprecated 旧形状，读取兼容用 */
    anchor?: string;
    /** @deprecated 旧形状，读取兼容用 */
    xpointer?: string;
    /** @deprecated 旧形状，读取兼容用 */
    scroll_position?: number;
    [key: string]: unknown;
}

/**
 * 批注锚点：一个"点"，与阅读进度（"当前位置"）语义分离。
 */
export interface PositionInfo {
    locator?: Locator;
    /** @deprecated 旧形状 bare CFI，读取兼容用 */
    cfi?: string;
    [key: string]: unknown;
}

/**
 * 允许更新的字段列表
 * 这些字段列表用于 SQL 注入防护，确保只有允许的字段可以被更新
 */

/**
 * Books 表允许更新的字段列表
 * 排除字段：id, uuid, owner_id, path, format, storage_type, added_at, created_at, updated_at, deleted_at
 */
export const booksAllowedUpdateFields = generateAllowedUpdateFields(books, [
    'id',
    'uuid',
    'owner_id',
    'path', // 路径不允许更新
    'format', // 格式不允许更新
    'storage_type', // 存储类型不允许更新
    'added_at', // 添加时间不允许更新
    'created_at', // 创建时间不允许更新
    'updated_at', // 更新时间由触发器自动更新
    'deleted_at' // 软删除字段
]);

/**
 * Comments 表允许更新的字段列表
 * 排除字段：id, uuid, owner_id, book_id, created_at, updated_at, deleted_at
 */
export const commentsAllowedUpdateFields = generateAllowedUpdateFields(comments, [
    'id',
    'uuid',
    'owner_id',
    'book_id', // 书籍ID不允许更新
    'created_at', // 创建时间不允许更新
    'updated_at', // 更新时间由触发器自动更新
    'deleted_at' // 软删除字段
]);

/**
 * Reading Sessions 表允许更新的字段列表
 * 排除字段：id, book_id, start_time, created_at, deleted_at
 */
export const readingSessionsAllowedUpdateFields = generateAllowedUpdateFields(readingSessions, [
    'id',
    'book_id', // 书籍ID不允许更新
    'start_time', // 开始时间不允许更新
    'created_at', // 创建时间不允许更新
    'deleted_at' // 软删除字段
]);
