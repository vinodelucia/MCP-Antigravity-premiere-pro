import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BrandKitStore } from '../../database/brand-kit-store.js';
import { MacroStore } from '../../database/macro-store.js';
import { StyleProfileStore } from '../../database/style-profile-store.js';
import { BridgeHub } from '../bridge/hub.js';
import { SafetyGuard } from '../bridge/safety.js';
import { ToolProfileSchema, type ToolProfile } from '../contracts/tools.js';
import { MediaWorkerClient } from './media-client.js';
import { ToolRegistry, type ServerContext } from './registry.js';
import { registerAiEditTools } from './tools/ai-edit.js';
import { registerAiMetaTools } from './tools/ai-meta.js';
import { registerAiSocialTools } from './tools/ai-social.js';
import { registerMediaFxTools } from './tools/media-fx.js';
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

  // Exactly 26 cohesive super-tools (100% parity with v3.1 52 tools)
  registerSystemTools(registry); // 4
  registerProjectTools(registry); // 3
  registerTimelineTools(registry); // 5
  registerMediaFxTools(registry); // 5
  registerAiEditTools(registry); // 4
  registerAiSocialTools(registry); // 3
  registerAiMetaTools(registry); // 2

  const rawProfile = options.profile ?? process.env.PREMIERE_TOOL_PROFILE ?? 'full';
  const parsedProfile = ToolProfileSchema.safeParse(rawProfile);
  const profile: ToolProfile = parsedProfile.success ? parsedProfile.data : 'full';

  const ctx: ServerContext = { hub, media, safety, macros, brandKits, styleProfiles, registry };

  const server = new Server(
    {
      name: 'premiere-pro-studio',
      version: '4.2.0'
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
