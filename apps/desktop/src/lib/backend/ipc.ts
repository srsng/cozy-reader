// from gitbutler app

import { Code } from '$lib/error/knownErrors';
import { isReduxError } from '$lib/state/reduxError';
import type { EventCallback, EventName } from '@tauri-apps/api/event';
import { isTauriHost } from '$lib/platform/host';

type ServerResonse<T> =
    | {
          type: 'success';
          subject: T;
      }
    | {
          type: 'error';
          subject: unknown;
      };

export class UserError extends Error {
    code!: Code;
    cause: Error | undefined;

    constructor(message: string, code: Code, cause: Error | undefined) {
        super(message);
        this.cause = cause;
        this.code = code;
    }

    static fromError(error: any): UserError {
        const cause = error instanceof Error ? error : undefined;
        const code = error.code ?? Code.Unknown;
        const message = error.message ?? error;
        return new UserError(message, code, cause);
    }
}

export function getUserErrorCode(error: unknown): Code | undefined {
    if (error instanceof UserError) {
        return error.code;
    }
    const userError = UserError.fromError(error);
    return userError.code;
}

export async function invoke<T>(command: string, params: Record<string, unknown> = {}): Promise<T> {
    // web 端无 Tauri IPC：明确报错而非静默挂起，调用方应走远程端口
    if (!isTauriHost()) {
        throw new Error(`Tauri command "${command}" unavailable in web host; use remote ports`);
    }
    // This commented out code can be used to delay/reject an api call
    // return new Promise<T>((resolve, reject) => {
    // 	if (command.startsWith('apply')) {
    // 		setTimeout(() => {
    // 			reject('testing the error page');
    // 		}, 500);
    // 	} else {
    // 		resolve(invokeTauri<T>(command, params));
    // 	}
    // }).catch((reason) => {
    // 	const userError = UserError.fromError(reason);
    // 	console.error(`ipc->${command}: ${JSON.stringify(params)}`, userError);
    // 	throw userError;
    // });

    try {
        const { invoke: invokeTauri } = await import('@tauri-apps/api/core');
        return await invokeTauri<T>(command, params);
    } catch (error: unknown) {
        if (isReduxError(error)) {
            console.error(`ipc->${command}: ${JSON.stringify(params)}`, error);
        }
        throw error;
    }
}

let webListener: WebListener | undefined;

export function listen<T>(event: EventName, handle: EventCallback<T>) {
    // web 端无 Tauri 事件；返回 no-op 卸载函数
    if (!isTauriHost()) {
        return async () => {};
    }
    const unlisten = import('@tauri-apps/api/event').then(({ listen: listenTauri }) =>
        listenTauri(event, handle)
    );
    return async () => await unlisten.then((unlistenFn) => unlistenFn());
}

class WebListener {
    private socket: WebSocket | undefined;
    private count = 0;
    private handlers: { name: EventName; handle: EventCallback<any> }[] = [];

    listen(handler: { name: EventName; handle: EventCallback<any> }): () => Promise<void> {
        this.handlers.push(handler);
        this.count++;
        // todo no socket
        // if (!this.socket) {
        // 	this.socket = new WebSocket(`ws://${getWebUrl()}/ws`);
        // 	this.socket.addEventListener('message', (event) => {
        // 		const data: { name: string; payload: any } = JSON.parse(event.data);
        // 		for (const handler of this.handlers) {
        // 			if (handler.name === data.name) {
        // 				// The id is an artifact from tauri, we don't use it so
        // 				// I've used a random value
        // 				handler.handle({ event: data.name, payload: data.payload, id: 69 });
        // 			}
        // 		}
        // 	});
        // }

        // This needs to be async just so it's the same API as the tauri version
        return async () => {
            this.handlers = this.handlers.filter((h) => h !== handler);
            this.count--;
            if (this.count === 0) {
                this.socket?.close();
                this.socket = undefined;
            }
        };
    }
}
