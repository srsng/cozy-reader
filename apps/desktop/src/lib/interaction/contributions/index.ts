import { DEFAULT_PLATFORM_INFO, type PlatformName } from '$lib/platform/types';
import { appShellContribution } from './app-shell';
import { appShellActionDefinitions } from './app-shell';
import { navigationContribution } from './navigation';
import { navigationActionDefinitions } from './navigation';
import { themeContribution } from './theme';
import { themeActionDefinitions } from './theme';
import { windowContribution } from './window';
import { windowActionDefinitions } from './window';
import { zoomContribution } from './zoom';
import { zoomActionDefinitions } from './zoom';
import { defineInteractionContribution } from './types';
import { registerActionDefinitions } from './actionManifest';

export * from './types';
export * from './actionManifest';
export * from './appShellPort';
export * from './commandContext';
export * from './commandHelpers';
export * from './app-shell';
export * from './navigation';
export * from './theme';
export * from './window';
export * from './zoom';

/** 创建默认 app 级交互贡献集合。 */
export function createDefaultAppContributions(
    options: {
        platform?: PlatformName;
    } = {}
) {
    const platform = options.platform ?? DEFAULT_PLATFORM_INFO.name;

    return [
        defineInteractionContribution({
            id: appShellContribution.id,
            register(builder) {
                registerActionDefinitions(builder, appShellActionDefinitions, { platform });
            }
        }),
        defineInteractionContribution({
            id: navigationContribution.id,
            register(builder) {
                registerActionDefinitions(builder, navigationActionDefinitions, { platform });
            }
        }),
        defineInteractionContribution({
            id: themeContribution.id,
            register(builder) {
                registerActionDefinitions(builder, themeActionDefinitions, { platform });
            }
        }),
        defineInteractionContribution({
            id: windowContribution.id,
            register(builder) {
                registerActionDefinitions(builder, windowActionDefinitions, { platform });
            }
        }),
        defineInteractionContribution({
            id: zoomContribution.id,
            register(builder) {
                registerActionDefinitions(builder, zoomActionDefinitions, { platform });
            }
        })
    ];
}

export const defaultAppContributions = createDefaultAppContributions();
