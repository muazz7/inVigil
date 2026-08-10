import { describe, expect, it } from 'vitest';
import {
  ALL_EVENT_TYPES,
  ERROR_HTTP_STATUS,
  ERROR_MESSAGES,
  EVENT_CLASS,
  EXAM_STATE_TRANSITIONS,
  ErrorCode,
  EventClass,
  EventPayloads,
  EventType,
  SessionEventSchema,
  apiError,
  bandFor,
  canonicalBatchString,
  isInfrastructure,
  isPersistedAsRow,
  DEFAULT_INTEGRITY_WEIGHTS,
  DEFAULT_LOCKDOWN_POLICY,
  LockdownPolicySchema,
  EventBatchSchema,
} from './index';

const GENESIS_BATCH = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  batchSeq: 0,
  prevHash: null,
  events: [
    {
      seq: 0,
      t: 0,
      ts: '2026-08-10T10:00:00.000Z',
      source: 'client' as const,
      type: 'SESSION_START' as const,
      payload: { endsAt: '2026-08-10T11:30:00.000Z', durationMinutes: 90 },
    },
  ],
  deltas: [],
};

describe('event catalogue (§2.1)', () => {
  it('gives every event type a payload schema', () => {
    for (const type of ALL_EVENT_TYPES) {
      expect(EventPayloads[type], `missing payload schema for ${type}`).toBeDefined();
    }
  });

  it('gives every event type a class', () => {
    for (const type of ALL_EVENT_TYPES) {
      expect(EVENT_CLASS[type], `missing class for ${type}`).toBeDefined();
    }
  });

  it('covers every row of §2.1-A (escape attempts)', () => {
    const required: EventType[] = [
      'ESCAPE_ATTEMPT',
      'FULLSCREEN_EXIT',
      'VISIBILITY_HIDDEN',
      'VISIBILITY_VISIBLE',
      'WINDOW_BLUR',
      'FOCUS_LOST',
      'DEVTOOLS_SUSPECTED',
      'CONTEXTMENU_BLOCKED',
      'NAVIGATION_ATTEMPT',
      'SESSION_RESUME',
      'SCREENS_CHANGED',
      'TELEMETRY_GAP',
      'IDLE_START',
      'IDLE_END',
      'CONNECTION_LOST',
      'CONNECTION_RESTORED',
    ];
    for (const type of required) expect(ALL_EVENT_TYPES).toContain(type);
  });

  it('covers every row of §2.1-B (input integrity)', () => {
    const required: EventType[] = [
      'PASTE_BLOCKED',
      'DROP_BLOCKED',
      'COPY_BLOCKED',
      'SYNTHETIC_INSERT',
      'EDIT_DELTA',
      'KEY_ACTIVITY',
    ];
    for (const type of required) expect(ALL_EVENT_TYPES).toContain(type);
  });

  it('accepts all five paste layers', () => {
    for (const layer of ['key', 'clipboard', 'auxclick', 'beforeinput', 'drop']) {
      const parsed = EventPayloads.PASTE_BLOCKED.safeParse({ layer, len: 812 });
      expect(parsed.success, `layer ${layer} rejected`).toBe(true);
    }
  });

  it('never classes connection loss as a violation', () => {
    expect(isInfrastructure('CONNECTION_LOST')).toBe(true);
    expect(isInfrastructure('CONNECTION_RESTORED')).toBe(true);
    expect(isInfrastructure('TELEMETRY_GAP')).toBe(true);
    expect(EVENT_CLASS.CONNECTION_LOST).not.toBe(EventClass.VIOLATION);
  });

  it('keeps the high-volume stream out of Postgres', () => {
    expect(isPersistedAsRow('EDIT_DELTA')).toBe(false);
    expect(isPersistedAsRow('KEY_ACTIVITY')).toBe(false);
    expect(isPersistedAsRow('HEARTBEAT')).toBe(false);
    expect(isPersistedAsRow('PASTE_BLOCKED')).toBe(true);
    expect(isPersistedAsRow('SESSION_START')).toBe(true);
  });

  it('rejects an event whose payload does not match its type', () => {
    const bad = SessionEventSchema.safeParse({
      seq: 1,
      t: 100,
      ts: '2026-08-10T10:00:00.000Z',
      type: EventType.PASTE_BLOCKED,
      payload: { layer: 'telepathy', len: 10 },
    });
    expect(bad.success).toBe(false);
  });

  it('parses a well-formed event', () => {
    const ok = SessionEventSchema.safeParse({
      seq: 1,
      t: 100,
      ts: '2026-08-10T10:00:00.000Z',
      type: EventType.ESCAPE_ATTEMPT,
      payload: { key: 'F11', blocked: true, keyboardLock: true },
    });
    expect(ok.success).toBe(true);
  });
});

