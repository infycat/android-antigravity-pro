/**
 * Web Worker for computing line-level diff statistics.
 *
 * Receives messages of the shape:
 *   { id: string, original: string, modified: string }
 *
 * Posts back messages of the shape:
 *   { id: string, additions: number, deletions: number }
 *   OR
 *   { id: string, error: string }
 *
 * The `id` field allows the caller to multiplex many concurrent requests
 * through a single worker instance.
 *
 * This file is intentionally self-contained (no imports) so it can be served
 * as a plain static asset.
 */

/**
 * Splits content into lines with the trailing '\n' kept attached to each line
 * (jsdiff `diffLines` tokenization). A trailing newline therefore does NOT
 * produce a phantom empty last line, and a missing trailing newline makes the
 * last line a distinct token (so 'a' vs 'a\n' counts as +1/-1, like git).
 *
 * @param {string} content
 * @returns {string[]}
 */
function splitLines(content) {
  if (content === '') return [];
  const parts = content.split('\n');
  const lines = [];
  for (let i = 0; i < parts.length - 1; i++) {
    lines.push(parts[i] + '\n');
  }
  const last = parts[parts.length - 1];
  if (last !== '') {
    lines.push(last);
  }
  return lines;
}

/**
 * Computes line-level diff statistics between two strings.
 * This is a minimal implementation that uses the LCS (Longest Common
 * Subsequence) length to derive the number of added and deleted lines.
 *
 * @param {string} original
 * @param {string} modified
 * @returns {{ additions: number, deletions: number }}
 */
function computeDiffStats(original, modified) {
  if (original === modified) {
    return {additions: 0, deletions: 0};
  }

  const originalLines = splitLines(original);
  const modifiedLines = splitLines(modified);

  const mInitial = originalLines.length;
  const nInitial = modifiedLines.length;

  // 1. Prefix Trimming: Skip identical leading lines
  let start = 0;
  while (
    start < mInitial &&
    start < nInitial &&
    originalLines[start] === modifiedLines[start]
  ) {
    start++;
  }

  // 2. Suffix Trimming: Skip identical trailing lines
  let mEnd = mInitial - 1;
  let nEnd = nInitial - 1;
  while (
    mEnd >= start &&
    nEnd >= start &&
    originalLines[mEnd] === modifiedLines[nEnd]
  ) {
    mEnd--;
    nEnd--;
  }

  const M = mEnd - start + 1;
  const N = nEnd - start + 1;

  // If either trimmed window is empty, the remainder is purely additions or deletions
  if (M === 0) {
    return {additions: N, deletions: 0};
  }
  if (N === 0) {
    return {additions: 0, deletions: M};
  }

  // 3. Myers' Diff Algorithm O(ND) on the remaining window
  // We only need the current diagonal frontier V, avoiding history allocation.
  const MAX = M + N;
  const V = new Int32Array(2 * MAX + 1);
  V[MAX + 1] = 0;

  for (let d = 0; d <= MAX; d++) {
    for (let k = -d; k <= d; k += 2) {
      const index = k + MAX;
      let x;

      // Decide whether to move down (insertion) or right (deletion)
      if (k === -d || (k !== d && V[index - 1] < V[index + 1])) {
        x = V[index + 1];
      } else {
        x = V[index - 1] + 1;
      }
      let y = x - k;

      // Follow diagonals (matching lines)
      while (
        x < M &&
        y < N &&
        originalLines[start + x] === modifiedLines[start + y]
      ) {
        x++;
        y++;
      }

      V[index] = x;

      // Check if we've reached the end of the trimmed window
      if (x >= M && y >= N) {
        // d is the total number of differences (additions + deletions)
        // delta is the net change in line count (additions - deletions)
        const delta = N - M;
        const additions = (d + delta) / 2;
        const deletions = (d - delta) / 2;
        return {additions, deletions};
      }
    }
  }

  return {additions: 0, deletions: 0};
}

