/**
 * The booth runs in front of strangers with no chance to debug, so the parts
 * that have no UI to eyeball are pinned here: the QR encoder (checked against a
 * matrix a real decoder read back), the handle gate, the numbers the read screen
 * shows, and the deadline that stops anything spinning.
 */
import { qrMatrix, qrPath, qrSize } from '../lib/booth/qr';
import { normalizeHandle } from '../lib/booth/handle';
import { evidenceLines, median, voiceStats } from '../lib/booth/evidence';
import { forwardedIsLocal, isLoopbackHost } from '../lib/booth/loopback';
import { orFallback, Timeout, withDeadline } from '../lib/booth/model';
import { pickTopic } from '../lib/booth/topic';
import type { BoothPost, BoothRead } from '../lib/booth/types';

let failed = 0;
function check(name: string, cond: boolean) {
  console.log(`${cond ? '  ok  ' : ' FAIL '}${name}`);
  if (!cond) failed++;
}

const NEWLINE = String.fromCharCode(10);

function render(m: boolean[][]): string {
  return m.map((row) => row.map((v) => (v ? '1' : '0')).join('')).join('\n');
}

// --- QR --------------------------------------------------------------------
// Golden matrix for the link on the end screen. Produced by this encoder and
// read back by a real QR decoder, so a change that breaks scanning fails here.
const TRYLORE = [
  '1111111001101110101111111', '1000001000101001001000001', '1011101011010011001011101',
  '1011101010010110101011101', '1011101011100110101011101', '1000001010101101001000001',
  '1111111010101010101111111', '0000000011000000100000000', '1011111001101000001111100',
  '1011110111110100010100010', '0110001011110111101001011', '0011010010001101100100001',
  '1101101100011011011110111', '1000100010000000110101010', '1000111011011001000111011',
  '1010010011110010011110001', '1000001101110001111110100', '0000000010001110100011000',
  '1111111001100110101010111', '1000001010101100100011010', '1011101011101011111110101',
  '1011101010000000111011111', '1011101010111000100001101', '1000001000010011110111001',
  '1111111010010000001111111',
].join(NEWLINE);

const code = qrMatrix('https://trylore.xyz');
check('the trylore.xyz code is version 2, 25 modules wide', code.length === 25);
check('the trylore.xyz code matches the scanned golden matrix', render(code) === TRYLORE);

const finder = (m: boolean[][], r: number, c: number) =>
  m[r][c] && m[r + 6][c] && m[r][c + 6] && !m[r + 1][c + 1] && m[r + 3][c + 3];
check('all three finder patterns are drawn', finder(code, 0, 0) && finder(code, 0, 18) && finder(code, 18, 0));
check('the timing line alternates', code[6][8] && !code[6][9] && code[6][10]);

const repo = qrMatrix('https://github.com/veds260/lore');
check('a 31 character link steps up to version 3', repo.length === 29);
check('the quiet zone is in the svg viewbox', qrSize(repo) === 33 && qrPath(repo).startsWith('M'));
check('every length up to 106 bytes encodes', ['a', 'a'.repeat(50), 'a'.repeat(106)].every((s) => qrMatrix(s).length > 0));
let tooLong = false;
try { qrMatrix('a'.repeat(200)); } catch { tooLong = true; }
check('past 106 bytes it says so instead of drawing rubbish', tooLong);

// --- handles ---------------------------------------------------------------
check('a plain handle passes', normalizeHandle('vedsayys') === 'vedsayys');
check('a leading at is dropped', normalizeHandle('  @vedsayys ') === 'vedsayys');
check('a pasted profile url is read', normalizeHandle('https://x.com/vedsayys') === 'vedsayys');
check('a pasted post url is read', normalizeHandle('https://twitter.com/vedsayys/status/12345') === 'vedsayys');
check('an email is refused', normalizeHandle('someone@example.com') === null);
check('a 16 character handle is refused', normalizeHandle('a'.repeat(16)) === null);
check('an empty box is refused', normalizeHandle('   ') === null);

