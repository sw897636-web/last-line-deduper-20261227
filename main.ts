// Last-Line Deduper: keep the last copy of every distinct line, in the
// order of those last occurrences, byte-exactly.
//
// One backward walk over the raw bytes. Walking from the end, the first
// time a line is met is its last occurrence, so kept lines are compacted
// in place against the tail of the buffer and written out with one write.
// Lines are compared by all of their bytes, never by a hash alone:
//  - 1-2 byte lines go through a direct 64K seen table (no NUL bytes in
//    the input, so the packed key of a 1-byte and a 2-byte line differ);
//  - 3-8 byte lines are packed into two 32-bit words held in an
//    open-addressing table, so the stored key is the whole line;
//  - longer lines hash word by word into a second table that stores the
//    offset and length of the kept copy, and a hash hit is always
//    verified against every byte before a line is dropped.
// Only LF ends a line; every other byte, BOM included, is line content.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;
const a = new Uint8Array(buf.buffer, buf.byteOffset, n);
const dv = new DataView(buf.buffer, buf.byteOffset, n);

// Direct table for 1-2 byte lines.
const seen2 = new Uint8Array(65536);

// Open-addressing table for 3-8 byte lines: interleaved (wordA, wordB)
// pairs, wordA == 0 marks an empty slot (a line's first byte is never 0).
let cap = 1024;
while (cap < n / 8) cap *= 2;
let tab = new Int32Array(cap * 2);
let tabEnd = cap * 2;
let shift = 32;
for (let c = cap; c > 1; c >>= 1) shift--;
let count = 0;
let limit = (cap * 7) / 10;

// Table for lines over 8 bytes: offset of the kept copy in the compacted
// tail, its length, and its hash. Offset -1 marks an empty slot.
let capL = 1024;
while (capL < n / 16) capL *= 2;
let maskL = capL - 1;
let tOff = new Int32Array(capL).fill(-1);
let tLen = new Int32Array(capL);
let tHash = new Int32Array(capL);
let countL = 0;
let limitL = (capL * 7) / 10;

let writeEnd = n;
let end = n;
let pending = -1;

while (end > 0) {
  let s = end - 2;
  while (s >= 0 && a[s] !== 10) s--;
  s++;
  const len = end - 1 - s;
  let dup = false;

  if (len <= 2) {
    const k = len === 1 ? a[s] : a[s] | (a[s + 1] << 8);
    if (seen2[k]) dup = true;
    else seen2[k] = 1;
  } else if (len <= 8) {
    let A;
    let B;
    if (s + 8 <= n) {
      A = dv.getInt32(s, true);
      if (len < 4) A &= (1 << (len * 8)) - 1;
      if (len <= 4) {
        B = 0;
      } else {
        B = dv.getInt32(s + 4, true);
        if (len < 8) B &= (1 << ((len - 4) * 8)) - 1;
      }
    } else {
      A = 0;
      B = 0;
      for (let i = len - 1; i >= 4; i--) B = (B << 8) | a[s + i];
      for (let i = (len < 4 ? len : 4) - 1; i >= 0; i--) A = (A << 8) | a[s + i];
    }
    let h = Math.imul(A ^ Math.imul(B, 0x9e3779b1), 0x85ebca6b);
    let idx = (h >>> shift) * 2;
    while (true) {
      const ta = tab[idx];
      if (ta === 0) {
        tab[idx] = A;
        tab[idx + 1] = B;
        count++;
        if (count >= limit) {
          const old = tab;
          const oldEnd = tabEnd;
          cap *= 2;
          shift--;
          tab = new Int32Array(cap * 2);
          tabEnd = cap * 2;
          limit = (cap * 7) / 10;
          for (let i = 0; i < oldEnd; i += 2) {
            const oa = old[i];
            if (oa !== 0) {
              const ob = old[i + 1];
              const oh = Math.imul(oa ^ Math.imul(ob, 0x9e3779b1), 0x85ebca6b);
              let j = (oh >>> shift) * 2;
              while (tab[j] !== 0) {
                j += 2;
                if (j >= tabEnd) j = 0;
              }
              tab[j] = oa;
              tab[j + 1] = ob;
            }
          }
        }
        break;
      }
      if (ta === A && tab[idx + 1] === B) {
        dup = true;
        break;
      }
      idx += 2;
      if (idx >= tabEnd) idx = 0;
    }
  } else {
    let h = len | 0;
    let i = s;
    const e = s + len;
    while (i + 4 <= e) {
      h = Math.imul(h ^ dv.getInt32(i, true), 0x01000193);
      i += 4;
    }
    while (i < e) {
      h = Math.imul(h ^ a[i], 0x01000193);
      i++;
    }
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
    let idx = h & maskL;
    while (true) {
      const off = tOff[idx];
      if (off < 0) {
        tLen[idx] = len;
        tHash[idx] = h;
        pending = idx;
        countL++;
        break;
      }
      if (tLen[idx] === len && tHash[idx] === h) {
        let eq = true;
        let j = 0;
        while (j + 4 <= len) {
          if (dv.getInt32(off + j, true) !== dv.getInt32(s + j, true)) {
            eq = false;
            break;
          }
          j += 4;
        }
        if (eq) {
          while (j < len) {
            if (a[off + j] !== a[s + j]) {
              eq = false;
              break;
            }
            j++;
          }
        }
        if (eq) {
          dup = true;
          break;
        }
      }
      idx = (idx + 1) & maskL;
    }
    if (!dup && countL >= limitL) {
      const oOff = tOff;
      const oLen = tLen;
      const oHash = tHash;
      const oCap = capL;
      capL *= 2;
      maskL = capL - 1;
      tOff = new Int32Array(capL).fill(-1);
      tLen = new Int32Array(capL);
      tHash = new Int32Array(capL);
      limitL = (capL * 7) / 10;
      for (let i2 = 0; i2 < oCap; i2++) {
        if (oOff[i2] >= 0) {
          let j = oHash[i2] & maskL;
          while (tOff[j] >= 0) j = (j + 1) & maskL;
          tOff[j] = oOff[i2];
          tLen[j] = oLen[i2];
          tHash[j] = oHash[i2];
        }
      }
      // The line just inserted had no offset yet; reinsert it as pending.
      let j = h & maskL;
      while (tOff[j] >= 0) j = (j + 1) & maskL;
      tLen[j] = len;
      tHash[j] = h;
      pending = j;
    }
  }

  if (!dup) {
    writeEnd -= len + 1;
    if (writeEnd !== s) {
      if (len >= 3 && len <= 7) {
        const x = dv.getInt32(s, true);
        const y = dv.getInt32(s + len - 3, true);
        dv.setInt32(writeEnd, x, true);
        dv.setInt32(writeEnd + len - 3, y, true);
      } else if (len > 7) {
        // Read the head word first: with a small shift the chunk above it
        // would otherwise overwrite its source bytes before it is read.
        const head = dv.getInt32(s, true);
        let i = len - 3;
        while (i > 0) {
          dv.setInt32(writeEnd + i, dv.getInt32(s + i, true), true);
          i -= 4;
        }
        dv.setInt32(writeEnd, head, true);
      } else {
        for (let i = len; i >= 0; i--) a[writeEnd + i] = a[s + i];
      }
    }
    if (len > 8) tOff[pending] = writeEnd;
  }
  end = s;
}

const id = name.endsWith('.in') ? name.slice(0, -3) : name;
writeFileSync(outDir + '/' + id + '.out', buf.subarray(writeEnd));
