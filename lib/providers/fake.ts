import type { GenerateOptions, Provider } from './types';
import { ProviderError } from './types';

/**
 * A deterministic stand-in for a model, for end-to-end tests and demos without
 * any key or CLI. Turned on only by LORE_PROVIDER=fake.
 *
 * It reads the prompt the way a model would have to: each call site has a
 * distinctive line in its prompt and a parser that expects one shape back, so
 * this matches on the line and returns that shape. Same prompt in, same text out,
 * no network and no randomness.
 *
 * It refuses to start when NODE_ENV=production unless LORE_ALLOW_FAKE_PROVIDER=1,
 * so a stray env var cannot quietly swap a real install's model for canned text.
 */

export function fakeProviderAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' || env.LORE_ALLOW_FAKE_PROVIDER === '1';
}

export function createFakeProvider(env: NodeJS.ProcessEnv = process.env): Provider {
  if (!fakeProviderAllowed(env)) {
    throw new ProviderError(
      'LORE_PROVIDER=fake is a test double and is refused in production. Pick a real model, or set LORE_ALLOW_FAKE_PROVIDER=1 for a test server.',
      'fake',
      true,
    );
  }
  return {
    id: 'fake',
    label: 'Fake model (tests)',
    supportsVision: true,
    async generate(opts: GenerateOptions): Promise<string> {
      return fakeReply(opts);
    },
  };
}

/** Strips anything that would read as a template slot or an AI tell in canned output. */
function clean(s: string): string {
  return s.replace(/[[\]{}]/g, '').replace(/[\u2014\u2013]/g, ',').replace(/\s+/g, ' ').trim();
}

function section(prompt: string, headers: string[]): string {
  for (const h of headers) {
    const at = prompt.indexOf(h);
    if (at === -1) continue;
    const rest = prompt.slice(at + h.length).replace(/^[^\n]*\n/, '');
    const line = rest.split('\n').map((l) => l.trim()).find(Boolean);
    if (line) return line;
  }
  return '';
}

function topicOf(prompt: string): string {
  const raw = section(prompt, [
    '## Topic / input',
    '## User input',
    '## Current message',
    '## THE POST IS ABOUT THIS',
  ]);
  const t = clean(raw).replace(/^Expand from interview:\s*/i, '').slice(0, 90).replace(/[.,;:!?\s]+$/, '');
  return t || 'shipping in public';
}

function json(v: unknown): string {
  return JSON.stringify(v);
}

const QUESTION_BANK: Array<{ category: string; question: string }> = [
  { category: 'origin_story', question: 'Where were you working the year before you started this?' },
  { category: 'success_story', question: 'Which result this year are you proudest of?' },
  { category: 'failure_story', question: 'Tell me about a launch that flopped.' },
  { category: 'lessons', question: 'Which lesson took you longest to learn?' },
  { category: 'contrarian_view', question: 'Which common advice in your field do you ignore?' },
  { category: 'habits', question: 'How does a normal working morning go for you?' },
  { category: 'advice', question: 'Tell me the one thing you would tell a beginner.' },
  { category: 'prediction', question: 'Where will your field be in five years?' },
  { category: 'values', question: 'Which rule do you never break at work?' },
];

function interviewQuestions(prompt: string): string {
  const count = Number(prompt.match(/Select exactly (\d+) templates/)?.[1] ?? 9);
  const templates = [...prompt.matchAll(/^ID:(\S+) \[([a-z_]+)\]/gm)].map((m) => ({ id: m[1], category: m[2] }));
  const out = Array.from({ length: count }, (_, i) => {
    const q = QUESTION_BANK[i % QUESTION_BANK.length];
    const t = templates[i];
    return {
      templateId: t?.id,
      category: t?.category ?? q.category,
      question: q.question,
      extractionGoal: 'A concrete story with one real detail',
    };
  });
  return json(out);
}

function firstAnswer(prompt: string): string {
  const a = prompt.match(/^A: (.+)$/m)?.[1] ?? '';
  return clean(a).split(' ').slice(0, 14).join(' ') || 'the first answer';
}

