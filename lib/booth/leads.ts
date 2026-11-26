import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BOOTH_DIR } from './cache';
import type { BoothLead } from './types';

/**
 * Who to get back to after the event. One JSON object per line, appended, so a
 * crash in the middle of a busy table cannot lose the ones already written.
 * `npm run booth:purge` leaves this file alone, it is the only thing worth
 * keeping from a booth.
 */
export const LEADS_FILE = join(BOOTH_DIR, 'leads.jsonl');

export async function appendLead(lead: BoothLead): Promise<void> {
  await mkdir(BOOTH_DIR, { recursive: true });
  await appendFile(LEADS_FILE, `${JSON.stringify(lead)}\n`, 'utf8');
}

export async function readLeads(): Promise<BoothLead[]> {
  let text: string;
  try {
    text = await readFile(LEADS_FILE, 'utf8');
  } catch {
    return [];
  }
  const out: BoothLead[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as BoothLead);
    } catch {
      // A half-written last line is not worth losing the rest of the list over.
    }
  }
  return out.reverse();
}
