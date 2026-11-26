import postgres from 'postgres';

// Optional proven-hook library. Point HOOK_LIBRARY_DATABASE_URL at any Postgres with a
// `hook_library` table (hook_text, hook_type, viral_multiplier) and every draft gets a handful of
// opening lines from the brand's own tracked sources that beat their author's baseline, as
// shape references. Unset = no-op.
//
// The pool is filtered hard because raw scraped hooks are noisy: English only, no links, tags or
// hashtags, real hooks only (not closers), and multipliers capped so freak outliers don't dominate.

type Hook = { text: string; type: string; multiplier: number };

let client: ReturnType<typeof postgres> | null = null;
const TTL_MS = 60 * 60 * 1000;

function conn() {
  const url = process.env.HOOK_LIBRARY_DATABASE_URL;
  if (!url) return null;
  if (!client) client = postgres(url, { max: 2, idle_timeout: 30, connect_timeout: 10 });
  return client;
}

// Hooks are scoped to the brand's own tracked sources (matched by X handle in the library's
// `clients` table). A brand with no sources there gets none: random viral hooks from other niches
// pull drafts off-topic, which is worse than no reference at all.
const pools = new Map<string, { hooks: Hook[]; at: number }>();

async function loadPool(handle: string): Promise<Hook[]> {
  const key = handle.toLowerCase();
  const cached = pools.get(key);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.hooks;
  const sql = conn();
  if (!sql) return [];
  const pool: Hook[] = [];
  try {
    const rows = await sql<{ hook_text: string; hook_type: string; viral_multiplier: number }[]>`
      select h.hook_text, h.hook_type, h.viral_multiplier
      from hook_library h
      join clients c on c.id = h.client_id
      where lower(c.twitter_handle) = ${key}
        and h.hook_type in ('story', 'outcome', 'contrarian', 'question')
        and h.viral_multiplier between 5 and 200
        and length(h.hook_text) between 40 and 180
        and h.hook_text !~ 'https?://'
        and h.hook_text !~ '[#@]'
        and h.hook_text !~ '^(&gt;|>)'
        and h.hook_text !~* '(% off|promo|giveaway|use code|discount)'
        and h.hook_text ~ '^[[:ascii:]’‘“”…]+$'
      order by h.viral_multiplier desc
      limit 300`;
    const seen = new Set<string>();
    for (const r of rows) {
      const text = r.hook_text.trim();
      const key = text.toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push({ text, type: r.hook_type, multiplier: Number(r.viral_multiplier) });
    }
  } catch (e) {
    console.error('[hook-library] load failed', e instanceof Error ? e.message : e);
  }
  // Cached even when empty or failed, so a down DB isn't hit on every request.
  pools.set(key, { hooks: pool, at: Date.now() });
  return pool;
}

/** A few proven hooks for this draft, nudged toward the brand's niche when words overlap. */
export async function getProvenHooks(opts: { handle?: string | null; niche?: string | null; topic?: string; count?: number }): Promise<Hook[]> {
  const handle = opts.handle?.replace(/^@/, '').trim();
  if (!handle) return [];
  const all = await loadPool(handle);
  if (!all.length) return [];
  const count = opts.count ?? 4;
  const words = `${opts.niche ?? ''} ${opts.topic ?? ''}`.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3);
  const scored = all.map(h => {
    const t = h.text.toLowerCase();
    const overlap = words.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
    return { h, score: overlap * 2 + Math.random() * 3 };
  });
  scored.sort((a, b) => b.score - a.score);
  // Different hook types where possible, so the model sees range rather than six of one shape.
  const out: Hook[] = [];
  const seenTypes = new Map<string, number>();
  for (const { h } of scored) {
    if ((seenTypes.get(h.type) ?? 0) >= 2) continue;
    out.push(h);
    seenTypes.set(h.type, (seenTypes.get(h.type) ?? 0) + 1);
    if (out.length >= count) break;
  }
  return out;
}

export function formatProvenHooks(hooks: Hook[]): string {
  if (!hooks.length) return '';
  return `## Opening lines that beat their author's own baseline (shape reference only)
Study how these open: the specificity, the tension, how fast they get to the point. Never copy their words or topic, and only borrow a shape if it fits this author's voice.
${hooks.map(h => `- (${h.multiplier.toFixed(0)}x, ${h.type}) ${h.text}`).join('\n')}`;
}

export async function provenHooksBlock(opts: { handle?: string | null; niche?: string | null; topic?: string }): Promise<string> {
  try {
    return formatProvenHooks(await getProvenHooks(opts));
  } catch {
    return '';
  }
}
