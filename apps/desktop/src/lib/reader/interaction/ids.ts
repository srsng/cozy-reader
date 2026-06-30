import type { CommandReference, CommandScope } from '$lib/interaction/kernel/commands';

/** reader scope 命令 id。 */
export const ReaderCommandId = {
    NotebookToggle: 'reader.notebook.toggle',
    PageNext: 'reader.page.next',
    PagePrevious: 'reader.page.previous',
    SearchOpen: 'reader.search.open',
    SectionNext: 'reader.section.next',
    SectionPrevious: 'reader.section.previous',
    SettingsClose: 'reader.settings.close',
    SettingsOpen: 'reader.settings.open',
    SidebarToggle: 'reader.sidebar.toggle'
} as const satisfies Record<string, CommandReference>;

/** reader 命令独立 scope。 */
export const READER_COMMAND_SCOPE = 'reader' as const satisfies CommandScope;

export type ReaderCommandId = (typeof ReaderCommandId)[keyof typeof ReaderCommandId];

/** reader 命令共享 payload。 */
export type ReaderCommandPayload = {
    bookKey?: string;
};
