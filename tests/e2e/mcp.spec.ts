import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { baseEnv } from './env';

// The "Inside Claude" path: `claude mcp add lore -- npm --prefix <lore> run mcp`.
// Spawns exactly that command over stdio and talks to it like a client would.
// Runs after the self-hosted specs, so the instance has an owner and a brand.

const ROOT = resolve(__dirname, '../..');

test('MCP server answers initialize, lists its tools and reads a brand', async () => {
  const transport = new StdioClientTransport({
    command: 'npm',
    args: ['--prefix', ROOT, 'run', 'mcp'],
    env: { ...process.env, ...baseEnv() } as Record<string, string>,
    stderr: 'pipe',
  });
  // npm prints its "> lore@0.1.0 mcp" banner on stdout before the server starts.
  // The SDK skips lines that are not JSON-RPC and reports each one here.
  const noise: string[] = [];
  transport.onerror = (err) => { noise.push(err.message); };

  const client = new Client({ name: 'lore-e2e', version: '1.0.0' });
  try {
    await client.connect(transport);
    expect(client.getServerVersion()).toMatchObject({ name: 'lore' });

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['generate_post', 'get_voice', 'list_brands', 'list_drafts', 'save_idea']);

    const brands = await client.callTool({ name: 'list_brands', arguments: {} });
    const brandsText = (brands.content as Array<{ type: string; text: string }>)[0].text;
    expect(brandsText).toContain('Robin Park');
    expect(brandsText).toContain('[active]');

    const voice = await client.callTool({ name: 'get_voice', arguments: {} });
    const voiceText = (voice.content as Array<{ type: string; text: string }>)[0].text;
    expect(voiceText).toContain('Brand: Robin Park');
    expect(voiceText).toContain('Open on the sharper second line');
  } finally {
    await client.close();
  }
});
