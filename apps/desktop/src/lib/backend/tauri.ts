// from gitbutler app

import { invoke as invokeIpc, listen as listenIpc } from '$lib/backend/ipc';
import { isTauriHost } from '$lib/platform/host';
// import { check } from '@tauri-apps/plugin-updater';

export class Tauri {
    invoke = invokeIpc;
    listen = listenIpc;
    // checkUpdate = check;
    currentVersion = async () => {
        if (!isTauriHost()) return 'web';
        const { getVersion } = await import('@tauri-apps/api/app');
        return getVersion();
    };
}
