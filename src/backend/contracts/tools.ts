import { z } from 'zod';

export const InterpolationTypeSchema = z.enum([
  'linear',
  'bezier',
  'hold',
  'ease_in',
  'ease_out',
  'ease_in_out'
]);
export type InterpolationType = z.infer<typeof InterpolationTypeSchema>;

export const AspectRatioPresetSchema = z.enum(['16:9', '9:16', '1:1', '4:5']);
export type AspectRatioPreset = z.infer<typeof AspectRatioPresetSchema>;

export const CaptionStyleSchema = z.enum([
  'hormozi_pop',
  'karaoke_highlight',
  'box_bounce',
  'minimal_editorial',
  'cinema_fade'
]);
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

export const ToolProfileSchema = z.enum(['core', 'standard', 'full']);
export type ToolProfile = z.infer<typeof ToolProfileSchema>;

export const KeyframePointSchema = z.object({
  timeSec: z.number().min(0),
  value: z.union([z.number(), z.array(z.number()), z.boolean(), z.string()]),
  interpolation: InterpolationTypeSchema.default('bezier')
});
export type KeyframePoint = z.infer<typeof KeyframePointSchema>;

export const TimeRangeSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0)
});
export type TimeRange = z.infer<typeof TimeRangeSchema>;

export const LumetriSettingsSchema = z.object({
  exposure: z.number().min(-5).max(5).optional(),
  contrast: z.number().min(-100).max(100).optional(),
  highlights: z.number().min(-100).max(100).optional(),
  shadows: z.number().min(-100).max(100).optional(),
  whites: z.number().min(-100).max(100).optional(),
  blacks: z.number().min(-100).max(100).optional(),
  temperature: z.number().min(-100).max(100).optional(),
  tint: z.number().min(-100).max(100).optional(),
  saturation: z.number().min(0).max(200).optional(),
  vibrance: z.number().min(-100).max(100).optional(),
  lutPath: z.string().optional()
});
export type LumetriSettings = z.infer<typeof LumetriSettingsSchema>;

export const TimelineEditOpSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('razor'),
    timeSec: z.number().min(0),
    trackType: z.enum(['video', 'audio', 'both']).default('both'),
    trackIndex: z.number().int().min(0).optional()
  }),
  z.object({
    action: z.literal('ripple_delete'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0),
    alignToVideo: z.boolean().default(true)
  }),
  z.object({
    action: z.literal('remove'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0)
  }),
  z.object({
    action: z.literal('trim'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0),
    startSec: z.number().min(0).optional(),
    endSec: z.number().min(0).optional(),
    inPointSec: z.number().min(0).optional(),
    outPointSec: z.number().min(0).optional()
  }),
  z.object({
    action: z.literal('move'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0),
    deltaSec: z.number()
  }),
  z.object({
    action: z.literal('enable'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0),
    enabled: z.boolean()
  }),
  z.object({
    action: z.literal('speed'),
    trackType: z.enum(['video', 'audio']).default('video'),
    trackIndex: z.number().int().min(0),
    clipIndex: z.number().int().min(0),
    speedPercent: z.number().min(1).max(10000)
  }),
  z.object({
    action: z.literal('batch_keep_ranges'),
    keepRanges: z.array(TimeRangeSchema).min(1),
    ripple: z.boolean().default(true)
  })
]);
export type TimelineEditOp = z.infer<typeof TimelineEditOpSchema>;

export const MacroDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  steps: z.array(
    z.object({
      tool: z.string().min(1),
      args: z.record(z.unknown()).default({})
    })
  ),
  createdAt: z.string(),
  builtIn: z.boolean().default(false)
});
export type MacroDefinition = z.infer<typeof MacroDefinitionSchema>;

export const CaptionVisualConfigSchema = z.object({
  fontName: z.string().min(1).optional(),
  fontSize: z.number().int().min(20).max(160).optional(),
  primaryColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
  highlightColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
  outlineColorHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
  marginV: z.number().int().min(10).max(800).optional(),
  maxWordsPerLine: z.number().int().min(1).max(10).optional()
});
export type CaptionVisualConfig = z.infer<typeof CaptionVisualConfigSchema>;

