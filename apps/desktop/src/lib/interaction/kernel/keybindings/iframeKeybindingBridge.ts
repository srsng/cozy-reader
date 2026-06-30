import type { KeybindingManager } from './keybindingManager';

/** 将 iframe document 的 keydown 事件转发给主快捷键管理器。 */
export function attachIframeKeybindingBridge(
    doc: Document,
    keybindingManager: Pick<KeybindingManager, 'dispatchKeyboardEvent'>
): () => void {
    const handleKeydown = (event: KeyboardEvent) => {
        keybindingManager.dispatchKeyboardEvent(event);
    };

    doc.addEventListener('keydown', handleKeydown, true);

    return () => {
        doc.removeEventListener('keydown', handleKeydown, true);
    };
}
