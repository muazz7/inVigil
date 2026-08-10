import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, Sha256Schema } from './common';

/**
 * ⭐ THE EVENT CATALOGUE — the whole of §2.1 of the development plan, written
 * out in Phase 0 even though most of it is not emitted until Phase 3.
 *
 * Naming the events now is what keeps the recorder, the ingest pipeline, the
 * feature extractor and the Session Activity Report aligned. Every row of the
 * §2.1 tables appears below, tagged with the table it came from.
 *
 * Rules that must not be broken:
 *  - An event's `type` string is a permanent identifier. Renaming one is a
 *    breaking change to stored data, not just to code.
 *  - Connection loss is INFRASTRUCTURE, never a violation. A student is never
 *    blamed for the network.
 *  - No raw keystrokes are ever recorded outside the editor's own edit deltas.
 *    We store key *classes* and shortcut identities, not typed text.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Event type union
// ─────────────────────────────────────────────────────────────────────────────

export const EventType = {
  // A. Escape attempts — "he tried to get out of the exam environment"
  ESCAPE_ATTEMPT: 'ESCAPE_ATTEMPT',
  FULLSCREEN_ENTER: 'FULLSCREEN_ENTER',
  FULLSCREEN_EXIT: 'FULLSCREEN_EXIT',
  VISIBILITY_HIDDEN: 'VISIBILITY_HIDDEN',
  VISIBILITY_VISIBLE: 'VISIBILITY_VISIBLE',
  WINDOW_BLUR: 'WINDOW_BLUR',
  WINDOW_FOCUS: 'WINDOW_FOCUS',
  FOCUS_LOST: 'FOCUS_LOST',
  FOCUS_REGAINED: 'FOCUS_REGAINED',
  DEVTOOLS_SUSPECTED: 'DEVTOOLS_SUSPECTED',
  CONTEXTMENU_BLOCKED: 'CONTEXTMENU_BLOCKED',
  NAVIGATION_ATTEMPT: 'NAVIGATION_ATTEMPT',
  SCREENS_CHANGED: 'SCREENS_CHANGED',
  IDLE_START: 'IDLE_START',
  IDLE_END: 'IDLE_END',
  CONNECTION_LOST: 'CONNECTION_LOST',
  CONNECTION_RESTORED: 'CONNECTION_RESTORED',
  /** Server-generated: heartbeats stopped while the session was still open. */
  TELEMETRY_GAP: 'TELEMETRY_GAP',

  // B. Input integrity — "which part did he paste, which part did he type"
  PASTE_BLOCKED: 'PASTE_BLOCKED',
  DROP_BLOCKED: 'DROP_BLOCKED',
  COPY_BLOCKED: 'COPY_BLOCKED',
  SYNTHETIC_INSERT: 'SYNTHETIC_INSERT',
  /** The edit-delta stream. Lives in the session blob, never as a PG row. */
  EDIT_DELTA: 'EDIT_DELTA',
  /** Aggregated keystroke classes for a window. No key text is stored. */
  KEY_ACTIVITY: 'KEY_ACTIVITY',

  // D. Execution & progress
  RUN_REQUESTED: 'RUN_REQUESTED',
  RUN_RESULT: 'RUN_RESULT',
  SUBMIT_REQUESTED: 'SUBMIT_REQUESTED',
  SUBMIT_RESULT: 'SUBMIT_RESULT',
  LANGUAGE_SWITCHED: 'LANGUAGE_SWITCHED',
  PROBLEM_SWITCHED: 'PROBLEM_SWITCHED',
  DRAFT_SAVED: 'DRAFT_SAVED',

  // E. Session lifecycle
  PREFLIGHT_RESULT: 'PREFLIGHT_RESULT',
  CONSENT_ACCEPTED: 'CONSENT_ACCEPTED',
  SESSION_START: 'SESSION_START',
  SESSION_RESUME: 'SESSION_RESUME',
  HEARTBEAT: 'HEARTBEAT',
  FREEZE: 'FREEZE',
  UNFREEZE: 'UNFREEZE',
  WARNING_SHOWN: 'WARNING_SHOWN',
  INVIGILATOR_ACTION: 'INVIGILATOR_ACTION',
  FINAL_SUBMIT: 'FINAL_SUBMIT',
  SESSION_END: 'SESSION_END',
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

