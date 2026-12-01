// G021: a sound that dies with the node that plays it.
//
// A node that is freed leaves the tree, and an audio player that is not in the tree is silent. So
// `$HitSound.play()` followed by `queue_free()` in the same frame never makes a sound. Measured on
// 4.2.2 and 4.7.2 (tools/probes/audio-cut.gd, tools/probes/audio-cut-spatial.gd): a player whose
// parent is freed in the same frame as `play()` is silent, the same player is loud while the parent
// stays, and `await player.finished` before the free lets the sound run to its end. The 2D player
// behaves like the plain one. The 3D player could not be measured (the Dummy audio driver gives no
// sound for it, even in the control), so a finding on a 3D player is medium confidence.
//
// The rule speaks only when the frame is certain: the play and the free are in one function (or the
// free is in a function of the same script that this one calls), nothing waits between them, they
// are not in different branches of an `if` or a `match`, and nothing moves the player elsewhere.

import { walk } from '../gdscript/parser.mjs';
import { defineRule } from './registry.mjs';
import { attachmentsOf, backtick, calleeOf, classDocsUrl, declarationFor, isTestFile, mentionsName, nodePathOf } from './util.mjs';

const PLAYERS = new Set(['AudioStreamPlayer', 'AudioStreamPlayer2D', 'AudioStreamPlayer3D']);
const FREES = new Set(['queue_free', 'free']);

/** Calls that put a node somewhere else (the sound survives when its player is moved away from the node that is freed). */
const MOVES = new Set(['reparent', 'add_child', 'add_sibling', 'remove_child']);

/** How many functions of the script the rule enters after the one that plays: `die()` calling `_explode()` calling `queue_free()` is two. */
const MAX_CALLS = 2;

const isWithin = (node, ancestor) => {
  for (let n = node; n; n = n.parent) if (n === ancestor) return true;
  return false;
};

const isString = (e) => e?.type === 'Literal' && (e.kind === 'string' || e.kind === 'stringname');
const isSelf = (e) => !e || e.type === 'Self';
const norm = (text) => text.replace(/\s+/g, '');
const ASKS_PLAYING = /\b(?:playing|is_playing|get_playback_position)\b/;

/** The statement a node is part of: the node that sits directly in the body of a function, branch, case or loop. */
function statementOf(node) {
  let n = node;
  while (n._p && !(Array.isArray(n._p.body) && n._p.body.includes(n))) n = n._p;
  return n;
}

/** The chain of nodes from `node` up to its function, node first. */
function chainOf(node) {
  const out = [];
  for (let n = node; n; n = n._p) {
    out.push(n);
    if (n.type === 'FuncDecl') break;
  }
  return out;
}

/** True when the two nodes sit in different branches of one `if` or `match`, so one of them never follows the other. */
function exclusive(a, b) {
  const up = chainOf(a);
  const down = chainOf(b);
  const other = new Set(down);
  const at = up.findIndex((n) => other.has(n));
  if (at <= 0) return false;
  const lca = up[at];
  if (lca.type !== 'If' && lca.type !== 'Match') return false;
  return up[at - 1] !== down[down.indexOf(lca) - 1];
}

/**
 * A player made in the function (or the script) with `AudioStreamPlayer.new()` and added with one
 * plain `add_child()`: it lives below this node. Null when it is added anywhere else, or never.
 */
function madeBelow(ctx, recv, call) {
  if (recv.type !== 'Name') return null;
  const found = declarationFor(recv, recv.name);
  let init;
  let inside;
  if (found) {
    if (found.decl.type !== 'VarDecl' || !found.decl.init) return null;
    init = found.decl.init;
    inside = (n) => n._fn === call._fn;
  } else {
    const decl = ctx.model.vars.get(recv.name);
    if (!decl?.init) return null;
    init = decl.init;
    inside = () => true;
  }
  const make = init.type === 'Call' ? calleeOf(init) : null;
  if (!make || make.name !== 'new' || make.recv?.type !== 'Name' || !PLAYERS.has(make.recv.name) || init.args.length) return null;
  let added = 0;
  for (const c of ctx.nodes('Call')) {
    if (!inside(c) || !mentionsName(c, recv.name)) continue;
    const callee = calleeOf(c);
    if (!MOVES.has(callee.name)) continue;
    const plain = callee.name === 'add_child' && isSelf(callee.recv) && c.args.length === 1 && c.args[0].type === 'Name' && c.args[0].name === recv.name;
    if (!plain) return null;
    added++;
  }
  return added === 1 ? make.recv.name : null;
}

/** The type of the player a path leads to below this script's node, when every place the script is attached agrees. */
function typeAtPath(ctx, recv, path) {
  const places = attachmentsOf(ctx, ctx.file);
  if (places.length) {
    let type = null;
    for (const place of places) {
      const hit = ctx.project.trees.resolve(place.node, path);
      if (!hit.node || hit.node === place.node || !isWithin(hit.node, place.node) || !PLAYERS.has(hit.node.type)) return null;
      type ??= hit.node.type;
    }
    return type;
  }
  // No scene attaches the script: the path must lead down the tree and the variable must say what it is.
  if (path.startsWith('%') || path.startsWith('/') || path.split('/').some((part) => part === '..' || part === '.' || part === '')) return null;
  const t = recv._t;
  return t?.k === 'inst' && !t.weak && PLAYERS.has(t.name) ? t.name : null;
}

