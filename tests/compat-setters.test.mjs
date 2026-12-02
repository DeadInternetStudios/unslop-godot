// The names a class still takes when a script sets or reads them: found in the engine's source by
// tools/build-compat.mjs, known to the facts, and the reason the Godot 3 rules leave them alone.
// The source below is written for these tests; it has the shape of the engine's files.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SKILL, lib, runCli } from './helpers.mjs';

const { parseSetters } = await import('../tools/lib/compat-setters.mjs');
const { parseCompatSetters, writeCompat } = await import('../tools/build-compat.mjs');

const name = (to = null) => ({ set: true, get: false, to });

const GUARDED = `
#include "thing.h"

#ifndef DISABLE_DEPRECATED
// Kept for compatibility from 3.x to 4.0.
bool Thing::_set(const StringName &p_name, const Variant &p_value) {
	if (p_name == "old_flag") {
		set_flag(p_value);
		return true;
	} else if (p_name == "old_mode") {
		set_mode(p_value ? 1 : 0);
		return true;
	}
	return false;
}
#endif

bool Thing::elsewhere(const StringName &p_name) {
	return p_name == "not_a_compat_name";
}
`;

test('every name the guarded _set compares with is a name the class takes', () => {
  assert.deepEqual(parseSetters(GUARDED), { Thing: { old_flag: name(), old_mode: name() } });
});

test('a _get next to the _set says the name can be read as well', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool Shape::_set(const StringName &p_name, const Variant &p_value) {
	if (p_name == "extents") { set_size(p_value); return true; }
	if (p_name == "write_only") { return true; }
	return false;
}

bool Shape::_get(const StringName &p_name, Variant &r_ret) const {
	if (p_name == "extents") { r_ret = size; return true; }
	return false;
}
#endif
`;
  assert.deepEqual(parseSetters(text), {
    Shape: { extents: { set: true, get: true, to: null }, write_only: name() },
  });
});

test('a table of renames gives the new name, and a pair that maps a name to itself gives none', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool Mat::_set(const StringName &p_name, const Variant &p_value) {
	static const Pair<const char *, const char *> remaps[] = {
		{ "flags_fixed_size", "fixed_size" },
		{ "params_same", "params_same" },
	};
	for (int i = 0; i < 2; i++) {
		if (p_name == remaps[i].first) {
			return true;
		}
	}
	return false;
}
#endif
`;
  assert.deepEqual(parseSetters(text), { Mat: { flags_fixed_size: name('fixed_size'), params_same: name() } });
});

test('only code behind the switch counts: the same function built always is a dynamic property', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool Kept::_set(const StringName &p_name, const Variant &p_value) {
	return p_name == "old_name";
}
#endif

bool Always::_set(const StringName &p_name, const Variant &p_value) {
	if (p_name == "sources/0") {
		return true;
	}
	return false;
}
`;
  assert.deepEqual(parseSetters(text), { Kept: { old_name: name() } });
});

test('the guard reaches every function up to its #endif, and stops at an #else', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
int helper() { return 1; }

bool Far::_set(const StringName &p_name, const Variant &p_value) {
	return p_name == "far_name";
}
#else
bool Else::_set(const StringName &p_name, const Variant &p_value) {
	return p_name == "else_name";
}
#endif // DISABLE_DEPRECATED

#ifdef DISABLE_DEPRECATED
bool Without::_set(const StringName &p_name, const Variant &p_value) {
	return p_name == "without_name";
}
#endif
`;
  assert.deepEqual(parseSetters(text), { Far: { far_name: name() } });
});

test('a declaration is not a function, and a guard around something else is not the guard', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool Decl::_set(const StringName &p_name, const Variant &p_value);
#endif

#ifndef SOMETHING_ELSE
bool Other::_set(const StringName &p_name, const Variant &p_value) {
	return p_name == "other_name";
}
#endif
`;
  assert.deepEqual(parseSetters(text), {});
});

test('a compatibility _set that compares nothing by name leaves no empty record', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool Prefixed::_set(const StringName &p_name, const Variant &p_value) {
	return String(p_name).begins_with("frames/");
}
#endif
`;
  assert.deepEqual(parseSetters(text), {});
});

