/**
 * P0-04 seed — a browsable dataset from an empty database.
 *
 * Creates: 1 admin, 2 teachers, 1 invigilator, 40 students, 1 course with all
 * students enrolled, 1 published exam with 3 problems (one per difficulty),
 * sample + hidden cases, reference solutions, and one *completed* session with
 * a realistic event trail — so the Phase 4 report UI has something to render
 * from day one instead of waiting until Week 12.
 *
 * Idempotent: safe to run repeatedly. Every login password is `Invigil!2026`.
 */
import { hash } from '@node-rs/argon2';
import { createHash, randomUUID } from 'node:crypto';
import {
  DEFAULT_LIMITS,
  DEFAULT_LOCKDOWN_POLICY,
  EVENT_CLASS,
  type EventType,
} from '@invigil/protocol';
import { Difficulty, ExamState, Language, PrismaClient, Role, SessionState } from '@prisma/client';

const prisma = new PrismaClient();

const SEED_PASSWORD = 'Invigil!2026';

/** Argon2id at the parameters fixed in P0-06: m=64MB, t=3, p=1. */
const ARGON2_OPTIONS = { memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function main() {
  console.log('seeding invigil…');
  const passwordHash = await hash(SEED_PASSWORD, ARGON2_OPTIONS);

  // ── people ────────────────────────────────────────────────────────────────
  const admin = await upsertUser('admin@invigil.test', 'Platform Admin', Role.ADMIN, passwordHash);
  const teacher = await upsertUser(
    'teacher@invigil.test',
    'Dr Ayesha Rahman',
    Role.TEACHER,
    passwordHash,
  );
  await upsertUser('teacher2@invigil.test', 'Dr Imran Chowdhury', Role.TEACHER, passwordHash);
  await upsertUser('invigilator@invigil.test', 'Nadia Karim', Role.INVIGILATOR, passwordHash);

  const students = [];
  for (let i = 1; i <= 40; i++) {
    const roll = `CSE-2026-${String(i).padStart(3, '0')}`;
    students.push(
      await upsertUser(
        `student${i}@invigil.test`,
        STUDENT_NAMES[i - 1] ?? `Student ${i}`,
        Role.STUDENT,
        passwordHash,
        roll,
      ),
    );
  }
  console.log(`  users: 4 staff + ${students.length} students`);

  // ── course & enrolment ────────────────────────────────────────────────────
  const course = await prisma.course.upsert({
    where: { code_term: { code: 'CSE-1102', term: '2026-Spring' } },
    update: {},
    create: {
      code: 'CSE-1102',
      title: 'Structured Programming Language Lab',
      term: '2026-Spring',
      ownerId: teacher.id,
    },
  });

  for (const s of students) {
    await prisma.enrolment.upsert({
      where: { courseId_userId: { courseId: course.id, userId: s.id } },
      update: {},
      create: { courseId: course.id, userId: s.id },
    });
  }
  console.log(`  course ${course.code} with ${students.length} enrolments`);

  // ── exam ──────────────────────────────────────────────────────────────────
  const now = Date.now();
  const existingExam = await prisma.exam.findFirst({
    where: { courseId: course.id, title: 'Lab Test 1 — Loops, Arrays, Strings' },
  });

  const exam =
    existingExam ??
    (await prisma.exam.create({
      data: {
        courseId: course.id,
        title: 'Lab Test 1 — Loops, Arrays, Strings',
        state: ExamState.PUBLISHED,
        opensAt: new Date(now + 24 * 3600_000),
        closesAt: new Date(now + 26 * 3600_000),
        durationMinutes: 90,
        allowedLanguages: [Language.c, Language.cpp, Language.python],
        resultVisibility: 'SCORE_ONLY',
        lockdownPolicy: DEFAULT_LOCKDOWN_POLICY as object,
        publishedAt: new Date(),
      },
    }));

  // ── problems, cases, reference solutions ──────────────────────────────────
  const problems = [];
  for (const [index, spec] of PROBLEM_SPECS.entries()) {
    const existing = await prisma.problem.findUnique({
      where: { examId_index: { examId: exam.id, index } },
    });

    const problem =
      existing ??
      (await prisma.problem.create({
        data: {
          examId: exam.id,
          index,
          title: spec.title,
          statementMarkdown: spec.statement,
          difficulty: spec.difficulty,
          maxScore: spec.maxScore,
          comparison: 'trim_trailing',
          limits: {
            c: DEFAULT_LIMITS.c,
            cpp: DEFAULT_LIMITS.cpp,
            python: DEFAULT_LIMITS.python,
          },
          starterCode: spec.starter,
          testsetVersion: 1,
        },
      }));

    problems.push(problem);

    const caseCount = await prisma.testCase.count({ where: { problemId: problem.id } });
    if (caseCount === 0) {
      for (const [ci, tc] of spec.cases.entries()) {
        // In dev the case bodies live in MinIO under these keys; the seed
        // records the metadata so the authoring UI has something to list.
        await prisma.testCase.create({
          data: {
            problemId: problem.id,
            index: ci,
            isSample: ci < spec.sampleCount,
            points: spec.maxScore / spec.cases.length,
            inputKey: `seed/${problem.id}/${String(ci).padStart(2, '0')}.in`,
            expectedOutputKey: `seed/${problem.id}/${String(ci).padStart(2, '0')}.out`,
            inputBytes: Buffer.byteLength(tc.input),
            expectedOutputBytes: Buffer.byteLength(tc.output),
            inputSha256: sha256(tc.input),
          },
        });
      }
    }

    await prisma.referenceSolution.upsert({
      where: { problemId_language: { problemId: problem.id, language: Language.c } },
      update: { source: spec.reference },
      create: { problemId: problem.id, language: Language.c, source: spec.reference },
    });
  }
  console.log(`  exam "${exam.title}" with ${problems.length} problems`);

  // ── one completed session, with a plausible event trail ───────────────────
  const demoStudent = students[0]!;
  const demoExisting = await prisma.examSession.findUnique({
    where: { examId_studentId: { examId: exam.id, studentId: demoStudent.id } },
  });

  if (!demoExisting) {
    const startedAt = new Date(now - 3 * 3600_000);
    const endsAt = new Date(startedAt.getTime() + 90 * 60_000);
    const submittedAt = new Date(startedAt.getTime() + 89 * 60_000 + 58_000);

    const session = await prisma.examSession.create({
      data: {
        examId: exam.id,
        studentId: demoStudent.id,
        state: SessionState.SUBMITTED,
        startedAt,
        endsAt,
        submittedAt,
        warningsIssued: 1,
        consentVersion: DEFAULT_LOCKDOWN_POLICY.version,
        capabilities: {
          userAgent: 'Mozilla/5.0 (Windows NT 11.0) Chrome/141.0.0.0',
          platform: 'Win32',
          screens: 1,
          devicePixelRatio: 1,
          viewport: { width: 1920, height: 1080 },
          fullscreenSupported: true,
          keyboardLockSupported: true,
          screenDetailsSupported: true,
          compressionStreamSupported: true,
          indexedDbAvailable: true,
          clockSkewMs: 240,
        },
        chainVerified: true,
        headHash: sha256('demo-head'),
        lastBatchSeq: 214,
        totalScore: 72,
      },
    });

    let seq = 0;
    for (const e of DEMO_EVENTS) {
      await prisma.sessionEvent.create({
        data: {
          sessionId: session.id,
          seq: seq++,
          ts: new Date(startedAt.getTime() + e.tMs),
          tMs: e.tMs,
          type: e.type,
          class: EVENT_CLASS[e.type],
          batchSeq: Math.floor(e.tMs / 500),
          payload: e.payload as object,
        },
      });
    }

    // Two graded submissions so the results page is not empty.
    for (const [i, problem] of problems.slice(0, 2).entries()) {
      await prisma.submission.create({
        data: {
          sessionId: session.id,
          problemId: problem.id,
          language: Language.c,
          source: PROBLEM_SPECS[i]!.reference,
          sourceSha256: sha256(PROBLEM_SPECS[i]!.reference),
          verdict: i === 0 ? 'AC' : 'WA',
          score: i === 0 ? Number(problem.maxScore) : Number(problem.maxScore) * 0.4,
          maxScore: Number(problem.maxScore),
          casesPassed: i === 0 ? 5 : 2,
          casesTotal: 5,
          isFinal: true,
          submittedAt,
          gradedAt: submittedAt,
        },
      });
    }

    console.log(`  demo session ${session.id} with ${DEMO_EVENTS.length} events`);
  }

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: 'SEED',
      targetType: 'system',
      reason: 'Development seed data created',
    },
  });

  console.log(`done. every account password: ${SEED_PASSWORD}`);
}