export const EditingDefaultsSchema = z.object({
  minSilenceSec: z.number().min(0.1).max(5).optional(),
  silenceThresholdDb: z.number().min(-70).max(-5).optional(),
  autoZoomPattern: z.enum(['punch_in_out', 'alternating_cuts', 'slow_push']).optional(),
  autoZoomIntervalSec: z.number().min(2).max(60).optional(),
  autoZoomBoostPct: z.number().min(2).max(50).optional(),
  brollIntervalSec: z.number().min(3).max(30).optional(),
  brollDirs: z.array(z.string()).optional(),
  sfxDirs: z.array(z.string()).optional(),
  sfxGainDb: z.number().min(-48).max(6).optional()
});
export type EditingDefaults = z.infer<typeof EditingDefaultsSchema>;

export const BrandKitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  targetAspect: AspectRatioPresetSchema.default('9:16'),
  captionStyle: CaptionStyleSchema.default('hormozi_pop'),
  autoEmoji: z.boolean().default(true),
  uppercase: z.boolean().default(true),
  targetLufs: z.number().min(-30).max(-6).default(-14),
  bins: z
    .array(z.string())
    .default(['01_RAW', '02_AUDIO', '03_BROLL', '04_GRAPHICS', '05_SEQUENCES', 'Backups', '99_EXPORTS']),
  lumetri: LumetriSettingsSchema.optional(),
  glossary: z.array(z.string()).default([]),
  captionConfig: CaptionVisualConfigSchema.optional(),
  editingDefaults: EditingDefaultsSchema.optional(),
  exportNotes: z.string().optional(),
  builtIn: z.boolean().default(false)
});
export type BrandKit = z.infer<typeof BrandKitSchema>;

export const StyleRuleSchema = z.object({
  id: z.string().min(1),
  category: z.enum(['pacing', 'zoom', 'broll', 'audio', 'color', 'captions', 'narrative']),
  rule: z.string().min(1),
  reason: z.string().optional(),
  weight: z.number().min(0.1).max(10).default(1),
  source: z.enum(['dna', 'diff', 'user']),
  updatedAt: z.string()
});
export type StyleRule = z.infer<typeof StyleRuleSchema>;

export const StyleProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  format: z.enum(['youtube', 'reels', 'podcast', 'vsl', 'general']).default('general'),
  samplesAnalyzed: z.number().int().min(0).default(0),
  diffSessionsLearned: z.number().int().min(0).default(0),
  confidence: z.number().min(0).max(1).default(0),
  pacing: z.object({
    avgClipDurationSec: z.number().min(0).default(0),
    hookAvgClipDurationSec: z.number().min(0).default(0),
    estimatedCutPaddingSec: z.number().min(0).default(0.08),
    minSilenceCutSec: z.number().min(0).default(0.45),
    removedFillerRatio: z.number().min(0).max(1).default(0),
    pullsOpeningHook: z.boolean().default(false)
  }),
  motion: z.object({
    preferredZoomPattern: z.enum(['punch_in_out', 'alternating_cuts', 'slow_push', 'static']).default('punch_in_out'),
    avgZoomBoostPct: z.number().min(0).max(100).default(0),
    zoomFrequencySec: z.number().min(0).default(0),
    usesKeyframedScale: z.boolean().default(false)
  }),
  broll: z.object({
    usesBroll: z.boolean().default(false),
    brollFrequencySec: z.number().min(0).default(0),
    avgBrollDurationSec: z.number().min(0).default(0),
    brollCoveragePct: z.number().min(0).max(100).default(0)
  }),
  audio: z.object({
    voiceAvgGainDb: z.number().default(0),
    musicAvgGainDb: z.number().nullable().default(null),
    musicUsesDucking: z.boolean().default(false),
    sfxAvgGainDb: z.number().nullable().default(null),
    sfxFrequencySec: z.number().nullable().default(null)
  }),
  color: z.object({
    lumetriAvg: LumetriSettingsSchema.optional()
  }),
  learnedRules: z.array(StyleRuleSchema).default([]),
  history: z
    .array(
      z.object({
        timestamp: z.string(),
        kind: z.enum(['extract_dna', 'learn_from_diff', 'record_rule']),
        sequenceName: z.string(),
        summary: z.string()
      })
    )
    .default([]),
  updatedAt: z.string(),
  builtIn: z.boolean().default(false)
});
export type StyleProfile = z.infer<typeof StyleProfileSchema>;
