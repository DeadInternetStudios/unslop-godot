// V007: shader code written for Godot 3. The engine's own conversion table (facts/renames_3to4.json,
// `shader`) lists the built-ins and hints Godot 4 renamed; SCREEN_TEXTURE and DEPTH_TEXTURE were
// not renamed but removed (a uniform with a hint reads them now). The rule reads .gdshader and
// .gdshaderinc files and the `code` of a Shader resource inside a .tscn or .tres.
//
// What the engine does with the old words is not measured here: a headless engine uses a
// dummy renderer and never compiles a shader, so the names come from the engine's table and
// the docs, and each message says only what the table and the docs say.

import { defineRule } from './registry.mjs';
import { loadRenames } from './renames-data.mjs';
import { backtick, docsUrl } from './util.mjs';

/** What each Godot 3 word was for, so the message tells the reader what it is replacing. */
const MEANING = {
  hint_color: 'It marks a uniform as a color.',
  hint_albedo: 'It marks a uniform as a color or a color texture.',
  hint_black_albedo: 'It was a color texture that defaults to black when none is set.',
  hint_black: 'It sets the texture a material gets when none is assigned.',
  hint_white: 'It sets the texture a material gets when none is assigned.',
  hint_aniso: 'It marks a flow map texture for anisotropy.',
  ALPHA_SCISSOR: 'It is the alpha cut-off of a spatial shader.',
  CAMERA_MATRIX: 'It is the camera transform in world space.',
  INV_CAMERA_MATRIX: 'It is the transform from world space to view space.',
  WORLD_MATRIX: 'It is the transform from the object to the world.',
  NORMALMAP: 'It is the normal map a fragment shader writes.',
  NORMALMAP_DEPTH: 'It scales the normal map a fragment shader writes.',
  TRANSMISSION: 'It is the light that shines through a surface.',
  depth_draw_alpha_prepass: 'It is a render mode.',
};

/** Words that have no one-word replacement; the rule handles them itself. */
const SPECIAL = {
  hint_black_albedo: { to: 'source_color, hint_default_black', note: 'Godot 4 splits it in two hints: `source_color` for the colors and `hint_default_black` for the default texture.' },
};

/** SCREEN_TEXTURE and DEPTH_TEXTURE: removed built-ins. A uniform with a hint takes their place. */
const READS = {
  SCREEN_TEXTURE: { uniform: 'screen_texture', hint: 'hint_screen_texture', what: 'the picture of what is already drawn' },
  DEPTH_TEXTURE: { uniform: 'depth_texture', hint: 'hint_depth_texture', what: 'the depth of what is already drawn' },
};

/** The text with every comment turned into spaces (same length, same line breaks). */
export function codeOnly(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i);
      const end = nl === -1 ? text.length : nl;
      out += ' '.repeat(end - i);
      i = end;
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      const end = close === -1 ? text.length : close + 2;
      out += text.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Where the opening `shader_type` and `render_mode` statements end, or -1 for a file without them. */
function headerEnd(code) {
  let end = -1;
  for (const m of code.matchAll(/(?:shader_type|render_mode)\b[^;]*;/g)) {
    if (end !== -1 && code.slice(end, m.index).trim() !== '') break;
    if (end === -1 && code.slice(0, m.index).trim() !== '') break;
    end = m.index + m[0].length;
  }
  return end;
}

/** Names a shader declares itself (`uniform sampler2D SCREEN_TEXTURE ...`): those are not the removed built-ins. */
function declaredNames(code) {
  const out = new Set();
  const re = /\b(?:uniform|const|varying)\s+(?:(?:lowp|mediump|highp|flat|smooth|instance|global)\s+)*[A-Za-z_]\w*\s+([A-Za-z_]\w*)/g;
  for (const m of code.matchAll(re)) out.add(m[1]);
  return out;
}

/**
 * The Godot 3 words in a piece of shader code: [{ name, s, e }] in order, offsets into `text`.
 * `loadRenames` supplies the rename words; the removed built-ins are the SCREEN_TEXTURE family.
 */
export function godot3Words(text) {
  const code = codeOnly(text);
  const { tables } = loadRenames();
  const own = declaredNames(code);
  const out = [];
  for (const m of code.matchAll(/[A-Za-z_]\w*/g)) {
    const name = m[0];
    if (own.has(name)) continue;
    if (READS[name] || tables.shader.get(name)?.high) out.push({ name, s: m.index, e: m.index + name.length });
  }
  return out;
}

function renameFinding(ctx, rule, word, base) {
  const entry = loadRenames().tables.shader.get(word.name).high;
  const special = SPECIAL[word.name];
  const to = special?.to ?? entry.to;
  const meaning = MEANING[word.name] ? ` ${MEANING[word.name]}` : '';
  ctx.report(rule, {
    s: base + word.s,
    e: base + word.e,
    message: `${backtick(word.name)} is the Godot 3 name; Godot 4 calls it ${backtick(to)}.${meaning}`,
    fix: {
      tier: special ? 'review' : 'auto',
      note: special?.note ?? `Rename ${word.name} to ${to}.`,
      edits: [{ s: base + word.s, e: base + word.e, text: to }],
    },
    facts: { from: word.name, to },
    docs: [docsUrl(ctx.facts.target, 'tutorials/migrating/upgrading_to_godot_4.html')],
  });
}

/**
 * One finding per use of a removed built-in. The first one carries the whole fix (every use of
 * both built-ins and the uniforms that replace them) so the file changes all at once or not at
 * all. Nothing is written where the uniform cannot be declared (inside a scene, a file without
 * a `shader_type` line) or its name is already taken by something else.
 */
