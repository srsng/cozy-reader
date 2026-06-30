import * as z from 'zod';
import type { CommandExecutionResult, CommandSpec } from '$lib/interaction/kernel/commands';
import { ContextKey } from '$lib/interaction/kernel/context';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import { MenuId } from '$lib/interaction/kernel/menus';
import { defineActions, defineKnownAction, registerActionDefinitions } from '../actionManifest';
import type { CommandContext } from '../commandContext';
import { getStoreValue, updateSettings } from '../commandHelpers';
import { defineInteractionContribution } from '../types';

const noArgsSchema = z.tuple([]);

/**
 * 执行窗口 runtime effect 后提交本地状态。
 * 不变量：runtime effect 已完成但 post-commit 失败时返回 partial_success。
 */
async function runWindowPostCommitSteps(
    runtimeEffect: () => Promise<void> | void,
    postCommit: () => Promise<void> | void
): Promise<CommandExecutionResult<void>> {
    const completedSteps: string[] = [];

    try {
        await runtimeEffect();
        completedSteps.push('runtime_effect');
        await postCommit();
        completedSteps.push('post_commit');
        return {
            status: 'completed',
            value: undefined,
            stage: 'post_commit'
        };
    } catch (error) {
        if (completedSteps.length > 0) {
            return {
                status: 'partial_success',
                reasonCode: 'partial_success',
                error,
                stage: 'post_commit',
                completedSteps
            };
        }

        return {
            status: 'failed',
            reasonCode: 'handler_error',
            error,
            stage: 'runtime_effect'
        };
    }
}

/** 提交窗口置顶设置。 */
function commitAlwaysOnTopSetting(context: CommandContext, value: boolean): void {
    updateSettings(context, (settings) => {
        settings.base.alwaysOnTop = value;
    });
}

declare module '$lib/interaction/kernel/commands/types' {
    interface CommandRegistry {
        'window.setAlwaysOnTop': CommandSpec<[boolean], void>;
        'window.saveState': CommandSpec<[], void>;
        'window.restoreState': CommandSpec<[], void>;
        'window.requestUserAttention': CommandSpec<[], void>;
        'window.toggleAlwaysOnTop': CommandSpec<[], void>;
        'window.toggleFullscreen': CommandSpec<[], void>;
        'window.minimize': CommandSpec<[], void>;
        'window.maximize': CommandSpec<[], void>;
        'window.close': CommandSpec<[], void>;
        'window.refresh': CommandSpec<[], void>;
        'window.toggleDevtools': CommandSpec<[], void>;
    }
}