export const EventTypeSchema = z.enum(Object.values(EventType) as [EventType, ...EventType[]]);

export const ALL_EVENT_TYPES = EventTypeSchema.options;

// ─────────────────────────────────────────────────────────────────────────────
// Classification — drives ingest routing, the dashboard, and the report
// ─────────────────────────────────────────────────────────────────────────────

export const EventClass = {
  /** Counts towards the integrity narrative. Always a Postgres row. */
  VIOLATION: 'VIOLATION',
  /** Observed behaviour, not itself suspicious. Postgres row (summarised). */
  TELEMETRY: 'TELEMETRY',
  /** Network/platform. Never counted against a student. */
  INFRASTRUCTURE: 'INFRASTRUCTURE',
  /** Session state machine. Postgres row. */
  LIFECYCLE: 'LIFECYCLE',
  /** Work progress — the "how did the solution evolve" narrative. */
  PROGRESS: 'PROGRESS',
  /** High-volume stream. Blob only; never a Postgres row. */
  STREAM: 'STREAM',
} as const;

export type EventClass = (typeof EventClass)[keyof typeof EventClass];

export const EVENT_CLASS: Record<EventType, EventClass> = {
  ESCAPE_ATTEMPT: EventClass.VIOLATION,
  FULLSCREEN_ENTER: EventClass.LIFECYCLE,
  FULLSCREEN_EXIT: EventClass.VIOLATION,
  VISIBILITY_HIDDEN: EventClass.TELEMETRY,
  VISIBILITY_VISIBLE: EventClass.TELEMETRY,
  WINDOW_BLUR: EventClass.TELEMETRY,
  WINDOW_FOCUS: EventClass.TELEMETRY,
  FOCUS_LOST: EventClass.TELEMETRY,
  FOCUS_REGAINED: EventClass.TELEMETRY,
  DEVTOOLS_SUSPECTED: EventClass.VIOLATION,
  CONTEXTMENU_BLOCKED: EventClass.VIOLATION,
  NAVIGATION_ATTEMPT: EventClass.VIOLATION,
  SCREENS_CHANGED: EventClass.TELEMETRY,
  IDLE_START: EventClass.TELEMETRY,
  IDLE_END: EventClass.TELEMETRY,
  CONNECTION_LOST: EventClass.INFRASTRUCTURE,
  CONNECTION_RESTORED: EventClass.INFRASTRUCTURE,
  TELEMETRY_GAP: EventClass.INFRASTRUCTURE,

  PASTE_BLOCKED: EventClass.VIOLATION,
  DROP_BLOCKED: EventClass.VIOLATION,
  COPY_BLOCKED: EventClass.VIOLATION,
  SYNTHETIC_INSERT: EventClass.TELEMETRY,
  EDIT_DELTA: EventClass.STREAM,
  KEY_ACTIVITY: EventClass.STREAM,

  RUN_REQUESTED: EventClass.PROGRESS,
  RUN_RESULT: EventClass.PROGRESS,
  SUBMIT_REQUESTED: EventClass.PROGRESS,
  SUBMIT_RESULT: EventClass.PROGRESS,
  LANGUAGE_SWITCHED: EventClass.PROGRESS,
  PROBLEM_SWITCHED: EventClass.PROGRESS,
  DRAFT_SAVED: EventClass.PROGRESS,

  PREFLIGHT_RESULT: EventClass.LIFECYCLE,
  CONSENT_ACCEPTED: EventClass.LIFECYCLE,
  SESSION_START: EventClass.LIFECYCLE,
  SESSION_RESUME: EventClass.LIFECYCLE,
  HEARTBEAT: EventClass.STREAM,
  FREEZE: EventClass.LIFECYCLE,
  UNFREEZE: EventClass.LIFECYCLE,
  WARNING_SHOWN: EventClass.LIFECYCLE,
  INVIGILATOR_ACTION: EventClass.LIFECYCLE,
  FINAL_SUBMIT: EventClass.LIFECYCLE,
  SESSION_END: EventClass.LIFECYCLE,
};

