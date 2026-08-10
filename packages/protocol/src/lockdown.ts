import { z } from 'zod';

/**
 * LockdownPolicy — what the exam is allowed to do to the browser, and how
 * strictly. Attached to an exam at publish time (P2-05) and enforced by the
 * LockdownKernel (P3-01). Every field defaults to the setting we would want in
 * a normal lab exam, so `LockdownPolicySchema.parse({})` is a usable policy.
 */

export const LockdownPolicySchema = z.object({
  /** Bump whenever the semantics change; the version is logged with consent. */
  version: z.string().default('1.0'),
  name: z.string().default('Standard lab exam'),

  requireFullscreen: z.boolean().default(true),
  /** Freeze the workspace when fullscreen is lost, until the student returns. */
  freezeOnFullscreenExit: z.boolean().default(true),
  freezeOnVisibilityHidden: z.boolean().default(false),
  requestKeyboardLock: z.boolean().default(true),

  blockPaste: z.boolean().default(true),
  blockCopy: z.boolean().default(true),
  blockDrop: z.boolean().default(true),
  blockContextMenu: z.boolean().default(true),
  blockDevtoolsShortcuts: z.boolean().default(true),
  devtoolsHeuristics: z.boolean().default(true),

  /** Refuse to start when more than one display is attached. */
  requireSingleDisplay: z.boolean().default(true),
  /** Warn but allow when a display is added mid-exam (never auto-fail). */
  allowScreenChangeMidExam: z.boolean().default(true),

  /** Monaco autocomplete. Off keeps `manual_ratio` clean (§2.1-C). */
  allowAutocomplete: z.boolean().default(false),
  watermarkStatements: z.boolean().default(true),

  idleThresholdMs: z.number().int().positive().default(120_000),
  heartbeatMs: z.number().int().positive().default(5_000),

  /** How many warnings before the invigilator is alerted. Never auto-punish. */
  maxWarnings: z.number().int().nonnegative().default(3),
  /** Grace after `ends_at` in which a submit is still accepted. */
  submitGraceMs: z.number().int().nonnegative().default(5_000),

  /**
   * Accommodations profile: relaxes lockdown for students who need it, and
   * marks the session so the report never flags the differences it causes.
   */
  accommodations: z
    .object({
      enabled: z.boolean().default(false),
      disableKeyboardLock: z.boolean().default(true),
      disableFullscreenRequirement: z.boolean().default(false),
      extraTimePercent: z.number().int().min(0).max(200).default(0),
      allowScreenReader: z.boolean().default(true),
    })
    .default({}),
});

export type LockdownPolicy = z.infer<typeof LockdownPolicySchema>;

export const DEFAULT_LOCKDOWN_POLICY: LockdownPolicy = LockdownPolicySchema.parse({});

/** A relaxed policy for practice/formative use. */
export const PRACTICE_LOCKDOWN_POLICY: LockdownPolicy = LockdownPolicySchema.parse({
  name: 'Practice (observed, not locked)',
  requireFullscreen: false,
  freezeOnFullscreenExit: false,
  requestKeyboardLock: false,
  blockPaste: false,
  blockCopy: false,
  requireSingleDisplay: false,
  allowAutocomplete: true,
});

/** The LockdownKernel state machine (P3-01). */
export const LockdownStateSchema = z.enum([
  'IDLE',
  'PRE_FLIGHT',
  'CONSENT',
  'READY',
  'ACTIVE',
  'FROZEN',
  'SUBMITTING',
  'SUBMITTED',
  'TERMINATED',
]);
export type LockdownState = z.infer<typeof LockdownStateSchema>;

/** Pre-flight checks (P3-08). Each id maps to a row in the gate UI. */
export const PreflightCheckIdSchema = z.enum([
  'browser_supported',
  'fullscreen_supported',
  'keyboard_lock_supported',
  'single_display',
  'clock_skew',
  'network_reachable',
  'websocket_reachable',
  'judge_smoke_test',
  'storage_available',
  'no_devtools_open',
]);
export type PreflightCheckId = z.infer<typeof PreflightCheckIdSchema>;

export const PreflightCheckSchema = z.object({
  id: PreflightCheckIdSchema,
  label: z.string(),
  passed: z.boolean(),
  /** A failed advisory check warns; a failed blocking check stops the start. */
  blocking: z.boolean(),
  detail: z.string().optional(),
});
export type PreflightCheck = z.infer<typeof PreflightCheckSchema>;

export const CapabilityProfileSchema = z.object({
  userAgent: z.string(),
  platform: z.string(),
  screens: z.number().int().min(1),
  devicePixelRatio: z.number().positive(),
  viewport: z.object({ width: z.number().int(), height: z.number().int() }),
  fullscreenSupported: z.boolean(),
  keyboardLockSupported: z.boolean(),
  screenDetailsSupported: z.boolean(),
  compressionStreamSupported: z.boolean(),
  indexedDbAvailable: z.boolean(),
  clockSkewMs: z.number().int(),
});
export type CapabilityProfile = z.infer<typeof CapabilityProfileSchema>;
