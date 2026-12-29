import { z } from 'zod';
import { PreferredBackendSchema } from '../../contracts/bridge.js';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerSystemTools(registry: ToolRegistry): void {
  // 1. premiere_session
  registry.register({
    name: 'premiere_session',
    description:
      'Session, capability, hardware & FinOps hub: action="status" checks UXP/CEP bridges + Premiere + Python worker; "capabilities" lists negotiated capabilities; "hardware_profile" inspects CPU/RAM/GPU/NVENC; "estimate_cost" checks model/compute escalation before heavy jobs.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['status', 'capabilities', 'hardware_profile', 'estimate_cost']).default('status'),
      includeMediaWorker: z.boolean().default(true),
      taskType: z.string().optional(),
      durationSec: z.number().min(0).default(0),
      clipCount: z.number().int().min(1).default(1),
      currentModel: z.string().default('Hydrogen Low')
    }),
    handler: async (args, ctx) => {
      if (args.action === 'capabilities') {
        return jsonResponse({
          capabilities: ctx.hub.router.getAggregatedCapabilities(),
          sessions: ctx.hub.router.listSessions()
        });
      }
      if (args.action === 'hardware_profile') {
        const profile = await ctx.media.call('system.hardware_profile', {}, 15_000);
        return jsonResponse(profile);
      }
      if (args.action === 'estimate_cost') {
        if (!args.taskType) {
          return jsonResponse({ error: 'taskType is required when action="estimate_cost".' }, true);
        }
        const estimate = await ctx.media.call(
          'system.estimate_job',
          {
            taskType: args.taskType,
            durationSec: args.durationSec,
            clipCount: args.clipCount,
            currentModel: args.currentModel
          },
          15_000
        );
        return jsonResponse(estimate);
      }

      // action === 'status'
      const sessions = ctx.hub.router.listSessions();
      let sessionState: unknown = null;
      if (sessions.length === 0) {
        sessionState = ctx.hub.ensureSessionFile();
      }
      const infoRes =
        sessions.length > 0 ? await ctx.hub.call('system.info', {}, { timeoutMs: 5000 }) : null;
      let mediaHealth: unknown = null;
      if (args.includeMediaWorker) {
        try {
          mediaHealth = await ctx.media.call('system.health', {}, 8000);
        } catch (err) {
          mediaHealth = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      }
      return jsonResponse({
        hubPort: ctx.hub.getPort(),
        hubPid: process.pid,
        sessionFile: sessionState,
        connectedBridges: sessions,
        premiereInfo: infoRes?.ok ? infoRes.data : null,
        mediaWorker: mediaHealth
      });
    }
  });

  // 2. premiere_backup
  registry.register({
    name: 'premiere_backup',
    description:
      'Manages sequence safety backups in the "Backups" bin: action="snapshot" clones with timestamp keeping original active; "list" lists available backups; "restore" opens or clones-and-opens a chosen backup.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['snapshot', 'list', 'restore']).default('snapshot'),
      sequenceName: z.string().optional(),
      newName: z.string().optional(),
      targetBin: z.string().default('Backups'),
      backupName: z.string().optional(),
      restoreMode: z.enum(['open', 'clone_and_open']).default('open')
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list') {
        const res = await ctx.hub.call('backups.list', {}, { requiredCapability: 'project.read' });
        return jsonResponse(res, !res.ok);
      }
      if (args.action === 'restore') {
        if (!args.backupName) {
          return jsonResponse({ error: 'backupName is required when action="restore".' }, true);
        }
        const res = await ctx.safety.mutate(
          'backups.restore',
          {
            backupName: args.backupName,
            mode: args.restoreMode
          },
          { requiredCapability: 'sequence.snapshot', autoBackup: false }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      const res = await ctx.safety.mutate(
        'sequence.createOrClone',
        {
          action: 'clone',
          sequenceName: args.sequenceName,
          newName: args.newName,
          targetBin: args.targetBin,
          isBackup: true,
          activate: false
        },
        { requiredCapability: 'sequence.snapshot', autoBackup: false }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 3. premiere_batch
  registry.register({
    name: 'premiere_batch',
    description:
      'Executes multiple Premiere Pro bridge RPC calls in sequence under a single automatic sequence backup in "Backups" and optional dryRun preview.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false),
      preferredBackend: PreferredBackendSchema.default('auto'),
      calls: z
        .array(
          z.object({
            method: z.string().min(1),
            params: z.record(z.unknown()).default({})
          })
        )
        .min(1)
    }),
    handler: async (args, ctx) => {
      if (args.dryRun) {
        return jsonResponse({
          status: 'not_applied',
          backend: 'dry-run',
          plannedCalls: args.calls
        });
      }
      const snapshotName = args.autoBackup
        ? await ctx.safety.createSnapshot(args.sequenceName)
        : undefined;

      const results = [];
      for (const step of args.calls) {
        const res = await ctx.hub.call(step.method, step.params, {
          preferredBackend: args.preferredBackend,
          mutating: true
        });
        results.push({ method: step.method, ...res });
        if (!res.ok) {
          return jsonResponse(
            {
              status: res.status,
              snapshotName,
              completedSteps: results.length - 1,
              results
            },
            true
          );
        }
      }

      return jsonResponse({
        status: 'verified',
        snapshotName,
        completedSteps: results.length,
        results
      });
    }
  });

  // 4. premiere_macro
  registry.register({
    name: 'premiere_macro',
    description:
      'Lists, saves, deletes, or runs reusable editing workflow macros stored locally (action="list" | "save" | "delete" | "run").',
    profile: 'standard',
    inputSchema: z.object({
      action: z.enum(['list', 'save', 'delete', 'run']).default('list'),
      id: z.string().optional(),
      name: z.string().optional(),
      description: z.string().optional(),
      steps: z
        .array(
          z.object({
            tool: z.string().min(1),
            args: z.record(z.unknown()).default({})
          })
        )
        .optional(),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list') {
        return jsonResponse({ macros: ctx.macros.list() });
      }
      if (args.action === 'save') {
        if (!args.id || !args.name || !args.steps) {
          return jsonResponse({ error: 'id, name, and steps are required to save a macro.' }, true);
        }
        const saved = ctx.macros.save({
          id: args.id,
          name: args.name,
          description: args.description ?? '',
          steps: args.steps
        });
        return jsonResponse({ saved });
      }
      if (args.action === 'delete') {
        if (!args.id) {
          return jsonResponse({ error: 'id is required to delete a macro.' }, true);
        }
        return jsonResponse({ deleted: ctx.macros.delete(args.id), id: args.id });
      }

      // action === 'run'
      if (!args.id) {
        return jsonResponse({ error: 'id is required when action="run".' }, true);
      }
      const macro = ctx.macros.get(args.id);
      if (!macro) {
        return jsonResponse({ error: `Macro not found: ${args.id}` }, true);
      }
      if (args.dryRun) {
        return jsonResponse({ status: 'not_applied', backend: 'dry-run', macro });
      }
      const stepOutputs = [];
      for (const step of macro.steps) {
        const res = await ctx.registry.invoke(step.tool, step.args, ctx);
        stepOutputs.push({ tool: step.tool, isError: Boolean(res.isError), content: res.content });
        if (res.isError) {
          return jsonResponse({ status: 'failed', macroId: macro.id, stepOutputs }, true);
        }
      }
      return jsonResponse({ status: 'verified', macroId: macro.id, stepOutputs });
    }
  });
}