test('comments, strings and braces inside the function do not end it early', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
// Compatibility with earlier 4.0 betas.
// A second line of comment.
bool Odd::_set(const StringName &p_name, const Variant &p_value) {
	const char *brace = "}"; // } in a comment
	/* } in a block comment */
	if (p_name == "first") {
		char c = '}';
		return true;
	}
	if (p_name == "after_the_braces") {
		return true;
	}
	return false;
}
#endif
`;
  assert.deepEqual(parseSetters(text), { Odd: { first: name(), after_the_braces: name() } });
});

test('several classes in one file, the SNAME form, and a parameter that is not called p_name', () => {
  const text = `
#ifndef DISABLE_DEPRECATED
bool A::_set(const StringName &p_name, const Variant &p_value) {
	if (p_name == SNAME("sneaky")) { return true; }
	return false;
}
#endif

#ifndef DISABLE_DEPRECATED
bool B::_set(const StringName &p_path, const Variant &p_value) {
	if (p_path == "by_path") { return true; }
	return false;
}
#endif
`;
  assert.deepEqual(parseSetters(text), { A: { sneaky: name() }, B: { by_path: name() } });
});

test('a file that never mentions the guard costs nothing and finds nothing', () => {
  assert.deepEqual(parseSetters('int main() { return 0; }\n'), {});
  assert.deepEqual(parseSetters(''), {});
});

test('the files of one tag are merged by class', () => {
  const a = { text: GUARDED };
  const b = { text: GUARDED.replace('Thing', 'Other').replace('old_flag', 'other_flag') };
  const found = parseCompatSetters([a, b]);
  assert.deepEqual(Object.keys(found).sort(), ['Other', 'Thing']);
  assert.deepEqual(Object.keys(found.Other).sort(), ['old_mode', 'other_flag']);
});

// ---- the generator, against stand-ins for the two clones --------------------------------------

const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function standIn(perTag) {
  const calls = [];
  const source = {
    ensureRepo() {},
    fetchTag(tag) { calls.push(['fetch', tag]); return `commit-${tag}`; },
    readMatching() { return []; },
  };
  let current;
  const code = {
    checkout(tag) { calls.push(['checkout', tag]); current = tag; },
    readCheckedOut() { return [{ path: 'scene/x.cpp', text: perTag[current] }]; },
  };
  return { source, code, calls };
}

test('the generator records each name with the versions that take it and the name it became', () => {
  const out = mkdtempSync(join(tmpdir(), 'unslop-compat-'));
  dirs.push(out);
  const v40 = `#ifndef DISABLE_DEPRECATED
bool M::_set(const StringName &p_name, const Variant &p_value) {
	if (p_name == "kept") { return true; }
	if (p_name == "dropped_later") { return true; }
	static const Pair<const char *, const char *> r[] = { { "moved", "moved_to" } };
	return false;
}
#endif`;
  const v41 = `${v40.replace('dropped_later', 'added_later')}
#ifndef DISABLE_DEPRECATED
bool M::_get(const StringName &p_name, Variant &r_ret) const {
	return p_name == "kept";
}
#endif`;
  const { source, code, calls } = standIn({ '4.0.4-stable': v40, '4.1.4-stable': v41 });
  const result = writeCompat({ tags: ['4.0.4-stable', '4.1.4-stable'], out, source, code });
  const file = JSON.parse(readFileSync(join(out, 'compat_classes.json'), 'utf8'));
  assert.equal(file.schema, 2);
  assert.deepEqual(file.versions, ['4.0', '4.1']);
  assert.deepEqual(file.setters, {
    M: {
      added_later: { set: ['4.1'] },
      dropped_later: { set: ['4.0'] },
      kept: { set: ['4.0', '4.1'], get: ['4.1'] },
      moved: { set: ['4.0', '4.1'], to: 'moved_to' },
    },
  });
  assert.equal(result.setters, 4);
  assert.deepEqual(calls.filter((c) => c[0] === 'checkout').map((c) => c[1]), ['4.0.4-stable', '4.1.4-stable']);
});

// ---- what the committed facts say ----------------------------------------------------------------

