import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { createTestCommandContext } from '$lib/testing';
import { asDynamicCommandId } from './types';
import type { CommandContext } from '$lib/interaction/contributions';
import { CommandService } from './commandService';
import { CommandSchemaError } from './schema';

const testAddCommand = asDynamicCommandId('test.add');
const testBooleanCommand = asDynamicCommandId('test.boolean');
const testResultCommand = asDynamicCommandId('test.result');

describe('CommandService', () => {
    it('disposes registered commands', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const run = vi.fn();
        const disposable = service.register({ id: 'zoom.in', run });

        await expect(
            service.executeInvocationDetailed({ commandId: 'zoom.in' })
        ).resolves.toMatchObject({
            status: 'completed'
        });

        disposable.dispose();

        expect(service.findCommand('zoom.in')).toBeUndefined();
        await expect(
            service.executeInvocationDetailed({ commandId: 'zoom.in' })
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'missing_command'
        });
    });

    it('throws when registering duplicate commands in development', () => {
        const service = new CommandService(createTestCommandContext().context);
        const firstRun = vi.fn();
        const secondRun = vi.fn();
        service.register({ id: 'zoom.in', run: firstRun });

        expect(() => service.register({ id: 'zoom.in', run: secondRun })).toThrow(
            'Overwriting command: zoom.in'
        );
    });

    it('rolls back registerAll when one command registration fails', () => {
        const service = new CommandService(createTestCommandContext().context);
        const existingRun = vi.fn();
        service.register({ id: 'zoom.in', run: existingRun });

        expect(() =>
            service.registerAll([
                { id: 'zoom.out', run: vi.fn() },
                { id: 'zoom.in', run: vi.fn() }
            ])
        ).toThrow('Overwriting command: zoom.in');

        expect(service.findCommand('zoom.out')).toBeUndefined();
        expect(service.findCommand('zoom.in')?.run).toBe(existingRun);
    });

    it('returns command results and passes multiple arguments through detailed execution', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const testSumCommand = asDynamicCommandId('test.sum');
        const run = vi.fn((_context: CommandContext, ...args: unknown[]) => {
            return Number(args[0]) + Number(args[1]);
        });
        service.register({ id: testSumCommand, run });

        await expect(
            service.executeInvocationDetailed({ commandId: testSumCommand, args: [2, 3] })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 5
        });
        expect(run).toHaveBeenCalledWith(expect.anything(), 2, 3);
    });

    it('validates and parses command arguments before canRun and run', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const run = vi.fn((_context: CommandContext, left: number, right: number) => {
            return left + right;
        });
        service.register({
            id: testAddCommand,
            argsSchema: z.tuple([z.coerce.number(), z.coerce.number()]),
            run
        });

        expect(service.inspectInvocation({ commandId: testAddCommand, args: ['2', '3'] }).ok).toBe(
            true
        );
        await expect(
            service.executeInvocationDetailed({ commandId: testAddCommand, args: ['2', '3'] })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 5
        });
        expect(run).toHaveBeenCalledWith(expect.anything(), 2, 3);
        expect(
            service.inspectInvocation({ commandId: testAddCommand, args: ['not-a-number', '3'] }).ok
        ).toBe(false);
    });

    it('does not execute commands with invalid arguments', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const run = vi.fn();
        service.register({
            id: testBooleanCommand,
            argsSchema: z.tuple([z.boolean()]),
            run
        });

        expect(
            service.inspectInvocation({ commandId: testBooleanCommand, args: ['true'] }).ok
        ).toBe(false);
        await expect(
            service.executeInvocationDetailed({ commandId: testBooleanCommand, args: ['true'] })
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'invalid_args'
        });
        expect(run).not.toHaveBeenCalled();
    });

    it('returns invalid_result when command result validation fails', async () => {
        const service = new CommandService(createTestCommandContext().context);
        service.register({
            id: testResultCommand,
            argsSchema: z.tuple([]),
            resultSchema: z.string(),
            run: () => 1
        });

        const result = await service.executeInvocationDetailed({ commandId: testResultCommand });

        expect(result).toMatchObject({
            status: 'failed',
            reasonCode: 'invalid_result'
        });
        if (result.status !== 'failed') throw new Error('Expected result validation to fail');
        expect(result.error).toBeInstanceOf(CommandSchemaError);
    });

    it('maps plain run handlers to completed detailed results', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const run = vi.fn(() => 'ignored-result');
        service.register({ id: 'zoom.in', run });

        await expect(
            service.executeInvocationDetailed({ commandId: 'zoom.in' })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 'ignored-result'
        });
        expect(run).toHaveBeenCalledOnce();
    });

    it('does not execute missing or disabled commands through detailed execution', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const run = vi.fn();
        service.register({
            id: 'window.toggleDevtools',
            enablement: 'window.devtoolsAvailable',
            run
        });

        await expect(
            service.executeInvocationDetailed({ commandId: 'zoom.in' })
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'missing_command'
        });
        await expect(
            service.executeInvocationDetailed({ commandId: 'window.toggleDevtools' })
        ).resolves.toMatchObject({
            status: 'blocked',
            reasonCode: 'disabled'
        });
        expect(run).not.toHaveBeenCalled();
    });

    it('inspects command preflight failures without executing handlers', () => {
        const { context } = createTestCommandContext({
            contextKeys: { 'feature.enabled': false }
        });
        const service = new CommandService(context);
        const disabledRun = vi.fn();
        const invalidArgsRun = vi.fn();
        const rejectedRun = vi.fn();

        service.register({
            id: 'test.disabled',
            enablement: 'feature.enabled',
            run: disabledRun
        });
        service.register({
            id: 'test.invalidArgs',
            argsSchema: z.tuple([z.number()]),
            run: invalidArgsRun
        });
        service.register({
            id: 'test.rejected',
            canRun: () => false,
            run: rejectedRun
        });

        expect(service.inspectInvocation({ commandId: 'test.missing' })).toMatchObject({
            ok: false,
            reasonCode: 'missing_command',
            referencedContextKeys: []
        });
        expect(service.inspectInvocation({ commandId: 'test.disabled' })).toMatchObject({
            ok: false,
            reasonCode: 'disabled',
            referencedContextKeys: ['feature.enabled']
        });
        expect(
            service.inspectInvocation({ commandId: 'test.invalidArgs', args: ['not-a-number'] })
        ).toMatchObject({
            ok: false,
            reasonCode: 'invalid_args'
        });
        expect(service.inspectInvocation({ commandId: 'test.rejected' })).toMatchObject({
            ok: false,
            reasonCode: 'rejected'
        });
        expect(disabledRun).not.toHaveBeenCalled();
        expect(invalidArgsRun).not.toHaveBeenCalled();
        expect(rejectedRun).not.toHaveBeenCalled();
    });

    it('blocks detailed execution before runDetailed when preflight rejects invocation', async () => {
        const { context } = createTestCommandContext({
            contextKeys: { 'feature.enabled': false }
        });
        const service = new CommandService(context);
        const invalidArgsRun = vi.fn(async () => ({
            status: 'completed' as const,
            value: undefined,
            stage: 'handler' as const
        }));
        const disabledRun = vi.fn(async () => ({
            status: 'completed' as const,
            value: undefined,
            stage: 'handler' as const
        }));
        const canRunRejected = vi.fn(async () => ({
            status: 'completed' as const,
            value: undefined,
            stage: 'handler' as const
        }));
        const inspectRunRejected = vi.fn(async () => ({
            status: 'completed' as const,
            value: undefined,
            stage: 'handler' as const
        }));
        const canRunThrown = new Error('canRun failed');
        const inspectRunThrown = new Error('inspectRun failed');

        service.register({
            id: 'test.invalidArgsDetailed',
            argsSchema: z.tuple([z.boolean()]),
            runDetailed: invalidArgsRun
        });
        service.register({
            id: 'test.disabledDetailed',
            enablement: 'feature.enabled',
            runDetailed: disabledRun
        });
        service.register({
            id: 'test.canRunRejected',
            canRun: () => false,
            runDetailed: canRunRejected
        });
        service.register({
            id: 'test.inspectRunRejected',
            inspectRun: () => ({ ok: false, reasonCode: 'rejected' }),
            runDetailed: inspectRunRejected
        });
        service.register({
            id: 'test.canRunThrows',
            canRun: () => {
                throw canRunThrown;
            },
            runDetailed: vi.fn()
        });
        service.register({
            id: 'test.inspectRunThrows',
            inspectRun: () => {
                throw inspectRunThrown;
            },
            runDetailed: vi.fn()
        });

        await expect(
            service.executeInvocationDetailed({
                commandId: 'test.invalidArgsDetailed',
                args: ['true']
            })
        ).resolves.toMatchObject({ status: 'blocked', reasonCode: 'invalid_args' });
        await expect(
            service.executeInvocationDetailed({ commandId: 'test.disabledDetailed' })
        ).resolves.toMatchObject({ status: 'blocked', reasonCode: 'disabled' });
        await expect(
            service.executeInvocationDetailed({ commandId: 'test.canRunRejected' })
        ).resolves.toMatchObject({ status: 'blocked', reasonCode: 'rejected' });
        await expect(
            service.executeInvocationDetailed({ commandId: 'test.inspectRunRejected' })
        ).resolves.toMatchObject({ status: 'blocked', reasonCode: 'rejected' });

        const canRunResult = await service.executeInvocationDetailed({
            commandId: 'test.canRunThrows'
        });
        const inspectRunResult = await service.executeInvocationDetailed({
            commandId: 'test.inspectRunThrows'
        });

        expect(canRunResult.status).toBe('blocked');
        if (canRunResult.status !== 'blocked') throw new Error('Expected canRun to be blocked');
        expect(canRunResult.reasonCode).toBe('rejected');
        expect(canRunResult.error).toBe(canRunThrown);
        expect(inspectRunResult.status).toBe('blocked');
        if (inspectRunResult.status !== 'blocked') {
            throw new Error('Expected inspectRun to be blocked');
        }
        expect(inspectRunResult.reasonCode).toBe('rejected');
        expect(inspectRunResult.error).toBe(inspectRunThrown);
        expect(invalidArgsRun).not.toHaveBeenCalled();
        expect(disabledRun).not.toHaveBeenCalled();
        expect(canRunRejected).not.toHaveBeenCalled();
        expect(inspectRunRejected).not.toHaveBeenCalled();
    });

    it('returns detailed handler and result validation failures without throwing', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const handlerError = new Error('handler failed');

        service.register({
            id: 'test.handlerError',
            run: () => {
                throw handlerError;
            }
        });
        service.register({
            id: 'test.invalidLegacyResult',
            resultSchema: z.string(),
            run: () => 1
        });
        service.register({
            id: 'test.invalidDetailedResult',
            resultSchema: z.string(),
            runDetailed: async () => ({
                status: 'completed',
                value: 1,
                stage: 'post_commit'
            })
        });

        const handlerResult = await service.executeInvocationDetailed({
            commandId: 'test.handlerError'
        });
        const legacyValidationResult = await service.executeInvocationDetailed({
            commandId: 'test.invalidLegacyResult'
        });
        const detailedValidationResult = await service.executeInvocationDetailed({
            commandId: 'test.invalidDetailedResult'
        });

        expect(handlerResult).toMatchObject({
            status: 'failed',
            reasonCode: 'handler_error',
            stage: 'handler'
        });
        if (handlerResult.status !== 'failed') throw new Error('Expected handler to fail');
        expect(handlerResult.error).toBe(handlerError);
        expect(legacyValidationResult.status).toBe('failed');
        if (legacyValidationResult.status !== 'failed') {
            throw new Error('Expected legacy result validation to fail');
        }
        expect(legacyValidationResult.reasonCode).toBe('invalid_result');
        expect(legacyValidationResult.stage).toBe('handler');
        expect(legacyValidationResult.error).toBeInstanceOf(CommandSchemaError);
        expect(detailedValidationResult.status).toBe('failed');
        if (detailedValidationResult.status !== 'failed') {
            throw new Error('Expected detailed result validation to fail');
        }
        expect(detailedValidationResult.reasonCode).toBe('invalid_result');
        expect(detailedValidationResult.stage).toBe('post_commit');
        expect(detailedValidationResult.error).toBeInstanceOf(CommandSchemaError);
    });

    it('normalizes completed and intent committed detailed results through result schemas', async () => {
        const service = new CommandService(createTestCommandContext().context);

        service.register({
            id: 'test.completedDetailed',
            resultSchema: z.coerce.number(),
            runDetailed: async () => ({
                status: 'completed',
                value: '42',
                stage: 'handler'
            })
        });
        service.register({
            id: 'test.intentDetailed',
            resultSchema: z.coerce.number(),
            runDetailed: async () => ({
                status: 'intent_committed',
                value: '7',
                stage: 'state_commit',
                pendingStage: 'runtime_effect'
            })
        });
        service.register({
            id: 'test.missingDetailedValue',
            resultSchema: z.string(),
            runDetailed: async () =>
                ({
                    status: 'completed',
                    stage: 'handler'
                }) as any
        });

        await expect(
            service.executeInvocationDetailed({ commandId: 'test.completedDetailed' })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 42
        });
        await expect(
            service.executeInvocationDetailed({ commandId: 'test.intentDetailed' })
        ).resolves.toMatchObject({
            status: 'intent_committed',
            value: 7,
            pendingStage: 'runtime_effect'
        });
        await expect(
            service.executeInvocationDetailed({ commandId: 'test.missingDetailedValue' })
        ).resolves.toMatchObject({
            status: 'failed',
            reasonCode: 'invalid_result'
        });
    });

    it('prefers runDetailed over plain run when both are present', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const bridgeCommand = asDynamicCommandId('test.bridge');
        const legacyRun = vi.fn(() => 'legacy-value');
        const runDetailed = vi.fn(async () => ({
            status: 'completed' as const,
            value: 'detailed-value',
            stage: 'handler' as const
        }));

        service.register({
            id: bridgeCommand,
            run: legacyRun,
            runDetailed
        });

        await expect(
            service.executeInvocationDetailed({ commandId: bridgeCommand })
        ).resolves.toMatchObject({
            status: 'completed',
            value: 'detailed-value'
        });
        expect(legacyRun).not.toHaveBeenCalled();
        expect(runDetailed).toHaveBeenCalledOnce();
    });

    it('returns partial success as a detailed result', async () => {
        const service = new CommandService(createTestCommandContext().context);
        const partialCommand = asDynamicCommandId('test.partialSuccess');
        const partialError = new Error('save state failed');

        service.register({
            id: partialCommand,
            runDetailed: async () => ({
                status: 'partial_success',
                reasonCode: 'partial_success',
                stage: 'post_commit',
                completedSteps: ['platform_effect'],
                error: partialError
            })
        });

        await expect(
            service.executeInvocationDetailed({ commandId: partialCommand })
        ).resolves.toMatchObject({
            status: 'partial_success',
            completedSteps: ['platform_effect']
        });
    });

    it('does not expose legacy direct execution APIs', () => {
        const service = new CommandService(createTestCommandContext().context);

        expect('execute' in service).toBe(false);
        expect('executeCommand' in service).toBe(false);
        expect('executeInvocation' in service).toBe(false);
        expect('canExecuteInvocation' in service).toBe(false);
    });
});
