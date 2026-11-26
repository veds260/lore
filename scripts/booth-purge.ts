import '../lib/load-env';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db';
import { brands, ownPosts, users } from '../lib/db/schema';
import { BOOTH_EMAIL } from '../lib/booth/brand';
import { clearCache } from '../lib/booth/cache';
import { LEADS_FILE } from '../lib/booth/leads';

/**
 * Deletes every handle the booth ever read, and the posts, skills, corrections
 * and voice documents that came with them. They are all owned by one local
 * account, so removing that account removes the lot through the foreign keys.
 * The leads file is left alone, it is the only thing worth keeping.
 */
async function main() {
  const [booth] = await db.select({ id: users.id }).from(users).where(eq(users.email, BOOTH_EMAIL)).limit(1);
  if (!booth) {
    console.log('No booth data on this install.');
    await clearCache();
    process.exit(0);
  }

  const boothBrands = await db.select({ id: brands.id, handle: brands.handle }).from(brands).where(eq(brands.userId, booth.id));
  let posts = 0;
  for (const brand of boothBrands) {
    const rows = await db.select({ id: ownPosts.id }).from(ownPosts).where(eq(ownPosts.brandId, brand.id));
    posts += rows.length;
  }

  await db.delete(users).where(eq(users.id, booth.id));
  const cacheGone = await clearCache();

  console.log(`Deleted ${boothBrands.length} booth brand(s) and ${posts} post(s).`);
  if (boothBrands.length) console.log(`Handles: ${boothBrands.map((b) => `@${b.handle}`).join(', ')}`);
  console.log(cacheGone ? 'Cleared the replay cache.' : 'No replay cache to clear.');
  console.log(`Leads kept at ${LEADS_FILE}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
