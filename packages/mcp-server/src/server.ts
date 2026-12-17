import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BridgeHub } from '@premiere-studio/bridge-hub';
import { ToolProfileSchema, type ToolProfile } from '@premiere-studio/contracts';
import { BrandKitStore } from './brand-kits.js';
import { MacroStore } from './macros.js';
import { MediaWorkerClient } from './media-client.js';
import { ToolRegistry, type ServerContext } from './registry.js';
import { SafetyGuard } from './safety.js';
import { StyleProfileStore } from './style-profiles.js';
import { registerAiAutocutTools } from './tools/ai-autocut.js';
import { registerColorAudioTools } from './tools/color-audio.js';
import { registerEffectsTools } from './tools/effects.js';
import { registerMacroTools } from './tools/macros.js';
import { registerProjectTools } from './tools/project.js';
import { registerSystemTools } from './tools/system.js';
import { registerTimelineTools } from './tools/timeline.js';

export interface CreateStudioOptions {
  hub?: BridgeHub;
  media?: MediaWorkerClient;
  macros?: MacroStore;
  brandKits?: BrandKitStore;
  styleProfiles?: StyleProfileStore;
  profile?: ToolProfile;
}

export function createPremiereStudioContext(options: CreateStudioOptions = {}): {
  server: Server;
  ctx: ServerContext;
  profile: ToolProfile;
} {
  const hub = options.hub ?? new BridgeHub();
  const media = options.media ?? new MediaWorkerClient();
  const macros = options.macros ?? new MacroStore();
  const brandKits = options.brandKits ?? new BrandKitStore();
  const styleProfiles = options.styleProfiles ?? new StyleProfileStore();
  const safety = new SafetyGuard(hub);
  const registry = new ToolRegistry();

  registerSystemTools(registry);
  registerProjectTools(registry);
  registerTimelineTools(registry);
  registerEffectsTools(registry);
  registerColorAudioTools(registry);
  registerAiAutocutTools(registry);
  registerMacroTools(registry);

  const rawProfile = options.profile ?? process.env.PREMIERE_TOOL_PROFILE ?? 'full';
  const parsedProfile = ToolProfileSchema.safeParse(rawProfile);
  const profile: ToolProfile = parsedProfile.success ? parsedProfile.data : 'full';

  const ctx: ServerContext = { hub, media, safety, macros, brandKits, styleProfiles, registry };

  const server = new Server(
    {
      name: 'premiere-pro-studio',
      version: '3.1.0'
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: registry.list(profile)
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const res = await registry.invoke(request.params.name, request.params.arguments, ctx);
    return {
      content: res.content,
      isError: res.isError
    };
  });

  return { server, ctx, profile };
}
