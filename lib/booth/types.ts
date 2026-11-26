// Shapes the booth screens and the booth API agree on.

export interface BoothPost {
  text: string;
  views: number;
  likes: number;
  postedAt: string;
}

export interface VoiceStats {
  /** Median words per post. */
  medianWords: number;
  /** How many of the posts read start with a lowercase letter. */
  lowercaseStarts: number;
  /** How many carry a blank line, so the post is written in blocks. */
  blockPosts: number;
  /** The opener shape used most, with how many posts used it. */
  topOpener: { label: string; count: number } | null;
  /** Posts counted. */
  sample: number;
}

export interface BoothRead {
  handle: string;
  name: string | null;
  avatarUrl: string | null;
  bio: string | null;
  followers: number | null;
  postsRead: number;
  best: BoothPost | null;
  median: number;
  /** Views when X gave us any, likes when it did not. */
  metric: 'views' | 'likes';
  span: string | null;
  stats: VoiceStats;
  /** Three lines about the voice, built from the numbers above. */
  lines: string[];
  live: boolean;
  /** Set when something fell back, in plain words, shown on screen. */
  note: string | null;
  ms: number;
}

export interface BoothDraft {
  topic: string;
  topicSource: string;
  generic: string;
  theirs: string;
  live: boolean;
  note: string | null;
  ms: number;
  /** True when the real one is still being written and this is the stand-in. */
  pending?: boolean;
}

export interface BoothRule {
  /** What Lore took from the edit, in one line. */
  rule: string;
  kind: string;
  stored: boolean;
  redraft: string | null;
  note: string | null;
  ms: number;
  pending?: boolean;
}

export interface BoothRedraft {
  text: string;
  live: boolean;
  note: string | null;
  ms: number;
  pending?: boolean;
}

export interface BoothLead {
  at: string;
  handle: string;
  contact: string;
  note: string | null;
}
