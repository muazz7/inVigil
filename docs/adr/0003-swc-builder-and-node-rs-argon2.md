# ADR 0003 — SWC for the API build, `@node-rs/argon2` for hashing

- **Status:** accepted
- **Date:** 2026-08-10
- **Phase:** P0-05, P0-06

## Context

Two toolchain choices in Phase 0 differed from the obvious default, both for
the same underlying reason: the default did not work reliably on the machines
the team actually uses.

### esbuild does not emit decorator metadata

`tsx` was the first choice for the API's dev loop — it is fast and it is what
the rest of the workspace uses. It fails for NestJS: `tsx` compiles with
esbuild, esbuild does not implement `emitDecoratorMetadata`, and Nest resolves
constructor injection from the `design:paramtypes` metadata that flag produces.
Every injected dependency arrived as `undefined`, surfacing as
`Cannot read properties of undefined (reading 'getAllAndOverride')` in the first
guard to run.

### `argon2` needs a native toolchain

The plan names the `argon2` package. It builds from source via node-gyp, which
needs Visual Studio Build Tools on Windows and a compiler in any CI image.

## Decision

- Build and run the API with the **Nest CLI's SWC builder** (`nest start
--builder swc`), with `decoratorMetadata: true` in `.swcrc`. Production builds
  still use `tsc` (`tsconfig.build.json`), which emits the metadata correctly.
- Hash passwords with **`@node-rs/argon2`**, which ships prebuilt binaries.

The algorithm and parameters are unchanged from the plan: Argon2id, m=64MB, t=3,
p=1. Only the binding differs.

## Alternatives rejected

- **`ts-node` for the API dev loop.** Correct, but several times slower to
  restart, and needs nodemon for watch mode.
- **Explicit `@Inject()` on every constructor parameter.** Removes the metadata
  dependency but adds noise to every service and is easy to forget.
- **`argon2` with build tools documented as a prerequisite.** Adds a
  multi-gigabyte install to onboarding, and P0-02's "fresh clone to running
  stack in under 5 minutes" would not survive it.

## Consequences

- `.swcrc` is load-bearing. Deleting `decoratorMetadata` breaks dependency
  injection at runtime, not at compile time — the failure is a 500 on the first
  request, not a build error.
- Password hashes are portable between the two libraries (both produce standard
  PHC-format Argon2id strings), so this is reversible without a migration.
