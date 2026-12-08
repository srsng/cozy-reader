import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(__dirname, '../../drizzle/books/migrations');

function loadMigration(name: string): string {
    return readFileSync(join(migrationsDir, name), 'utf-8');
}

function applyMigration(db: DatabaseSync, sql: string): void {
    db.exec('BEGIN');
    db.exec(sql);
    db.exec('COMMIT');
}

function freshDb(): DatabaseSync {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys=ON');
    return db;
}

function columnNames(db: DatabaseSync, table: string): string[] {
    return db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => (c as { name: string }).name);
}

function indexNames(db: DatabaseSync, table: string): string[] {
    return db
        .prepare(
            `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name=? AND name NOT LIKE 'sqlite_%'`
        )
        .all(table)
        .map((i) => (i as { name: string }).name);
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('books 迁移升级路径', () => {
    it('0000 全新安装后可应用 0001', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));

        expect(columnNames(db, 'books')).toEqual(
            expect.arrayContaining([
                'uuid',
                'owner_id',
                'upload_policy',
                'content_hash',
                'reader_settings'
            ])
        );
        expect(columnNames(db, 'comments')).toEqual(
            expect.arrayContaining(['uuid', 'external_id', 'owner_id'])
        );
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        db.close();
    });

    it('0001 在已有数据的 0000 库上保留全部行并回填合法 v7 uuid', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));

        db.prepare(
            'INSERT INTO books(path,title,format,storage_type,created_at) VALUES(?,?,?,?,?)'
        ).run('/a.epub', 'A', 'epub', 'filesystem', 1700000000);
        db.prepare(
            'INSERT INTO books(path,title,format,storage_type,created_at) VALUES(?,?,?,?,?)'
        ).run('/b.epub', 'B', 'epub', 'filesystem', 1700000001);
        db.prepare(
            'INSERT INTO comments(book_id,content,comment_type,created_at) VALUES(?,?,?,?)'
        ).run(1, 'note', 'note', 1700000002);
        db.prepare('INSERT INTO reading_sessions(book_id,start_time) VALUES(?,?)').run(
            2,
            1700000003
        );

        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));

        const books = db.prepare('SELECT id,uuid,owner_id,upload_policy FROM books').all() as {
            id: number;
            uuid: string;
            owner_id: string;
            upload_policy: string;
        }[];
        expect(books).toHaveLength(2);
        for (const b of books) {
            expect(b.uuid).toMatch(UUID_V7);
            expect(b.owner_id).toBe('local');
            expect(b.upload_policy).toBe('local');
        }
        expect(new Set(books.map((b) => b.uuid)).size).toBe(2);

        const comments = db.prepare('SELECT uuid,owner_id FROM comments').all() as {
            uuid: string;
            owner_id: string;
        }[];
        expect(comments).toHaveLength(1);
        expect(comments[0].uuid).toMatch(UUID_V7);
        expect(comments[0].owner_id).toBe('local');

        expect(db.prepare('SELECT count(*) n FROM reading_sessions').get()).toEqual({ n: 1 });
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        db.close();
    });

    it('uuid 时间戳前缀与 created_at 一致且单调', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        db.prepare(
            'INSERT INTO books(path,title,format,storage_type,created_at) VALUES(?,?,?,?,?)'
        ).run('/a', 'A', 'epub', 'filesystem', 1700000000);
        db.prepare(
            'INSERT INTO books(path,title,format,storage_type,created_at) VALUES(?,?,?,?,?)'
        ).run('/b', 'B', 'epub', 'filesystem', 1700000100);
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));

        const rows = db.prepare('SELECT uuid FROM books ORDER BY id').all() as { uuid: string }[];
        const ts = rows.map((r) => parseInt(r.uuid.replace(/-/g, '').slice(0, 12), 16));
        expect(ts[0]).toBe(1700000000 * 1000);
        expect(ts[1]).toBe(1700000100 * 1000);
        expect(ts[1]).toBeGreaterThan(ts[0]);
        db.close();
    });

    it('path 唯一约束降级为普通索引，uuid 唯一约束生效', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));

        expect(indexNames(db, 'books')).not.toContain('books_path_unique');
        expect(indexNames(db, 'books')).toContain('idx_books_path');
        expect(indexNames(db, 'books')).toContain('books_uuid_unique');

        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u1','/same','A','epub','filesystem')"
        ).run();
        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u2','/same','B','epub','filesystem')"
        ).run();
        expect(db.prepare('SELECT count(*) n FROM books WHERE path=?').get('/same')).toEqual({
            n: 2
        });

        expect(() =>
            db
                .prepare(
                    "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u1','/other','C','epub','filesystem')"
                )
                .run()
        ).toThrow();
        db.close();
    });

    it('upload_policy CHECK 约束拒绝非法值', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u1','/a','A','epub','filesystem')"
        ).run();

        expect(() =>
            db.prepare('UPDATE books SET upload_policy=? WHERE id=1').run('bad')
        ).toThrow();
        db.prepare('UPDATE books SET upload_policy=? WHERE id=1').run('cloud');
        expect(db.prepare('SELECT upload_policy FROM books WHERE id=1').get()).toEqual({
            upload_policy: 'cloud'
        });
        db.close();
    });

    it('reader_settings JSON CHECK 约束生效（补齐 0000 漂移）', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u1','/a','A','epub','filesystem')"
        ).run();

        expect(() =>
            db.prepare('UPDATE books SET reader_settings=? WHERE id=1').run('not json')
        ).toThrow();
        db.prepare('UPDATE books SET reader_settings=? WHERE id=1').run('{"fontSize":18}');
        expect(db.prepare('SELECT reader_settings FROM books WHERE id=1').get()).toEqual({
            reader_settings: '{"fontSize":18}'
        });
        db.close();
    });

    it('comments.external_id 列补齐（0000 漂移），插入路径可用', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type) VALUES('u1','/a','A','epub','filesystem')"
        ).run();

        db.prepare(
            'INSERT INTO comments(uuid,book_id,content,comment_type,external_id,owner_id) VALUES(?,?,?,?,?,?)'
        ).run('c-uuid', 1, 'x', 'highlight', 'foliate-id', 'local');
        expect(db.prepare('SELECT external_id FROM comments').get()).toEqual({
            external_id: 'foliate-id'
        });
        db.close();
    });

    it('updated_at 触发器覆盖 upload_policy 与 content_hash', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        db.prepare(
            "INSERT INTO books(uuid,path,title,format,storage_type,updated_at) VALUES('u1','/a','A','epub','filesystem',0)"
        ).run();

        db.prepare('UPDATE books SET upload_policy=? WHERE id=1').run('cloud');
        const afterPolicy = db.prepare('SELECT updated_at FROM books WHERE id=1').get() as {
            updated_at: number;
        };
        expect(afterPolicy.updated_at).toBeGreaterThan(0);

        db.prepare('UPDATE books SET updated_at=0 WHERE id=1').run();
        db.prepare('UPDATE books SET content_hash=? WHERE id=1').run('abc123');
        const afterHash = db.prepare('SELECT updated_at FROM books WHERE id=1').get() as {
            updated_at: number;
        };
        expect(afterHash.updated_at).toBeGreaterThan(0);
        db.close();
    });

    it('子表 FK 与级联删除在升级后保持完整', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        db.prepare('INSERT INTO books(path,title,format,storage_type) VALUES(?,?,?,?)').run(
            '/a',
            'A',
            'epub',
            'filesystem'
        );
        db.prepare('INSERT INTO comments(book_id,content,comment_type) VALUES(?,?,?)').run(
            1,
            'x',
            'note'
        );
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));

        const fk = db.prepare('PRAGMA foreign_key_list(comments)').all() as { table: string }[];
        expect(fk[0].table).toBe('books');

        db.prepare('DELETE FROM books WHERE id=1').run();
        expect(db.prepare('SELECT count(*) n FROM comments').get()).toEqual({ n: 0 });
        db.close();
    });

    it('0002 新增 sync_ops 与 device_progress，保留既有数据', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        db.prepare('INSERT INTO books(path,title,format,storage_type) VALUES(?,?,?,?)').run(
            '/a.epub',
            'A',
            'epub',
            'filesystem'
        );
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        applyMigration(db, loadMigration('0002_sync_op_log.sql'));

        expect(db.prepare('SELECT count(*) n FROM books').get()).toEqual({ n: 1 });
        const tables = db
            .prepare("SELECT name FROM sqlite_master WHERE type='table'")
            .all()
            .map((t) => (t as { name: string }).name);
        expect(tables).toContain('sync_ops');
        expect(tables).toContain('device_progress');
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        db.close();
    });

    it('sync_ops seq 单调自增，op CHECK 拒绝非法值', () => {
        const db = freshDb();
        for (const f of [
            '0000_init_schema.sql',
            '0001_identity_and_ownership.sql',
            '0002_sync_op_log.sql'
        ]) {
            applyMigration(db, loadMigration(f));
        }
        const insert = db.prepare(
            'INSERT INTO sync_ops(device,aggregate,aggregate_id,op,payload,ts) VALUES(?,?,?,?,?,?)'
        );
        insert.run('d1', 'annotation', 'a1', 'add', '{}', 1);
        insert.run('d1', 'annotation', 'a1', 'update', '{}', 2);
        const seqs = db
            .prepare('SELECT seq FROM sync_ops ORDER BY seq')
            .all()
            .map((r) => (r as { seq: number }).seq);
        expect(seqs[1]).toBeGreaterThan(seqs[0]);

        expect(() => insert.run('d1', 'annotation', 'a1', 'bogus', '{}', 3)).toThrow();
        db.close();
    });

    it('device_progress 按设备分离，同书多设备互不覆盖', () => {
        const db = freshDb();
        for (const f of [
            '0000_init_schema.sql',
            '0001_identity_and_ownership.sql',
            '0002_sync_op_log.sql'
        ]) {
            applyMigration(db, loadMigration(f));
        }
        db.prepare('INSERT INTO books(path,title,format,storage_type) VALUES(?,?,?,?)').run(
            '/a.epub',
            'A',
            'epub',
            'filesystem'
        );
        const insert = db.prepare(
            'INSERT INTO device_progress(book_id,device,locator,updated_at) VALUES(?,?,?,?)'
        );
        insert.run(1, 'd1', JSON.stringify({ kind: 'epub-cfi', cfi: 'epubcfi(/6/4)' }), 1);
        insert.run(1, 'd2', JSON.stringify({ kind: 'epub-cfi', cfi: 'epubcfi(/6/8)' }), 2);
        expect(db.prepare('SELECT count(*) n FROM device_progress WHERE book_id=1').get()).toEqual({
            n: 2
        });
        db.close();
    });

    it('0003 新增 tasks 表，state CHECK 拒绝非法值', () => {
        const db = freshDb();
        for (const f of [
            '0000_init_schema.sql',
            '0001_identity_and_ownership.sql',
            '0002_sync_op_log.sql',
            '0003_tasks.sql'
        ]) {
            applyMigration(db, loadMigration(f));
        }
        const tables = db
            .prepare("SELECT name FROM sqlite_master WHERE type='table'")
            .all()
            .map((t) => (t as { name: string }).name);
        expect(tables).toContain('tasks');

        const insert = db.prepare(
            'INSERT INTO tasks(id,kind,state,created_at,updated_at) VALUES(?,?,?,?,?)'
        );
        insert.run('t1', 'index', 'queued', 1, 1);
        expect(() => insert.run('t2', 'index', 'bogus', 1, 1)).toThrow();
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        db.close();
    });

    it('0001 重复应用会失败（迁移不可幂等，由 sqlx 版本表保证只应用一次）', () => {
        const db = freshDb();
        applyMigration(db, loadMigration('0000_init_schema.sql'));
        applyMigration(db, loadMigration('0001_identity_and_ownership.sql'));
        expect(() =>
            applyMigration(db, loadMigration('0001_identity_and_ownership.sql'))
        ).toThrow();
        db.close();
    });
});
