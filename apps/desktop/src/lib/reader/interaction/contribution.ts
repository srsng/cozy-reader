import * as z from 'zod';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Readable } from 'svelte/store';
import {
    ContextKey,
    type ContextKeyProjection,
    type ContextKeySnapshot
} from '$lib/interaction/kernel/context';
import { ModifierKey } from '$lib/interaction/kernel/keybindings';
import { MenuId } from '$lib/interaction/kernel/menus';
import type { InteractionBuilder } from '$lib/interaction/contributions';
import {
    defineAction,
    defineActions,
    registerActionDefinitions,
    type ActionKeybindingContribution
} from '$lib/interaction/contributions/actionManifest';
import { defineInteractionContribution } from '$lib/interaction/contributions';
import type { ReaderSettings } from '$lib/reader/settings';
import { notebookStore } from '$lib/reader/stores/notebookStore';
import { readerCommandState } from '$lib/reader/stores/readerCommandState';
import { readerStore } from '$lib/reader/stores/readerStore';
import { sidebarStore } from '$lib/reader/stores/sidebarStore';
import type { ArrowKeyNavigationMode } from '$lib/reader/types';
import { DisposableStore, toDisposable } from '$lib/utils/disposable';
import { ReaderContextKey } from './contextKeys';
import {
    READER_COMMAND_SCOPE,
    ReaderCommandId,
    type ReaderCommandPayload
} from './ids';
import type { ReaderCommandRuntime } from './runtime';

const readerPayloadSchema = z.object({ bookKey: z.string().optional() }).optional();
const readerCommandArgsSchema = z
    .union([z.tuple([]), z.tuple([readerPayloadSchema])])
    .transform((args): [ReaderCommandPayload?] =>
        args.length === 0 ? [] : [args[0]]
    ) as StandardSchemaV1<unknown, [ReaderCommandPayload?]>;

const readerBookWhen = ReaderContextKey.BookOpen;
const readerCommandWhen = `${readerBookWhen} && !${ReaderContextKey.SettingsOpen}`;
const readerKeybindingWhen = `${readerCommandWhen} && !${ContextKey.TextInputFocus} && !${ContextKey.CommandPaletteOpen}`;
const verticalPageKeybindingWhen = `${readerKeybindingWhen} && ${ReaderContextKey.ArrowKeyNavigationMode} == "vertical-page-horizontal-section"`;
const verticalSectionKeybindingWhen = `${readerKeybindingWhen} && ${ReaderContextKey.ArrowKeyNavigationMode} != "vertical-page-horizontal-section"`;
const readerSettingsCloseWhen = ReaderContextKey.SettingsOpen;
const readerSettingsCloseKeybindingWhen = `${ReaderContextKey.SettingsOpen} && !${ContextKey.CommandPaletteOpen}`;

export type ReaderContributionOptions = {
    runtime: ReaderCommandRuntime;
    readerSettings?: Readable<ReaderSettings>;
};

/** 解析命令目标书籍，payload 优先于当前 active book。 */
function getReaderBookKey(
    runtime: ReaderCommandRuntime,
    payload?: ReaderCommandPayload
): string | undefined {
    return payload?.bookKey ?? runtime.getActiveBookKey();
}

/** 判断 reader 命令是否有可操作书籍。 */
function canRunReaderCommand(
    runtime: ReaderCommandRuntime,
    payload?: ReaderCommandPayload
): boolean {
    return runtime.hasBook(getReaderBookKey(runtime, payload));
}

/** 创建 reader 快捷键贡献，并套用默认 when 条件。 */
function readerKeybinding(
    keybinding: Omit<ActionKeybindingContribution, 'when'>,
    when = readerKeybindingWhen
): ActionKeybindingContribution {
    return {
        ...keybinding,
        when
    };
}