function angles(prompt: string): string {
  const partial = /a partial interview transcript/.test(prompt);
  const source = firstAnswer(prompt);
  const all = [
    { angle: 'The first job that taught the most', hook: 'My first job taught me more about writing than any course did.', category: 'story' },
    { angle: 'The advice worth ignoring', hook: 'Most advice about posting daily never worked for me.', category: 'hot_take' },
    { angle: 'One lesson that took years', hook: 'It took me three years to stop rewriting every opening line.', category: 'lesson' },
    { angle: 'Where the work is heading', hook: 'Small teams will write more of their own posts next year.', category: 'prediction' },
    { angle: 'A rule kept on purpose', hook: 'One rule I keep: every post says one thing and stops.', category: 'values' },
  ];
  return json((partial ? all.slice(0, 3) : all).map((a) => ({ ...a, source })));
}

function post(topic: string, platform: 'twitter' | 'linkedin'): string {
  if (platform === 'twitter') {
    return `Most of my drafts on ${topic} started as a note I almost deleted.\n\nThe version that worked was the plain one, so I say what happened, give one number and stop.\n\nThree drafts a week, and I keep the one that still reads true the next morning.`;
  }
  return `A year ago I wrote about ${topic} the way I thought I was supposed to.\n\nLong intros, careful hedges, a neat lesson at the end. Nobody read them.\n\nWhat changed was small. I started writing the way I explain things to a friend over coffee, one idea per post, with the one detail only I would know.\n\nThe posts got shorter and the replies got longer, and that has held for three months now.`;
}

function posts(prompt: string): string {
  const tail = prompt.slice(-600);
  const wantTwitter = /"twitter"\s*:/.test(tail);
  const wantLinkedin = /"linkedin"\s*:/.test(tail);
  const chat = /"type"\s*:\s*"posts"/.test(tail);
  const topic = topicOf(prompt);
  const out: Record<string, string> = {};
  if (chat) out.type = 'posts';
  if (wantTwitter || !wantLinkedin) out.twitter = post(topic, 'twitter');
  if (wantLinkedin) out.linkedin = post(topic, 'linkedin');
  return json(out);
}

