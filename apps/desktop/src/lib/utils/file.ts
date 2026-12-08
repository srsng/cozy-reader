import { isTauriHost } from '$lib/platform/host';

/**
 * 浏览器文件选择：返回 data URL（web 端无文件系统路径）。
 * 桌面返回真实路径；调用方需能处理两种形态。
 */
function pickFilesViaInput(accept: string, multiple: boolean): Promise<string[]> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.multiple = multiple;
        input.style.display = 'none';

        let settled = false;
        const finish = (files: string[]) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(files);
        };

        input.addEventListener('change', async () => {
            const files = Array.from(input.files ?? []);
            const urls = await Promise.all(
                files.map(
                    (file) =>
                        new Promise<string>((res, rej) => {
                            const reader = new FileReader();
                            reader.onload = () => res(String(reader.result));
                            reader.onerror = () => rej(reader.error);
                            reader.readAsDataURL(file);
                        })
                )
            );
            finish(urls);
        });
        // 取消选择：焦点回到窗口后若无文件则视为取消
        window.addEventListener('focus', () => setTimeout(() => finish([]), 300), { once: true });

        document.body.append(input);
        input.click();
    });
}

// 弹出文件夹选择对话框（web 端不支持目录选择，返回空）
export async function askOpenFolder(): Promise<string[]> {
    if (!isTauriHost()) return [];
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ directory: true, multiple: true });

    if (selected === null) return [];
    return Array.isArray(selected) ? selected : [selected];
}

export async function askOpenImg() {
    const extensions = ['jpg', 'png', 'gif', 'jpeg', 'ico', 'icon', 'svg', 'webp'];
    if (!isTauriHost()) {
        const files = await pickFilesViaInput(extensions.map((e) => `.${e}`).join(','), false);
        return files[0] ?? null;
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    return open({ filters: [{ name: 'Images', extensions }] });
}

export async function askOpenFiles(
    extensions: string[] = ['*'],
    name = 'All Files',
    multiple = false
) {
    if (!isTauriHost()) {
        const accept = extensions.includes('*') ? '' : extensions.map((e) => `.${e}`).join(',');
        const files = await pickFilesViaInput(accept, multiple);
        if (files.length === 0) return null;
        return multiple ? files : files[0];
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    return open({ filters: [{ name, extensions, multiple }] });
}