/**
 * What a `play()` starts a sound on, when it is certain to belong to this node: `{ type, text, own }`
 * for the node itself (a script that extends an audio player) or for a player below it; null when the
 * player may be anywhere, or is not an audio player.
 */
function playerOf(ctx, call) {
  const { recv } = calleeOf(call);
  if (isSelf(recv)) {
    const native = ctx.resolver.chain(ctx.model).native;
    return PLAYERS.has(native) && ctx.resolver.lookupMember(ctx.model, 'play').source === 'native' ? { type: native, text: 'play()', own: true } : null;
  }
  const text = ctx.text(recv);
  const made = madeBelow(ctx, recv, call);
  if (made) return { type: made, text };
  const path = nodePathOf(ctx, recv);
  if (path === null || path === '' || path === '.') return null;
  const type = typeAtPath(ctx, recv, path);
  return type ? { type, text } : null;
}

/** What a call does to the node that runs it: 'self' (frees it), 'above' (frees its parent or its scene), or null. */
function freeKind(ctx, call) {
  const c = calleeOf(call);
  const engine = (name) => ctx.resolver.lookupMember(ctx.model, name).source === 'native';
  if (c.name === 'call_deferred' && isSelf(c.recv)) {
    const first = call.args[0];
    return isString(first) && FREES.has(first.value) && engine(first.value) ? 'self' : null;
  }
  if (!FREES.has(c.name)) return null;
  if (isSelf(c.recv)) return engine(c.name) ? 'self' : null;
  const r = c.recv;
  if (r.type === 'Call' && !r.args.length) {
    const g = calleeOf(r);
    return g.name === 'get_parent' && isSelf(g.recv) && engine('get_parent') ? 'above' : null;
  }
  const owner = (r.type === 'Name' && r.name === 'owner' && !declarationFor(r, 'owner')) || (r.type === 'Attr' && r.obj.type === 'Self' && r.name === 'owner');
  return owner && engine('owner') ? 'above' : null;
}

/** The function of this script that a call names (`die()`, `self.die()`), or null. */
function ownFunction(ctx, call) {
  const c = calleeOf(call);
  if (!c.name || !isSelf(c.recv)) return null;
  const hit = ctx.resolver.lookupMember(ctx.model, c.name);
  return hit.source === 'script' && hit.kind === 'func' && hit.owner === ctx.model ? hit.node : null;
}

/**
 * Where a function frees the node before it first waits: `{ call, kind, top }` or null. The free may
 * be in a function it calls (`depth` counts the functions entered, this one included, up to MAX_CALLS);
 * `top` is true when nothing makes it conditional.
 */
function deathIn(ctx, fn, depth = 1, stack = []) {
  const memo = ctx.scan.memo('g021-deaths', () => new Map());
  if (depth === 1 && memo.has(fn)) return memo.get(fn);
  if (stack.includes(fn)) return null;
  let waitsAt = Infinity;
  const calls = [];
  for (const stmt of fn.body) {
    walk(stmt, (n) => {
      if (n.type === 'Lambda') return false;
      if (n.type === 'Await') waitsAt = Math.min(waitsAt, n.s);
      else if (n.type === 'Call') calls.push(n);
      return true;
    });
  }
  let found = null;
  for (const call of calls.sort((a, b) => a.s - b.s)) {
    if (call.s >= waitsAt) break;
    const top = statementOf(call)._p === fn;
    const kind = freeKind(ctx, call);
    if (kind) { found = { call, kind, top }; break; }
    const callee = depth < MAX_CALLS ? ownFunction(ctx, call) : null;
    const inner = callee && callee !== fn ? deathIn(ctx, callee, depth + 1, [...stack, fn]) : null;
    if (inner) { found = { call: inner.call, kind: inner.kind, top: inner.top && top }; break; }
  }
  if (depth === 1) memo.set(fn, found);
  return found;
}

/** True when the free runs only under a condition that asks about the sound (`if not $Sound.playing:`). */
function guardedByPlayer(ctx, free, player) {
  const want = norm(player.text);
  for (let n = free; n && n.type !== 'FuncDecl'; n = n._p) {
    if (n.type !== 'Branch' || !n.cond) continue;
    const cond = ctx.text(n.cond);
    if (ASKS_PLAYING.test(cond) || (!player.own && norm(cond).includes(want))) return true;
  }
  return false;
}

/** True when the function moves the player to another parent, or takes it out of the tree. */
function movesPlayer(ctx, fn, player) {
  const want = norm(player.text);
  for (const c of ctx.nodes('Call')) {
    if (c._fn !== fn) continue;
    const callee = calleeOf(c);
    if (player.own) {
      if (callee.name === 'reparent' && isSelf(callee.recv)) return true;
      if (callee.name === 'remove_child' && c.args[0]?.type === 'Self') return true;
      continue;
    }
    if (!MOVES.has(callee.name) || (callee.name === 'add_child' && isSelf(callee.recv))) continue;
    if ((callee.recv && norm(ctx.text(callee.recv)) === want) || c.args.some((a) => norm(ctx.text(a)) === want)) return true;
  }
  return false;
}