export const windowActionDefinitions = defineActions([
    defineKnownAction({
        id: 'window.setAlwaysOnTop',
        title: '设置置顶状态',
        category: 'window',
        command: {
            argsSchema: z.tuple([z.boolean()]),
            runDetailed: (context, value) =>
                runWindowPostCommitSteps(
                    () => context.window.setAlwaysOnTop(value),
                    () => commitAlwaysOnTopSetting(context, value)
                )
        }
    }),
    defineKnownAction({
        id: 'window.saveState',
        title: '保存窗口状态',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.saveState()
        }
    }),
    defineKnownAction({
        id: 'window.restoreState',
        title: '恢复窗口状态',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.restoreState()
        }
    }),
    defineKnownAction({
        id: 'window.requestUserAttention',
        title: '请求用户注意',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.requestUserAttention()
        }
    }),
    defineKnownAction({
        id: 'window.toggleAlwaysOnTop',
        title: '切换置顶状态',
        description: '切换窗口始终置顶状态',
        category: 'window',
        keywords: ['always on top', '置顶'],
        command: {
            argsSchema: noArgsSchema,
            runDetailed: (context) => {
                const settings = getStoreValue(context.userSettings);
                const value = !settings.base.alwaysOnTop;
                return runWindowPostCommitSteps(
                    () => context.window.setAlwaysOnTop(value),
                    () => commitAlwaysOnTopSetting(context, value)
                );
            }
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 301,
                defaultShortcut: 'Ctrl+Shift+T',
                toggled: {
                    when: ContextKey.WindowAlwaysOnTop,
                    title: '取消置顶'
                }
            },
            {
                menu: MenuId.TitleBar,
                order: 10,
                toggled: {
                    when: ContextKey.WindowAlwaysOnTop,
                    title: '取消置顶'
                }
            }
        ],
        keybindings: [
            {
                id: 'window.toggle-always-on-top',
                combination: { key: 't', modifiers: [ModifierKey.Ctrl, ModifierKey.Shift] },
                allowWhenCommandPaletteOpen: true
            }
        ]
    }),
    defineKnownAction({
        id: 'window.toggleFullscreen',
        title: '切换全屏',
        description: '切换全屏模式',
        category: 'window',
        keywords: ['fullscreen', '全屏'],
        command: {
            argsSchema: noArgsSchema,
            runDetailed: (context) =>
                runWindowPostCommitSteps(
                    () => context.window.toggleFullscreen(),
                    () => context.window.saveState()
                )
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 302,
                defaultShortcut: 'F11',
                toggled: {
                    when: ContextKey.WindowFullscreen,
                    title: '退出全屏'
                }
            },
            {
                menu: MenuId.TitleBar,
                order: 40,
                toggled: {
                    when: ContextKey.WindowFullscreen,
                    title: '退出全屏'
                }
            }
        ],
        keybindings: [
            {
                id: 'app.toggle-fullscreen',
                combination: { key: 'f11', modifiers: [] }
            }
        ]
    }),
    defineKnownAction({
        id: 'window.minimize',
        title: '最小化窗口',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.minimize()
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 303
            },
            {
                menu: MenuId.TitleBar,
                order: 20
            }
        ]
    }),
    defineKnownAction({
        id: 'window.maximize',
        title: '最大化窗口',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            runDetailed: (context) =>
                runWindowPostCommitSteps(
                    () => context.window.maximize(),
                    () => context.window.saveState()
                )
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 304
            },
            {
                menu: MenuId.TitleBar,
                order: 30
            }
        ]
    }),
    defineKnownAction({
        id: 'window.close',
        title: '关闭窗口',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.close()
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 305
            },
            {
                menu: MenuId.TitleBar,
                order: 50
            }
        ]
    }),
    defineKnownAction({
        id: 'window.refresh',
        title: '刷新页面',
        category: 'window',
        command: {
            argsSchema: noArgsSchema,
            run: (context) => context.window.refresh()
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                order: 306
            },
            {
                menu: MenuId.TitleBar,
                order: 0
            }
        ],
        keybindings: [
            {
                id: 'window.refresh-ctrl-r',
                combination: { key: 'r', modifiers: [ModifierKey.Ctrl] },
                allowInTextInput: true,
                allowWhenDialogOpen: true,
                allowWhenCommandPaletteOpen: true
            },
            {
                id: 'window.refresh-f5',
                combination: { key: 'f5', modifiers: [] },
                allowInTextInput: true,
                allowWhenDialogOpen: true,
                allowWhenCommandPaletteOpen: true
            }
        ]
    }),
    defineKnownAction({
        id: 'window.toggleDevtools',
        title: '打开开发者工具',
        category: 'window',
        command: {
            enablement: ContextKey.WindowDevtoolsAvailable,
            argsSchema: noArgsSchema,
            run: (context) => context.window.toggleDevtools()
        },
        menus: [
            {
                menu: MenuId.CommandPalette,
                when: ContextKey.WindowDevtoolsAvailable,
                order: 309
            }
        ]
    })
]);

export const windowContribution = defineInteractionContribution({
    id: 'window',
    register(builder) {
        registerActionDefinitions(builder, windowActionDefinitions);
    }
});
