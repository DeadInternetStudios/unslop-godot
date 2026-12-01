// What an agent host sends to a hook on its standard input, and what the hook may say back.
//
// Claude Code sends { session_id, cwd, hook_event_name: "PostToolUse", tool_name: "Edit",
//   tool_input: { file_path } }, and shows a hook's standard error to the model when the hook exits with 2.
// Cursor sends { conversation_id, workspace_roots, cursor_version, tool_name, tool_input, cwd } to a
//   postToolUse hook and { file_path, edits } to an afterFileEdit hook, and puts the `additional_context`
//   of a hook's JSON answer in front of the model.
// Neither is trusted: every field is optional, and a payload that is not JSON means "do nothing".

import { isAbsolute, resolve } from 'node:path';

export const HOSTS = ['claude', 'cursor'];

/** The parsed payload, or null when there is none or it is not an object. */
export function readPayload(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** Which host sent it: the one named with --host, else the one whose fields are there. */
export function hostOf(payload, named) {
  if (HOSTS.includes(named)) return named;
  if (payload && ('cursor_version' in payload || 'workspace_roots' in payload || 'conversation_id' in payload)) return 'cursor';
  return 'claude';
}

const PATH_KEYS = ['file_path', 'filePath', 'path', 'target_file', 'notebook_path'];

function pathsOf(object) {
  if (!object || typeof object !== 'object') return [];
  return PATH_KEYS.map((k) => object[k]).filter((v) => typeof v === 'string' && v.trim());
}

/** Where the folder to resolve a relative path against is: the working folder the host names. */
export function baseOf(payload, fallback = process.cwd()) {
  const roots = Array.isArray(payload?.workspace_roots) ? payload.workspace_roots.filter((r) => typeof r === 'string') : [];
  const named = [payload?.cwd, roots[0]].find((v) => typeof v === 'string' && v.trim());
  return named ? resolve(named) : resolve(fallback);
}

/** The files an edit touched, as absolute paths, each once. */
export function editedFiles(payload, fallback) {
  if (!payload) return [];
  const base = baseOf(payload, fallback);
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : null;
  const raw = [...pathsOf(payload), ...pathsOf(input), ...(Array.isArray(input?.edits) ? input.edits.flatMap(pathsOf) : [])];
  return [...new Set(raw.map((p) => (isAbsolute(p) ? resolve(p) : resolve(base, p))))];
}

/** A session id to keep what was already said, or one shared name when the host gives none. */
export function sessionOf(payload) {
  const id = payload?.session_id ?? payload?.conversation_id;
  return typeof id === 'string' && id ? id.slice(0, 80) : 'none';
}

/**
 * What the hook prints and returns for a host. `context` is what the model should see.
 * Claude Code shows the text of a successful SessionStart hook as it is, and the standard error of a
 * PostToolUse hook that exits with 2. Cursor wants a JSON answer in both cases.
 */
export function answer(host, event, context) {
  if (!context) return { out: host === 'cursor' ? '{}\n' : '', err: '', code: 0 };
  if (host === 'cursor') return { out: `${JSON.stringify({ additional_context: context })}\n`, err: '', code: 0 };
  if (event === 'post-edit') return { out: '', err: `${context}\n`, code: 2 };
  return { out: `${context}\n`, err: '', code: 0 };
}
