/**
 * A small QR encoder, byte mode, error correction level M, versions 1 to 6.
 *
 * The booth screen needs two codes on a laptop at a table and nothing else in
 * Lore draws one, so this is here rather than a dependency the rest of the app
 * would carry. Six versions hold 106 bytes, which covers any link we put on the
 * end screen.
 */

// Total codewords, error correction codewords per block, and block counts per
// version at level M. Straight from the spec tables.
const SPEC: Record<number, { total: number; ecPerBlock: number; blocks: number[] }> = {
  1: { total: 26, ecPerBlock: 10, blocks: [16] },
  2: { total: 44, ecPerBlock: 16, blocks: [28] },
  3: { total: 70, ecPerBlock: 26, blocks: [44] },
  4: { total: 100, ecPerBlock: 18, blocks: [32, 32] },
  5: { total: 134, ecPerBlock: 24, blocks: [43, 43] },
  6: { total: 172, ecPerBlock: 16, blocks: [27, 27, 27, 27] },
};

const ALIGN: Record<number, number[]> = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
};

// ─── GF(256) ────────────────────────────────────────────────────────────────
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function generatorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  // Built low power first, returned high power first so index 0 is the leading 1.
  return poly.reverse();
}

function ecCodewords(data: number[], count: number): number[] {
  const gen = generatorPoly(count);
  const rem = new Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    if (factor !== 0) {
      for (let i = 0; i < count; i++) rem[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return rem;
}

// ─── Bit stream ─────────────────────────────────────────────────────────────
class Bits {
  private bits: number[] = [];
  push(value: number, length: number) {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >> i) & 1);
  }
  get length() { return this.bits.length; }
  padToByte() { while (this.bits.length % 8 !== 0) this.bits.push(0); }
  bytes(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | (this.bits[i + j] ?? 0);
      out.push(b);
    }
    return out;
  }
}

function pickVersion(byteLength: number): number {
  for (let v = 1; v <= 6; v++) {
    const spec = SPEC[v];
    const dataCodewords = spec.blocks.reduce((a, b) => a + b, 0);
    // 4 bits mode + 8 bits count, both inside the data codewords
    if (dataCodewords - 2 >= byteLength) return v;
  }
  throw new Error('QR: text too long for the booth encoder (max 106 bytes)');
}

// ─── Matrix ─────────────────────────────────────────────────────────────────
type Grid = { on: boolean; fixed: boolean }[][];

function blankGrid(size: number): Grid {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ on: false, fixed: false })),
  );
}

function setFixed(g: Grid, r: number, c: number, on: boolean) {
  if (r < 0 || c < 0 || r >= g.length || c >= g.length) return;
  g[r][c] = { on, fixed: true };
}

function drawFinder(g: Grid, row: number, col: number) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const inner = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const on = inner && (
        r === 0 || r === 6 || c === 0 || c === 6 ||
        (r >= 2 && r <= 4 && c >= 2 && c <= 4)
      );
      setFixed(g, row + r, col + c, on);
    }
  }
}

function drawAlignment(g: Grid, version: number) {
  const centers = ALIGN[version];
  const size = g.length;
  for (const r of centers) {
    for (const c of centers) {
      const nearFinder =
        (r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8);
      if (nearFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(g, r + dr, c + dc, on);
        }
      }
    }
  }
}

function reserveFormat(g: Grid) {
  const size = g.length;
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFixed(g, 8, i, false);
      setFixed(g, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFixed(g, size - 1 - i, 8, false);
    setFixed(g, 8, size - 1 - i, false);
  }
  setFixed(g, size - 8, 8, true); // always dark
}

function formatBits(mask: number): number {
  // Level M is 0b00 in the format field.
  let value = (0b00 << 3) | mask;
  let bch = value << 10;
  for (let i = 14; i >= 10; i--) {
    if ((bch >> i) & 1) bch ^= 0b10100110111 << (i - 10);
  }
  value = ((value << 10) | bch) ^ 0b101010000010010;
  return value;
}

function placeFormat(g: Grid, mask: number) {
  const size = g.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >> i) & 1) === 1;
  // Around the top-left finder: down column 8, then left along row 8.
  for (let i = 0; i <= 5; i++) setFixed(g, i, 8, bit(i));
  setFixed(g, 7, 8, bit(6));
  setFixed(g, 8, 8, bit(7));
  setFixed(g, 8, 7, bit(8));
  for (let i = 9; i <= 14; i++) setFixed(g, 8, 14 - i, bit(i));
  // The copy split between the other two finders.
  for (let i = 0; i <= 7; i++) setFixed(g, 8, size - 1 - i, bit(i));
  for (let i = 8; i <= 14; i++) setFixed(g, size - 15 + i, 8, bit(i));
}

