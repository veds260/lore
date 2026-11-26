/** What counts as an X handle when someone says it out loud across a table. */
export function normalizeHandle(raw: string): string | null {
  const handle = raw.trim().replace(/^@/, '').replace(/^.*(?:twitter|x)\.com\//i, '').split(/[/?]/)[0];
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : null;
}
