import type {
    Book,
    BookUpdate,
    BookQueryOptions,
    Comment,
    CommentType,
    Locator,
    ReadingProgress,
    TextQuote
} from '@cozy-reader/database';

/** 对外稳定书籍身份（books.uuid） */
export type BookId = string;

/** 每安装一个的设备身份（同步 per-device lastLocator 用） */
export type DeviceId = string;

/** 文件来源：桌面本地路径 / 服务端整文件 URL / 已有 File 对象 */
export type FileSource =
    | { kind: 'local-path'; path: string }
    | { kind: 'url'; url: string }
    | { kind: 'file'; file: File };

export type BookPatch = Omit<BookUpdate, 'currentProgress'> & { currentProgress?: never };
export type BookQuery = BookQueryOptions;

/** 导入元信息：格式在导入时确定（format 不可更新） */
export interface BookImportMeta {
    title?: string;
    format?: string;
}

/** 进度状态：locator 为真相，其余派生展示 */
export interface ProgressState {
    locator: Locator | null;
    progress: ReadingProgress;
    lastReadAt: number | null;
}

/** 批注快照：seq + 全量列表（全量替换语义） */
export interface AnnotationSnapshot {
    seq: number;
    annotations: Comment[];
}

/** 批注操作：add/update/delete，身份一律 uuid */
export type AnnotationOp =
    | {
          op: 'add';
          uuid: string;
          commentType: CommentType;
          locator: Locator;
          quote?: TextQuote;
          selectedText?: string;
          content?: string;
          color?: string;
      }
    | {
          op: 'update';
          uuid: string;
          patch: {
              content?: string;
              commentType?: CommentType;
              locator?: Locator;
              /** 显式 null 清空；undefined 不改 */
              selectedText?: string | null;
              color?: string | null;
          };
      }
    | { op: 'delete'; uuid: string };

export interface SearchQuery {
    query: string;
    limit?: number;
}

export interface SearchHit {
    bookId: BookId;
    bookTitle: string;
    /** 章节索引；书内精确位置由客户端 foliate 定位 */
    sectionIndex: number;
    sectionLabel: string | null;
    excerpt: string;
}

export type SettingsPatch = Record<string, unknown>;

export type TaskKind = 'import' | 'index' | 'tts';
export type TaskState = 'queued' | 'running' | 'done' | 'failed';

export interface TaskSpec {
    kind: TaskKind;
    bookId?: BookId;
}

export interface TaskRecord {
    id: string;
    ownerId: string;
    kind: string;
    state: TaskState;
    bookId: string | null;
    /** 失败原因（detailed result，不静默吞错） */
    error: string | null;
    progress: number | null;
    createdAt: number;
    updatedAt: number;
}

export interface TaskSnapshot {
    tasks: TaskRecord[];
}

export type AggregateId = { kind: 'book'; id: BookId } | { kind: 'annotations'; id: BookId };

export type DomainEvent =
    | { type: 'progress_changed'; bookId: BookId; locator: Locator | null; seq: number }
    | { type: 'annotations_changed'; bookId: BookId; annotations: Comment[]; seq: number }
    | { type: 'book_imported'; bookId: BookId; seq: number }
    | { type: 'book_removed'; bookId: BookId; seq: number };

export interface AggregateSnapshot {
    seq: number;
    state: unknown;
}

export type { Book, Comment, Locator, TextQuote, ReadingProgress };
