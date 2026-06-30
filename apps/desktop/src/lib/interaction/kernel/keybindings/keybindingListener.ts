import type { KeyboardEventContext, KeyCombination } from './types';
import { ModifierKey } from './types';

/**
 * 全局键盘事件监听器。
 */
export class KeybindingListener {
    private listeners: Set<(combination: KeyCombination, context: KeyboardEventContext) => void> =
        new Set();
    private isListening = false;

    /** 开始监听键盘事件。 */
    start(): void {
        if (this.isListening) return;

        document.addEventListener('keydown', this.handleKeyDown, true);
        this.isListening = true;
    }

    /** 停止监听键盘事件。 */
    stop(): void {
        if (!this.isListening) return;

        document.removeEventListener('keydown', this.handleKeyDown, true);
        this.isListening = false;
    }

    /** 添加键盘事件监听器。 */
    addListener(
        listener: (combination: KeyCombination, context: KeyboardEventContext) => void
    ): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** 处理一次 keydown 事件。 */
    private handleKeyDown = (event: KeyboardEvent): void => {
        if (KeybindingUtils.isModifierKey(event.key)) return;

        const combination = this.toKeyCombination(event);
        if (!combination) return;

        const context = this.createEventContext(event);

        this.listeners.forEach((listener) => {
            try {
                listener(combination, context);
            } catch (error) {
                console.error('按键绑定监听器执行错误:', error);
            }
        });
    };

    /** 将 KeyboardEvent 转换为规范化快捷键组合。 */
    toKeyCombination(event: KeyboardEvent): KeyCombination | null {
        const modifiers: ModifierKey[] = [];
        const key = KeybindingUtils.normalizeKey(event.key);

        if (event.ctrlKey) modifiers.push(ModifierKey.Ctrl);
        if (event.shiftKey) modifiers.push(ModifierKey.Shift);
        if (event.altKey) modifiers.push(ModifierKey.Alt);
        if (event.metaKey) modifiers.push(ModifierKey.Meta);

        if (!key || KeybindingUtils.isModifierKey(key)) return null;

        return { key, modifiers: KeybindingUtils.normalizeModifiers(modifiers) };
    }

    /** 创建快捷键分发所需的事件上下文。 */
    createEventContext(event: KeyboardEvent): KeyboardEventContext {
        const target = event.target as HTMLElement;
        const isInInput = this.isInputElement(target);

        return {
            originalEvent: event,
            target: event.target,
            isInInput
        };
    }

    /** 判断事件目标是否位于可输入元素内。 */
    private isInputElement(element: HTMLElement): boolean {
        if (!element) return false;

        const inputTags = ['input', 'textarea', 'select'];
        const tagName = element.tagName.toLowerCase();

        if (inputTags.includes(tagName)) return true;

        if (element.contentEditable === 'true') return true;

        const parent = element.parentElement;
        if (parent && this.isInputElement(parent)) return true;

        return false;
    }

    /** 停止监听并清空 listener。 */
    destroy(): void {
        this.stop();
        this.listeners.clear();
    }
}

/** 快捷键组合工具函数。 */
export class KeybindingUtils {
    /** 规范化主键名称。 */
    static normalizeKey(key: string): string {
        const trimmedKey = key.trim();
        const keyMap: Record<string, string> = {
            ' ': 'Space',
            arrowdown: 'Down',
            arrowleft: 'Left',
            arrowright: 'Right',
            arrowup: 'Up',
            delete: 'Del',
            del: 'Del',
            down: 'Down',
            escape: 'Esc',
            esc: 'Esc',
            insert: 'Ins',
            ins: 'Ins',
            left: 'Left',
            right: 'Right',
            space: 'Space',
            up: 'Up'
        };
        const normalizedKey = keyMap[trimmedKey.toLowerCase()] ?? trimmedKey.toLowerCase();

        return normalizedKey.length === 1 ? normalizedKey : normalizedKey;
    }

    /** 判断按键是否为单独的修饰键。 */
    static isModifierKey(key: string): boolean {
        return ['control', 'shift', 'alt', 'meta', 'ctrl', 'cmd'].includes(key.toLowerCase());
    }

    /** 按固定顺序规范化修饰键集合。 */
    static normalizeModifiers(modifiers: readonly ModifierKey[]): ModifierKey[] {
        const uniqueModifiers = new Set(modifiers);
        const orderedModifiers = [
            ModifierKey.Ctrl,
            ModifierKey.Shift,
            ModifierKey.Alt,
            ModifierKey.Meta
        ];

        return orderedModifiers.filter((modifier) => uniqueModifiers.has(modifier));
    }

    /** 将按键组合转换为展示字符串。 */
    static combinationToString(combination: KeyCombination): string {
        const parts: string[] = [];

        if (combination.modifiers.includes(ModifierKey.Ctrl)) parts.push('Ctrl');
        if (combination.modifiers.includes(ModifierKey.Shift)) parts.push('Shift');
        if (combination.modifiers.includes(ModifierKey.Alt)) parts.push('Alt');
        if (combination.modifiers.includes(ModifierKey.Meta)) parts.push('Meta');

        parts.push(combination.key);

        return parts.join('+');
    }

    /** 从展示字符串解析按键组合。 */
    static stringToCombination(str: string): KeyCombination | null {
        const parts = str
            .split('+')
            .map((p) => p.trim())
            .filter(Boolean);
        if (parts.length === 0) return null;

        const key = this.normalizeKey(parts.pop()!);
        const modifiers: ModifierKey[] = [];

        for (const part of parts) {
            switch (part.toLowerCase()) {
                case 'ctrl':
                    modifiers.push(ModifierKey.Ctrl);
                    break;
                case 'shift':
                    modifiers.push(ModifierKey.Shift);
                    break;
                case 'alt':
                    modifiers.push(ModifierKey.Alt);
                    break;
                case 'meta':
                case 'cmd':
                    modifiers.push(ModifierKey.Meta);
                    break;
                default:
                    return null;
            }
        }

        if (!key || this.isModifierKey(key)) return null;

        return { key, modifiers: this.normalizeModifiers(modifiers) };
    }

    /** 比较两个按键组合是否相等。 */
    static combinationsEqual(a: KeyCombination, b: KeyCombination): boolean {
        if (a.key !== b.key) return false;
        if (a.modifiers.length !== b.modifiers.length) return false;

        for (const modifier of a.modifiers) {
            if (!b.modifiers.includes(modifier)) return false;
        }

        return true;
    }

    /** 验证按键组合是否适合作为快捷键。 */
    static isValidCombination(combination: KeyCombination): boolean {
        if (!combination.key || combination.key.trim() === '') return false;

        if (combination.key.length === 1 && combination.modifiers.length === 0) {
            return false;
        }

        const functionKeys = [
            'f1',
            'f2',
            'f3',
            'f4',
            'f5',
            'f6',
            'f7',
            'f8',
            'f9',
            'f10',
            'f11',
            'f12'
        ];
        if (functionKeys.includes(combination.key.toLowerCase())) return true;

        const specialKeys = [
            'esc',
            'enter',
            'space',
            'tab',
            'up',
            'down',
            'left',
            'right',
            'home',
            'end',
            'pageup',
            'pagedown'
        ];
        if (specialKeys.includes(combination.key.toLowerCase())) return true;

        return combination.modifiers.length > 0;
    }
}
