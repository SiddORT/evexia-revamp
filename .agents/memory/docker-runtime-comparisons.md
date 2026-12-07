---
name: Docker runtime comparisons
description: Distinguish harmless Engine default materialization from real configuration drift during operator recovery.
---
Docker inspect/create round trips are not necessarily lossless JSON copies:
an unspecified optional setting can become an explicit default. Diagnose
redacted field-level differences before treating every unequal object as
runtime policy drift.

**Why:** A recovery procedure stopped on identical command/environment/network
settings because one optional HostConfig boolean changed representation.
Repeated broad comparisons delayed recovery without identifying the mismatch.

**How to apply:** Compare values privately and return only field names, types
and match flags. Canonicalize only individually reviewed default equivalences;
never ignore arbitrary fields or accept a policy-changing value. If a failed
preflight left prepared containers, reuse them only after pinning their exact
identities and proving their expected configuration and never-started state.
Clearly distinguish an operator preflight stop from the application's
authentication failure, and state whether the serving runtime changed.

For multi-step operator recoveries, establish a quiet deployment interval
before preparing a replacement. If pinned containers disappear during the
handoff, pause retargeting and distinguish deployment churn from a changed
host/daemon context.

**Why:** A manual recovery repeatedly lost its target between operator
commands while a push-triggered service-recreation path existed. Changing pins
again would not establish which runtime or configuration was being repaired.

**How to apply:** Coordinate no new rollouts/triggering pushes and let an
already-running rollout finish; leave the serving services running. Do not
disable CI or alter deployment policy as a recovery shortcut. Re-establish
target identity and approval after the environment is stable.
