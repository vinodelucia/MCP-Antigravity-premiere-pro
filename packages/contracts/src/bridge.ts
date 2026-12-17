import { z } from 'zod';

export const BridgeBackendSchema = z.enum(['uxp', 'cep']);
export type BridgeBackend = z.infer<typeof BridgeBackendSchema>;

export const PreferredBackendSchema = z.enum(['auto', 'uxp', 'cep']);
export type PreferredBackend = z.infer<typeof PreferredBackendSchema>;

export const ClientRoleSchema = z.enum(['panel', 'headless']);
export type ClientRole = z.infer<typeof ClientRoleSchema>;

export const CapabilityIdSchema = z.enum([
  'project.read',
  'project.write',
  'sequence.read',
  'sequence.edit',
  'sequence.razor',
  'sequence.snapshot',
  'effects.read',
  'effects.write',
  'keyframes.write',
  'transitions.write',
  'lumetri.write',
  'audio.write',
  'mogrt.write',
  'markers.write',
  'export.premiere',
  'export.ame',
  'playhead.control'
]);
export type CapabilityId = z.infer<typeof CapabilityIdSchema>;

export const ALL_CAPABILITIES: readonly CapabilityId[] = CapabilityIdSchema.options;

export const HandshakePayloadSchema = z.object({
  type: z.literal('hello'),
  backend: BridgeBackendSchema,
  clientRole: ClientRoleSchema.default('panel'),
  extensionVersion: z.string().min(1),
  premiereVersion: z.string().min(1),
  token: z.string().min(1),
  capabilities: z.array(CapabilityIdSchema)
});
export type HandshakePayload = z.infer<typeof HandshakePayloadSchema>;

export const BridgeRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.string().min(1),
  method: z.string().min(1),
  params: z.record(z.unknown()).default({})
});
export type BridgeRequest = z.infer<typeof BridgeRequestSchema>;

export const BridgeErrorCodeSchema = z.enum([
  'CAPABILITY_UNAVAILABLE',
  'NOT_FOUND',
  'INVALID_PARAMS',
  'EXECUTION_ERROR',
  'TIMEOUT',
  'NOT_CONNECTED'
]);
export type BridgeErrorCode = z.infer<typeof BridgeErrorCodeSchema>;

export const BridgeResponseSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.string().min(1),
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: z
    .object({
      code: BridgeErrorCodeSchema,
      message: z.string(),
      details: z.unknown().optional()
    })
    .optional()
});
export type BridgeResponse = z.infer<typeof BridgeResponseSchema>;

export const VerificationStatusSchema = z.enum([
  'verified',
  'committed_unverified',
  'not_applied',
  'failed'
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const MutationResultSchema = z.object({
  status: VerificationStatusSchema,
  backend: z.union([BridgeBackendSchema, z.literal('dry-run'), z.literal('media-worker')]),
  snapshotName: z.string().optional(),
  warnings: z.array(z.string()).default([]),
  verification: z
    .object({
      checked: z.boolean(),
      summary: z.string()
    })
    .optional(),
  data: z.unknown().optional()
});
export type MutationResult = z.infer<typeof MutationResultSchema>;
