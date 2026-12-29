#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createPremiereStudioContext } from './server.js';

async function main(): Promise<void> {
  const { server, ctx, profile } = createPremiereStudioContext();
  const { port } = await ctx.hub.start();
  process.stderr.write(
    `[premiere-pro-studio] MCP server v4.0 ready (tools=${ctx.registry.list(profile).length}, profile=${profile}, bridgePort=${port})\n`
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async (): Promise<void> => {
    await ctx.media.stop();
    await ctx.hub.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.stdin.on('close', () => void shutdown());
}

main().catch((err) => {
  process.stderr.write(`[premiere-pro-studio] Fatal error: ${String(err)}\n`);
  process.exit(1);
});
