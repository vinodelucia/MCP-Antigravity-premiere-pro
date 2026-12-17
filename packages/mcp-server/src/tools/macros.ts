import { z } from 'zod';
import {
  AspectRatioPresetSchema,
  CaptionStyleSchema,
  CaptionVisualConfigSchema,
  EditingDefaultsSchema,
  LumetriSettingsSchema
} from '@premiere-studio/contracts';
import { jsonResponse, type ToolRegistry } from '../registry.js';

export function registerMacroTools(registry: ToolRegistry): void {
  registry.register({
    name: 'macro_manage',
    description: 'Lists, saves, or deletes reusable editing workflow macros stored locally.',
    profile: 'standard',
    inputSchema: z.object({
      action: z.enum(['list', 'save', 'delete']).default('list'),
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
        .optional()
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
      if (!args.id) {
        return jsonResponse({ error: 'id is required to delete a macro.' }, true);
      }
      return jsonResponse({ deleted: ctx.macros.delete(args.id), id: args.id });
    }
  });

  registry.register({
    name: 'macro_run',
    description: 'Executes a saved or built-in editing macro step by step, with optional dryRun preview.',
    profile: 'standard',
    inputSchema: z.object({
      id: z.string().min(1),
      dryRun: z.boolean().default(false)
    }),
    handler: async (args, ctx) => {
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

  registry.register({
    name: 'brand_kit_manage',
    description:
      'Manages portable Git-ready Brand Kits (caption style, target aspect ratio, target LUFS, bin structure, Lumetri defaults) and optionally applies bins/Lumetri to the active project.',
    profile: 'core',
    inputSchema: z.object({
      action: z.enum(['list', 'get', 'save', 'delete', 'apply_bins']).default('list'),
      id: z.string().optional(),
      name: z.string().optional(),
      description: z.string().optional(),
      targetAspect: AspectRatioPresetSchema.optional(),
      captionStyle: CaptionStyleSchema.optional(),
      autoEmoji: z.boolean().optional(),
      uppercase: z.boolean().optional(),
      targetLufs: z.number().min(-30).max(-6).optional(),
      bins: z.array(z.string()).optional(),
      lumetri: LumetriSettingsSchema.optional(),
      glossary: z.array(z.string()).optional(),
      captionConfig: CaptionVisualConfigSchema.optional(),
      editingDefaults: EditingDefaultsSchema.optional(),
      exportNotes: z.string().optional(),
      scope: z.enum(['local', 'repo']).default('local')
    }),
    handler: async (args, ctx) => {
      if (args.action === 'list') {
        return jsonResponse({ brandKits: ctx.brandKits.list() });
      }
      if (args.action === 'get') {
        if (!args.id) return jsonResponse({ error: 'id is required.' }, true);
        const kit = ctx.brandKits.get(args.id);
        return kit ? jsonResponse({ brandKit: kit }) : jsonResponse({ error: `Brand kit not found: ${args.id}` }, true);
      }
      if (args.action === 'save') {
        if (!args.id || !args.name) {
          return jsonResponse({ error: 'id and name are required to save a brand kit.' }, true);
        }
        const saved = ctx.brandKits.save(
          {
            id: args.id,
            name: args.name,
            description: args.description ?? '',
            targetAspect: args.targetAspect ?? '9:16',
            captionStyle: args.captionStyle ?? 'hormozi_pop',
            autoEmoji: args.autoEmoji ?? true,
            uppercase: args.uppercase ?? true,
            targetLufs: args.targetLufs ?? -14,
            bins: args.bins ?? ['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS'],
            lumetri: args.lumetri,
            glossary: args.glossary ?? [],
            captionConfig: args.captionConfig,
            editingDefaults: args.editingDefaults,
            exportNotes: args.exportNotes
          },
          args.scope
        );
        return jsonResponse({ saved });
      }
      if (args.action === 'delete') {
        if (!args.id) return jsonResponse({ error: 'id is required.' }, true);
        return jsonResponse({ deleted: ctx.brandKits.delete(args.id), id: args.id });
      }
      // apply_bins
      if (!args.id) return jsonResponse({ error: 'id is required to apply_bins.' }, true);
      const kit = ctx.brandKits.get(args.id);
      if (!kit) return jsonResponse({ error: `Brand kit not found: ${args.id}` }, true);
      const binRes = await ctx.safety.mutate(
        'project.organizeBins',
        { bins: kit.bins },
        { requiredCapability: 'project.write' }
      );
      return jsonResponse({ brandKit: kit, binMutation: binRes }, binRes.status === 'failed');
    }
  });
}