test('the committed facts know the names the engine kept, for which versions, and whether they can be read', async () => {
  const file = JSON.parse(readFileSync(join(SKILL, 'facts', 'compat_classes.json'), 'utf8'));
  assert.equal(file.schema, 2);
  const mat = file.setters.StandardMaterial3D;
  assert.ok(mat, 'StandardMaterial3D has a compatibility setter');
  for (const n of ['flags_unshaded', 'flags_transparent', 'params_cull_mode']) assert.ok(mat[n], n);
  assert.deepEqual(mat.flags_unshaded.set.slice(0, 2), ['4.0', '4.1']);
  assert.equal(mat.flags_unshaded.get, undefined, 'nothing reads flags_unshaded back');
  assert.ok(file.setters.Environment?.background_sky, 'Environment.background_sky is kept');
  assert.ok(file.setters.RectangleShape2D?.extents?.get, 'RectangleShape2D.extents is kept, and can be read');

  const { Facts } = await lib('facts.mjs');
  const facts = Facts.load({ target: '4.2' });
  const hit = facts.resolve('StandardMaterial3D', 'flags_unshaded');
  assert.ok(hit, 'the lookup finds it');
  assert.equal(hit.kind, 'property');
  assert.equal(hit.compat, true);
  assert.equal(hit.writable, true);
  assert.equal(hit.readable, false);
  assert.match(hit.deprecated, /when you set it \(reading it fails\)/);
  assert.equal(facts.resolve('RectangleShape2D', 'extents').readable !== false, true);
  assert.equal(facts.resolve('StandardMaterial3D', 'made_up_flag'), null, 'a name no _set takes is still unknown');
  assert.equal(facts.resolve('StandardMaterial3D', 'params_cull_mode').to, 'cull_mode');
});

test('a name that only later versions take is unknown to the earlier ones', async () => {
  const { Facts } = await lib('facts.mjs');
  assert.equal(Facts.load({ target: '4.2' }).resolve('Label', 'align'), null);
  assert.equal(Facts.load({ target: '4.3' }).resolve('Label', 'align').compat, true);
  const history = Facts.load({ target: '4.2' }).history('Label.align');
  assert.equal(history.known, true);
  assert.equal(history.keptOnly, true);
  assert.equal(history.presentAtTarget, false);
  assert.match(Facts.load({ target: '4.2' }).describe('Label.align'), /an old name that Godot 4\.3 and later still take for old projects; Godot 4\.2 does not/);
  assert.match(Facts.load({ target: '4.7' }).describe('Label.align'), /Godot 4\.7 takes it/);
});

// ---- what the scanner says -----------------------------------------------------------------------

async function scan(version, script) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-kept-'));
  dirs.push(root);
  writeFileSync(join(root, 'project.godot'), `config_version=5\n\n[application]\nconfig/features=PackedStringArray("${version}")\n`);
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'scripts', 't.gd'), script);
  const result = await runCli(['scan', root, '--json']);
  return JSON.parse(result.out).findings.map((f) => ({ rule: f.rule, line: f.line, severity: f.severity, message: f.message, fix: f.fix?.recipe ?? f.fix?.note ?? '' }));
}

const MATERIAL = `extends Node3D

func _ready() -> void:
\tvar mat := StandardMaterial3D.new()
\tmat.flags_unshaded = true
\tmat.params_cull_mode = BaseMaterial3D.CULL_DISABLED
\tvar seen = mat.flags_unshaded
`;

test('setting a kept name is advice that says where it went; reading it is an error that says why', async () => {
  const found = await scan('4.3', MATERIAL);
  assert.deepEqual(found.map((f) => `${f.rule}@${f.line}`), ['V012@5', 'V012@6', 'V013@7']);
  const read = found.find((f) => f.rule === 'V013');
  assert.equal(read.severity, 'error');
  assert.match(read.message, /only takes when it is set, for old projects\. Reading it fails\./);
  assert.ok(!/does not have/.test(read.message), 'it does not claim Godot 4 lacks the name');
  const write = found.find((f) => f.rule === 'V012' && f.line === 5);
  assert.equal(write.severity, 'advisory');
  assert.match(write.message, /when you set it \(reading it fails\)/);
  const renamed = found.find((f) => f.rule === 'V012' && f.line === 6);
  assert.match(renamed.message, /Renamed to cull_mode/);
});

test('a name a later version takes is an error in the earlier one, and says who takes it', async () => {
  const script = 'extends Label\n\nfunc _ready() -> void:\n\talign = 1\n';
  const old = await scan('4.2', script);
  assert.deepEqual(old.map((f) => f.rule), ['V010']);
  assert.match(old[0].message, /an old name that Godot 4\.3 and later still take; Godot 4\.2 does not, so the line fails there\./);
  const later = await scan('4.3', script);
  assert.deepEqual(later.map((f) => f.rule), ['V012']);
});

test('a name no _set takes is still an invented name', async () => {
  const found = await scan('4.3', 'extends Node3D\n\nfunc _ready() -> void:\n\tvar mat := StandardMaterial3D.new()\n\tmat.made_up_flag = true\n');
  assert.deepEqual(found.map((f) => f.rule), ['A001']);
});
