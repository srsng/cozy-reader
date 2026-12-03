import { KeybindingUtils } from './keybindingListener';
import { ModifierKey, type KeyCombination } from './types';

/** WebView 默认会处理、但应用需要统一接管的组合键。 */
const blockedWebviewKeybindings: KeyCombination[] = [
    { key: 'j', modifiers: [ModifierKey.Ctrl] },
    { key: 'p', modifiers: [ModifierKey.Ctrl] },
    { key: 'r', modifiers: [ModifierKey.Ctrl] },
    { key: 'f5', modifiers: [] }
];

/** 判断组合键是否需要阻止 WebView 默认行为。 */
export function isBlockedWebviewKeybinding(combination: KeyCombination): boolean {
    return blockedWebviewKeybindings.some((blockedCombination) =>
        KeybindingUtils.combinationsEqual(blockedCombination, combination)
    );
}
