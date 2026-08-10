/**
 * @invigil/protocol — the shared contract.
 *
 * Anything that crosses a process boundary (browser ↔ API, API ↔ gateway,
 * API ↔ judge, or code ↔ stored data) is defined here and nowhere else.
 * See CHANGELOG.md before changing an existing shape.
 */

export * from './common';
export * from './errors';
export * from './events';
export * from './judge';
export * from './queue';
export * from './lockdown';
export * from './integrity';
export * from './auth';
export * from './exam';
export * from './session';
export * from './ws';

export const PROTOCOL_VERSION = '0.1.0';
