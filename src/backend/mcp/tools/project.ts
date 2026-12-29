import { z } from 'zod';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerProjectTools(registry: ToolRegistry): void {
  // 5. project_inspect
  registry.register({
    name: 'project_inspect',
    description:
      'Inspects or searches the active Premiere Pro project: action="tree" returns sequences, bins, media, and proxy status; action="find" searches items by name or media file path.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['tree', 'find']).default('tree'),
      maxDepth: z.number().int().min(1).max(12).default(6),
      query: z.string().default('')
    }),
    handler: async (args, ctx) => {
      if (args.action === 'find') {
        const res = await ctx.hub.call(
          'project.findItems',
          { query: args.query },
          { requiredCapability: 'project.read' }
        );
        return jsonResponse(res, !res.ok);
      }
      const res = await ctx.hub.call(
        'project.inspect',
        { maxDepth: args.maxDepth },
        { requiredCapability: 'project.read' }
      );
      return jsonResponse(res, !res.ok);
    }
  });

  // 6. project_assets
  registry.register({
    name: 'project_assets',
    description:
      'Organizes bins, imports media files/stills, or manages project items (set_label, rename, attach_proxy, move_to_bin).',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum([
        'organize_bins',
        'import_media',
        'set_label',
        'rename',
        'attach_proxy',
        'move_to_bin'
      ]),
      bins: z.array(z.string().min(1)).optional(),
      paths: z.array(z.string().min(1)).optional(),
      targetBin: z.string().optional(),
      suppressUI: z.boolean().default(true),
      importAsNumberedStills: z.boolean().default(false),
      itemName: z.string().optional(),
      nodeId: z.string().optional(),
      colorLabel: z.number().int().min(0).max(15).optional(),
      newName: z.string().optional(),
      proxyPath: z.string().optional(),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      if (args.action === 'organize_bins') {
        if (!args.bins || args.bins.length === 0) {
          return jsonResponse({ error: 'bins array is required when action="organize_bins".' }, true);
        }
        const res = await ctx.safety.mutate(
          'project.organizeBins',
          { bins: args.bins },
          { requiredCapability: 'project.write', dryRun: args.dryRun }
        );
        return jsonResponse(res, res.status === 'failed');
      }
      if (args.action === 'import_media') {
        if (!args.paths || args.paths.length === 0) {
          return jsonResponse({ error: 'paths array is required when action="import_media".' }, true);
        }
        const res = await ctx.safety.mutate(
          'project.importMedia',
          {
            paths: args.paths,
            targetBin: args.targetBin,
            suppressUI: args.suppressUI,
            importAsNumberedStills: args.importAsNumberedStills
          },
          { requiredCapability: 'project.write', dryRun: args.dryRun }
        );
        return jsonResponse(res, res.status === 'failed');
      }

      const res = await ctx.safety.mutate(
        'project.manageAssets',
        {
          action: args.action,
          itemName: args.itemName,
          nodeId: args.nodeId,
          colorLabel: args.colorLabel,
          newName: args.newName,
          proxyPath: args.proxyPath,
          targetBin: args.targetBin
        },
        { requiredCapability: 'project.write', dryRun: args.dryRun }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  // 7. project_export
  registry.register({
    name: 'project_export',
    description:
      'Exports the active or named sequence directly via Premiere Pro or queues a batch job in Adobe Media Encoder.',
    profile: 'core',
    inputSchema: z.object({
      sequenceName: z.string().optional(),
      outputPath: z.string().min(1),
      presetPath: z.string().min(1),
      mode: z.enum(['direct', 'ame']).default('ame'),
      workArea: z.number().int().min(0).max(2).default(0),
      removeUponCompletion: z.boolean().default(true),
      startBatch: z.boolean().default(true),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate('export.render', args, {
        requiredCapability: args.mode === 'ame' ? 'export.ame' : 'export.premiere',
        dryRun: args.dryRun,
        timeoutMs: 120_000
      });
      return jsonResponse(res, res.status === 'failed');
    }
  });
}
