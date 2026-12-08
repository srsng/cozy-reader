CREATE TABLE `device_progress` (
	`owner_id` text DEFAULT 'local' NOT NULL,
	`book_id` integer NOT NULL,
	`device` text NOT NULL,
	`locator` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_device_progress_book` ON `device_progress` (`book_id`);--> statement-breakpoint
CREATE INDEX `idx_device_progress_owner_device` ON `device_progress` (`owner_id`,`device`);--> statement-breakpoint
CREATE TABLE `sync_ops` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text DEFAULT 'local' NOT NULL,
	`device` text NOT NULL,
	`aggregate` text NOT NULL,
	`aggregate_id` text NOT NULL,
	`op` text NOT NULL,
	`payload` text,
	`ts` integer NOT NULL,
	CONSTRAINT "sync_ops_op_check" CHECK("sync_ops"."op" IN ('add', 'update', 'delete')),
	CONSTRAINT "sync_ops_payload_json_check" CHECK("sync_ops"."payload" IS NULL OR json_valid("sync_ops"."payload"))
);
--> statement-breakpoint
CREATE INDEX `idx_sync_ops_owner_seq` ON `sync_ops` (`owner_id`,`seq`);--> statement-breakpoint
CREATE INDEX `idx_sync_ops_aggregate` ON `sync_ops` (`aggregate`,`aggregate_id`);--> statement-breakpoint
CREATE INDEX `idx_sync_ops_device` ON `sync_ops` (`device`);

-- ============================================
-- 触发器（自动追加）
-- ============================================

-- @trigger: update_books_updated_at
-- books 表触发器
DROP TRIGGER IF EXISTS update_books_updated_at;
CREATE TRIGGER IF NOT EXISTS update_books_updated_at
AFTER UPDATE OF title, author, format, cover, storage_type, upload_policy, content_hash, current_progress, total_characters, read_characters, reading_time, file_size, status, tags, rating, notes, last_read_at ON books
FOR EACH ROW
BEGIN
    UPDATE books SET updated_at = strftime('%s', 'now') WHERE id = NEW.id;
END;

-- @trigger: update_comments_updated_at
-- comments 表触发器
DROP TRIGGER IF EXISTS update_comments_updated_at;
CREATE TRIGGER IF NOT EXISTS update_comments_updated_at
AFTER UPDATE OF content, comment_type, position_info, selected_text, color, tags, is_private ON comments
FOR EACH ROW
BEGIN
    UPDATE comments SET updated_at = strftime('%s', 'now') WHERE id = NEW.id;
END;

-- @trigger: update_book_on_session_end
-- readingSessions 表触发器
DROP TRIGGER IF EXISTS update_book_on_session_end;
CREATE TRIGGER IF NOT EXISTS update_book_on_session_end
AFTER UPDATE OF end_time ON reading_sessions
FOR EACH ROW
WHEN NEW.end_time IS NOT NULL AND OLD.end_time IS NULL
BEGIN
    UPDATE books SET
        last_read_at = NEW.end_time,
        current_progress = CASE 
            WHEN NEW.end_progress IS NOT NULL AND json_valid(NEW.end_progress) = 1 
            THEN NEW.end_progress 
            ELSE current_progress 
        END,
        read_characters = CASE
            WHEN NEW.characters_read IS NOT NULL AND NEW.characters_read > 0
            THEN read_characters + NEW.characters_read
            ELSE read_characters
        END,
        status = CASE
            WHEN status = 'completed' THEN 'completed'
            ELSE 'reading'
        END
    WHERE id = NEW.book_id;
END;