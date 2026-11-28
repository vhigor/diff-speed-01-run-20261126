// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the patch makefun-diff returns for
// input { old, new }, by the same rule, computed with integer line ids and typed arrays instead of path objects.
//
// Lines: a text is cut after every "\n" (the only separator; a "\r" is part of its line), and a last line with
// no "\n" is a line too. Two lines are equal only when they are the same code units, newline included. Each
// distinct line is interned to an integer id once, so every later comparison is an integer compare.
//
// The edit script: the common prefix of lines is kept, then the common suffix of the lines left; between them
// Myers's greedy search runs from the first lines. For d edits and each diagonal k = x - y, the furthest point
// reached is one old line past the furthest (d-1)-point on diagonal k - 1 (a deletion) or one new line past the
// furthest (d-1)-point on diagonal k + 1 (an insertion), whichever lies further into the old text, the deletion
// when both reach the same point; a move past either text's end is no candidate, and no edge diagonal is pruned.
// From that point every line equal in both texts is kept as far as it goes. The first path to reach both ends is
// the script. The furthest x of every (d, k) is kept in one triangular Int32Array (row d at offset d*d), and
// the script is recovered by walking back through those rows with the same candidate rule, so the script —
// tie-breaks included — is the reference's own.
//
// The patch: a first line "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then each hunk's line
// "@ os ol ns nl" and one line per line it covers, "=" kept, "-" deleted, "+" inserted; each run of changes
// lists its deletions before its insertions and shows up to 3 kept lines before and after it, and two runs at
// most 6 kept lines apart share a hunk. A line that ends its text with no newline is written with one and
// followed by a line "%". Identical texts are the first line alone.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/** Cut text into lines (each with its "\n", the last without when the text has none) and intern each to an id. */
function tokenize(text, lines, ids, intern) {
  const len = text.length;
  let start = 0;
  while (start < len) {
    const idx = text.indexOf('\n', start);
    let line;
    if (idx === -1) {
      line = text.slice(start);
      start = len;
    } else {
      line = text.slice(start, idx + 1);
      start = idx + 1;
    }
    lines.push(line);
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
    }
    ids.push(id);
  }
}

/** Append a run of `count` lines of `kind` to the run lists, merging with the last run when kinds match. */
function pushRun(kinds, counts, kind, count) {
  const last = kinds.length - 1;
  if (last >= 0 && kinds[last] === kind) counts[last] += count;
  else {
    kinds.push(kind);
    counts.push(count);
  }
}

/** The runs of the edit script of a into b (integer line ids), appended to kinds/counts by the header's rule. */
function editRuns(a, b, kinds, counts) {
  const n = a.length;
  const m = b.length;
  if (n === 0) {
    if (m > 0) pushRun(kinds, counts, INSERT, m);
    return;
  }
  if (m === 0) {
    pushRun(kinds, counts, DELETE, n);
    return;
  }
  // Triangular furthest-x table: row d holds diagonals -d..d at offset d*d; -1 marks a diagonal no path reaches.
  let cap = 1 << 16;
  let v = new Int32Array(cap);
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  v[0] = x;
  let depth = -1;
  if (x === n && x === m) {
    depth = 0;
  } else {
    search: for (let d = 1; d <= n + m; d++) {
      const need = (d + 1) * (d + 1);
      if (need > cap) {
        let next = cap;
        while (next < need) next *= 2;
        const grown = new Int32Array(next);
        grown.set(v);
        v = grown;
        cap = next;
      }
      const base = d * d;
      // Row d-1 sits 2d-1 slots before row d: diagonal k-1 is at idx-2d-1, diagonal k+1 at idx-2d+1.
      const back = 2 * d - 1;
      for (let k = -d, idx = base; k <= d; k += 2, idx += 2) {
        let byDeletion = -1;
        let byInsertion = -1;
        if (k > -d) {
          const pv = v[idx - back - 2];
          if (pv >= 0 && pv < n) byDeletion = pv + 1;
        }
        if (k < d) {
          const pv = v[idx - back];
          if (pv >= 0 && pv - k <= m) byInsertion = pv;
        }
        if (byDeletion < 0 && byInsertion < 0) {
          v[idx] = -1;
          continue;
        }
        let xx = byDeletion >= byInsertion ? byDeletion : byInsertion;
        let y = xx - k;
        while (xx < n && y < m && a[xx] === b[y]) {
          xx++;
          y++;
        }
        v[idx] = xx;
        if (xx === n && y === m) {
          depth = d;
          break search;
        }
      }
    }
  }
  if (depth < 0) throw new Error('diff: the search ended without reaching both ends');
  // Walk back from (depth, n - m): at each row the same candidate rule names the move that arrived here.
  const revKinds = [];
  const revCounts = [];
  let k = n - m;
  let xx = v[depth * depth + k + depth];
  for (let d = depth; d > 0; d--) {
    const prev = (d - 1) * (d - 1);
    let byDeletion = -1;
    let byInsertion = -1;
    let pvDeletion = -1;
    let pvInsertion = -1;
    if (k > -d) {
      pvDeletion = v[prev + k + d - 2];
      if (pvDeletion >= 0 && pvDeletion < n) byDeletion = pvDeletion + 1;
    }
    if (k < d) {
      pvInsertion = v[prev + k + d];
      if (pvInsertion >= 0 && pvInsertion - k <= m) byInsertion = pvInsertion;
    }
    if (byDeletion >= byInsertion) {
      const snake = xx - byDeletion;
      if (snake > 0) pushRun(revKinds, revCounts, KEEP, snake);
      pushRun(revKinds, revCounts, DELETE, 1);
      xx = pvDeletion;
      k -= 1;
    } else {
      const snake = xx - byInsertion;
      if (snake > 0) pushRun(revKinds, revCounts, KEEP, snake);
      pushRun(revKinds, revCounts, INSERT, 1);
      xx = pvInsertion;
      k += 1;
    }
  }
  if (xx > 0) pushRun(revKinds, revCounts, KEEP, xx);
  for (let i = revKinds.length - 1; i >= 0; i--) pushRun(kinds, counts, revKinds[i], revCounts[i]);
}

