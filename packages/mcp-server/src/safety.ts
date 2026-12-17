import type { BridgeHub } from '@premiere-studio/bridge-hub';
import type { CapabilityId, MutationResult, PreferredBackend } from '@premiere-studio/contracts';

export interface SafeMutateOptions {
  sequenceName?: string;
  autoBackup?: boolean;
  dryRun?: boolean;
  dryRunSummary?: string;
  dryRunPlan?: unknown;
  requiredCapability?: CapabilityId;
  preferredBackend?: PreferredBackend;
  timeoutMs?: number;
  verifySummary?: string;
}

export class SafetyGuard {
  constructor(private readonly hub: BridgeHub) {}

  async createSnapshot(sequenceName?: string, targetBin = 'Backups'): Promise<string | undefined> {
    const res = await this.hub.call(
      'sequence.createOrClone',
      {
        action: 'clone',
        sequenceName,
        targetBin,
        isBackup: true,
        activate: false
      },
      {
        requiredCapability: 'sequence.snapshot',
        mutating: true
      }
    );
    if (res.ok && typeof res.data === 'object' && res.data !== null) {
      return (res.data as { name?: string }).name;
    }
    return undefined;
  }

  async mutate(
    method: string,
    params: Record<string, unknown>,
    options: SafeMutateOptions = {}
  ): Promise<MutationResult> {
    if (options.dryRun) {
      return {
        status: 'not_applied',
        backend: 'dry-run',
        warnings: [],
        verification: {
          checked: false,
          summary: options.dryRunSummary ?? `Dry-run preview for ${method}`
        },
        data: options.dryRunPlan ?? { method, params }
      };
    }

    const warnings: string[] = [];
    let snapshotName: string | undefined;

    if (options.autoBackup) {
      snapshotName = await this.createSnapshot(options.sequenceName);
      if (!snapshotName) {
        warnings.push('Auto-backup snapshot could not be created before mutation.');
      }
    }

    const res = await this.hub.call(method, params, {
      requiredCapability: options.requiredCapability,
      preferredBackend: options.preferredBackend,
      mutating: true,
      timeoutMs: options.timeoutMs
    });

    if (!res.ok) {
      return {
        status: res.status,
        backend: res.backend ?? 'cep',
        snapshotName,
        warnings,
        verification: {
          checked: false,
          summary: res.error?.message ?? `Failed executing ${method}`
        },
        data: res.error
      };
    }

    return {
      status: 'verified',
      backend: res.backend ?? 'cep',
      snapshotName,
      warnings,
      verification: {
        checked: true,
        summary: options.verifySummary ?? `${method} applied and acknowledged by ${res.backend}`
      },
      data: res.data
    };
  }
}
