import type { BridgeHub } from '@premiere-studio/bridge-hub';
import type { ToolProfile } from '@premiere-studio/contracts';
import type { z } from 'zod';
import type { BrandKitStore } from './brand-kits.js';
import type { MacroStore } from './macros.js';
import type { MediaWorkerClient } from './media-client.js';
import type { SafetyGuard } from './safety.js';
import type { StyleProfileStore } from './style-profiles.js';
import { zodToJsonSchema } from './zod-schema.js';

export type McpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface McpToolResponse {
  content: McpContentBlock[];
  isError?: boolean;
}

export interface ServerContext {
  hub: BridgeHub;
  media: MediaWorkerClient;
  safety: SafetyGuard;
  macros: MacroStore;
  brandKits: BrandKitStore;
  styleProfiles: StyleProfileStore;
  registry: ToolRegistry;
}

export interface ToolDefinition<T extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  profile: ToolProfile;
  inputSchema: T;
  handler: (args: z.infer<T>, ctx: ServerContext) => Promise<McpToolResponse>;
}

const PROFILE_RANK: Record<ToolProfile, number> = {
  core: 0,
  standard: 1,
  full: 2
};

export function jsonResponse(payload: unknown, isError = false): McpToolResponse {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {})
  };
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  register<T extends z.ZodTypeAny>(def: ToolDefinition<T>): void {
    this.tools.set(def.name, def as unknown as ToolDefinition);
  }

  list(profile: ToolProfile = 'full'): Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }> {
    const maxRank = PROFILE_RANK[profile];
    return Array.from(this.tools.values())
      .filter((t) => PROFILE_RANK[t.profile] <= maxRank)
      .map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: zodToJsonSchema(t.inputSchema)
      }));
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  async invoke(name: string, rawArgs: unknown, ctx: ServerContext): Promise<McpToolResponse> {
    const tool = this.tools.get(name);
    if (!tool) {
      return jsonResponse({ error: `Unknown tool: ${name}` }, true);
    }
    const parsed = tool.inputSchema.safeParse(rawArgs ?? {});
    if (!parsed.success) {
      return jsonResponse(
        { error: 'Invalid tool arguments', issues: parsed.error.issues },
        true
      );
    }
    try {
      return await tool.handler(parsed.data, ctx);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : String(err) },
        true
      );
    }
  }
}
