/**
 * The fake model behind LORE_PROVIDER=fake: refused in production unless asked
 * for, and every canned reply parses the way its call site expects.
 */
import { createFakeProvider, fakeProviderAllowed, fakeReply } from '../lib/providers/fake';
import { parseJSON } from '../lib/ai';

let failed = 0;
function check(name: string, cond: boolean) {
  console.log(`${cond ? '  ok  ' : ' FAIL '}${name}`);
  if (!cond) failed++;
}

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

check('allowed outside production', fakeProviderAllowed(env({ NODE_ENV: 'development' })));
check('refused in production', !fakeProviderAllowed(env({ NODE_ENV: 'production' })));
check('allowed in production with LORE_ALLOW_FAKE_PROVIDER=1', fakeProviderAllowed(env({ NODE_ENV: 'production', LORE_ALLOW_FAKE_PROVIDER: '1' })));
let threw = false;
try { createFakeProvider(env({ NODE_ENV: 'production' })); } catch { threw = true; }
check('createFakeProvider throws in production', threw);

const reply = (prompt: string, role: 'creative' | 'extract' | 'agent' = 'extract') => fakeReply({ role, prompt });

check('setup test answers READY', reply('Reply with the single word READY and nothing else.') === 'READY');

const qs = parseJSON<Array<{ question: string; templateId?: string }>>(
  reply('You are building a personalized interview question sequence for X.\n\nID:abc [origin_story] Where [x]?\n\nSelect exactly 9 templates.'),
);
check('interview questions: 9, no brackets, template ids kept', qs?.length === 9 && qs.every((q) => !q.question.includes('[')) && qs[0].templateId === 'abc');

const angles = parseJSON<Array<{ hook: string }>>(reply('below is a complete interview transcript\n\nQ1 [story]: q\nA: An answer here\n\nExtract 5-7 distinct content angles', 'creative'));
check('synthesis angles parse', (angles?.length ?? 0) >= 5);

const both = parseJSON<{ twitter?: string; linkedin?: string }>(reply('## Topic / input\nmy [topic] \u2014 here\n\nReturn ONLY a JSON object:\n{"twitter":"...","linkedin":"..."}', 'creative'));
check('draft JSON has both platforms', Boolean(both?.twitter && both?.linkedin));
check('drafts carry no brackets or em dashes', !/[[\]\u2014]/.test(`${both?.twitter}${both?.linkedin}`));
const chat = parseJSON<{ type?: string; linkedin?: string; twitter?: string }>(reply('## User input\nx\n\nOutput ONLY this JSON:\n{"type": "posts", "linkedin":"..."}', 'creative'));
check('chat draft is type posts, LinkedIn only', chat?.type === 'posts' && Boolean(chat.linkedin) && !chat.twitter);

const judge = parseJSON<{ needs_rewrite?: boolean }>(reply('You are a strict writing quality judge for a content tool.', 'agent'));
check('rules judge passes the post', judge?.needs_rewrite === false);

const rule = parseJSON<{ name?: string; body?: string }>(reply('Extract the single most specific, reusable writing rule this change demonstrates.'));
check('rule extraction parses', Boolean(rule?.name && rule?.body));

const profile = parseJSON<{ name?: string }>(reply('to pre-fill an onboarding form\n\nDocument:\n---\nName: Sam Lee\nI write.\n---\n'));
check('profile parse reads the name', profile?.name === 'Sam Lee');

check('revision changes the post', reply('You are refining a X post.\n\n## Current post\nFirst line.\nSecond line.\n\n## Revision instruction\ncut it', 'creative') !== 'First line.\nSecond line.');
check('replies are deterministic', reply('anything at all') === reply('anything at all'));

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nfake provider ok');