function computeDiffArrays(oldArr, newArr, ignoreWhitespace) {
  const mInitial = oldArr.length;
  const nInitial = newArr.length;

  // Comparison arrays: normalized copies when ignoring whitespace (git diff -w
  // semantics). Output values are always sliced from the original arrays.
  const cmpOld =
      ignoreWhitespace ? oldArr.map((s) => s.replace(/\s+/g, '')) : oldArr;
  const cmpNew =
      ignoreWhitespace ? newArr.map((s) => s.replace(/\s+/g, '')) : newArr;

  // 1. Prefix Trimming
  let start = 0;
  while (start < mInitial && start < nInitial &&
         cmpOld[start] === cmpNew[start]) {
    start++;
  }

  // 2. Suffix Trimming
  let mEnd = mInitial - 1;
  let nEnd = nInitial - 1;
  while (mEnd >= start && nEnd >= start && cmpOld[mEnd] === cmpNew[nEnd]) {
    mEnd--;
    nEnd--;
  }

  const M = mEnd - start + 1;
  const N = nEnd - start + 1;

  const result = [];

  // Add prefix as common
  if (start > 0) {
    result.push({value: newArr.slice(0, start), count: start});
  }

  if (M === 0 && N > 0) {
    // Pure additions
    result.push({value: newArr.slice(start, start + N), count: N, added: true});
  } else if (N === 0 && M > 0) {
    // Pure deletions
    result.push(
        {value: oldArr.slice(start, start + M), count: M, removed: true});
  } else if (M > 0 && N > 0) {
    // Run Myers' on the trimmed middle
    const middleDiff =
        myersDiff(cmpOld.slice(start, mEnd + 1), cmpNew.slice(start, nEnd + 1));
    // Map middleDiff indices back and add to result
    for (let i = 0; i < middleDiff.length; i++) {
      const change = middleDiff[i];
      if (change.type === 'common') {
        result.push({
          value: newArr.slice(
              change.startNew + start, change.startNew + start + change.count),
          count: change.count
        });
      } else if (change.type === 'add') {
        result.push({
          value: newArr.slice(
              change.startNew + start, change.startNew + start + change.count),
          count: change.count,
          added: true
        });
      } else if (change.type === 'remove') {
        result.push({
          value: oldArr.slice(
              change.startOld + start, change.startOld + start + change.count),
          count: change.count,
          removed: true
        });
      }
    }
  }

  // Add suffix as common
  const suffixCount = mInitial - (mEnd + 1);
  if (suffixCount > 0) {
    result.push({value: newArr.slice(nEnd + 1), count: suffixCount});
  }

  return result;
}

function myersDiff(oldArr, newArr) {
  const M = oldArr.length;
  const N = newArr.length;
  const MAX = M + N;
  const V = new Int32Array(2 * MAX + 1);
  const history = [];

  V[MAX + 1] = 0;

  for (let d = 0; d <= MAX; d++) {
    history.push(new Int32Array(V));

    for (let k = -d; k <= d; k += 2) {
      const index = k + MAX;
      let x;
      if (k === -d || (k !== d && V[index - 1] < V[index + 1])) {
        x = V[index + 1];
      } else {
        x = V[index - 1] + 1;
      }
      let y = x - k;

      while (x < M && y < N && oldArr[x] === newArr[y]) {
        x++;
        y++;
      }

      V[index] = x;

      if (x >= M && y >= N) {
        return backtrack(history, M, N, MAX);
      }
    }
  }
  return [];
}