describe('batch hash chain', () => {
  it('is deterministic for identical input', () => {
    expect(canonicalBatchString(GENESIS_BATCH)).toBe(canonicalBatchString(GENESIS_BATCH));
  });

  it('changes when any event field changes', () => {
    const tampered = {
      ...GENESIS_BATCH,
      events: [
        {
          ...GENESIS_BATCH.events[0]!,
          payload: { endsAt: '2026-08-10T12:30:00.000Z', durationMinutes: 150 },
        },
      ],
    };
    expect(canonicalBatchString(tampered)).not.toBe(canonicalBatchString(GENESIS_BATCH));
  });

  it('marks the genesis batch distinctly from a chained one', () => {
    const chained = { ...GENESIS_BATCH, batchSeq: 1, prevHash: 'a'.repeat(64) };
    expect(canonicalBatchString(GENESIS_BATCH)).toContain('GENESIS');
    expect(canonicalBatchString(chained)).not.toContain('GENESIS');
  });

  it('requires a hex sha256 for a chained batch', () => {
    const parsed = EventBatchSchema.safeParse({
      ...GENESIS_BATCH,
      batchSeq: 1,
      prevHash: 'not-a-hash',
      hash: 'b'.repeat(64),
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts a valid batch envelope', () => {
    const parsed = EventBatchSchema.safeParse({ ...GENESIS_BATCH, hash: 'c'.repeat(64) });
    expect(parsed.success).toBe(true);
  });
});

describe('error codes', () => {
  it('has an http status and a message for every code', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(ERROR_HTTP_STATUS[code], `no status for ${code}`).toBeGreaterThan(0);
      expect(ERROR_MESSAGES[code], `no message for ${code}`).toBeTruthy();
    }
  });

  it('builds an error body without leaking internals', () => {
    const err = apiError(ErrorCode.SESSION_EXPIRED);
    expect(err.code).toBe('SESSION_EXPIRED');
    expect(err.message).toBe(ERROR_MESSAGES.SESSION_EXPIRED);
    expect(err).not.toHaveProperty('stack');
  });

  it('never blames the student for a queue backlog', () => {
    expect(ERROR_MESSAGES.EXEC_QUEUE_FULL).toMatch(/your work is safe/i);
  });
});

describe('lockdown policy', () => {
  it('parses an empty object into a usable exam policy', () => {
    const policy = LockdownPolicySchema.parse({});
    expect(policy.requireFullscreen).toBe(true);
    expect(policy.blockPaste).toBe(true);
    expect(policy.allowAutocomplete).toBe(false);
  });

  it('keeps autocomplete off by default so manual_ratio stays clean', () => {
    expect(DEFAULT_LOCKDOWN_POLICY.allowAutocomplete).toBe(false);
  });

  it('defaults accommodations to off but keyboard-lock-free when enabled', () => {
    expect(DEFAULT_LOCKDOWN_POLICY.accommodations.enabled).toBe(false);
    expect(DEFAULT_LOCKDOWN_POLICY.accommodations.disableKeyboardLock).toBe(true);
  });
});

describe('integrity index bands', () => {
  it.each([
    [0, 'CLEAR'],
    [19, 'CLEAR'],
    [20, 'OBSERVE'],
    [34, 'OBSERVE'],
    [38, 'REVIEW'],
    [64, 'REVIEW'],
    [65, 'ESCALATE'],
    [100, 'ESCALATE'],
  ])('maps %i to %s', (index, band) => {
    expect(bandFor(index)).toBe(band);
  });

  it('versions its weights so old reports stay explainable', () => {
    expect(DEFAULT_INTEGRITY_WEIGHTS.version).toBeTruthy();
    expect(DEFAULT_INTEGRITY_WEIGHTS.maxIndex).toBe(100);
  });
});

describe('exam lifecycle', () => {
  it('only allows the documented transitions', () => {
    expect(EXAM_STATE_TRANSITIONS.DRAFT).toEqual(['PUBLISHED']);
    expect(EXAM_STATE_TRANSITIONS.RUNNING).toEqual(['CLOSED']);
    expect(EXAM_STATE_TRANSITIONS.CLOSED).toEqual([]);
  });
});
