import { expect } from 'vitest';
import type { DomainPorts } from './ports';

export async function verifyProgressSnapshot(ports: DomainPorts) {
    const id = await ports.library.importBook({ kind: 'local-path', path: '/snapshot.epub' });
    const locator = { kind: 'epub-cfi' as const, cfi: 'epubcfi(/6/4!/2)' };
    const next = { ...locator, cfi: 'epubcfi(/6/6!/2)' };
    const progress = {
        sectionLabel: '第二章',
        sectionHref: 'chapter2.xhtml',
        sectionId: 1,
        currentPage: 12,
        totalPages: 48,
        percentage: 0.25,
        section: { current: 1, next: 2, total: 4 },
        timeinfo: { section: 5, total: 25 }
    };
    await ports.progress.commitProgress(id, locator, 'dev', { ...progress, locator: next });
    expect((await ports.progress.getProgress(id)).progress).toEqual({ ...progress, locator });
    expect((await ports.library.getBook(id))?.currentProgress).toEqual({ ...progress, locator });

    await ports.progress.commitProgress(id, next, 'dev');
    expect((await ports.progress.getProgress(id)).progress).toEqual({ ...progress, locator: next });

    await ports.progress.commitProgress(id, locator, 'dev', { currentPage: 1 });
    expect((await ports.progress.getProgress(id)).progress).toEqual({ currentPage: 1, locator });
}
