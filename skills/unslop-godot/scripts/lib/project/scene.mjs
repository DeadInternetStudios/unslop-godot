// Reader for Godot's text scene and resource files (.tscn and .tres).
//
// A file is a header block `[gd_scene ...]` or `[gd_resource ...]`, then blocks:
//   [ext_resource type="Script" path="res://a.gd" id="1_abc"]
//   [sub_resource type="RectangleShape2D" id="RectangleShape2D_x"]
//   [node name="Player" type="CharacterBody2D" parent="." groups=["a"]]
//   [connection signal="pressed" from="Button" to="." method="_on_pressed"]
// Each block is followed by `key = value` lines (values keep their raw text and may run
// over several lines). The reader never throws: a block it cannot read becomes an entry in
// `errors`, and the rest of the file is still read.
//
// Every position is an offset into the original text, so a rule can point at (or patch)
// the exact attribute.

import { unquote } from './godot-config.mjs';

// Walk the original text once. A multiline value can include CRLF and trailing
// spaces inside its quotes, so joining trimmed lines loses edit coordinates.
function readBlockValue(text, start, line) {
  let depth = 0;
  let quoted = false;
  let end = start;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') {
      if (!quoted && depth <= 0) break;
      line++;
    }
    if (quoted) {
      if (c === '\\' && i + 1 < text.length && text[i + 1] !== '\n') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    if (quoted || !/\s/.test(c)) end = i + 1;
  }
  return { raw: text.slice(start, end), last: line };
}

/** Offsets where each line starts. */
export function lineStartsOf(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** Read the value that starts at `i`: a string, a bracketed group, a call such as ExtResource("1"), or a bare word. */
function readValue(text, i, end) {
  const start = i;
  if (text[i] === '"') {
    i++;
    while (i < end) {
      if (text[i] === '\\') i += 2;
      else if (text[i] === '"') { i++; break; }
      else i++;
    }
    return { raw: text.slice(start, i), end: i };
  }
  let depth = 0;
  let quote = false;
  while (i < end) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === '"') quote = false;
    } else if (c === '"') quote = true;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && /\s/.test(c)) break;
    i++;
  }
  return { raw: text.slice(start, i), end: i };
}

/** Decode the common value shapes of a header attribute. Anything else comes back as `{ raw }`. */
export function decodeValue(raw) {
  const text = raw.trim();
  const str = unquote(text);
  if (str !== null) return str;
  if (/^-?\d+$/.test(text)) return Number(text);
  if (/^-?\d*\.\d+(e[+-]?\d+)?$/i.test(text)) return Number(text);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null') return null;
  const ref = /^(ExtResource|SubResource)\(\s*("([^"]*)"|-?\d+)\s*\)$/.exec(text);
  if (ref) return { ref: ref[1], id: ref[3] !== undefined ? ref[3] : String(Number(ref[2])), legacyId: ref[3] === undefined };
  if (/^\[[\s\S]*\]$/.test(text)) {
    const inner = text.slice(1, -1);
    const items = [];
    let depth = 0;
    let quote = false;
    let from = 0;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (quote) { if (c === '\\') i++; else if (c === '"') quote = false; continue; }
      if (c === '"') quote = true;
      else if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ',' && depth === 0) { items.push(inner.slice(from, i)); from = i + 1; }
    }
    if (inner.slice(from).trim()) items.push(inner.slice(from));
    return items.map((item) => decodeValue(item));
  }
  return { raw: text };
}

/** Parse the attributes of a block header, starting after the tag name. */
function parseAttrs(text, i, end, base) {
  const attrs = new Map();
  while (i < end) {
    while (i < end && /\s/.test(text[i])) i++;
    if (i >= end) break;
    const eq = text.indexOf('=', i);
    if (eq === -1 || eq >= end) break;
    const key = text.slice(i, eq).trim();
    if (!/^[A-Za-z_][\w/]*$/.test(key)) break;
    let v = eq + 1;
    while (v < end && text[v] === ' ') v++;
    const { raw, end: after } = readValue(text, v, end);
    attrs.set(key, { raw, value: decodeValue(raw), s: base + v, e: base + after });
    i = after;
  }
  return attrs;
}

/**
 * Parse a scene or resource file.
 *
 * Returns { kind: 'scene' | 'resource' | null, header, extResources, subResources, nodes, root, brokenNodes,
 * connections, editables, resource, blocks, errors } where `header` has the attributes of the
 * first block, each node is { name, type, parent, instance, groups, props, line, s, e, ... },
 * and `props` is a Map of key -> { raw, value, line, s, e }. A node that cannot be placed in the tree
 * (its parent is cut off or no string, or it is a second root) is in `brokenNodes` with the reason, not in `nodes`.
 * Names, types, paths and ids in the lists are strings or null, never a half-read value.
 */
