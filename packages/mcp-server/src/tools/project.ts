import { z } from 'zod';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerProjectTools(registry: ToolRegistry): void {
  registry.register({
    name: 'project_inspect',
    description: 'Inspects the active Premiere Pro project: name, path, sequences, bins, media items, and proxy status.',
    profile: 'core',
    inputSchema: z.object({
      maxDepth: z.number().int().min(1).max(12).default(6)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.hub.call(
        'project.inspect',
        { maxDepth: args.maxDepth },
        { requiredCapability: 'project.read' }
      );
      return jsonResponse(res, !res.ok);
    }
  });

  registry.register({
    name: 'project_find_items',
    description: 'Searches project items and bins by name or media file path.',
    profile: 'standard',
    inputSchema: z.object({
      query: z.string().default('')
    }),
    handler: async (args, ctx) => {
      const res = await ctx.hub.call(
        'project.findItems',
        { query: args.query },
        { requiredCapability: 'project.read' }
      );
      return jsonResponse(res, !res.ok);
    }
  });

  registry.register({
    name: 'project_organize_bins',
    description: 'Creates nested bin folder hierarchies in the active Premiere Pro project (e.g., 01_RAW, 02_AUDIO).',
    profile: 'standard',
    inputSchema: z.object({
      bins: z.array(z.string().min(1)).min(1),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate(
        'project.organizeBins',
        { bins: args.bins },
        { requiredCapability: 'project.write', dryRun: args.dryRun }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'project_import_media',
    description: 'Imports local media files or image sequences into a specified project bin.',
    profile: 'core',
    inputSchema: z.object({
      paths: z.array(z.string().min(1)).min(1),
      targetBin: z.string().optional(),
      suppressUI: z.boolean().default(true),
      importAsNumberedStills: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate(
        'project.importMedia',
        args,
        { requiredCapability: 'project.write' }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'project_manage_assets',
    description: 'Renames project items, changes color labels, moves items into bins, or attaches proxy media.',
    profile: 'standard',
    inputSchema: z.object({
      action: z.enum(['set_label', 'rename', 'attach_proxy', 'move_to_bin']),
      itemName: z.string().optional(),
      nodeId: z.string().optional(),
      colorLabel: z.number().int().min(0).max(15).optional(),
      newName: z.string().optional(),
      proxyPath: z.string().optional(),
      targetBin: z.string().optional()
    }),
    handler: async (args, ctx) => {
      const res = await ctx.safety.mutate(
        'project.manageAssets',
        args,
        { requiredCapability: 'project.write' }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });

  registry.register({
    name: 'project_export',
    description: 'Exports the active or named sequence directly via Premiere Pro or queues a batch job in Adobe Media Encoder.',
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
      const res = await ctx.safety.mutate(
        'export.render',
        args,
        {
          requiredCapability: args.mode === 'ame' ? 'export.ame' : 'export.premiere',
          dryRun: args.dryRun,
          timeoutMs: 120_000
        }
      );
      return jsonResponse(res, res.status === 'failed');
    }
  });
}
