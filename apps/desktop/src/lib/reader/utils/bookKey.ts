import { uniqueId } from './misc';

const SEPARATOR = ':';

export function makeBookKey(bookUuid: string, viewId: string = uniqueId()): string {
    return `${bookUuid}${SEPARATOR}${viewId}`;
}

export function parseBookUuid(bookKey: string): string {
    const index = bookKey.lastIndexOf(SEPARATOR);
    return index === -1 ? bookKey : bookKey.slice(0, index);
}