export function parseScene(text) {
  const out = {
    kind: null,
    header: null,
    format: null,
    extResources: new Map(),
    subResources: new Map(),
    nodes: [],
    root: null, // the block of the first node that has no parent
    brokenNodes: [],
    connections: [],
    editables: [],
    resource: null,
    blocks: [],
    errors: [],
  };
  const starts = lineStartsOf(text);
  const lines = text.split('\n');
  let block = null;

  const startOffset = (lineIndex) => starts[lineIndex];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const bare = line.replace(/\r$/, '');
    const trimmed = bare.trim();
    if (!trimmed || trimmed.startsWith(';')) continue;

    if (bare.startsWith('[') && /^\[[A-Za-z_]+(?:[\s\]]|$)/.test(bare)) {
      // A block header; it may run over several lines when a value inside it does.
      const s = startOffset(li);
      const { raw: header, last } = readBlockValue(text, s, li);
      const close = header.lastIndexOf(']');
      const tagMatch = /^\[([A-Za-z_]+)/.exec(header);
      const tag = tagMatch[1];
      const attrs = parseAttrs(header, tagMatch[0].length, close === -1 ? header.length : close, s);
      block = { tag, attrs, line: li + 1, s, e: s + header.length, props: new Map(), lastLine: last + 1 };
      out.blocks.push(block);
      li = last;
      register(out, block);
      continue;
    }

    const eq = bare.indexOf('=');
    if (eq <= 0 || !block) {
      if (trimmed) out.errors.push({ line: li + 1, message: `Cannot read this line: ${trimmed.slice(0, 80)}` });
      continue;
    }
    const key = bare.slice(0, eq).trim();
    const valueStart = eq + 1 + (bare.slice(eq + 1).length - bare.slice(eq + 1).trimStart().length);
    const first = li;
    const s = startOffset(first) + valueStart;
    const { raw, last } = readBlockValue(text, s, li);
    li = last;
    block.props.set(key, { raw, value: undefined, line: first + 1, s, e: s + raw.length, keyS: startOffset(first) });
    block.lastLine = li + 1;
  }

  for (const node of out.nodes) {
    const script = node.props.get('script');
    if (script) node.scriptRef = refOf(script.raw);
    node.unique = node.props.get('unique_name_in_owner')?.raw === 'true' || node.attrs.get('unique_name_in_owner')?.raw === 'true';
  }
  return out;
}

/** `ExtResource("1_a")` -> { ref, id }; anything else -> null. */
export function refOf(raw) {
  const v = decodeValue(raw);
  return v && typeof v === 'object' && v.ref ? v : null;
}

const attr = (block, name) => block.attrs.get(name)?.value;

/** An attribute that reads as a quoted string, or null. A value that was cut off or written some other way is no name and no path. */
const stringAttr = (block, name) => {
  const value = attr(block, name);
  return typeof value === 'string' ? value : null;
};

function register(out, block) {
  const { tag } = block;
  switch (tag) {
    case 'gd_scene':
    case 'gd_resource':
      out.kind = tag === 'gd_scene' ? 'scene' : 'resource';
      out.header = block;
      out.format = typeof attr(block, 'format') === 'number' ? attr(block, 'format') : null;
      break;
    case 'ext_resource': {
      const id = stringAttr(block, 'id') ?? String(attr(block, 'id') ?? '');
      out.extResources.set(id, {
        id, type: stringAttr(block, 'type'), path: stringAttr(block, 'path'), uid: stringAttr(block, 'uid'), line: block.line, block,
      });
      break;
    }
    case 'sub_resource': {
      const id = stringAttr(block, 'id') ?? String(attr(block, 'id') ?? '');
      out.subResources.set(id, { id, type: stringAttr(block, 'type'), line: block.line, block });
      break;
    }
    case 'node': {
      const groups = attr(block, 'groups');
      const instance = block.attrs.get('instance');
      const parent = block.attrs.has('parent') ? stringAttr(block, 'parent') : null;
      // A node that cannot be placed is kept apart from the tree, so no rule reads half of it: a parent that is cut off, a name that
      // is no string, or a second node with no parent in a scene that already has its root.
      const unplaceable = block.attrs.has('parent') && parent === null ? 'parent'
        : block.attrs.has('name') && stringAttr(block, 'name') === null ? 'name'
          : !block.attrs.has('parent') && out.root ? 'second-root' : null;
      if (unplaceable) {
        out.brokenNodes.push({ reason: unplaceable, name: stringAttr(block, 'name') ?? '', line: block.line, s: block.s, e: block.e, block });
        break;
      }
      if (parent === null) out.root = block;
      out.nodes.push({
        name: stringAttr(block, 'name') ?? '',
        type: stringAttr(block, 'type'),
        parent,
        instance: instance ? refOf(instance.raw) : null,
        instancePlaceholder: stringAttr(block, 'instance_placeholder'),
        groups: Array.isArray(groups) ? groups.filter((g) => typeof g === 'string') : [],
        props: block.props,
        attrs: block.attrs,
        line: block.line,
        s: block.s,
        e: block.e,
        block,
      });
      break;
    }
    case 'connection':
      out.connections.push({
        signal: stringAttr(block, 'signal') ?? '',
        from: stringAttr(block, 'from') ?? '',
        to: stringAttr(block, 'to') ?? '',
        method: stringAttr(block, 'method') ?? '',
        flags: typeof attr(block, 'flags') === 'number' ? attr(block, 'flags') : 0,
        line: block.line,
        attrs: block.attrs,
        block,
      });
      break;
    case 'editable':
      out.editables.push({ path: stringAttr(block, 'path') ?? '', line: block.line, block });
      break;
    case 'resource':
      out.resource = block;
      break;
    default:
      break;
  }
}

/** Where a node sits below the scene's root: the root is ".", its child "Player" is "Player", then "Player/Sprite". */
export function nodePathOf(node) {
  if (node.parent === null) return '.';
  return node.parent === '.' ? node.name : `${node.parent}/${node.name}`;
}
