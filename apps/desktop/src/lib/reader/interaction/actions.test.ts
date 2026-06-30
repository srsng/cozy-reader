import { describe, expect, it, vi } from 'vitest';
import { CommandService } from '$lib/interaction/kernel/commands';
import { ContextKey } from '$lib/interaction/kernel/context';
import { MenuId } from '$lib/interaction/kernel/menus';
import {
    createAppCommandHarness,
    registerTestContributions,
    setAppContextState
} from '$lib/testing';
import { readerCommandState } from '$lib/reader/stores/readerCommandState';
import { readerStore } from '$lib/reader/stores/readerStore';
import { sidebarStore } from '$lib/reader/stores/sidebarStore';
import { notebookStore } from '$lib/reader/stores/notebookStore';
import { ReaderContextKey } from './contextKeys';
import { createReaderContribution } from './contribution';
import {
    createReaderCommandInvocation,
    executeReaderCommandDetailed,
    isCommandExecutionCommitted,
    READER_COMMAND_SCOPE,
    ReaderCommandId
} from './actions';
import type { ReaderCommandRuntime } from './runtime';
import { DisposableStore } from '$lib/utils/disposable';
import { writable } from 'svelte/store';
import { DEFAULT_READER_SETTINGS } from '$lib/reader/settings';

function expectNavigationKey(
    keybindingManager: ReturnType<typeof createServices>['keybindingManager'],
    key: string,
    commandId: ReaderCommandId
) {
    expect(keybindingManager.inspect({ key, modifiers: [] }).matched?.commandId).toBe(commandId);
}

function createReaderRuntime(
    options: { activeBookKey?: string; hasBook?: boolean; settingsOpen?: boolean } = {}
): ReaderCommandRuntime {
    return {
        closeSettings: vi.fn(),
        getActiveBookKey: vi.fn(() => options.activeBookKey),
        hasBook: vi.fn(() => Boolean(options.hasBook)),
        hasSettingsOpen: vi.fn(() => Boolean(options.settingsOpen)),
        nextPage: vi.fn(),
        nextSection: vi.fn(),
        openSearch: vi.fn(),
        openSettings: vi.fn(),
        previousPage: vi.fn(),
        previousSection: vi.fn(),
        toggleNotebook: vi.fn(),
        toggleSidebar: vi.fn()
    };
}

function createServices(runtime: ReaderCommandRuntime) {
    const harness = createAppCommandHarness();
    const { commandRouter, commandService, context, keybindingManager, menuService } = harness;
    const readerCommandService = new CommandService(context);
    commandRouter.registerScope(READER_COMMAND_SCOPE, readerCommandService);
    const readerSettings = writable(DEFAULT_READER_SETTINGS);
    const readerContribution = createReaderContribution({ runtime, readerSettings });
    const readerDisposable = new DisposableStore();

    registerTestContributions({ commandService, menuService, keybindingManager });
    const disposable = readerContribution.register({
        addCommands(scope, commands) {
            expect(scope).toBe(READER_COMMAND_SCOPE);
            readerDisposable.add(readerCommandService.registerAll(commands as any));
        },
        addMenus(items) {
            readerDisposable.add(menuService.registerAll(items));
        },
        addKeybindings(items) {
            readerDisposable.add(keybindingManager.registerKeybindings(Array.from(items)));
        },
        addContextProjection(projection) {
            readerDisposable.add(context.contextKeys.registerProjection(projection));
        }
    });
    if (disposable) {
        readerDisposable.add(disposable);
    }

    return {
        ...harness,
        commandRouter,
        commandService,
        menuService,
        keybindingManager,
        context,
        readerDisposable,
        readerSettings
    };
}

function canInspectReaderCommand(
    commandRouter: ReturnType<typeof createServices>['commandRouter'],
    commandId: ReaderCommandId
): boolean {
    return commandRouter.inspectInvocation(createReaderCommandInvocation(commandId)).ok;
}

async function setReaderProjectionState(
    options: {
        bookKeys?: string[];
        activeBookKey?: string;
        settingsOpen?: boolean;
        sidebarVisible?: boolean;
        notebookVisible?: boolean;
    } = {}
) {
    readerStore.setBookKeys(options.bookKeys ?? []);
    readerCommandState.setActiveBookKey(options.activeBookKey);
    readerCommandState.closeAllSettings();
    if (options.activeBookKey && options.settingsOpen) {
        readerCommandState.setSettingsOpen(options.activeBookKey, true);
    }
    sidebarStore.setVisible(Boolean(options.sidebarVisible));
    notebookStore.setVisible(Boolean(options.notebookVisible));
    await Promise.resolve();
}

async function resetReaderProjectionState() {
    await setReaderProjectionState();
    sidebarStore.setSideBarBookKey(null);
    sidebarStore.setCurrentTab('toc');
    readerStore.setHoveredBookKey(null);
}

