import * as z from 'zod';
import type { CommandExecutionContext, CommandSpec } from '$lib/interaction/kernel/commands';
import { ContextKey } from '$lib/interaction/kernel/context';
import { MenuId } from '$lib/interaction/kernel/menus';
import type { AppThemeEffects } from '$lib/settings/Theme';
import { defineActions, defineKnownAction, registerActionDefinitions } from '../actionManifest';
import { updateSettings } from '../commandHelpers';
import { defineInteractionContribution } from '../types';

const themeEffectSchema = z.enum(['none', 'mica', 'acrylic', 'blur']);
const themeEffectPayloadSchema = z
    .union([themeEffectSchema, z.object({ effect: themeEffectSchema })])
    .transform(
        (payload): AppThemeEffects => (typeof payload === 'string' ? payload : payload.effect)
    );
const themeEffectArgsSchema = z.tuple([themeEffectPayloadSchema]);

/** 判断当前平台 context 是否允许使用指定窗口效果。 */
function canUseThemeEffect(context: CommandExecutionContext, effect: AppThemeEffects): boolean {
    switch (effect) {
        case 'none':
            return true;
        case 'blur':
            return context.contextKeys.match(ContextKey.ThemeEffectBlurAvailable);
        case 'mica':
            return context.contextKeys.match(ContextKey.ThemeEffectMicaAvailable);
        case 'acrylic':
            return context.contextKeys.match(ContextKey.ThemeEffectAcrylicAvailable);
    }
}

declare module '$lib/interaction/kernel/commands/types' {
    interface CommandRegistry {
        'theme.effects.set': CommandSpec<[AppThemeEffects], void>;
    }
}

export const themeActionDefinitions = defineActions([
    defineKnownAction({
        id: 'theme.effects.set',
        title: '设置窗口效果',
        description: '切换窗口背景层效果',
        category: 'theme',
        keywords: ['theme', 'effects', '窗口效果'],
        command: {
            canRun: canUseThemeEffect,
            argsSchema: themeEffectArgsSchema,
            run: async (context, effect) => {
                updateSettings(context, (settings) => {
                    settings.theme.effects = effect;
                });
            }
        },
        menus: [
            {
                id: 'theme.effects.none',
                menu: MenuId.CommandPalette,
                title: '关闭窗口效果',
                description: '使用标准窗口背景',
                keywords: ['theme', 'effects', 'none', '窗口效果'],
                order: 400,
                toggled: {
                    when: `${ContextKey.ThemeEffects} == "none"`
                },
                payload: 'none'
            },
            {
                id: 'theme.effects.blur',
                menu: MenuId.CommandPalette,
                when: ContextKey.ThemeEffectBlurAvailable,
                title: '窗口效果：模糊',
                description: '设置窗口背景层为模糊效果',
                keywords: ['theme', 'effects', 'blur', '窗口效果'],
                order: 401,
                toggled: {
                    when: `${ContextKey.ThemeEffects} == "blur"`
                },
                payload: 'blur'
            },
            {
                id: 'theme.effects.mica',
                menu: MenuId.CommandPalette,
                when: ContextKey.ThemeEffectMicaAvailable,
                title: '窗口效果：云母',
                description: '设置窗口背景层为云母效果',
                keywords: ['theme', 'effects', 'mica', '窗口效果'],
                order: 402,
                toggled: {
                    when: `${ContextKey.ThemeEffects} == "mica"`
                },
                payload: 'mica'
            },
            {
                id: 'theme.effects.acrylic',
                menu: MenuId.CommandPalette,
                when: ContextKey.ThemeEffectAcrylicAvailable,
                title: '窗口效果：亚克力',
                description: '设置窗口背景层为亚克力效果',
                keywords: ['theme', 'effects', 'acrylic', '窗口效果'],
                order: 403,
                toggled: {
                    when: `${ContextKey.ThemeEffects} == "acrylic"`
                },
                payload: 'acrylic'
            }
        ]
    })
]);

export const themeContribution = defineInteractionContribution({
    id: 'theme',
    register(builder) {
        registerActionDefinitions(builder, themeActionDefinitions);
    }
});
