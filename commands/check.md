---
description: Check a Godot project for the mistakes AI assistants make, and change nothing
argument-hint: "[project folder or file]"
---

Use the unslop-godot skill to check $ARGUMENTS. When that is empty, check the project you are working in. Change nothing.

1. Run `scan`. If you trust the project and its configured engine, run `version`, then `check` when available.
2. Apply `references/review-checklist.md` to the code that was written or changed in this task.
3. Run `report`, paste it, and add at most two sentences.

Do not edit any file. If something needs fixing, say so and wait.