function readsFindings(ctx, rule, reads, base, text, code) {
  const at = headerEnd(code);
  const taken = new Set(code.match(/[A-Za-z_]\w*/g));
  const plans = [];
  for (const [name, words] of reads) {
    const info = READS[name];
    const declaration = `uniform sampler2D ${info.uniform} : ${info.hint}, repeat_disable, filter_nearest;`;
    const alreadyDeclared = new RegExp(`uniform\\s+sampler2D\\s+${info.uniform}\\s*:[^;]*\\b${info.hint}\\b`).test(code);
    const canDeclare = base === 0 && at !== -1 && !taken.has(info.uniform);
    plans.push({
      name, info, words, declaration,
      fixable: alreadyDeclared || canDeclare,
      declares: !alreadyDeclared && canDeclare,
      depth: name === 'DEPTH_TEXTURE' ? ' Godot 4 does not give the depth the same way, so check any math that uses it.' : '',
    });
  }
  const fixable = plans.filter((p) => p.fixable);
  const edits = fixable.flatMap((p) => p.words.map((w) => ({ s: w.s, e: w.e, text: p.info.uniform })));
  const declared = fixable.filter((p) => p.declares).map((p) => p.declaration);
  if (declared.length) edits.push(declarationEdit(text, at, declared));
  const note = fixable
    .map((p) => (p.declares ? `Add \`${p.declaration}\` below the shader_type line and read ${p.info.uniform} where ${p.name} was.` : `Read ${p.info.uniform}, which the shader already declares, where ${p.name} was.`) + p.depth)
    .join(' ');
  const uses = plans.flatMap((p) => p.words.map((word) => ({ p, word }))).sort((a, b) => a.word.s - b.word.s);
  const carrier = uses.find((u) => u.p.fixable);
  for (const { p, word } of uses) {
    ctx.report(rule, {
      s: base + word.s,
      e: base + word.e,
      message: `${backtick(p.name)} does not exist in Godot 4. It was ${p.info.what}; a uniform with the ${backtick(p.info.hint)} hint gives it now.${p.depth}`,
      fix: {
        tier: 'review',
        note: !p.fixable
          ? `Add \`${p.declaration}\` to the shader and read ${p.info.uniform} where ${p.name} was.${p.depth}`
          : carrier.word === word ? note : 'Fixed together with the first use above, which carries the whole change.',
        edits: carrier.word === word ? edits.map((ed) => ({ s: base + ed.s, e: base + ed.e, text: ed.text })) : undefined,
      },
      facts: { from: p.name, to: p.info.uniform },
      docs: [docsUrl(ctx.facts.target, 'tutorials/shaders/screen-reading_shaders.html')],
    });
  }
}

/** An edit that adds `lines` as their own paragraph at the end of the line where the header ends. */
function declarationEdit(text, at, lines) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const nl = text.indexOf('\n', at);
  let p = nl === -1 ? text.length : nl;
  if (p > at && text[p - 1] === '\r') p--;
  const rest = text.slice(p);
  const blankAfter = /^\r?\n[ \t]*\r?\n/.test(rest) || rest.trim() === '';
  return { s: p, e: p, text: `${eol}${eol}${lines.join(eol)}${blankAfter ? '' : eol}` };
}

/** Everything V007 says about one piece of shader code, at offset `base` of its file. */
function checkCode(ctx, rule, text, base) {
  const words = godot3Words(text);
  if (!words.length) return;
  const reads = new Map();
  for (const w of words) {
    if (READS[w.name]) {
      if (!reads.has(w.name)) reads.set(w.name, []);
      reads.get(w.name).push(w);
    } else {
      renameFinding(ctx, rule, w, base);
    }
  }
  if (reads.size) readsFindings(ctx, rule, reads, base, text, codeOnly(text));
}

const SHADER_TYPES = new Set(['Shader', 'ShaderInclude']);

defineRule({
  id: 'V007',
  family: 'V',
  title: 'Godot 3 shader word',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  languages: ['shader', 'scene'],
  summary: 'A shader that uses a Godot 3 built-in or hint (hint_color, WORLD_MATRIX, NORMALMAP, SCREEN_TEXTURE...), in a .gdshader file or inside a scene or resource.',
  why: 'Godot 4 renamed the shader built-ins and hints listed in its own upgrade table (hint_color is source_color, WORLD_MATRIX is MODEL_MATRIX, NORMALMAP is NORMAL_MAP) and removed SCREEN_TEXTURE and DEPTH_TEXTURE: a uniform with hint_screen_texture or hint_depth_texture takes their place. A shader that keeps the old word does not compile, so the material that uses it does not draw the way the shader says.',
  checkShader(ctx, rule) {
    if (ctx.project.target.source === 'godot3') return;
    checkCode(ctx, rule, ctx.file.src, 0);
  },
  checkScene(ctx, rule) {
    if (ctx.project.target.source === 'godot3') return;
    const { parsed } = ctx.file;
    for (const block of parsed.blocks) {
      if (block.tag !== 'sub_resource' && block.tag !== 'resource') continue;
      const type = block.tag === 'resource' ? parsed.header?.attrs.get('type')?.value : block.attrs.get('type')?.value;
      if (!SHADER_TYPES.has(type)) continue;
      const code = block.props.get('code');
      if (!code || code.raw.length < 2 || !code.raw.startsWith('"') || !code.raw.endsWith('"')) continue;
      checkCode(ctx, rule, code.raw.slice(1, -1), code.s + 1);
    }
  },
});
