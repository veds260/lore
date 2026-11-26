// LinkedIn playbook: what a good LinkedIn post is, the post types that work, and how LinkedIn
// judges a post (which is not how X does). Every LinkedIn generation path pulls from here, so
// edit LinkedIn craft in this file only.
//
// Sources: ghostwriting work across founder accounts in 2026, a teardown of a LinkedIn
// ghostwriter who runs 16 founder accounts, and the edits and pushback collected while writing.

export type LinkedinJob = 'reach' | 'capture' | 'authority';

export type LinkedinFormat = {
  id: string;
  name: string;
  job: LinkedinJob;
  when: string;
  shape: string;
  media: string;
};

export const LINKEDIN_FORMATS: LinkedinFormat[] = [
  {
    id: 'trend-to-story',
    name: 'Trend to story',
    job: 'reach',
    when: 'A topic people outside the niche already care about connects to something the author lived.',
    shape: 'Hook on the trend or a well-known name, then the relatable part (a story, a pain point, a zero-to-something moment from the author), then the idea or mission it points to. Go broad first, then narrow to the niche.',
    media: 'A real photo of the author or the moment, or a well-known person tied to the trend.',
  },
  {
    id: 'borrowed-authority',
    name: 'Borrowed authority',
    job: 'authority',
    when: 'A famous founder, company or leader did something that proves a point the author can go one layer deeper on.',
    shape: 'Famous name and what they did in the hook, the specific thing they did, the mechanic most commentators miss, one usable takeaway, a soft tie back to the author\'s own work.',
    media: 'A photo of the famous person or product.',
  },
  {
    id: 'newsjack',
    name: 'Macro newsjack',
    job: 'reach',
    when: 'Big mainstream news (a major AI release, a funding or jobs shift, a move by a household-name leader) landed today or yesterday and the author has a real operator angle on it.',
    shape: 'Name what everyone saw in one line (never as a headline recap), go one layer below with the mechanic the author actually knows, land on a concrete receipt from the author\'s own work. Never anchor on a viral post or platform drama, only news a normal professional has seen.',
    media: 'A screenshot of the announcement.',
  },
  {
    id: 'if-i-were',
    name: 'If I were you',
    job: 'authority',
    when: 'The author knows a non-obvious process that gets the reader a specific outcome.',
    shape: 'Stand in the reader\'s shoes ("if I were launching X today") and walk the exact steps, holding nothing back. The process has to be specific enough that people save it.',
    media: 'Optional simple diagram of the steps.',
  },
  {
    id: 'named-mechanism',
    name: 'Named mechanism',
    job: 'capture',
    when: 'The author runs a repeatable process that produced a real result.',
    shape: 'Hook on the outcome and point at the process by name. Then detail the process step by step. Giving it a name turns a tip into something people refer back to.',
    media: 'A screenshot of the result or the system.',
  },
  {
    id: 'bad-tactic-callout',
    name: 'Bad tactic call-out',
    job: 'reach',
    when: 'A tactic in the space is widely done and widely agreed to be weak or shady.',
    shape: 'Show the tactic, say plainly why it fails, say what to do instead. Only for tactics most people already dislike, otherwise it reads as picking a fight.',
    media: 'A screenshot of the tactic (anonymised). Without it this is just an opinion.',
  },
  {
    id: 'dispelled-narrative',
    name: 'Dispelled narrative',
    job: 'reach',
    when: 'A common take is going around the space and the author disagrees with evidence.',
    shape: 'State the take, disagree respectfully, back it with something the author saw or did. Stakes come from holding a position someone could argue with.',
    media: 'A screenshot of the take.',
  },
  {
    id: 'gated-teaching',
    name: 'Gated teaching',
    job: 'capture',
    when: 'The author has a real asset (a template, playbook, checklist) that exists today.',
    shape: 'Teach one method fast, offer the full asset with a simple ask ("comment X and I\'ll send it"), and put the offer early, not under 300 words. Never gate something that does not exist.',
    media: 'A preview image of the asset.',
  },
  {
    id: 'deadpan-satire',
    name: 'Deadpan satire',
    job: 'reach',
    when: 'Everyone in the category runs the same tired playbook and the author has watched it up close.',
    shape: 'List the real steps straight, no commentary and no wink. It only works with precise, slightly painful details, a generic list reads as generated. Satire wins likes, rarely leads.',
    media: 'None or a plain screenshot.',
  },
  {
    id: 'stack-walkthrough',
    name: 'Stack walkthrough',
    job: 'authority',
    when: 'Real tools sit behind a real result.',
    shape: 'The result, then each tool and exactly what it does in the workflow. Tag the companies instead of typing their names so they are likely to comment. Do not run this often.',
    media: 'A simple graphic of the stack.',
  },
  {
    id: 'credential-pattern',
    name: 'Credential pattern',
    job: 'authority',
    when: 'The author has done something many times and saw a pattern nobody expects.',
    shape: '"I\'ve done X over N times" energy in the hook (without opening on "I"), then the surprising pattern and the evidence for it.',
    media: 'Optional.',
  },
  {
    id: 'confession-list',
    name: 'Confession and list',
    job: 'reach',
    when: 'An honest, slightly self-deprecating admission with real things behind it.',
    shape: 'A flat honest opener, then a "- " dash list of the real things (no rhetorical triads), then a casual close. Real vulnerability with a number attached beats polish.',
    media: 'A real photo.',
  },
];

