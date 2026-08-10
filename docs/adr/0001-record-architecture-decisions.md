# ADR 0001 — Record architecture decisions

- **Status:** accepted
- **Date:** 2026-08-10
- **Phase:** P0-09

## Context

The development plan (§3) says: _"if reality contradicts the spec doc, change
the spec doc in the same PR. A stale spec is worse than none."_ That works for
decisions the spec already made. It does not cover decisions taken during the
build — why SWC instead of tsx, why `@node-rs/argon2` instead of `argon2` — which
otherwise survive only in a pull-request comment nobody reads again.

## Decision

Every non-obvious technical decision gets a short ADR in `docs/adr/NNNN-title.md`
with: context, the decision, the alternatives rejected, and the consequences.
ADRs are immutable once accepted — a reversal is a new ADR that supersedes the
old one, not an edit.

## Consequences

- A new engineer can read `docs/adr/` in order and understand how the codebase
  came to look the way it does.
- Decisions taken for a bad reason become visible when written down, which is
  most of the value.