function backtrack(history, M, N, MAX) {
  const changes = [];
  let x = M;
  let y = N;

  for (let d = history.length - 1; d >= 0; d--) {
    const V = history[d];
    const k = x - y;
    const index = k + MAX;

    let prevK;
    if (k === -d || (k !== d && V[index - 1] < V[index + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = V[prevK + MAX];
    const prevY = prevX - prevK;

    let midX, midY;
    let type;

    if (k === -d || (k !== d && V[index - 1] < V[index + 1])) {
      midX = prevX;
      midY = prevY + 1;
      type = 'add';
    } else {
      midX = prevX + 1;
      midY = prevY;
      type = 'remove';
    }

    const commonLength = x - midX;
    if (commonLength > 0) {
      changes.push({
        type: 'common',
        startOld: midX,
        startNew: midY,
        count: commonLength
      });
    }

    if (d > 0) {
      if (type === 'add') {
        changes.push({type: 'add', startNew: prevY, count: 1});
      } else {
        changes.push({type: 'remove', startOld: prevX, count: 1});
      }
    }

    x = prevX;
    y = prevY;
  }

  changes.reverse();
  return groupReversedChanges(changes);
}

function groupReversedChanges(changes) {
  if (changes.length === 0) return [];
  const grouped = [];
  let current = changes[0];

  for (let i = 1; i < changes.length; i++) {
    const c = changes[i];
    if (c.type === current.type &&
        ((c.type === 'common' &&
          c.startOld === current.startOld + current.count &&
          c.startNew === current.startNew + current.count) ||
         (c.type === 'add' &&
          c.startNew === current.startNew + current.count) ||
         (c.type === 'remove' &&
          c.startOld === current.startOld + current.count))) {
      current.count += c.count;
    } else {
      grouped.push(current);
      current = c;
    }
  }
  grouped.push(current);
  return grouped;
}

function utf8Bytes(str) {
  const s = String(str || '');
  if (typeof TextEncoder === 'function') {
    return new TextEncoder().encode(s).length;
  }
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

function estimateLines(str) {
  if (!str) return 0;
  let count = 1;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 10) count++;
  }
  if (str.charCodeAt(str.length - 1) === 10) count--;
  return count;
}

function stripTrailingNewline(line) {
  return line.endsWith('\n') ? line.slice(0, -1) : line;
}

function computeUnifiedDiff(params) {
  const opts = params || {};
  const original = opts.original === undefined || opts.original === null ? '' : String(opts.original);
  const modified = opts.modified === undefined || opts.modified === null ? '' : String(opts.modified);
  const rawPath = String(opts.path || opts.filePath || 'file').replace(/^\/+/, '') || 'file';
  const maxBytes = typeof opts.maxBytes === 'number' && opts.maxBytes > 0 ? opts.maxBytes : 262144;
  const maxLines = typeof opts.maxLines === 'number' && opts.maxLines > 0 ? opts.maxLines : 4000;
  const contextLines = typeof opts.contextLines === 'number' && opts.contextLines >= 0 ? Math.floor(opts.contextLines) : 3;
  const force = Boolean(opts.force);
  const ignoreWhitespace = Boolean(opts.ignoreWhitespace);

  const originalBytes = utf8Bytes(original);
  const modifiedBytes = utf8Bytes(modified);
  const origLineEst = estimateLines(original);
  const modLineEst = estimateLines(modified);
  const lineEstimate = Math.max(origLineEst, modLineEst);

  if (!force) {
    if (originalBytes > maxBytes || modifiedBytes > maxBytes) {
      return {
        lazyRequired: true,
        reason: 'maxBytes',
        originalBytes,
        modifiedBytes,
        lineEstimate
      };
    }
    if (lineEstimate > maxLines) {
      return {
        lazyRequired: true,
        reason: 'maxLines',
        originalBytes,
        modifiedBytes,
        lineEstimate
      };
    }
  }

  if (original === modified) {
    return {
      lazyRequired: false,
      additions: 0,
      deletions: 0,
      hunks: [],
      patchText: `--- a/${rawPath}\n+++ b/${rawPath}\n`
    };
  }

  const oldLines = splitLines(original);
  const newLines = splitLines(modified);
  const changes = computeDiffArrays(oldLines, newLines, ignoreWhitespace);

  // Build flat stream of ops: { kind: 'context'|'add'|'remove', text, oldLineNo, newLineNo, hasNewline }
  const ops = [];
  let oldCursor = 1;
  let newCursor = 1;
  let additions = 0;
  let deletions = 0;

  for (let i = 0; i < changes.length; i++) {
    const ch = changes[i];
    const vals = ch.value || [];
    for (let j = 0; j < vals.length; j++) {
      const rawLine = vals[j];
      const hasNewline = rawLine.endsWith('\n');
      const text = stripTrailingNewline(rawLine);
      if (ch.added) {
        additions++;
        ops.push({kind: 'add', text, oldNo: oldCursor, newNo: newCursor, hasNewline});
        newCursor++;
      } else if (ch.removed) {
        deletions++;
        ops.push({kind: 'remove', text, oldNo: oldCursor, newNo: newCursor, hasNewline});
        oldCursor++;
      } else {
        ops.push({kind: 'context', text, oldNo: oldCursor, newNo: newCursor, hasNewline});
        oldCursor++;
        newCursor++;
      }
    }
  }

  // Locate changed op indices and group into hunks with contextLines
  const changeIndices = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].kind !== 'context') changeIndices.push(i);
  }

  const hunks = [];
  if (changeIndices.length > 0) {
    let hunkStart = Math.max(0, changeIndices[0] - contextLines);
    let hunkEnd = Math.min(ops.length - 1, changeIndices[0] + contextLines);

    for (let k = 1; k < changeIndices.length; k++) {
      const nextStart = Math.max(0, changeIndices[k] - contextLines);
      const nextEnd = Math.min(ops.length - 1, changeIndices[k] + contextLines);
      if (nextStart <= hunkEnd + 1) {
        hunkEnd = Math.max(hunkEnd, nextEnd);
      } else {
        hunks.push(buildHunk(ops, hunkStart, hunkEnd));
        hunkStart = nextStart;
        hunkEnd = nextEnd;
      }
    }
    hunks.push(buildHunk(ops, hunkStart, hunkEnd));
  }

  const patchLines = [`--- a/${rawPath}`, `+++ b/${rawPath}`];
  for (let i = 0; i < hunks.length; i++) {
    patchLines.push(hunks[i].header);
    for (let j = 0; j < hunks[i].lines.length; j++) {
      patchLines.push(hunks[i].lines[j]);
    }
  }

  return {
    lazyRequired: false,
    additions,
    deletions,
    hunks,
    patchText: patchLines.join('\n') + '\n'
  };
}