describe('reader command actions', () => {
    it('projects reader state through contribution registration and stops emitting after disposal', async () => {
        const harness = createAppCommandHarness();
        const listener = vi.fn();
        const contributionDisposable = new DisposableStore();
        const disposable = createReaderContribution({
            runtime: createReaderRuntime()
        }).register({
            addCommands() {},
            addMenus() {},
            addKeybindings() {},
            addContextProjection(projection) {
                contributionDisposable.add(
                    harness.context.contextKeys.registerProjection(projection)
                );
            }
        });
        if (disposable) {
            contributionDisposable.add(disposable);
        }
        const unlisten = harness.context.contextKeys.onDidChange(listener);

        readerStore.setBookKeys(['book-1']);
        sidebarStore.setVisible(true);
        await Promise.resolve();

        expect(harness.context.contextKeys.get(ReaderContextKey.BookOpen)).toBe(true);
        expect(harness.context.contextKeys.get(ReaderContextKey.ActiveBookKey)).toBe('book-1');
        expect(harness.context.contextKeys.get(ReaderContextKey.SidebarVisible)).toBe(true);
        expect(listener).toHaveBeenCalled();

        listener.mockClear();
        contributionDisposable.dispose();
        expect(listener).toHaveBeenCalledOnce();
        listener.mockClear();

        readerStore.setBookKeys(['book-2']);
        await Promise.resolve();

        expect(listener).not.toHaveBeenCalled();
        expect(harness.context.contextKeys.get(ReaderContextKey.BookOpen)).toBeUndefined();

        unlisten();
        await resetReaderProjectionState();
    });

    it('registers reader commands through palette and keybindings when a book is active', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, menuService, keybindingManager, context } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1'
        });
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);

        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.PageNext)
            )
        ).toBe(true);
        await expect(
            executeReaderCommandDetailed(commandRouter, ReaderCommandId.PageNext)
        ).resolves.toMatchObject({
            status: 'completed'
        });
        expect(runtime.nextPage).toHaveBeenCalledWith('book-1');
        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.SidebarToggle)
            )
        ).toBe(true);
        expect(runtime.toggleSidebar).toHaveBeenCalledWith('book-1');
        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.SearchOpen, {
                    bookKey: 'book-2'
                })
            )
        ).toBe(true);
        expect(runtime.openSearch).toHaveBeenCalledWith('book-2');
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'reader.page.next')
        ).toBe(true);
        expect(
            keybindingManager.getKeybindingsForInvocation({
                scope: READER_COMMAND_SCOPE,
                commandId: 'reader.page.next'
            })
        ).toHaveLength(4);
        await resetReaderProjectionState();
    });

    it('rejects invalid reader payloads before execution', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, context } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1'
        });

        expect(
            commandRouter.inspectInvocation({
                scope: READER_COMMAND_SCOPE,
                commandId: 'reader.search.open',
                payload: { bookKey: 1 }
            }).ok
        ).toBe(false);
        expect(
            await commandRouter.executeInvocationDetailed({
                scope: READER_COMMAND_SCOPE,
                commandId: 'reader.search.open',
                payload: { bookKey: 1 }
            })
        ).toMatchObject({ status: 'blocked', reasonCode: 'invalid_args' });
        expect(runtime.openSearch).not.toHaveBeenCalled();
        await resetReaderProjectionState();
    });

    it('keeps reader commands disabled when no reader book is open', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, menuService, context } = createServices(runtime);
        await setReaderProjectionState();

        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.PageNext)).toBe(false);
        await expect(
            executeReaderCommandDetailed(commandRouter, ReaderCommandId.PageNext)
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'disabled'
        });
        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.PageNext)
            )
        ).toBe(false);
        expect(
            menuService
                .getVisibleItems(MenuId.CommandPalette)
                .some((item) => item.id === 'reader.page.next')
        ).toBe(false);
        await resetReaderProjectionState();
    });

    it('isolates reader navigation keybindings while the command palette is open', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, keybindingManager, context } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1'
        });
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.PageNext)).toBe(true);
        expect(keybindingManager.inspect({ key: 'Right', modifiers: [] }).matched?.commandId).toBe(
            'reader.page.next'
        );

        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, true);

        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.PageNext)).toBe(true);
        expect(keybindingManager.inspect({ key: 'Right', modifiers: [] }).matched).toBeNull();
        await resetReaderProjectionState();
    });

    it('maps arrow keys and hjkl with vi direction semantics in vertical-section mode', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { keybindingManager, context, readerSettings } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1'
        });
        readerSettings.set({
            ...DEFAULT_READER_SETTINGS,
            arrowKeyNavigationMode: 'vertical-section-horizontal-page'
        });
        await Promise.resolve();
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        expectNavigationKey(keybindingManager, 'Left', ReaderCommandId.PagePrevious);
        expectNavigationKey(keybindingManager, 'h', ReaderCommandId.PagePrevious);
        expectNavigationKey(keybindingManager, 'Right', ReaderCommandId.PageNext);
        expectNavigationKey(keybindingManager, 'l', ReaderCommandId.PageNext);
        expectNavigationKey(keybindingManager, 'Up', ReaderCommandId.SectionPrevious);
        expectNavigationKey(keybindingManager, 'k', ReaderCommandId.SectionPrevious);
        expectNavigationKey(keybindingManager, 'Down', ReaderCommandId.SectionNext);
        expectNavigationKey(keybindingManager, 'j', ReaderCommandId.SectionNext);
        await resetReaderProjectionState();
    });

    it('maps arrow keys and hjkl with vi direction semantics in vertical-page mode', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { keybindingManager, context, readerSettings } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1'
        });
        readerSettings.set({
            ...DEFAULT_READER_SETTINGS,
            arrowKeyNavigationMode: 'vertical-page-horizontal-section'
        });
        await Promise.resolve();
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        expectNavigationKey(keybindingManager, 'Up', ReaderCommandId.PagePrevious);
        expectNavigationKey(keybindingManager, 'k', ReaderCommandId.PagePrevious);
        expectNavigationKey(keybindingManager, 'Down', ReaderCommandId.PageNext);
        expectNavigationKey(keybindingManager, 'j', ReaderCommandId.PageNext);
        expectNavigationKey(keybindingManager, 'Left', ReaderCommandId.SectionPrevious);
        expectNavigationKey(keybindingManager, 'h', ReaderCommandId.SectionPrevious);
        expectNavigationKey(keybindingManager, 'Right', ReaderCommandId.SectionNext);
        expectNavigationKey(keybindingManager, 'l', ReaderCommandId.SectionNext);
        await resetReaderProjectionState();
    });

    it('uses Escape for reader settings only when command palette is not open', async () => {
        const runtime = createReaderRuntime({
            activeBookKey: 'book-1',
            hasBook: true,
            settingsOpen: true
        });
        const { commandRouter, keybindingManager, context } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1',
            settingsOpen: true
        });
        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, false);

        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.SettingsClose)
            )
        ).toBe(true);
        expect(runtime.closeSettings).toHaveBeenCalledWith('book-1');
        expect(keybindingManager.inspect({ key: 'Esc', modifiers: [] }).matched?.commandId).toBe(
            'reader.settings.close'
        );

        setAppContextState(context.appState, ContextKey.TextInputFocus, true);

        expect(keybindingManager.inspect({ key: 'Esc', modifiers: [] }).matched?.commandId).toBe(
            'reader.settings.close'
        );
        setAppContextState(context.appState, ContextKey.TextInputFocus, false);

        setAppContextState(context.appState, ContextKey.CommandPaletteOpen, true);

        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.SettingsClose)).toBe(true);
        expect(keybindingManager.inspect({ key: 'Esc', modifiers: [] }).matched?.commandId).toBe(
            'app.closeCommands'
        );
        await resetReaderProjectionState();
    });

    it('hides ordinary reader palette commands while reader settings are open', async () => {
        const runtime = createReaderRuntime({
            activeBookKey: 'book-1',
            hasBook: true,
            settingsOpen: true
        });
        const { commandRouter, menuService, context } = createServices(runtime);
        await setReaderProjectionState({
            bookKeys: ['book-1'],
            activeBookKey: 'book-1',
            settingsOpen: true
        });

        const visibleCommandIds = menuService
            .getVisibleItems(MenuId.CommandPalette)
            .map((item) => item.id);

        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.PageNext)).toBe(false);
        expect(visibleCommandIds).not.toContain('reader.page.next');
        expect(visibleCommandIds).toContain('reader.settings.close');
        await resetReaderProjectionState();
    });

    it('disposes reader command contributions as a sub-application scope', async () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, commandService, menuService, keybindingManager, readerDisposable } =
            createServices(runtime);

        readerDisposable.dispose();

        expect(
            isCommandExecutionCommitted(
                await executeReaderCommandDetailed(commandRouter, ReaderCommandId.PageNext)
            )
        ).toBe(false);
        expect(menuService.getItem(MenuId.CommandPalette, 'reader.page.next')).toBeUndefined();
        expect(
            keybindingManager.getKeybindingsForInvocation({
                scope: READER_COMMAND_SCOPE,
                commandId: 'reader.page.next'
            })
        ).toHaveLength(0);
        expect(commandService.findCommand('reader.page.next')).toBeUndefined();
    });

    it('keeps reader commands out of the direct global command API types', () => {
        const runtime = createReaderRuntime({ activeBookKey: 'book-1', hasBook: true });
        const { commandRouter, commandService } = createServices(runtime);

        expect(commandService.findCommand('reader.page.next')).toBeUndefined();
        expect(canInspectReaderCommand(commandRouter, ReaderCommandId.PageNext)).toBe(false);
        expect(createReaderCommandInvocation(ReaderCommandId.PageNext)).toEqual({
            scope: READER_COMMAND_SCOPE,
            commandId: ReaderCommandId.PageNext
        });
    });
});
