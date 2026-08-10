import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { TestCasesService } from './testcases.service';

/**
 * P2-04's parser is the thing that meets a real lecturer's messy archive.
 * Every convention below came from a real-world naming habit.
 */
const service = new TestCasesService(null as never, null as never);

function zip(files: Record<string, string>): Buffer {
  const archive = new AdmZip();
  for (const [name, content] of Object.entries(files)) {
    archive.addFile(name, Buffer.from(content, 'utf8'));
  }
  return archive.toBuffer();
}

describe('archive parsing', () => {
  it('reads 01.in / 01.out pairs', () => {
    const cases = service.parseArchive(
      zip({ '01.in': '5\n', '01.out': '15\n', '02.in': '1\n', '02.out': '1\n' }),
    );
    expect(cases).toHaveLength(2);
    expect(cases[0]).toEqual({ name: '01', input: '5\n', expectedOutput: '15\n' });
  });

  it('reads input01.txt / output01.txt pairs', () => {
    const cases = service.parseArchive(
      zip({ 'input01.txt': 'a\n', 'output01.txt': 'b\n' }),
    );
    expect(cases).toHaveLength(1);
    expect(cases[0]?.expectedOutput).toBe('b\n');
  });

  it('sorts numerically, not lexically', () => {
    const cases = service.parseArchive(
      zip({
        '10.in': 'ten',
        '10.out': 'ten',
        '2.in': 'two',
        '2.out': 'two',
        '1.in': 'one',
        '1.out': 'one',
      }),
    );
    expect(cases.map((c) => c.input)).toEqual(['one', 'two', 'ten']);
  });

  it('looks inside a wrapping directory', () => {
    const cases = service.parseArchive(
      zip({ 'cases/01.in': 'x', 'cases/01.out': 'y' }),
    );
    expect(cases).toHaveLength(1);
  });

  it('ignores macOS metadata and dotfiles', () => {
    const cases = service.parseArchive(
      zip({ '__MACOSX/._01.in': 'junk', '.DS_Store': 'junk', '01.in': 'x', '01.out': 'y' }),
    );
    expect(cases).toHaveLength(1);
  });

  it('rejects an input with no matching output', () => {
    expect(() => service.parseArchive(zip({ '01.in': 'x', '02.out': 'y' }))).toThrow(
      /no matching expected output/,
    );
  });

  it('rejects an output with no matching input', () => {
    expect(() => service.parseArchive(zip({ '01.in': 'x', '01.out': 'y', '02.out': 'z' }))).toThrow(
      /no input/,
    );
  });

  it('rejects an archive with no recognisable pairs', () => {
    expect(() => service.parseArchive(zip({ 'readme.md': 'hello' }))).toThrow(
      /no input\/output pairs found/,
    );
  });

  it('rejects a file that is not a zip', () => {
    expect(() => service.parseArchive(Buffer.from('not a zip', 'utf8'))).toThrow(
      /not a readable zip/,
    );
  });

  it('preserves exact bytes, including trailing newlines', () => {
    const cases = service.parseArchive(zip({ '01.in': '5', '01.out': '15\n\n' }));
    expect(cases[0]?.input).toBe('5');
    expect(cases[0]?.expectedOutput).toBe('15\n\n');
  });
});