function buildHunk(ops, startIdx, endIdx) {
  let oldStart = 0;
  let newStart = 0;
  let oldCount = 0;
  let newCount = 0;
  let oldSet = false;
  let newSet = false;
  const lines = [];

  for (let i = startIdx; i <= endIdx; i++) {
    const op = ops[i];
    if (op.kind === 'context') {
      if (!oldSet) { oldStart = op.oldNo; oldSet = true; }
      if (!newSet) { newStart = op.newNo; newSet = true; }
      oldCount++;
      newCount++;
      lines.push(' ' + op.text);
      if (!op.hasNewline) lines.push('\\ No newline at end of file');
    } else if (op.kind === 'remove') {
      if (!oldSet) { oldStart = op.oldNo; oldSet = true; }
      if (!newSet) { newStart = Math.max(0, op.newNo - 1); }
      oldCount++;
      lines.push('-' + op.text);
      if (!op.hasNewline) lines.push('\\ No newline at end of file');
    } else if (op.kind === 'add') {
      if (!oldSet) { oldStart = Math.max(0, op.oldNo - 1); }
      if (!newSet) { newStart = op.newNo; newSet = true; }
      newCount++;
      lines.push('+' + op.text);
      if (!op.hasNewline) lines.push('\\ No newline at end of file');
    }
  }

  if (!oldSet && oldCount === 0 && ops[startIdx]) {
    oldStart = Math.max(0, ops[startIdx].oldNo - 1);
  }
  if (!newSet && newCount === 0 && ops[startIdx]) {
    newStart = Math.max(0, ops[startIdx].newNo - 1);
  }

  const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
  return {oldStart, oldCount, newStart, newCount, header, lines};
}

function handleDiffMessage(data) {
  const payload = data || {};
  const {id, type, original, modified, oldArr, newArr, ignoreWhitespace} = payload;
  if (type === 'unifiedDiff') {
    const result = computeUnifiedDiff(payload);
    return {id, type: 'unifiedDiff', ...result};
  }
  if (type === 'diffArrays' || (oldArr && newArr)) {
    const result = computeDiffArrays(oldArr, newArr, ignoreWhitespace);
    return {
      id,
      type: 'diffArrays',
      changes: result,
    };
  }
  if (type === 'diffStats' || (original !== undefined && modified !== undefined)) {
    const result = computeDiffStats(original, modified);
    return {
      id,
      type: 'diffStats',
      additions: result.additions,
      deletions: result.deletions,
    };
  }
  throw new Error(`Unknown or incomplete message type: ${type}`);
}

if (typeof self !== 'undefined') {
  self.onmessage = function(event) {
    const id = event && event.data ? event.data.id : undefined;
    try {
      self.postMessage(handleDiffMessage(event.data));
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error(`[DiffWorker] Error in job ${id}:`, errorMsg);
      self.postMessage({
        id,
        error: errorMsg,
      });
    }
  };
}

if (typeof module === 'object' && module && module.exports) {
  module.exports = {
    splitLines,
    computeDiffStats,
    computeDiffArrays,
    computeUnifiedDiff,
    handleDiffMessage
  };
}
