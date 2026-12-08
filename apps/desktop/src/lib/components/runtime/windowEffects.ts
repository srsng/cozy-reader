import type { Effect } from '@tauri-apps/api/window';
import type { AppThemeEffects } from '$lib/settings/Theme';
import { isTauriHost } from '$lib/platform/host';

/** AppThemeEffects -> Tauri 窗口效果映射；平台知识只归 runtime 层。 */
let cached: Record<AppThemeEffects, Effect[]> | null = null;

/** 桌面加载 Effect 枚举；web 端窗口特效不可用，返回空映射。 */
export async function loadEffects(): Promise<Record<AppThemeEffects, Effect[]>> {
    if (cached) return cached;
    if (!isTauriHost()) {
        cached = { mica: [], acrylic: [], blur: [], none: [] };
        return cached;
    }
    const { Effect } = await import('@tauri-apps/api/window');
    cached = {
        mica: [Effect.Mica],
        acrylic: [Effect.Acrylic],
        blur: [Effect.Blur],
        none: []
    };
    return cached;
}
