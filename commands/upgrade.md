---
description: Compare a Godot project on two releases and identify regressions before opening the new editor
argument-hint: "[project folder] [--from 4.7] [--to 4.8] [--engine]"
---

Use the unslop-godot skill. Change nothing. Treat $ARGUMENTS as a project path and upgrade options. Default to the current project and Godot 4.8 as the destination.

1. Run `upgrade --to 4.8` with the requested path and destination. If the project already moved, use the actual previous version, for example `upgrade --from 4.7 --to 4.8`. If unknown, check the project history. Do not guess the baseline.
2. Use `--engine` only when requested on a trusted project. If either stable engine is missing, report that and run the static comparison.
3. Consult `references/godot-4.8.md` for 4.8 symptoms. Lead with new errors and silent behavior changes, their locations and one way to reproduce each. Separate existing problems from findings that disappeared. Say which engine loads ran, what failed to load and which gameplay checks remain.
