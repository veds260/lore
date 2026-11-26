import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BoothDraft, BoothRead } from './types';

/**
 * The last run that worked, kept on disk. Two jobs: it is what safe mode replays
 * when the venue wifi is gone, and it is what the screen falls back to when a
 * step runs past its deadline. It holds a stranger's public posts, so
 * `npm run booth:purge` deletes it along with the booth brands.
 */
export const BOOTH_DIR = join(process.cwd(), '.lore-booth');
const CACHE_FILE = join(BOOTH_DIR, 'last-run.json');

export interface CachedRun {
  savedAt: string;
  read: BoothRead;
  draft: BoothDraft | null;
}

export async function saveRun(read: BoothRead, draft: BoothDraft | null): Promise<void> {
  try {
    await mkdir(BOOTH_DIR, { recursive: true });
    const existing = draft ? null : await loadRun();
    const payload: CachedRun = {
      savedAt: new Date().toISOString(),
      read,
      // A read on its own must not wipe the draft we already had for the same person.
      draft: draft ?? (existing?.read.handle === read.handle ? existing.draft : null),
    };
    await writeFile(CACHE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // A booth that cannot write its cache still runs.
  }
}

export async function loadRun(): Promise<CachedRun | null> {
  try {
    return JSON.parse(await readFile(CACHE_FILE, 'utf8')) as CachedRun;
  } catch {
    return null;
  }
}

export async function clearCache(): Promise<boolean> {
  try {
    await rm(CACHE_FILE, { force: true });
    return true;
  } catch {
    return false;
  }
}
