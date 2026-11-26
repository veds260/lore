import type { BoothDraft, BoothRead } from './types';

/**
 * What safe mode plays when nothing real has been cached yet. Not a real
 * account and the screen says so, it is here so a dead venue wifi still leaves
 * something to walk a person through.
 */
export const FIXTURE_HANDLE = 'booth_example';

export const FIXTURE_READ: BoothRead = {
  handle: FIXTURE_HANDLE,
  name: 'built-in example',
  avatarUrl: null,
  bio: 'building small tools for people who ship on weekends',
  followers: 842,
  postsRead: 10,
  best: {
    text: 'spent four hours on a bug that was a trailing slash in an env var. the test that would have caught it took nine minutes to write. wrote it after, obviously.',
    views: 4100,
    likes: 96,
    postedAt: new Date('2026-09-12T09:20:00Z').toISOString(),
  },
  median: 780,
  metric: 'views',
  span: 'last 10 posts',
  stats: { medianWords: 31, lowercaseStarts: 9, blockPosts: 3, topOpener: { label: 'a number', count: 4 }, sample: 10 },
  lines: [
    'posts run about 31 words, and 3 of the last 10 are broken into blocks with a blank line',
    '9 of the last 10 start lowercase, the rest on a capital',
    '4 of the last 10 open with a number',
  ],
  live: false,
  note: 'safe mode, built-in example, no live lookup',
  ms: 0,
};

export const FIXTURE_DRAFT: BoothDraft = {
  topic: 'building small tools for people who ship on weekends',
  topicSource: 'their x bio',
  generic: 'Building small tools for weekend shippers is incredibly rewarding! ✨ You get to solve real problems for real people while learning new skills along the way. What matters most is consistency and listening to your users. #buildinpublic #indiehackers',
  theirs: 'built a thing on saturday that saves me nine minutes a week\n\nnine minutes. it took six hours\n\nstill the best trade i made all month, because now i never think about it again',
  live: false,
  note: 'safe mode, built-in example, no model call',
  ms: 0,
};
