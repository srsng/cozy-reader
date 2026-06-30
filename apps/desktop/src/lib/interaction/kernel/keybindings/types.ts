import type {
    CommandExecutionResult,
    CommandPayload,
    CommandReference,
    CommandInvocation,
    CommandScope
} from '$lib/interaction/kernel/commands';
import type { PlatformName } from '$lib/platform/types';

export type KeybindingSource = 'default' | 'feature' | 'user' | 'legacy';

export type UserKeybindingRule =
    | {
          id: string;
          disabled: true;
      }
    | {
          id: string;
          commandScope?: CommandScope;
          commandId: CommandReference;
          key: string;
          when?: string;
          allowInTextInput?: boolean;
          allowWhenDialogOpen?: boolean;
          allowWhenCommandPaletteOpen?: boolean;
          payload?: CommandPayload;
          args?: CommandPayload[];
          disabled?: false;
      };

export type KeybindingSettings = {
    rules: UserKeybindingRule[];
};

/** 修饰键枚举。 */
export enum ModifierKey {
    Ctrl = 'ctrl',
    Shift = 'shift',
    Alt = 'alt',
    Meta = 'meta' // Windows键/Cmd键
}

/** 单段快捷键组合。 */
export interface KeyCombination {
    /** 主键 */
    key: string;
    /** 修饰键 */
    modifiers: ModifierKey[];
}

export type PlatformKeybindingMap = Partial<Record<PlatformName, KeyCombination | false>>;

/** 快捷键分类。 */
export enum KeybindingCategory {
    Window = 'window',
    Navigation = 'navigation',
    Zoom = 'zoom',
    Application = 'application',
    Settings = 'settings'
}

/** 用户可读的快捷键定义。 */
export interface KeybindingDefinition {
    /** 按键绑定名称 */
    name: string;
    /** 按键绑定描述 */
    description: string;
    /** 按键绑定分类 */
    category: KeybindingCategory;
    /** 键盘组合 */
    combination: KeyCombination;
}

/** 注册到快捷键系统的静态快捷键。 */
export interface StaticKeybinding {
    /** 按键绑定ID */
    id: string;
    /** 按键绑定名称 */
    name: string;
    /** 按键绑定描述 */
    description: string;
    /** 键盘组合 */
    combination: KeyCombination;
    /** 预留给 VS Code 风格多段快捷键 */
    sequence?: readonly KeyCombination[];
    /** 生效条件 */
    when?: string;
    /** 来源优先级 */
    source?: KeybindingSource;
    /** 关联命令 */
    commandId?: CommandReference;
    /** 关联命令所在 scope */
    commandScope?: CommandScope;
    /** 命令参数 */
    payload?: CommandPayload;
    /** VS Code 风格命令参数列表 */
    args?: CommandPayload[];
    /** 注册顺序，越大越晚注册 */
    registrationOrder?: number;
    /** 兼容直接处理函数 */
    handler?: () => void | Promise<void>;
}

/** 快捷键分发时保留的键盘事件上下文。 */
export interface KeyboardEventContext {
    /** 原始键盘事件 */
    originalEvent: KeyboardEvent;
    /** 事件目标 */
    target: EventTarget | null;
    /** 是否在输入框中 */
    isInInput: boolean;
}

export type KeybindingResolutionCandidate = {
    keybinding: StaticKeybinding;
    whenMatched: boolean;
    sourcePriority: number;
    registrationOrder: number;
};

export type KeybindingResolution = {
    combination: KeyCombination;
    matched: StaticKeybinding | null;
    candidates: KeybindingResolutionCandidate[];
    skipped: KeybindingResolutionCandidate[];
    conflicts: StaticKeybinding[];
};

export type KeybindingHandlerExecutionResult =
    | {
          status: 'completed';
      }
    | {
          status: 'failed';
          reasonCode: 'handler_error';
          stage: 'handler';
          error: unknown;
      };

export type KeybindingExecutionReport =
    | {
          kind: 'command';
          keybinding: StaticKeybinding;
          invocation: CommandInvocation;
          result: CommandExecutionResult;
      }
    | {
          kind: 'handler';
          keybinding: StaticKeybinding;
          result: KeybindingHandlerExecutionResult;
      };

export type KeybindingExecutionReporter = (report: KeybindingExecutionReport) => void;