/** Push one patch line: the op, the line, and "%" on its own line when the line had no newline. */
function written(out, op, line) {
  out.push(op, line);
  if (line.charCodeAt(line.length - 1) !== 10) out.push('\n%\n');
}

/** makefun-diff 1.0.0's patch of input.old into input.new, computed faster. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = [];
  const bLines = [];
  const aIdList = [];
  const bIdList = [];
  const intern = new Map();
  tokenize(input.old, aLines, aIdList, intern);
  tokenize(input.new, bLines, bIdList, intern);
  const aIds = Int32Array.from(aIdList);
  const bIds = Int32Array.from(bIdList);
  const n = aIds.length;
  const m = bIds.length;

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const kinds = [];
  const counts = [];
  if (prefix > 0) pushRun(kinds, counts, KEEP, prefix);
  editRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix), kinds, counts);
  if (suffix > 0) pushRun(kinds, counts, KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const chO = [];
  const chP = [];
  const chDels = [];
  const chIns = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const count = counts[i];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    const last = chO.length - 1;
    if (last < 0 || chO[last] + chDels[last] !== o || chP[last] + chIns[last] !== p) {
      chO.push(o);
      chP.push(p);
      chDels.push(0);
      chIns.push(0);
    }
    const at = chO.length - 1;
    if (kind === DELETE) {
      chDels[at] += count;
      o += count;
      deleted += count;
    } else {
      chIns[at] += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunkStarts = [];
  for (let i = 0; i < chO.length; i++) {
    if (i === 0 || chO[i] - (chO[i - 1] + chDels[i - 1]) > 2 * CONTEXT) hunkStarts.push(i);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunkStarts.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let h = 0; h < hunkStarts.length; h++) {
    const first = hunkStarts[h];
    const last = (h + 1 < hunkStarts.length ? hunkStarts[h + 1] : chO.length) - 1;
    const oldStart = Math.max(0, chO[first] - CONTEXT);
    const newStart = chP[first] - (chO[first] - oldStart);
    const after = Math.min(CONTEXT, n - (chO[last] + chDels[last]));
    const oldEnd = chO[last] + chDels[last] + after;
    const newEnd = chP[last] + chIns[last] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let c = first; c <= last; c++) {
      for (; at < chO[c]; at++) written(out, '=', aLines[at]);
      for (let i = 0; i < chDels[c]; i++) written(out, '-', aLines[chO[c] + i]);
      for (let i = 0; i < chIns[c]; i++) written(out, '+', bLines[chP[c] + i]);
      at = chO[c] + chDels[c];
    }
    for (; at < oldEnd; at++) written(out, '=', aLines[at]);
  }
  return out.join('');
}