async function upsertUser(
  email: string,
  name: string,
  role: Role,
  passwordHash: string,
  rollNumber?: string,
) {
  return prisma.user.upsert({
    where: { email },
    update: { name, role, rollNumber: rollNumber ?? null },
    create: { email, name, role, passwordHash, rollNumber: rollNumber ?? null },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Fixture content
// ─────────────────────────────────────────────────────────────────────────────

const STUDENT_NAMES = [
  'Tanvir Hasan',
  'Sadia Islam',
  'Rafiul Karim',
  'Nusrat Jahan',
  'Arif Mahmud',
  'Mahira Anjum',
  'Sabbir Ahmed',
  'Farhana Akter',
  'Zahid Hossain',
  'Ishrat Binte',
  'Rakib Uddin',
  'Sumaiya Noor',
  'Tahmid Rahman',
  'Lamia Chowdhury',
  'Nafis Iqbal',
  'Rumana Parvin',
  'Shakib Al Amin',
  'Tasnim Ferdous',
  'Mehedi Hasan',
  'Anika Tabassum',
  'Fahim Shahriar',
  'Jarin Tasnim',
  'Rifat Kabir',
  'Sanjida Haque',
  'Asif Reza',
  'Maisha Rahman',
  'Tanzim Ahmed',
  'Sharmin Sultana',
  'Naimul Islam',
  'Prova Das',
  'Sabbir Rahman',
  'Adiba Anjum',
  'Rayhan Kabir',
  'Mim Akhter',
  'Shovon Roy',
  'Nabila Yasmin',
  'Tousif Alam',
  'Raisa Haque',
  'Mahin Sarker',
  'Oishee Barua',
];

interface ProblemSpec {
  title: string;
  statement: string;
  difficulty: Difficulty;
  maxScore: number;
  sampleCount: number;
  starter: Record<string, string>;
  reference: string;
  cases: { input: string; output: string }[];
}

const PROBLEM_SPECS: ProblemSpec[] = [
  {
    title: 'Sum of an Array',
    difficulty: Difficulty.EASY,
    maxScore: 20,
    sampleCount: 2,
    statement: [
      'Read an integer `n`, then `n` integers, and print their sum.',
      '',
      '### Input',
      '',
      'The first line contains `n` (`1 ≤ n ≤ 10^5`).',
      'The second line contains `n` integers, each in `[-10^9, 10^9]`.',
      '',
      '### Output',
      '',
      'A single integer — the sum.',
      '',
      '### Example',
      '',
      '```',
      'Input:  5',
      '        1 2 3 4 5',
      'Output: 15',
      '```',
    ].join('\n'),
    starter: {
      c: '#include <stdio.h>\n\nint main(void) {\n    // your code here\n    return 0;\n}\n',
      cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // your code here\n    return 0;\n}\n',
      python: 'def main():\n    pass\n\n\nmain()\n',
    },
    reference:
      '#include <stdio.h>\n\nint main(void) {\n    int n;\n    if (scanf("%d", &n) != 1) return 0;\n    long long sum = 0;\n    for (int i = 0; i < n; i++) {\n        long long x;\n        scanf("%lld", &x);\n        sum += x;\n    }\n    printf("%lld\\n", sum);\n    return 0;\n}\n',
    cases: [
      { input: '5\n1 2 3 4 5\n', output: '15\n' },
      { input: '1\n-7\n', output: '-7\n' },
      { input: '3\n1000000000 1000000000 1000000000\n', output: '3000000000\n' },
      { input: '4\n0 0 0 0\n', output: '0\n' },
      { input: '6\n-1 -2 -3 4 5 6\n', output: '9\n' },
    ],
  },
  {
    title: 'Longest Run of Equal Characters',
    difficulty: Difficulty.MEDIUM,
    maxScore: 35,
    sampleCount: 1,
    statement: [
      'Given a lowercase string `s`, print the length of the longest run of',
      'identical consecutive characters.',
      '',
      '### Input',
      '',
      'One line containing `s` (`1 ≤ |s| ≤ 10^5`).',
      '',
      '### Output',
      '',
      'A single integer.',
      '',
      '### Example',
      '',
      '```',
      'Input:  aaabbbbcc',
      'Output: 4',
      '```',
    ].join('\n'),
    starter: {
      c: '#include <stdio.h>\n#include <string.h>\n\nint main(void) {\n    // your code here\n    return 0;\n}\n',
      cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // your code here\n    return 0;\n}\n',
      python: 'def main():\n    pass\n\n\nmain()\n',
    },
    reference:
      '#include <stdio.h>\n#include <string.h>\n\nstatic char buf[100005];\n\nint main(void) {\n    if (scanf("%100004s", buf) != 1) return 0;\n    int best = 1, run = 1;\n    int len = (int) strlen(buf);\n    for (int i = 1; i < len; i++) {\n        run = (buf[i] == buf[i - 1]) ? run + 1 : 1;\n        if (run > best) best = run;\n    }\n    printf("%d\\n", best);\n    return 0;\n}\n',
    cases: [
      { input: 'aaabbbbcc\n', output: '4\n' },
      { input: 'a\n', output: '1\n' },
      { input: 'abcdef\n', output: '1\n' },
      { input: 'zzzzzzzzzz\n', output: '10\n' },
      { input: 'aabbaabbaaa\n', output: '3\n' },
    ],
  },
  {
    title: 'Matrix Spiral Trace',
    difficulty: Difficulty.HARD,
    maxScore: 45,
    sampleCount: 1,
    statement: [
      'Read an `n × m` matrix and print its elements in clockwise spiral order,',
      'starting from the top-left corner, separated by single spaces.',
      '',
      '### Input',
      '',
      'The first line contains `n` and `m` (`1 ≤ n, m ≤ 300`).',
      'The next `n` lines contain `m` integers each.',
      '',
      '### Output',
      '',
      'One line with `n · m` integers in spiral order.',
      '',
      '### Example',
      '',
      '```',
      'Input:  3 3',
      '        1 2 3',
      '        4 5 6',
      '        7 8 9',
      'Output: 1 2 3 6 9 8 7 4 5',
      '```',
    ].join('\n'),
    starter: {
      c: '#include <stdio.h>\n\nint main(void) {\n    // your code here\n    return 0;\n}\n',
      cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // your code here\n    return 0;\n}\n',
      python: 'def main():\n    pass\n\n\nmain()\n',
    },
    reference:
      '#include <stdio.h>\n\nstatic int a[305][305];\n\nint main(void) {\n    int n, m;\n    if (scanf("%d %d", &n, &m) != 2) return 0;\n    for (int i = 0; i < n; i++)\n        for (int j = 0; j < m; j++) scanf("%d", &a[i][j]);\n\n    int top = 0, bottom = n - 1, left = 0, right = m - 1, first = 1;\n    while (top <= bottom && left <= right) {\n        for (int j = left; j <= right; j++) { printf(first ? "%d" : " %d", a[top][j]); first = 0; }\n        top++;\n        for (int i = top; i <= bottom; i++) printf(" %d", a[i][right]);\n        right--;\n        if (top <= bottom) { for (int j = right; j >= left; j--) printf(" %d", a[bottom][j]); bottom--; }\n        if (left <= right) { for (int i = bottom; i >= top; i--) printf(" %d", a[i][left]); left++; }\n    }\n    printf("\\n");\n    return 0;\n}\n',
    cases: [
      { input: '3 3\n1 2 3\n4 5 6\n7 8 9\n', output: '1 2 3 6 9 8 7 4 5\n' },
      { input: '1 1\n42\n', output: '42\n' },
      { input: '1 4\n1 2 3 4\n', output: '1 2 3 4\n' },
      { input: '4 1\n1\n2\n3\n4\n', output: '1 2 3 4\n' },
      { input: '2 3\n1 2 3\n4 5 6\n', output: '1 2 3 6 5 4\n' },
    ],
  },
];

/**
 * A believable session: mostly honest work, one window exit followed by a
 * paste attempt. Enough for the Phase 4 report to have every section populated
 * without pretending to be a real integrity case.
 */
const DEMO_EVENTS: { tMs: number; type: EventType; payload: Record<string, unknown> }[] = [
  {
    tMs: 0,
    type: 'PREFLIGHT_RESULT',
    payload: {
      passed: true,
      checks: { single_display: true, fullscreen_supported: true },
      userAgent: 'Chrome/141',
      screens: 1,
      keyboardLockSupported: true,
      fullscreenSupported: true,
    },
  },
  {
    tMs: 1_200,
    type: 'CONSENT_ACCEPTED',
    payload: { policyVersion: '1.0', lockdownPolicyId: null },
  },
  {
    tMs: 2_000,
    type: 'SESSION_START',
    payload: { endsAt: new Date().toISOString(), durationMinutes: 90 },
  },
  { tMs: 2_100, type: 'FULLSCREEN_ENTER', payload: { reentry: false } },
  { tMs: 2_300, type: 'PROBLEM_SWITCHED', payload: { from: null, to: randomUUID() } },
  {
    tMs: 402_000,
    type: 'RUN_REQUESTED',
    payload: {
      executionId: randomUUID(),
      problemId: randomUUID(),
      language: 'c',
      sourceLength: 412,
      sourceSha256: sha256('run1'),
    },
  },
  {
    tMs: 403_400,
    type: 'RUN_RESULT',
    payload: {
      executionId: randomUUID(),
      problemId: randomUUID(),
      verdict: 'CE',
      casesPassed: 0,
      casesTotal: 2,
      wallMs: 1_400,
    },
  },
  {
    tMs: 767_000,
    type: 'ESCAPE_ATTEMPT',
    payload: { key: 'F11', blocked: true, keyboardLock: true },
  },
  {
    tMs: 769_000,
    type: 'ESCAPE_ATTEMPT',
    payload: { key: 'Escape', blocked: true, keyboardLock: true },
  },
  { tMs: 1_394_000, type: 'VISIBILITY_HIDDEN', payload: {} },
  { tMs: 1_465_000, type: 'VISIBILITY_VISIBLE', payload: { awayMs: 71_000 } },
  {
    tMs: 1_471_000,
    type: 'PASTE_BLOCKED',
    payload: { layer: 'clipboard', len: 812, sha256: sha256('pasted-block'), target: 'editor' },
  },
  {
    tMs: 1_479_000,
    type: 'PASTE_BLOCKED',
    payload: { layer: 'beforeinput', len: 812, sha256: sha256('pasted-block'), target: 'editor' },
  },
  {
    tMs: 1_480_000,
    type: 'WARNING_SHOWN',
    payload: {
      reason: 'Paste is disabled during this exam.',
      warningNumber: 1,
      warningsRemaining: 2,
    },
  },
  { tMs: 1_466_000, type: 'CONTEXTMENU_BLOCKED', payload: { target: 'editor' } },
  { tMs: 2_462_000, type: 'FULLSCREEN_EXIT', payload: { frozenMs: 8_000 } },
  { tMs: 2_462_100, type: 'FREEZE', payload: { reason: 'FULLSCREEN_EXIT', actorId: null } },
  { tMs: 2_470_100, type: 'UNFREEZE', payload: { frozenMs: 8_000, actorId: null } },
  { tMs: 2_470_200, type: 'FULLSCREEN_ENTER', payload: { reentry: true } },
  {
    tMs: 3_933_000,
    type: 'DEVTOOLS_SUSPECTED',
    payload: { signal: 'shortcut', confidence: 'high' },
  },
  {
    tMs: 3_934_000,
    type: 'ESCAPE_ATTEMPT',
    payload: { key: 'Ctrl+Shift+I', blocked: true, keyboardLock: true },
  },
  {
    tMs: 5_100_000,
    type: 'SUBMIT_REQUESTED',
    payload: {
      submissionId: randomUUID(),
      problemId: randomUUID(),
      language: 'c',
      sourceLength: 640,
      sourceSha256: sha256('final'),
    },
  },
  {
    tMs: 5_102_000,
    type: 'SUBMIT_RESULT',
    payload: {
      submissionId: randomUUID(),
      problemId: randomUUID(),
      verdict: 'AC',
      score: 20,
      casesPassed: 5,
      casesTotal: 5,
    },
  },
  {
    tMs: 5_398_000,
    type: 'FINAL_SUBMIT',
    payload: { problemsSubmitted: 2, triggeredBy: 'student' },
  },
  {
    tMs: 5_398_500,
    type: 'SESSION_END',
    payload: { reason: 'submitted', headHash: sha256('demo-head') },
  },
];

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
