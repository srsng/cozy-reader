import type { MenuContribution } from '$lib/interaction/kernel/menus';
import type { WorkbenchFacade } from '$lib/interaction/workbench';
import { createDeferredInvalidation } from '$lib/utils/deferredInvalidation';

export function createTitleBarAction(
    workbench: WorkbenchFacade,
    id: string,
    fallbackTitle: string
) {
    const { titleBarQuery } = workbench;
    let menuChangeVersion = $state(0);
    const invalidate = createDeferredInvalidation(() => {
        menuChangeVersion += 1;
    });

    $effect(() => {
        const disposable = titleBarQuery.onDidChange(() => {
            invalidate.schedule();
        });

        return () => {
            disposable.dispose();
            invalidate.dispose();
        };
    });

    const contribution = $derived.by((): MenuContribution | undefined => {
        menuChangeVersion;
        return titleBarQuery.getContribution(id)?.menu?.contribution;
    });

    const title = $derived.by(() => {
        menuChangeVersion;
        return titleBarQuery.getContribution(id)?.menu?.title ?? fallbackTitle;
    });

    const disabled = $derived.by(() => {
        menuChangeVersion;
        const menu = titleBarQuery.getContribution(id)?.menu;
        return !menu || !menu.enabled;
    });

    const toggled = $derived.by(() => {
        menuChangeVersion;
        return Boolean(titleBarQuery.getContribution(id)?.menu?.toggled);
    });

    async function execute(): Promise<boolean> {
        if (!contribution || disabled) return false;

        try {
            const result = await workbench.executeMenuContributionDetailed(contribution);
            if (result.source !== 'command') return false;
            if (result.commandResult.status === 'failed') throw result.commandResult.error;
            return (
                result.commandResult.status === 'completed' ||
                result.commandResult.status === 'intent_committed'
            );
        } catch (error) {
            console.error(`Failed to execute titlebar contribution ${id}:`, error);
            return false;
        }
    }

    return {
        get title() {
            return title;
        },
        get disabled() {
            return disabled;
        },
        get toggled() {
            return toggled;
        },
        execute
    };
}