function revision(prompt: string): string {
  const m = prompt.match(/## Current post\n([\s\S]*?)\n\n## Revision instruction/);
  const current = (m?.[1] ?? '').trim();
  const lines = current.split('\n');
  const opener = 'Six months of drafts taught me to cut the first line I write.';
  if (!current) return opener;
  return [opener, ...lines.slice(1)].join('\n').trim();
}

function profile(prompt: string): string {
  const doc = prompt.split('Document:\n---\n')[1]?.split('\n---')[0] ?? '';
  const name = clean(doc.match(/^\s*(?:\*\*)?name(?:\*\*)?\s*[:\-]\s*(.+)$/im)?.[1] ?? doc.match(/^#\s+(.+)$/m)?.[1] ?? '') || null;
  const handle = doc.match(/@([A-Za-z0-9_]{2,15})/)?.[1] ?? null;
  return json({
    name,
    twitterHandle: handle,
    linkedinHandle: null,
    whatYouDo: 'Helps small teams write posts that sound like the people who wrote them.',
    recentWin: 'Grew a newsletter from 200 to 1,400 readers in six months by posting three times a week.',
    strongBelief: 'Most founders should post less often and say one specific thing each time.',
    expertise: ['writing', 'founder content', 'newsletters'],
    audience: 'Founders of small software companies who write their own posts',
    positioning: 'Plain writing over growth tricks',
    credibilityMarkers: ['Six years writing for startups'],
    writingTone: ['plain', 'direct', 'warm'],
    contentThemes: ['writing habits', 'lessons from shipping'],
    backgroundSummary: 'Started as a support engineer, moved into writing, now helps founders find their voice.',
    missingFields: name ? [] : ['name'],
    confidence: name ? 'high' : 'medium',
  });
}

function judgeVerdict(): string {
  const pass = { verdict: 'PASS', reason: 'Fine as written.' };
  return json({
    hook: pass, voice: pass, closer: pass, niche: pass, fabrication: pass, rhythm: pass, consultant: pass, hedges: pass,
    needs_rewrite: false,
    rewrite: null,
  });
}

const VOICE_DOC = `# Voice

## How this brand writes
- Plain words, first person, one idea per post.
- Opens on a concrete detail or a number.
- No em dashes, no rhetorical questions.

## Rules learned from edits
- Cut the first line when a sharper one sits under it.`;

/** The canned reply for one call. Exported so unit tests can check each shape. */
export function fakeReply(opts: GenerateOptions): string {
  const p = opts.prompt;

  // Setup's live test message.
  if (/Reply with the single word READY/.test(p)) return 'READY';

  // Interviews.
  if (p.includes('personalized interview question sequence')) return interviewQuestions(p);
  if (p.includes('Generate one personalized interview question')) {
    const category = p.match(/Template category: (\S+)/)?.[1] ?? 'lessons';
    return json({ question: 'Which project taught you the most this year?', category, extractionGoal: 'A concrete story' });
  }
  if (p.includes('Generate ONE follow-up question')) return 'What happened the week right after that?';
  if (/distinct content angles/.test(p)) return angles(p);
  if (p.includes('suggest exactly 3 content categories')) return json(['storytelling', 'educational', 'hot-take']);

  // The rules judge runs on every draft and hook, so it is checked before anything
  // that might also appear inside the post it is judging.
  if (p.includes('strict writing quality judge')) return judgeVerdict();

  // Learning a rule from an edit, then its keywords and the contradiction check.
  if (p.includes('Extract the single most specific, reusable writing rule')) {
    return json({
      name: 'Open on the sharper second line',
      kind: 'hook_formula',
      body: 'When the first line only sets up the second, cut it and open on the second. Avoid warm-up openers.',
    });
  }
  if (p.includes('Extract 3-5 topic keywords')) return json({ keywords: ['all', 'always'] });
  if (p.includes('CONTRADICT, REPLACE, or REFINE')) return json({ action: 'NEW', supersedes_index: null, reason: 'No existing rule covers openers.' });
  if (p.includes('made it beat the baseline')) {
    return json({ name: 'Lead with the number', kind: 'hook_formula', body: 'Open on the one number the post is about, then explain it.' });
  }

  // Revising one post returns plain text, not JSON.
  if (p.includes('You are refining a')) return revision(p);

  // Writing posts: the board, chat, the connector and the Telegram bot all end on an output schema.
  if (/"(?:twitter|linkedin)"\s*:\s*"\.\.\."/.test(p.slice(-600))) return posts(p);

  // Onboarding.
  if (p.includes('pre-fill an onboarding form')) return profile(p);
  if (p.includes("enriching a content creator's profile")) {
    return json({
      expertise: ['writing', 'founder content'],
      credibilityMarkers: null,
      writingTone: ['plain', 'direct'],
      contentThemes: ['writing habits', 'shipping'],
      niche: null,
      selectedCategories: ['storytelling', 'educational', 'build-in-public'],
    });
  }
  if (p.includes('FIELDS TO EXTRACT (return null')) {
    return json({
      whatYouDo: 'Helps small teams write their own posts.',
      recentWin: null, strongBelief: null, expertise: ['writing'], audience: null, positioning: null,
      credibilityMarkers: null, writingTone: ['plain'], contentThemes: ['writing habits'], backgroundSummary: null,
      niche: null, voiceSummary: null,
    });
  }
  if (p.includes('first-look audit')) {
    const best = p.match(/Best post: "([^"]+)"/)?.[1];
    return `I read your posts and the numbers are in. ${best ? `Your best one opened with "${clean(best)}", and it pulled the most replies by a clear margin.` : 'Your strongest posts open on one concrete detail.'} The posts that did well were short and said one thing. The weaker ones tried to cover two ideas at once. Do you want your posts witty and short, deep and valuable, or a mix?`;
  }

  // Scoring and library extraction.
  if (p.includes('Score this social media post on 5 dimensions')) {
    return json({ quality: 7, hook: 7, substance: 7, authenticity: 8, formatting: 7 });
  }
  if (p.includes('extract its reusable structural template')) {
    return json({
      name: 'Plain story with one number',
      template: 'Opening detail about the topic.\n\nWhat happened, with one number.\n\nWhat I do now.',
      hookType: 'story', formatType: 'narrative', bodyStructure: 'narrative', closerType: 'reflection',
      engagementTarget: 'reply', coreInsight: 'A concrete opening earns the read.', viralMechanic: 'relatability',
      emotionTrigger: 'validation', contentCategory: 'storytelling', reusableFor: ['writing', 'lessons'],
    });
  }
  if (/trends array/.test(p)) return json({ trends: [] });

  // Voice documents come back as Markdown.
  if (/living voice document/.test(p)) return VOICE_DOC;

  if (opts.role === 'vision') return json({ caption: 'A plain photo on a desk.', tags: ['desk'], summary: 'A plain photo on a desk.' });

  // Anything else that asks for JSON gets an empty object, which every parser treats as nothing found.
  if (/Return ONLY (?:valid )?JSON|Output ONLY (?:this )?JSON|Return ONLY a JSON|Return only the JSON/i.test(p)) return '{}';
  return 'Noted. I will keep it short and in your words.';
}
