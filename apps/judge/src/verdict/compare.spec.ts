import { describe, expect, it } from 'vitest';
import { outputMatches, scrubPaths, tokens, trimTrailing, truncateOutput } from './compare';

const exact = { mode: 'exact' } as const;
const trim = { mode: 'trim_trailing' } as const;
const token = { mode: 'token' } as const;
const float = { mode: 'float_epsilon', epsilon: 1e-6 } as const;

describe('exact', () => {
  it('accepts identical output', () => {
    expect(outputMatches('15\n', '15\n', exact)).toBe(true);
  });

  it('rejects a missing trailing newline', () => {
    expect(outputMatches('15', '15\n', exact)).toBe(false);
  });
});

describe('trim_trailing (the default)', () => {
  it.each([
    ['15\n', '15\n'],
    ['15', '15\n'],
    ['15\n\n\n', '15\n'],
    ['15   \n', '15\n'],
    ['15\r\n', '15\n'],
    ['1 2\n3 4\n', '1 2\n3 4'],
  ])('accepts %j against %j', (actual, expected) => {
    expect(outputMatches(actual, expected, trim)).toBe(true);
  });

  it('does not ignore leading whitespace', () => {
    expect(outputMatches('  15\n', '15\n', trim)).toBe(false);
  });

  it('does not ignore internal differences', () => {
    expect(outputMatches('1 2\n', '1  2\n', trim)).toBe(false);
  });

  it('rejects a genuinely wrong answer', () => {
    expect(outputMatches('16\n', '15\n', trim)).toBe(false);
  });
});

describe('token', () => {
  it('ignores all whitespace shape', () => {
    expect(outputMatches('1   2\n\n3\n', '1 2 3', token)).toBe(true);
  });

  it('still respects order', () => {
    expect(outputMatches('2 1', '1 2', token)).toBe(false);
  });

  it('still respects count', () => {
    expect(outputMatches('1 2 3', '1 2', token)).toBe(false);
  });
});

describe('float_epsilon', () => {
  it('accepts a value within tolerance', () => {
    expect(outputMatches('3.1415926', '3.1415927', float)).toBe(true);
  });

  it('rejects a value outside tolerance', () => {
    expect(outputMatches('3.1415', '3.1415927', float)).toBe(false);
  });

  it('scales tolerance with magnitude', () => {
    expect(outputMatches('1000000.4', '1000000.0', { mode: 'float_epsilon', epsilon: 1e-3 })).toBe(
      true,
    );
  });

  it('compares non-numeric tokens exactly', () => {
    expect(outputMatches('YES 3.0', 'NO 3.0', float)).toBe(false);
  });

  it('rejects a mismatched token count', () => {
    expect(outputMatches('1.0 2.0', '1.0', float)).toBe(false);
  });

  it('treats an integer and its float form as equal', () => {
    expect(outputMatches('3', '3.0', float)).toBe(true);
  });
});

describe('helpers', () => {
  it('trimTrailing normalises line endings', () => {
    expect(trimTrailing('a\r\nb\r\n')).toBe('a\nb');
  });

  it('tokens drops empty fragments', () => {
    expect(tokens('  a   b  ')).toEqual(['a', 'b']);
  });
});

describe('scrubPaths', () => {
  it('removes the sandbox box path from compiler output', () => {
    expect(scrubPaths('/box/main.cpp:4:1: error: expected ;')).toBe(
      'main.cpp:4:1: error: expected ;',
    );
  });

  it('removes the local runner temp directory', () => {
    expect(scrubPaths('/tmp/invigil-a1b2c3/main.c:2: warning')).toBe('main.c:2: warning');
  });

  it('removes a Windows local runner path', () => {
    expect(scrubPaths('C:\\Users\\x\\AppData\\Local\\Temp\\invigil-a1b2\\main.c:2: warning')).toBe(
      'main.c:2: warning',
    );
  });

  it('leaves ordinary messages alone', () => {
    expect(scrubPaths('error: undefined reference to `foo`')).toBe(
      'error: undefined reference to `foo`',
    );
  });
});

describe('truncateOutput', () => {
  it('leaves short output untouched', () => {
    expect(truncateOutput('hello', 1024)).toEqual({ text: 'hello', truncated: false });
  });

  it('caps long output and flags it', () => {
    const result = truncateOutput('x'.repeat(5_000), 1_024);
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(1_024);
  });
});
