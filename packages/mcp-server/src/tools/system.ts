import { z } from 'zod';
import { PreferredBackendSchema } from '@premiere-studio/contracts';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerSystemTools(registry: ToolRegistry): void {
  registry.register({
    name: 'premiere_status',
    description:
      'Checks connection status of UXP/CEP Premiere Pro bridges, active project/sequence, and Python CUDA/FFmpeg Media Worker health.',
    profile: 'core',
    inputSchema: z.object({
      includeMediaWorker: z.boolean().default(true)
    }),
    handler: async (args, ctx) => {
      const sessions = ctx.hub.router.listSessions();
      let sessionState: unknown = null;
      if (sessions.length === 0) {
        sessionState = ctx.hub.ensureSessionFile();
      }
      const infoRes =
        sessions.length > 0
          ? await ctx.hub.call('system.info', {}, { timeoutMs: 5000 })
          : null;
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

  registry.register({
    name: 'premiere_list_capabilities',
    description:
      'Lists all dynamically negotiated Premiere Pro capabilities across connected UXP and CEP bridges.',
    profile: 'standard',
    inputSchema: z.object({}),
    handler: async (_args, ctx) => {
      return jsonResponse({
        capabilities: ctx.hub.router.getAggregatedCapabilities(),
        sessions: ctx.hub.router.listSessions()
      });
    }
  });

  registry.register({
    name: 'premiere_snapshot_sequence',
    description:
      'Creates a timestamped backup clone of the active or named Premiere Pro sequence inside the "Backups" bin.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      newName: z.string().optional(),
      targetBin: z.string().default('Backups')
    }),
    handler: async (args, ctx) => {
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

  registry.register({
    name: 'system_hardware_profile',
    description:
      'Detects the host Windows machine hardware profile (CPU, RAM, NVIDIA GPU/VRAM, CUDA readiness, FFmpeg encoders) and recommends optimal local Whisper/Reframe settings.',
    profile: 'core',
    inputSchema: z.object({}),
    handler: async (_args, ctx) => {
      const profile = await ctx.media.call('system.hardware_profile', {}, 15_000);
      return jsonResponse(profile);
    }
  });

  registry.register({
    name: 'estimate_job_cost',
    description:
      'Evaluates whether a task can run cheaply on Hydrogen Low + local hardware or if it requires user approval to escalate to a stronger model / heavy local compute.',
    profile: 'core',
    inputSchema: z.object({
      taskType: z.string().min(1),
      durationSec: z.number().min(0).default(0),
      clipCount: z.number().int().min(1).default(1),
      currentModel: z.string().default('Hydrogen Low')
    }),
    handler: async (args, ctx) => {
      const estimate = await ctx.media.call('system.estimate_job', args, 15_000);
      return jsonResponse(estimate);
    }
  });

  registry.register({
    name: 'premiere_execute_batch',
    description:
      'Executes multiple Premiere Pro bridge actions in sequence under a single automatic sequence backup and optional dryRun preview.',
    profile: 'standard',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      autoBackup: z.boolean().default(true),
      dryRun: z.boolean().default(false),
      preferredBackend: PreferredBackendSchema.default('auto'),
      steps: z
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
          plannedSteps: args.steps
        });
      }
      const snapshotName = args.autoBackup
        ? await ctx.safety.createSnapshot(args.sequenceName)
        : undefined;

      const results = [];
      for (const step of args.steps) {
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
}