/** 创建 reader scope 的命令、菜单和快捷键定义。 */
export function createReaderActions(runtime: ReaderCommandRuntime) {
    return defineActions([
        defineAction({
            id: ReaderCommandId.PagePrevious,
            title: '阅读器：上一页',
            description: '翻到当前书籍的上一页',
            category: 'reader',
            keywords: ['reader', 'page', 'previous', '上一页', '翻页'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) return runtime.previousPage(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 500 }],
            keybindings: [
                readerKeybinding(
                    {
                        id: 'reader.page-previous-arrow',
                        combination: { key: 'Left', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-previous-h',
                        combination: { key: 'h', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-previous-up',
                        combination: { key: 'Up', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-previous-k',
                        combination: { key: 'k', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                )
            ]
        }),
        defineAction({
            id: ReaderCommandId.PageNext,
            title: '阅读器：下一页',
            description: '翻到当前书籍的下一页',
            category: 'reader',
            keywords: ['reader', 'page', 'next', '下一页', '翻页'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) return runtime.nextPage(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 501 }],
            keybindings: [
                readerKeybinding(
                    {
                        id: 'reader.page-next-arrow',
                        combination: { key: 'Right', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-next-l',
                        combination: { key: 'l', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-next-down',
                        combination: { key: 'Down', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.page-next-j',
                        combination: { key: 'j', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                )
            ]
        }),
        defineAction({
            id: ReaderCommandId.SectionPrevious,
            title: '阅读器：上一章节',
            description: '跳转到当前书籍的上一章节',
            category: 'reader',
            keywords: ['reader', 'section', 'previous', '上一章', '章节'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) return runtime.previousSection(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 502 }],
            keybindings: [
                readerKeybinding(
                    {
                        id: 'reader.section-previous-arrow',
                        combination: { key: 'Up', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-previous-k',
                        combination: { key: 'k', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-previous-left',
                        combination: { key: 'Left', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-previous-h',
                        combination: { key: 'h', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                )
            ]
        }),
        defineAction({
            id: ReaderCommandId.SectionNext,
            title: '阅读器：下一章节',
            description: '跳转到当前书籍的下一章节',
            category: 'reader',
            keywords: ['reader', 'section', 'next', '下一章', '章节'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) return runtime.nextSection(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 503 }],
            keybindings: [
                readerKeybinding(
                    {
                        id: 'reader.section-next-arrow',
                        combination: { key: 'Down', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-next-j',
                        combination: { key: 'j', modifiers: [] },
                        source: 'feature'
                    },
                    verticalSectionKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-next-right',
                        combination: { key: 'Right', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                ),
                readerKeybinding(
                    {
                        id: 'reader.section-next-l',
                        combination: { key: 'l', modifiers: [] },
                        source: 'feature'
                    },
                    verticalPageKeybindingWhen
                )
            ]
        }),
        defineAction({
            id: ReaderCommandId.SidebarToggle,
            title: '阅读器：切换侧栏',
            description: '显示或隐藏阅读器侧栏',
            category: 'reader',
            keywords: ['reader', 'sidebar', 'toc', '侧栏', '目录'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) runtime.toggleSidebar(bookKey);
                }
            },
            menus: [
                {
                    menu: MenuId.CommandPalette,
                    when: readerCommandWhen,
                    order: 504,
                    toggled: {
                        when: ReaderContextKey.SidebarVisible,
                        title: '阅读器：隐藏侧栏'
                    }
                }
            ],
            keybindings: [
                readerKeybinding({
                    combination: { key: 'b', modifiers: [] },
                    source: 'feature'
                })
            ]
        }),
        defineAction({
            id: ReaderCommandId.NotebookToggle,
            title: '阅读器：切换笔记本',
            description: '显示或隐藏阅读器笔记本',
            category: 'reader',
            keywords: ['reader', 'notebook', 'notes', '笔记本', '笔记'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) runtime.toggleNotebook(bookKey);
                }
            },
            menus: [
                {
                    menu: MenuId.CommandPalette,
                    when: readerCommandWhen,
                    order: 505,
                    toggled: {
                        when: ReaderContextKey.NotebookVisible,
                        title: '阅读器：隐藏笔记本'
                    }
                }
            ],
            keybindings: [
                readerKeybinding({
                    combination: { key: 'n', modifiers: [] },
                    source: 'feature'
                })
            ]
        }),
        defineAction({
            id: ReaderCommandId.SearchOpen,
            title: '阅读器：打开搜索',
            description: '打开当前书籍的搜索侧栏',
            category: 'reader',
            keywords: ['reader', 'search', 'find', '搜索', '查找'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) runtime.openSearch(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 506 }],
            keybindings: [
                readerKeybinding({
                    id: 'reader.search-f',
                    combination: { key: 'f', modifiers: [] },
                    source: 'feature'
                }),
                readerKeybinding({
                    id: 'reader.search-ctrl-f',
                    combination: { key: 'f', modifiers: [ModifierKey.Ctrl] },
                    source: 'feature'
                }),
                readerKeybinding({
                    id: 'reader.search-meta-f',
                    combination: { key: 'f', modifiers: [ModifierKey.Meta] },
                    source: 'feature'
                })
            ]
        }),
        defineAction({
            id: ReaderCommandId.SettingsOpen,
            title: '阅读器：打开设置',
            description: '打开当前书籍的阅读器设置',
            category: 'reader',
            keywords: ['reader', 'settings', 'preferences', '阅读器设置'],
            command: {
                enablement: readerCommandWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) =>
                    canRunReaderCommand(runtime, payload),
                run: (_context, payload?: ReaderCommandPayload) => {
                    const bookKey = getReaderBookKey(runtime, payload);
                    if (bookKey) runtime.openSettings(bookKey);
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerCommandWhen, order: 507 }],
            keybindings: [
                readerKeybinding({
                    combination: { key: 's', modifiers: [] },
                    source: 'feature'
                })
            ]
        }),
        defineAction({
            id: ReaderCommandId.SettingsClose,
            title: '阅读器：关闭设置',
            description: '关闭当前书籍的阅读器设置',
            category: 'reader',
            keywords: ['reader', 'settings', 'close', '关闭阅读器设置'],
            command: {
                enablement: readerSettingsCloseWhen,
                argsSchema: readerCommandArgsSchema,
                canRun: (_context, payload?: ReaderCommandPayload) => {
                    return runtime.hasSettingsOpen(getReaderBookKey(runtime, payload));
                },
                run: (_context, payload?: ReaderCommandPayload) => {
                    runtime.closeSettings(getReaderBookKey(runtime, payload));
                }
            },
            menus: [{ menu: MenuId.CommandPalette, when: readerSettingsCloseWhen, order: 508 }],
            keybindings: [
                {
                    combination: { key: 'Esc', modifiers: [] },
                    when: readerSettingsCloseKeybindingWhen,
                    allowInTextInput: true,
                    allowWhenDialogOpen: true,
                    source: 'feature'
                }
            ]
        })
    ]);
}

/** 创建 reader context projection，向交互内核暴露阅读器状态。 */
export function createReaderContextProjection(
    readerSettings?: Readable<ReaderSettings>
): ContextKeyProjection {
    let arrowKeyNavigationMode: ArrowKeyNavigationMode = 'vertical-section-horizontal-page';
    const syncReaderContext = () => {
        const bookKeys = readerStore.getBookKeys();
        const activeBookKey = readerCommandState.getActiveBookKey();
        const nextActiveBookKey =
            activeBookKey && bookKeys.includes(activeBookKey) ? activeBookKey : bookKeys[0];

        if (nextActiveBookKey !== activeBookKey) {
            readerCommandState.setActiveBookKey(nextActiveBookKey);
        }
    };

    return {
        id: 'reader',
        getSnapshot: () => createReaderContextSnapshot(arrowKeyNavigationMode),
        subscribe: (emit) => {
            const disposables = new DisposableStore();
            let disposed = false;
            let initialized = false;
            let emitQueued = false;
            const queueEmit = () => {
                if (disposed || emitQueued) return;
                emitQueued = true;
                queueMicrotask(() => {
                    emitQueued = false;
                    if (!disposed) emit();
                });
            };
            const syncAndEmit = () => {
                syncReaderContext();
                if (initialized) queueEmit();
            };

            disposables.add(toDisposable(readerStore.subscribe(syncAndEmit)));
            disposables.add(toDisposable(sidebarStore.subscribe(syncAndEmit)));
            disposables.add(toDisposable(notebookStore.subscribe(syncAndEmit)));
            disposables.add(toDisposable(readerCommandState.subscribe(syncAndEmit)));
            if (readerSettings) {
                disposables.add(
                    toDisposable(
                        readerSettings.subscribe((settings) => {
                            arrowKeyNavigationMode =
                                settings.arrowKeyNavigationMode ??
                                'vertical-section-horizontal-page';
                            syncAndEmit();
                        })
                    )
                );
            }
            syncReaderContext();
            initialized = true;

            return () => {
                disposed = true;
                disposables.dispose();
            };
        }
    };
}

/** 创建 reader contribution，并注册 reader scope actions 与 context projection。 */
export function createReaderContribution({
    runtime,
    readerSettings
}: ReaderContributionOptions) {
    return defineInteractionContribution({
        id: 'reader',
        register(builder: InteractionBuilder) {
            registerActionDefinitions(builder, createReaderActions(runtime), {
                commandScope: READER_COMMAND_SCOPE
            });
            builder.addContextProjection(createReaderContextProjection(readerSettings));
            return toDisposable(() => {
                readerCommandState.setActiveBookKey(undefined);
                readerCommandState.closeAllSettings();
            });
        }
    });
}

/** 从 reader stores 生成当前 context snapshot。 */
function createReaderContextSnapshot(
    arrowKeyNavigationMode: ArrowKeyNavigationMode
): ContextKeySnapshot {
    const bookKeys = readerStore.getBookKeys();
    const activeBookKey = readerCommandState.getActiveBookKey();
    const nextActiveBookKey =
        activeBookKey && bookKeys.includes(activeBookKey) ? activeBookKey : bookKeys[0];

    return {
        [ReaderContextKey.BookOpen]: bookKeys.length > 0,
        [ReaderContextKey.ActiveBookKey]: nextActiveBookKey,
        [ReaderContextKey.ArrowKeyNavigationMode]: arrowKeyNavigationMode,
        [ReaderContextKey.SidebarVisible]: sidebarStore.getVisible(),
        [ReaderContextKey.NotebookVisible]: notebookStore.getVisible(),
        [ReaderContextKey.SettingsOpen]: readerCommandState.isAnySettingsOpen()
    };
}
