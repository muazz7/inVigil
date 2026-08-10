import type { ComparisonMode } from '@invigil/protocol';

/**
 * Output comparison (P1-08).
 *
 * These four functions decide whether a student passed. A bug here silently
 * changes marks, so every mode is pure, has no I/O, and is golden-file tested.
 *
 * The default mode is `trim_trailing` because the overwhelmingly common
 * "failure" in a real lab is a trailing newline the student cannot see.
 */

export interface ComparisonOptions {
  mode: ComparisonMode;
  /** Only used by float_epsilon. */
  epsilon?: number;
}

export function outputMatches(
  actual: string,
  expected: string,
  options: ComparisonOptions,
): boolean {
  switch (options.mode) {
    case 'exact':
      return actual === expected;
    case 'trim_trailing':
      return trimTrailing(actual) === trimTrailing(expected);
    case 'token':
      return tokens(actual).join(' ') === tokens(expected).join(' ');
    case 'float_epsilon':
      return floatMatches(actual, expected, options.epsilon ?? 1e-6);
  }
}

/**
 * Strip trailing whitespace from every line, then trailing blank lines. What
 * survives is the output the student meant to produce.
 */
export function trimTrailing(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

/** All whitespace collapses; only the sequence of non-space tokens matters. */
export function tokens(text: string): string[] {
  return text.split(/\s+/).filter((t) => t.length > 0);
}

/**
 * Token-wise comparison where anything parsing as a number is compared with a
 * tolerance. Non-numeric tokens must still match exactly, so a program that
 * prints "YES 3.0000001" is not accepted against "NO 3.0".
 */
function floatMatches(actual: string, expected: string, epsilon: number): boolean {
  const a = tokens(actual);
  const b = tokens(expected);
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;

    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;

    // Relative tolerance for large magnitudes, absolute for values near zero.
    const diff = Math.abs(nx - ny);
    const scale = Math.max(1, Math.abs(ny));
    if (diff > epsilon * scale) return false;
  }
  return true;
}

/**
 * Remove sandbox paths from compiler output before a student sees it
 * (`/box/main.cpp:4:1: error` → `main.cpp:4:1: error`).
 *
 * Leaking the box layout is both a security smell and confusing to read.
 */
export function scrubPaths(output: string): string {
  return output
    .replace(/\/box\/+/g, '')
    .replace(/\/tmp\/invigil-[A-Za-z0-9_-]+\/+/g, '')
    .replace(/[A-Za-z]:\\[^\s:]*\\invigil-[A-Za-z0-9_-]+\\+/g, '');
}

/** Cap output at the configured limit; the caller turns this into OLE. */
export function truncateOutput(
  output: string,
  capBytes: number,
): { text: string; truncated: boolean } {
  const buffer = Buffer.from(output, 'utf8');
  if (buffer.byteLength <= capBytes) return { text: output, truncated: false };
  return { text: buffer.subarray(0, capBytes).toString('utf8'), truncated: true };
}
