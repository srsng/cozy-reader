CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text DEFAULT 'local' NOT NULL,
	`kind` text NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`book_id` text,
	`error` text,
	`progress` real,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "tasks_state_check" CHECK("tasks"."state" IN ('queued', 'running', 'done', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `idx_tasks_owner_state` ON `tasks` (`owner_id`,`state`);--> statement-breakpoint
CREATE INDEX `idx_tasks_book` ON `tasks` (`book_id`);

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