/** P3-13: only non-STREAM events become rows in `session_events`. */
export function isPersistedAsRow(type: EventType): boolean {
  return EVENT_CLASS[type] !== EventClass.STREAM;
}

/** Never counted against a student, no matter how it looks. */
export function isInfrastructure(type: EventType): boolean {
  return EVENT_CLASS[type] === EventClass.INFRASTRUCTURE;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared payload vocabulary
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every shortcut in §2.1-A that we intercept. Stored as an identity, never as a
 * raw key event — this list is exactly what the report's escape log can say.
 */
export const EscapeKeySchema = z.enum([
  'F11',
  'Escape',
  'Alt+Tab',
  'Cmd+Tab',
  'Ctrl+T',
  'Ctrl+N',
  'Ctrl+Shift+N',
  'Ctrl+W',
  'Ctrl+R',
  'F5',
  'F12',
  'Ctrl+Shift+I',
  'Ctrl+Shift+J',
  'Ctrl+Shift+C',
  'Ctrl+U',
  'Ctrl+P',
  'Ctrl+S',
  'Ctrl+F',
  'Alt+F4',
  'Meta',
  'PrintScreen',
  'other',
]);
export type EscapeKey = z.infer<typeof EscapeKeySchema>;

/** The five paste layers of §2.1-B, each tagged so the report says *which*. */
export const PasteLayerSchema = z.enum([
  'key', // Ctrl+V / Cmd+V / Shift+Insert intercepted at keydown
  'clipboard', // the `paste` event (right-click → Paste, Edit menu)
  'auxclick', // middle-click primary-selection paste on Linux
  'beforeinput', // IME, virtual keyboard, execCommand, anything else
  'drop', // drag-and-drop routed through the paste guard
]);
export type PasteLayer = z.infer<typeof PasteLayerSchema>;

export const FreezeReasonSchema = z.enum([
  'FULLSCREEN_EXIT',
  'VISIBILITY_HIDDEN',
  'INVIGILATOR',
  'ROOM_PAUSE',
  'PREFLIGHT_FAILED',
]);
export type FreezeReason = z.infer<typeof FreezeReasonSchema>;

export const InvigilatorActionKindSchema = z.enum([
  'WARN',
  'FREEZE',
  'UNFREEZE',
  'EXTEND',
  'FORCE_SUBMIT',
  'REVOKE',
  'ROOM_PAUSE',
  'ROOM_RESUME',
]);
export type InvigilatorActionKind = z.infer<typeof InvigilatorActionKindSchema>;

/** Where an edit came from. `synthetic` is reported, never accused (§2.1-C). */
export const InsertOriginSchema = z.enum([
  'manual', // ≥1 correlated keydown within the preceding 250 ms
  'autocomplete', // Monaco suggestion accept — taggable exactly
  'snippet',
  'starter', // teacher's starter code
  'undo_redo',
  'synthetic', // no correlated keystroke at all
]);
export type InsertOrigin = z.infer<typeof InsertOriginSchema>;

/**
 * A single Monaco content change, in the compact shape the recorder writes on
 * the hot path. Field names are short on purpose: this is the highest-volume
 * object in the system and it is gzipped in batches of hundreds.
 */
export const EditDeltaSchema = z.object({
  /** Milliseconds since session start. */
  t: z.number().int().nonnegative(),
  /** Problem this delta belongs to. */
  p: IdSchema,
  /** Zero-based offset in the model at the time of the change. */
  o: z.number().int().nonnegative(),
  /** Number of characters removed at that offset. */
  d: z.number().int().nonnegative(),
  /** Inserted text. Empty string for a pure deletion. */
  i: z.string(),
  /** Keystrokes observed and consumed by this delta (P3-06 keyBudget). */
  k: z.number().int().nonnegative(),
  /** Classification derived from `k` and the editor's own change source. */
  origin: InsertOriginSchema,
});
export type EditDelta = z.infer<typeof EditDeltaSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Per-event payloads
// ─────────────────────────────────────────────────────────────────────────────

const empty = z.object({}).strict();

export const EventPayloads = {
  // ── A. escape attempts ────────────────────────────────────────────────────
  ESCAPE_ATTEMPT: z.object({
    key: EscapeKeySchema,
    /** False means the browser owned the shortcut and we only observed it. */
    blocked: z.boolean(),
    /** True when Keyboard Lock was active at the time (explains `blocked`). */
    keyboardLock: z.boolean().default(false),
  }),
  FULLSCREEN_ENTER: z.object({
    /** True when the student re-entered after an exit (needs a gesture). */
    reentry: z.boolean().default(false),
  }),
  FULLSCREEN_EXIT: z.object({
    /** How long the workspace stayed frozen as a result. */
    frozenMs: z.number().int().nonnegative().optional(),
  }),
  VISIBILITY_HIDDEN: empty,
  VISIBILITY_VISIBLE: z.object({ awayMs: z.number().int().nonnegative() }),
  WINDOW_BLUR: empty,
  WINDOW_FOCUS: z.object({ awayMs: z.number().int().nonnegative() }),
  /** blur *without* visibilitychange — the second-monitor fingerprint. */
  FOCUS_LOST: z.object({ kind: z.enum(['external', 'unknown']) }),
  FOCUS_REGAINED: z.object({ awayMs: z.number().int().nonnegative() }),
  DEVTOOLS_SUSPECTED: z.object({
    signal: z.enum(['size_delta', 'debugger_timing', 'shortcut']),
    confidence: z.enum(['low', 'medium', 'high']),
  }),
  CONTEXTMENU_BLOCKED: z.object({
    /** Coarse target only — 'editor' | 'statement' | 'chrome'. No content. */
    target: z.enum(['editor', 'statement', 'other']),
  }),
  NAVIGATION_ATTEMPT: z.object({
    kind: z.enum(['reload', 'back', 'forward', 'unload', 'external_link']),
    /** We can only warn, never truly prevent. */
    prevented: z.boolean(),
  }),
  SCREENS_CHANGED: z.object({
    count: z.number().int().min(1),
    /** Count at pre-flight, for comparison. */
    countAtStart: z.number().int().min(1),
  }),
  IDLE_START: empty,
  IDLE_END: z.object({ idleMs: z.number().int().nonnegative() }),
  CONNECTION_LOST: z.object({
    /** Client-observed reason; never used to accuse. */
    reason: z.enum(['ws_close', 'heartbeat_timeout', 'offline_event']),
  }),
  CONNECTION_RESTORED: z.object({
    offlineMs: z.number().int().nonnegative(),
    bufferedBatches: z.number().int().nonnegative(),
  }),
  TELEMETRY_GAP: z.object({
    gapMs: z.number().int().nonnegative(),
    /** P3-15: correlate with API traffic to tell infra from tampering. */
    classification: z.enum(['infrastructure', 'unexplained']),
    apiActivityDuringGap: z.boolean(),
  }),

  // ── B. input integrity ────────────────────────────────────────────────────
  PASTE_BLOCKED: z.object({
    layer: PasteLayerSchema,
    /** Character length of the rejected insertion. */
    len: z.number().int().nonnegative(),
    /**
     * SHA-256 of the rejected content. Lets the report say "the same 812
     * characters were tried twice" without ever storing what they were.
     */
    sha256: Sha256Schema.optional(),
    target: z.enum(['editor', 'statement', 'other']).default('editor'),
  }),
  DROP_BLOCKED: z.object({
    len: z.number().int().nonnegative(),
    kind: z.enum(['text', 'file', 'unknown']),
    sha256: Sha256Schema.optional(),
  }),
  COPY_BLOCKED: z.object({
    scope: z.enum(['statement', 'editor', 'other']),
    len: z.number().int().nonnegative(),
  }),
  SYNTHETIC_INSERT: z.object({
    chars: z.number().int().nonnegative(),
    keysObserved: z.number().int().nonnegative(),
    problemId: IdSchema,
  }),
  EDIT_DELTA: EditDeltaSchema.omit({ t: true, p: true }).extend({
    problemId: IdSchema,
  }),
  KEY_ACTIVITY: z.object({
    windowMs: z.number().int().positive(),
    /** Printable characters typed. No identities, no text. */
    chars: z.number().int().nonnegative(),
    backspaces: z.number().int().nonnegative(),
    navigation: z.number().int().nonnegative(),
    modifiers: z.number().int().nonnegative(),
  }),

  // ── D. execution & progress ───────────────────────────────────────────────
  RUN_REQUESTED: z.object({
    executionId: IdSchema,
    problemId: IdSchema,
    language: z.string(),
    sourceLength: z.number().int().nonnegative(),
    sourceSha256: Sha256Schema,
  }),
  RUN_RESULT: z.object({
    executionId: IdSchema,
    problemId: IdSchema,
    verdict: z.string(),
    casesPassed: z.number().int().nonnegative(),
    casesTotal: z.number().int().nonnegative(),
    wallMs: z.number().int().nonnegative(),
  }),
  SUBMIT_REQUESTED: z.object({
    submissionId: IdSchema,
    problemId: IdSchema,
    language: z.string(),
    sourceLength: z.number().int().nonnegative(),
    sourceSha256: Sha256Schema,
  }),
  SUBMIT_RESULT: z.object({
    submissionId: IdSchema,
    problemId: IdSchema,
    verdict: z.string(),
    score: z.number(),
    casesPassed: z.number().int().nonnegative(),
    casesTotal: z.number().int().nonnegative(),
  }),
  LANGUAGE_SWITCHED: z.object({
    problemId: IdSchema,
    from: z.string(),
    to: z.string(),
  }),
  PROBLEM_SWITCHED: z.object({
    from: IdSchema.nullable(),
    to: IdSchema,
  }),
  DRAFT_SAVED: z.object({
    problemId: IdSchema,
    version: z.number().int().nonnegative(),
    length: z.number().int().nonnegative(),
    where: z.enum(['local', 'server']),
  }),

  // ── E. session lifecycle ──────────────────────────────────────────────────
  PREFLIGHT_RESULT: z.object({
    passed: z.boolean(),
    /** Check id → pass/fail, e.g. `single_display: false`. */
    checks: z.record(z.boolean()),
    userAgent: z.string(),
    screens: z.number().int().min(1),
    keyboardLockSupported: z.boolean(),
    fullscreenSupported: z.boolean(),
  }),
  CONSENT_ACCEPTED: z.object({
    policyVersion: z.string(),
    lockdownPolicyId: IdSchema.nullable(),
  }),
  SESSION_START: z.object({
    endsAt: IsoDateTimeSchema,
    durationMinutes: z.number().int().positive(),
  }),
  SESSION_RESUME: z.object({
    gapMs: z.number().int().nonnegative(),
    /** Which sequence number the client last had acknowledged. */
    lastAckedSeq: z.number().int().nonnegative(),
  }),
  HEARTBEAT: z.object({
    /** Client-reported, display-only; the server keeps its own clock. */
    clientSkewMs: z.number().int().optional(),
  }),
  FREEZE: z.object({
    reason: FreezeReasonSchema,
    actorId: IdSchema.nullable(),
  }),
  UNFREEZE: z.object({
    frozenMs: z.number().int().nonnegative(),
    actorId: IdSchema.nullable(),
  }),
  WARNING_SHOWN: z.object({
    reason: z.string(),
    warningNumber: z.number().int().positive(),
    warningsRemaining: z.number().int().nonnegative(),
  }),
  INVIGILATOR_ACTION: z.object({
    kind: InvigilatorActionKindSchema,
    actorId: IdSchema,
    reason: z.string(),
    /** Minutes added, for EXTEND. */
    extendMinutes: z.number().int().optional(),
  }),
  FINAL_SUBMIT: z.object({
    problemsSubmitted: z.number().int().nonnegative(),
    triggeredBy: z.enum(['student', 'timer', 'invigilator']),
  }),
  SESSION_END: z.object({
    reason: z.enum(['submitted', 'expired', 'revoked', 'closed']),
    headHash: Sha256Schema.nullable(),
  }),
} as const satisfies Record<EventType, z.ZodTypeAny>;

export type EventPayloadMap = {
  [K in EventType]: z.infer<(typeof EventPayloads)[K]>;
};

// ─────────────────────────────────────────────────────────────────────────────
// The envelope
// ─────────────────────────────────────────────────────────────────────────────

export const EventSourceSchema = z.enum(['client', 'server', 'invigilator', 'judge']);
export type EventSource = z.infer<typeof EventSourceSchema>;

const eventVariants = (Object.keys(EventPayloads) as EventType[]).map((type) =>
  z.object({
    /** Monotonic per session, assigned by the client recorder. */
    seq: z.number().int().nonnegative(),
    /** Milliseconds since `started_at`. The report's whole x-axis. */
    t: z.number().int().nonnegative(),
    /** Absolute UTC instant, for cross-session correlation. */
    ts: IsoDateTimeSchema,
    source: EventSourceSchema.default('client'),
    type: z.literal(type),
    payload: EventPayloads[type],
  }),
);

export const SessionEventSchema = z.discriminatedUnion('type', [
  eventVariants[0]!,
  ...eventVariants.slice(1),
]);
export type SessionEvent = z.infer<typeof SessionEventSchema>;

/** Narrowed helper: `SessionEventOf<'PASTE_BLOCKED'>` has the exact payload. */
export type SessionEventOf<K extends EventType> = Extract<SessionEvent, { type: K }>;

// ─────────────────────────────────────────────────────────────────────────────
// Batching & the hash chain (P3-07, P3-13, P3-14)
// ─────────────────────────────────────────────────────────────────────────────

export const EVENT_PROTOCOL_VERSION = 1;

export const EventBatchSchema = z.object({
  sessionId: IdSchema,
  /** Monotonic batch counter. Ingest dedupes on (sessionId, batchSeq). */
  batchSeq: z.number().int().nonnegative(),
  /** Hash of the previous batch; `null` only for batchSeq 0. */
  prevHash: Sha256Schema.nullable(),
  /** sha256(canonical(prevHash, batchSeq, events)). Verified server-side. */
  hash: Sha256Schema,
  recorderVersion: z.number().int().positive().default(EVENT_PROTOCOL_VERSION),
  events: z.array(SessionEventSchema).min(1).max(5000),
  /** Edit deltas travel beside the events, not as 10k separate envelopes. */
  deltas: z.array(EditDeltaSchema).max(20000).default([]),
});
export type EventBatch = z.infer<typeof EventBatchSchema>;

/**
 * Canonical string that `EventBatch.hash` is computed over. Both the browser
 * recorder and the server verifier must build it with this exact function, or
 * every chain check fails. Keep it dependency-free and boring.
 */
export function canonicalBatchString(
  batch: Pick<EventBatch, 'sessionId' | 'batchSeq' | 'prevHash' | 'events' | 'deltas'>,
): string {
  const events = batch.events
    .map((e) => `${e.seq}|${e.t}|${e.type}|${JSON.stringify(e.payload)}`)
    .join('\n');
  const deltas = batch.deltas
    .map((d) => `${d.t}|${d.p}|${d.o}|${d.d}|${d.i.length}|${d.k}|${d.origin}`)
    .join('\n');
  return [
    `v${EVENT_PROTOCOL_VERSION}`,
    batch.sessionId,
    String(batch.batchSeq),
    batch.prevHash ?? 'GENESIS',
    events,
    deltas,
  ].join('\n--\n');
}