function maskAt(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;

  // Runs of five or more
  for (let i = 0; i < n; i++) {
    for (const line of [m[i], m.map((row) => row[i])]) {
      let run = 1;
      for (let j = 1; j < n; j++) {
        if (line[j] === line[j - 1]) {
          run++;
        } else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      if (run >= 5) score += run - 2;
    }
  }

  // 2x2 blocks of one colour
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c];
      if (m[r][c + 1] === v && m[r + 1][c] === v && m[r + 1][c + 1] === v) score += 3;
    }
  }

  // The finder-like 1:1:3:1:1 sequence
  const pattern = [true, false, true, true, true, false, true, false, false, false, false];
  const rev = [false, false, false, false, true, false, true, true, true, false, true];
  const hits = (line: boolean[]) => {
    let count = 0;
    for (let i = 0; i + 11 <= n; i++) {
      const slice = line.slice(i, i + 11);
      if (slice.every((v, j) => v === pattern[j])) count++;
      if (slice.every((v, j) => v === rev[j])) count++;
    }
    return count;
  };
  for (let i = 0; i < n; i++) score += 40 * (hits(m[i]) + hits(m.map((row) => row[i])));

  // Balance of dark modules
  const dark = m.flat().filter(Boolean).length;
  const ratio = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;

  return score;
}

/** The QR modules for `text`, as rows of booleans where true is a dark module. */
export function qrMatrix(text: string): boolean[][] {
  const data = Array.from(new TextEncoder().encode(text));
  const version = pickVersion(data.length);
  const spec = SPEC[version];
  const size = 17 + version * 4;

  // Bit stream: byte mode, length, payload, terminator, pad.
  const stream = new Bits();
  stream.push(0b0100, 4);
  stream.push(data.length, 8);
  for (const b of data) stream.push(b, 8);
  const dataCodewords = spec.blocks.reduce((a, b) => a + b, 0);
  const capacityBits = dataCodewords * 8;
  stream.push(0, Math.min(4, capacityBits - stream.length));
  stream.padToByte();
  const bytes = stream.bytes();
  const pad = [0xec, 0x11];
  for (let p = 0; bytes.length < dataCodewords; p++) bytes.push(pad[p % 2]);

  // Split into blocks, error-correct each, then interleave.
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const len of spec.blocks) {
    const block = bytes.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(ecCodewords(block, spec.ecPerBlock));
  }
  const final: number[] = [];
  const maxData = Math.max(...spec.blocks);
  for (let j = 0; j < maxData; j++) {
    for (const block of dataBlocks) if (j < block.length) final.push(block[j]);
  }
  for (let j = 0; j < spec.ecPerBlock; j++) {
    for (const block of ecBlocks) final.push(block[j]);
  }

  // Function patterns first, so data placement can skip them.
  const grid = blankGrid(size);
  drawFinder(grid, 0, 0);
  drawFinder(grid, 0, size - 7);
  drawFinder(grid, size - 7, 0);
  for (let i2 = 8; i2 < size - 8; i2++) {
    const on = i2 % 2 === 0;
    setFixed(grid, 6, i2, on);
    setFixed(grid, i2, 6, on);
  }
  drawAlignment(grid, version);
  reserveFormat(grid);

  // Data, up the right edge and down again in two-wide columns.
  const bitsOut: number[] = [];
  for (const byte of final) for (let b = 7; b >= 0; b--) bitsOut.push((byte >> b) & 1);
  let cursor = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5; // column 6 is the vertical timing line, step past it
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (grid[row][c].fixed) continue;
        grid[row][c] = { on: (bitsOut[cursor++] ?? 0) === 1, fixed: false };
      }
    }
    upward = !upward;
  }

  // Mask, score, keep the best.
  let best: { matrix: boolean[][]; score: number; mask: number } | null = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = grid.map((row) => row.map((cell) => cell.on));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!grid[r][c].fixed && maskAt(mask, r, c)) candidate[r][c] = !candidate[r][c];
      }
    }
    const withFormat = blankGrid(size);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) withFormat[r][c] = { on: candidate[r][c], fixed: grid[r][c].fixed };
    placeFormat(withFormat, mask);
    const plain = withFormat.map((row) => row.map((cell) => cell.on));
    const score = penalty(plain);
    if (!best || score < best.score) best = { matrix: plain, score, mask };
  }
  return best!.matrix;
}

/**
 * One SVG path for the dark modules, sized in module units. The caller sets the
 * viewBox to the quiet zone plus the matrix.
 */
export function qrPath(matrix: boolean[][], quiet = 2): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c]) parts.push(`M${c + quiet} ${r + quiet}h1v1h-1z`);
    }
  }
  return parts.join('');
}

export function qrSize(matrix: boolean[][], quiet = 2): number {
  return matrix.length + quiet * 2;
}
