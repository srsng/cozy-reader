import { describe, expect, it, vi } from 'vitest';
import { createTestCommandContext } from '$lib/testing';
import { CommandRouter } from './commandRouter';
import { CommandService } from './commandService';

function createCommandService() {
    return new CommandService(createTestCommandContext().context);
}

describe('CommandRouter', () => {
    it('dispatches the same command id to different scopes', async () => {
        const router = new CommandRouter();
        const appService = createCommandService();
        const readerService = createCommandService();
        const appRun = vi.fn();
        const readerRun = vi.fn();

        appService.register({ id: 'shared.command', run: appRun });
        readerService.register({ id: 'shared.command', run: readerRun });
        router.registerScope('app', appService);
        router.registerScope('reader', readerService);

        await expect(
            router.executeInvocationDetailed({ commandId: 'shared.command' })
        ).resolves.toMatchObject({ status: 'completed' });
        await expect(
            router.executeInvocationDetailed({ scope: 'reader', commandId: 'shared.command' })
        ).resolves.toMatchObject({ status: 'completed' });
        expect(appRun).toHaveBeenCalledOnce();
        expect(readerRun).toHaveBeenCalledOnce();
    });

    it('disables scoped invocations after their scope is disposed', async () => {
        const router = new CommandRouter();
        const readerService = createCommandService();
        readerService.register({ id: 'reader.page.next', run: vi.fn() });

        const disposable = router.registerScope('reader', readerService);
        expect(
            router.inspectInvocation({ scope: 'reader', commandId: 'reader.page.next' }).ok
        ).toBe(true);

        disposable.dispose();

        expect(
            router.inspectInvocation({ scope: 'reader', commandId: 'reader.page.next' }).ok
        ).toBe(false);
        await expect(
            router.executeInvocationDetailed({ scope: 'reader', commandId: 'reader.page.next' })
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'missing_scope'
        });
    });

    it('returns structured inspection and detailed execution results for missing scopes', async () => {
        const router = new CommandRouter();
        const invocation = { scope: 'reader', commandId: 'reader.page.next' };

        expect(router.inspectInvocation(invocation)).toMatchObject({
            ok: false,
            reasonCode: 'missing_scope',
            invocation
        });
        await expect(router.executeInvocationDetailed(invocation)).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'missing_scope',
            stage: 'preflight'
        });
    });

    it('delegates inspection and detailed execution to scoped command services', async () => {
        const router = new CommandRouter();
        const readerService = createCommandService();
        const runDetailed = vi.fn(async () => ({
            status: 'completed' as const,
            value: 'reader-result',
            stage: 'handler' as const
        }));

        readerService.register({
            id: 'reader.page.next',
            runDetailed
        });
        router.registerScope('reader', readerService);

        expect(
            router.inspectInvocation({ scope: 'reader', commandId: 'reader.page.next' })
        ).toMatchObject({
            ok: true,
            referencedContextKeys: []
        });
        await expect(
            router.executeInvocationDetailed({ scope: 'reader', commandId: 'reader.page.next' })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 'reader-result'
        });
        expect(runDetailed).toHaveBeenCalledOnce();
    });

    it('throws when registering duplicate scopes in development', () => {
        const router = new CommandRouter();
        router.registerScope('reader', createCommandService());

        expect(() => router.registerScope('reader', createCommandService())).toThrow(
            'Overwriting command scope: reader'
        );
    });
});
