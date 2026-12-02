# Hook payload fixtures

These are the JSON documents that Claude Code and Cursor send to a hook on standard input, one file per event. `${PROJECT}` stands for the folder of the project the test makes; the test replaces it.

**Status: documented, not recorded.** Each file follows the schema in the host's own hook documentation (Claude Code: `SessionStart` and `PostToolUse`; Cursor: `sessionStart` and `postToolUse`). None of them was captured from a running host. The build environment has no host that runs project hooks: the agent that built this repository could start neither Claude Code nor Cursor's hook runner with this plugin installed. The ids, paths and versions are made up.

What that means for a reader: the tests prove that the hook understands these shapes. They do not prove that today's Claude Code or Cursor sends exactly these fields. The hook reads only a few of them (`cwd`, `workspace_roots`, `session_id`, `conversation_id`, `tool_input.file_path` and `tool_input.path`, `hook_event_name`) and ignores the rest, so a host that adds fields is fine. If a host renames one of those, `unslop-godot doctor` cannot notice it; the symptom is a hook that stays silent. Record a real payload with `UNSLOP_HOOK_DEBUG=1` and replace these files when you can.