// --- the gate --------------------------------------------------------------
check('localhost with a port is local', isLoopbackHost('localhost:3000'));
check('127.0.0.1 is local', isLoopbackHost('127.0.0.1:3000'));
check('ipv6 loopback is local', isLoopbackHost('[::1]:3000'));
check('a lan address is not local', !isLoopbackHost('192.168.1.24:3000'));
check('a domain is not local', !isLoopbackHost('trylore.xyz'));
check('no host header is not local', !isLoopbackHost(null));
check('no proxy header counts as local', forwardedIsLocal(null));
check('a proxied request is not local', !forwardedIsLocal('203.0.113.9, 127.0.0.1'));

// --- the numbers on the read screen ----------------------------------------
check('median of an odd list', median([1, 9, 5]) === 5);
check('median of an even list', median([2, 4, 6, 8]) === 5);
check('median of nothing is zero', median([]) === 0);

const post = (text: string, likes = 0): BoothPost => ({ text, views: 0, likes, postedAt: '2026-09-01T00:00:00.000Z' });
const stats = voiceStats([
  post('shipped the thing at 2am\n\nit works'),
  post('4 hours on a trailing slash'),
  post('9 of my last 10 commits were reverts'),
  post('Capitalised for once, just to test it'),
]);
check('only real lowercase letters count as a lowercase start', stats.lowercaseStarts === 1);
check('block posts are counted', stats.blockPosts === 1);
check('number openers are the top shape', stats.topOpener?.label === 'a number' && stats.topOpener.count === 2);
check('the sample size is the posts given', stats.sample === 4);

const lines = evidenceLines(stats);
check('three lines come back', lines.length === 3);
check('every line carries a number', lines.every((l) => /\d/.test(l)));
check('no line shouts in capitals', lines.every((l) => l === l.toLowerCase()));

const empty = evidenceLines(voiceStats([post('one two three four five six seven')]));
check('a single post still says something true', empty.length === 3 && empty[1].includes('1'));

// --- the topic is theirs, not ours -----------------------------------------
const baseRead: BoothRead = {
  handle: 'someone', name: null, avatarUrl: null, bio: null, followers: 10, postsRead: 1,
  best: { text: 'the deploy took 40 minutes and the fix was one line', views: 10, likes: 2, postedAt: '2026-09-12T00:00:00.000Z' },
  median: 5, metric: 'likes', span: null,
  stats: { medianWords: 10, lowercaseStarts: 1, blockPosts: 0, topOpener: null, sample: 1 },
  lines: [], live: true, note: null, ms: 0,
};
check('a real bio wins the topic', pickTopic({ ...baseRead, bio: 'building payments infrastructure for small shops' }, []).source === 'their x bio');
check('a thin bio is ignored', pickTopic({ ...baseRead, bio: 'dev' }, []).source.startsWith('their post from'));
check('with no bio it uses their best post', pickTopic(baseRead, []).topic.startsWith('the deploy took'));

// --- nothing spins ---------------------------------------------------------
async function main() {
  const slow = new Promise((r) => setTimeout(() => r('late'), 400));
  let timedOut = false;
  try { await withDeadline(slow, 50); } catch (err) { timedOut = err instanceof Timeout; }
  check('a slow step is dropped at its deadline', timedOut);

  const fast = await withDeadline(Promise.resolve('here'), 500);
  check('a fast step comes straight back', fast === 'here');

  const fell = await orFallback(new Promise<string>((r) => setTimeout(() => r('late'), 400)), 50, (reason) => `fallback: ${reason}`);
  check('the fallback carries a reason in plain words', fell === 'fallback: the model ran past 50ms');

  const threw = await orFallback(Promise.reject(new Error('X said no')), 500, (reason) => `fallback: ${reason}`);
  check('a thrown error falls back too', threw === 'fallback: X said no');

  console.log(failed ? `\n${failed} failed\n` : '\nall good\n');
  process.exit(failed ? 1 : 0);
}

void main();
