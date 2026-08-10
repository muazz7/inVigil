import { Injectable } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';
import { ErrorCode } from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { TestDataService } from '../storage/testdata.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export interface ParsedCase {
  name: string;
  input: string;
  expectedOutput: string;
}

/**
 * Test-case management (P2-04).
 *
 * Teachers' real archives are messier than any parser expects, so we accept
 * both common conventions and report exactly what we found rather than failing
 * with "invalid zip".
 */
@Injectable()
export class TestCasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly testData: TestDataService,
  ) {}

  /**
   * Accepts `01.in`/`01.out` and `input01.txt`/`output01.txt`, in any
   * directory depth, ignoring `__MACOSX` and dotfiles.
   */
  parseArchive(buffer: Buffer): ParsedCase[] {
    let entries;
    try {
      entries = new AdmZip(buffer).getEntries();
    } catch {
      throw new AppError(ErrorCode.TESTCASE_PARSE_FAILED, { reason: 'not a readable zip archive' });
    }

    const inputs = new Map<string, string>();
    const outputs = new Map<string, string>();

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const path = entry.entryName.replace(/\\/g, '/');
      if (path.includes('__MACOSX/') || path.split('/').pop()?.startsWith('.')) continue;

      const file = path.split('/').pop() ?? path;
      const content = entry.getData().toString('utf8');

      const asInput = matchName(file, ['in', 'txt'], ['input']);
      const asOutput = matchName(file, ['out', 'txt', 'ans'], ['output', 'expected']);

      if (asInput) inputs.set(asInput, content);
      else if (asOutput) outputs.set(asOutput, content);
    }

    const cases: ParsedCase[] = [];
    for (const [name, input] of [...inputs.entries()].sort(byNumericName)) {
      const expectedOutput = outputs.get(name);
      if (expectedOutput === undefined) {
        throw new AppError(ErrorCode.TESTCASE_PARSE_FAILED, {
          reason: `case "${name}" has an input but no matching expected output`,
        });
      }
      cases.push({ name, input, expectedOutput });
    }

    if (cases.length === 0) {
      throw new AppError(ErrorCode.TESTCASE_PARSE_FAILED, {
        reason: 'no input/output pairs found — expected 01.in/01.out or input01.txt/output01.txt',
      });
    }

    const orphanOutputs = [...outputs.keys()].filter((k) => !inputs.has(k));
    if (orphanOutputs.length > 0) {
      throw new AppError(ErrorCode.TESTCASE_PARSE_FAILED, {
        reason: `expected output with no input: ${orphanOutputs.join(', ')}`,
      });
    }

    return cases;
  }

  /**
   * Replace a problem's test set. Bumping `testsetVersion` invalidates the
   * execution cache, so no student can be graded against stale expected output.
   */
  async replaceForProblem(
    problemId: string,
    cases: ParsedCase[],
    sampleCount: number,
  ): Promise<{ total: number; samples: number; version: number }> {
    const problem = await this.prisma.problem.findUnique({ where: { id: problemId } });
    if (!problem) throw new AppError(ErrorCode.NOT_FOUND);

    const version = problem.testsetVersion + 1;
    const pointsEach = Number(problem.maxScore) / cases.length;

    await this.prisma.$transaction(async (tx) => {
      await tx.testCase.deleteMany({ where: { problemId } });

      for (const [index, testCase] of cases.entries()) {
        const inputKey = `problems/${problemId}/v${version}/${pad(index)}.in`;
        const outputKey = `problems/${problemId}/v${version}/${pad(index)}.out`;

        await this.testData.write(inputKey, testCase.input);
        await this.testData.write(outputKey, testCase.expectedOutput);

        await tx.testCase.create({
          data: {
            problemId,
            index,
            isSample: index < sampleCount,
            points: pointsEach,
            inputKey,
            expectedOutputKey: outputKey,
            inputBytes: Buffer.byteLength(testCase.input),
            expectedOutputBytes: Buffer.byteLength(testCase.expectedOutput),
            inputSha256: sha256(testCase.input),
          },
        });
      }

      await tx.problem.update({ where: { id: problemId }, data: { testsetVersion: version } });
      // A changed test set invalidates any previous verification.
      await tx.referenceSolution.updateMany({
        where: { problemId },
        data: { lastVerdict: null, lastVerified: null },
      });
    });

    this.testData.invalidate(`problems/${problemId}/`);
    return { total: cases.length, samples: Math.min(sampleCount, cases.length), version };
  }
}

/**
 * `01.in` → `01`; `input01.txt` → `01`. Returns null when the file is neither.
 */
function matchName(file: string, extensions: string[], prefixes: string[]): string | null {
  const lower = file.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return null;

  const stem = lower.slice(0, dot);
  const ext = lower.slice(dot + 1);
  if (!extensions.includes(ext)) return null;

  // `input01.txt` / `output01.txt` style
  for (const prefix of prefixes) {
    if (stem.startsWith(prefix)) return stem.slice(prefix.length).replace(/^[-_]/, '');
  }

  // `01.in` / `01.out` style — the extension already told us which side it is,
  // but `.txt` is ambiguous without a prefix, so reject it here.
  if (ext === 'txt') return null;
  return stem;
}

function byNumericName(a: [string, string], b: [string, string]): number {
  const na = Number(a[0]);
  const nb = Number(b[0]);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a[0].localeCompare(b[0]);
}

const pad = (n: number) => String(n).padStart(2, '0');