// How LinkedIn decides reach, and how to judge a LinkedIn post afterwards. Used in prompts and
// anywhere LinkedIn performance gets read.
export const LINKEDIN_SIGNALS = `How LinkedIn judges a post (different from X):
- Comments are the strongest reach signal. A post with few likes but many real comments outperformed. Judge LinkedIn posts by comments and the comment-to-like ratio first, then reposts and saves, likes last. Raw impressions on their own mean little.
- Reach is gated by network. Below roughly 500 connections posts land in a void, so connection building runs alongside posting.
- Posts from a person travel, company pages barely do. Post from the founder and add the company page as a collaborator.
- Long-form LinkedIn articles underperform normal feed posts.
- Only the first 2 to 3 lines show before "see more". The hook has to fit there and give a reason to click.
- Early comments matter, and replying to them keeps the post alive. AI-written comments hurt both the post and the profile.
- Media: a real photo beats a clean meme, and an infographic at most once a week. A screenshot of a big post or announcement as the image works well.
- Fewer, deeper posts beat daily filler. 3 to 5 a week is a healthy cadence.
- LinkedIn readers are broader and less niche-native than X. Explain the context, skip insider shorthand.`;

const HOOK_RULES = `LinkedIn hook (line 1):
- One sentence that fits before the "see more" fold. Not two short ones.
- Never start with "I". Never put the company name in it.
- Do not put the whole argument in line 1, leave the reader something to find out.
- Earn the click with something concrete: a real number from the author, a well-known name, or a live moment. Never assume the reader already knows the subject.
- A big claim needs an honest admission next to it (a cost, a failure, a self-interest) so it reads as confession, not boast.
- Go straight in. No warm-up line, no metaphor stacked on metaphor.`;

const BODY_RULES = `LinkedIn body:
- Spacious, not chunky: a blank line between blocks, 1 to 3 sentences per block, and vary block length. Do not put every sentence on its own line either, that is staccato.
- Typical length 700 to 1,300 characters. Long only when every line earns the next one.
- Every line adds a new fact, number, name or step. Cut lines that restate the point.
- One real first-person receipt (what happened, with a number or a name), not a feeling.
- At most one analogy, carried through. Being direct beats being clever.
- Put the best line near the top, never buried at the end.
- Use "- " dash bullets only when there is a real list of things or steps. No emoji bullets, no arrow lists.
- End on something concrete: a specific next step, an honest open question, or just stop. No aphorism, no summary of the post, no tidy life lesson.
- No hashtags. No "As a [title], I...". No engagement bait ("agree?", "thoughts?"). No product plug in a top-of-funnel post.
- Never reuse the X version. Same idea is fine, the post must be written fresh for LinkedIn.`;

export function linkedinFormatMenu(): string {
  return LINKEDIN_FORMATS.map(f => `- ${f.name} [${f.job}]: use when ${f.when} Shape: ${f.shape} Media: ${f.media}`).join('\n');
}

export function findLinkedinFormat(idOrName?: string | null): LinkedinFormat | undefined {
  if (!idOrName) return undefined;
  const k = idOrName.toLowerCase().trim();
  return LINKEDIN_FORMATS.find(f => f.id === k || f.name.toLowerCase() === k);
}

/**
 * The LinkedIn section of a generation prompt.
 * - withMenu: show the format menu and ask the model to pick one (off when a template already sets the shape).
 * - format: force one specific format.
 */
export function buildLinkedinSection(opts: { lengthGuide?: string; withMenu?: boolean; format?: string | null } = {}): string {
  const forced = findLinkedinFormat(opts.format);
  const formatBlock = forced
    ? `LinkedIn format for this post: ${forced.name} [${forced.job}]. Shape: ${forced.shape} Media idea: ${forced.media}`
    : opts.withMenu === false
      ? ''
      : `LinkedIn formats. Pick the ONE that fits this topic best and follow its shape (do not blend them):\n${linkedinFormatMenu()}`;

  return [
    `### LinkedIn version`,
    opts.lengthGuide ? `- Length: ${opts.lengthGuide}` : '',
    LINKEDIN_SIGNALS,
    HOOK_RULES,
    BODY_RULES,
    formatBlock,
  ].filter(Boolean).join('\n\n');
}
