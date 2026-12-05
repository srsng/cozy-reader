import { Effect } from '@tauri-apps/api/window';
import type { AppThemeEffects } from '$lib/settings/Theme';

/** AppThemeEffects -> Tauri 窗口效果映射；平台知识只归 runtime 层。 */
export const toEffects = {
    mica: [Effect.Mica],
    acrylic: [Effect.Acrylic],
    blur: [Effect.Blur],
    none: []
} satisfies Record<AppThemeEffects, Effect[]>;
