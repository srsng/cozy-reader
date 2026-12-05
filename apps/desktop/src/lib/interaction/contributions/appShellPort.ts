/**
 * app-shell 命令访问 ephemeral UI 状态的窄端口。
 * 不属于 settings 模块；实现由 workbench 装配层基于 AppState store 提供。
 */
export type AppShellCommandActions = {
    isCommandPaletteOpen(): boolean;
    setCommandPaletteOpen(open: boolean): void;
    toggleCommandPaletteOpen(): void;
};
