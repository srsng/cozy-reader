ALTER TABLE `books` ADD `uuid` text;--> statement-breakpoint
ALTER TABLE `books` ADD `owner_id` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE `books` ADD `upload_policy` text DEFAULT 'local' NOT NULL CONSTRAINT `upload_policy_check` CHECK("books"."upload_policy" IN ('local', 'cloud'));--> statement-breakpoint
ALTER TABLE `books` ADD `content_hash` text;--> statement-breakpoint
ALTER TABLE `books` ADD `reader_settings` text DEFAULT '{}' CONSTRAINT `reader_settings_json_check` CHECK(json_valid("books"."reader_settings"));--> statement-breakpoint
UPDATE `books` SET `uuid` = (
    SELECT substr(f, 1, 8) || '-' || substr(f, 9, 4) || '-' || substr(f, 13, 4) || '-' || substr(f, 17, 4) || '-' || substr(f, 21, 12)
    FROM (
        SELECT printf('%012x', `books`.`created_at` * 1000)
            || '7' || substr(r, 2, 1) || substr(r, 3, 2)
            || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(r, 6, 1)
            || substr(r, 7, 2) || substr(r, 9, 12) AS f
        FROM (SELECT lower(hex(randomblob(10))) AS r)
    )
);--> statement-breakpoint
DROP INDEX `books_path_unique`;--> statement-breakpoint
CREATE UNIQUE INDEX `books_uuid_unique` ON `books` (`uuid`);--> statement-breakpoint
CREATE INDEX `idx_books_path` ON `books` (`path`);--> statement-breakpoint
CREATE INDEX `idx_books_owner_id` ON `books` (`owner_id`);--> statement-breakpoint
CREATE INDEX `idx_books_content_hash` ON `books` (`content_hash`);--> statement-breakpoint
ALTER TABLE `comments` ADD `uuid` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `external_id` text;--> statement-breakpoint
ALTER TABLE `comments` ADD `owner_id` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
UPDATE `comments` SET `uuid` = (
    SELECT substr(f, 1, 8) || '-' || substr(f, 9, 4) || '-' || substr(f, 13, 4) || '-' || substr(f, 17, 4) || '-' || substr(f, 21, 12)
    FROM (
        SELECT printf('%012x', `comments`.`created_at` * 1000)
            || '7' || substr(r, 2, 1) || substr(r, 3, 2)
            || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(r, 6, 1)
            || substr(r, 7, 2) || substr(r, 9, 12) AS f
        FROM (SELECT lower(hex(randomblob(10))) AS r)
    )
);--> statement-breakpoint
CREATE UNIQUE INDEX `comments_uuid_unique` ON `comments` (`uuid`);--> statement-breakpoint
CREATE INDEX `idx_comments_external_id` ON `comments` (`external_id`);--> statement-breakpoint
CREATE INDEX `idx_comments_owner_id` ON `comments` (`owner_id`);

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