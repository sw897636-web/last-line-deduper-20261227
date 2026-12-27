# Last-Line Deduper

[![make.fun bounty](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/sw897636-web/last-line-deduper-20261227/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/sw897636-web/last-line-deduper-20261227/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Entry for the [make.fun](https://make.fun) bounty "Last-Line Deduper: fastest
Node 22 dedup". `main.ts` runs under Node 22 with no arguments: it reads the
single `<id>.in` file in `/input` and writes `/output/<id>.out` holding one
copy of every distinct line — the copy at its last occurrence — in the order
of those last occurrences, byte-exactly.

How it works: one backward walk over the raw bytes (the first time a line is
met from the end is its last occurrence), kept lines compacted in place
against the tail of the buffer, one read and one write. Short lines are
packed whole into table keys (a direct 64K table for 1–2 bytes, an
open-addressing word-pair table for 3–8 bytes); longer lines are hashed word
by word and every hash hit is verified against all of its bytes before a
line is dropped, so hash collisions can never merge two different lines.
Only LF ends a line; BOM and every other byte are line content.

MIT licensed; see `LICENSE`.