/**
 * Everything after `after` in the function that frees the node, in source order: `{ at, kind, free, via, sure }`.
 * `at` is the call in this function, `free` the call that frees (in another function when `via` names it), and
 * `sure` is false when a function it calls frees the node only under a condition.
 */
function freesAfter(ctx, fn, after, player) {
  const sites = [];
  for (const stmt of fn.body) {
    walk(stmt, (n) => {
      if (n.type === 'Lambda') return false;
      if (n.type !== 'Call' || n.s < after) return true;
      const kind = freeKind(ctx, n);
      if (kind) {
        sites.push({ at: n, kind, free: n, via: null, sure: true });
        return true;
      }
      const callee = calleeOf(n);
      if (callee.recv && !isSelf(callee.recv) && FREES.has(callee.name) && norm(ctx.text(callee.recv)) === norm(player.text)) {
        sites.push({ at: n, kind: 'target', free: n, via: null, sure: true });
        return true;
      }
      const own = ownFunction(ctx, n);
      const death = own && own !== fn ? deathIn(ctx, own) : null;
      if (death) sites.push({ at: n, kind: death.kind, free: death.call, via: own.name, sure: death.top });
      return true;
    });
  }
  return sites.sort((a, b) => a.at.s - b.at.s);
}

const whatFrees = (kind, player) => (kind === 'target' || (kind === 'self' && player.own) ? 'the player itself' : kind === 'above' ? 'a node above the player' : 'the node the player belongs to');

defineRule({
  id: 'G021',
  family: 'G',
  title: 'A sound is cut off because its node is freed in the same frame',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  languages: ['gdscript'],
  summary: 'A script calls `play()` on an audio player that belongs to the node and then frees that node (`queue_free()`, `free()`, or a function that does) in the same frame, with nothing that waits for the sound: the sound is never heard.',
  why: 'A node that is freed leaves the tree, and an audio player that is not in the tree is silent. So a death sound played before `queue_free()`, a pickup sound played before the coin is freed, or an explosion played before the bomb goes makes no sound at all. Measured on 4.2 and 4.7: a player whose parent is freed in the same frame as `play()` is silent while the same player is loud when its parent stays, and waiting with `await player.finished` before the free lets the sound play to its end. AudioStreamPlayer and AudioStreamPlayer2D were measured; AudioStreamPlayer3D could not be (the Dummy audio driver gives no sound for 3D, even for the control), so a finding on a 3D player has medium confidence. The cure is to let the sound finish before the node goes (hide the node, switch off what it does, then `await` the `finished` signal), or to play the sound from something that stays: a player in an autoload or in the level.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || isTestFile(ctx.file.rel)) return;
    for (const call of ctx.nodes('Call')) {
      if (call._cls !== ctx.model || !call._fn || call._lambda || calleeOf(call).name !== 'play') continue;
      const player = playerOf(ctx, call);
      if (!player) continue;
      const fn = call._fn;
      if (movesPlayer(ctx, fn, player)) continue;

      const waits = ctx.nodes('Await').filter((n) => n._fn === fn && !n._lambda);
      const site = freesAfter(ctx, fn, call.e, player).find((x) => !exclusive(call, x.at)
        && !waits.some((n) => n.s >= call.e && n.e <= x.at.s)
        && !guardedByPlayer(ctx, x.at, player));
      if (!site) continue;

      const line = ctx.file.position(site.free.s).line;
      const freeText = ctx.text(site.free);
      const doing = site.via
        ? `${backtick(`${site.via}()`)} on line ${ctx.file.position(site.at.s).line} frees ${whatFrees(site.kind, player)} (${backtick(freeText)} on line ${line})`
        : `${backtick(freeText)} on line ${line} frees ${whatFrees(site.kind, player)}`;
      const inLevel = chainOf(call).includes(statementOf(site.at)._p);
      ctx.report(rule, {
        s: call.s, e: call.e,
        message: `${backtick(ctx.text(call))} starts a sound that is cut off at once: ${doing}, in the same frame, and an audio player that leaves the tree stops.`,
        fix: { tier: 'manual', note: `Let the sound finish before the node goes: hide the node and switch off what it does (collision, processing), then ${backtick(`await ${player.own ? 'finished' : `${player.text}.finished`}`)} and free it. Or play the sound from something that stays, such as a player in an autoload or in the level.` },
        confidence: player.type === 'AudioStreamPlayer3D' || !site.sure || !inLevel ? 'medium' : 'high',
        facts: { player: player.text, type: player.type, freedAt: line },
        docs: [classDocsUrl(ctx.target, 'Node', 'class-node-method-queue-free'), classDocsUrl(ctx.target, 'AudioStreamPlayer', 'class-audiostreamplayer-signal-finished')],
      });
    }
  },
});
