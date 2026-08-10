# Runbook — judge host preparation (P1-01)

> **Stub.** Filled in during Phase 1. Recorded now so the Phase 1 owner starts
> from the constraint, not from a blank page.

## The constraint

gVisor (`runsc`) and `isolate` are **Linux-only**. There is no Windows or macOS
equivalent, and the plan makes gVisor mandatory in production (§6 phase risks).

On a Windows workstation, the judge must run under **WSL2** or a Linux VM.
Phase 0 and Phase 2 are unaffected — they run natively anywhere.

## To be documented here in P1-01

- [ ] Docker install and the exact `/etc/docker/daemon.json` runtime block
- [ ] gVisor install; verify with `docker run --runtime=runsc alpine dmesg | head`
- [ ] cgroups v2 check: `stat -fc %T /sys/fs/cgroup` → `cgroup2fs`
- [ ] `isolate` 2.x build and box configuration
- [ ] The `invigil-judge` bridge network with **egress denied** by firewall rule
- [ ] Verification that a container on that network cannot reach 8.8.8.8 or DNS
- [ ] The dev fallback (`runc` + seccomp/AppArmor + user namespaces) and an
      explicit statement of how it differs from production

## Non-negotiable

P1-09, the hostile-code suite, runs in CI on every image change. It is on the
plan's "never cut" list (§16). A judge host that has not passed it is not a
judge host.
