// G016: sounds that cut each other off because one audio player plays them all.
//
// An AudioStreamPlayer keeps `max_polyphony` copies of its sound going (the default is 1) and has one
// `stream`. Measured on 4.2.2 and 4.7.2 (tools/probes/audio-cut.gd, audio-stream-swap.gd,
// audio-same-frame.gd; the 3D player cannot be measured, the Dummy audio driver gives no sound for it):
//  - `play()` again while the sound is still playing cut it at `max_polyphony` 1, and let both run at 4;
//  - three `play()` calls in one frame were heard once at 1, and three times (+9.5 dB) at 4;
//  - giving the player another `stream` and calling `play()` cut the sound that was playing even at
//    `max_polyphony` 4, for AudioStreamPlayer and AudioStreamPlayer2D, and `stream = A; play();
//    stream = B; play()` in one frame was heard as one sound, at 1 and at 4;
//  - a second player for the second sound did not cut the first, and an AudioStreamPolyphonic stream
//    played two tones started in one frame (`play_stream()` twice) as two.
// So `max_polyphony` repairs only the same sound played again, and a player that is handed different
// sounds needs a player per sound, a pool, or an AudioStreamPolyphonic.
//
// Two shapes are reported, and only for a player that stays (a node of the scene, a member variable that
// is set up once, the node the script is on): one made for the call, a pool member or a loop variable
// is a different player each time.
//  - A persistent player gets a new `stream` and then `play()`, and the stream varies: it is a parameter
//    or a lookup, or the player gets a stream in two places. When the two writes and plays follow each
//    other in one block with nothing awaited in between, the first sound is never heard at all (high
//    confidence); otherwise two sounds have to land close together (medium).
//  - `play()` in a loop, on one persistent player whose scene node keeps the default `max_polyphony` of
//    1, with nothing awaited in the loop: one sound is heard however many rounds there are (medium,
//    advisory).
// A player named for music, ambience or speech, one that starts by itself, a play that is guarded by
// `playing` or follows a `stop()`: these replace sounds on purpose, and the rule stays quiet. So does
// the loop form in a script that mentions `max_polyphony`: the polyphony has been dealt with.

import { propertyOf } from '../project/scene-tree.mjs';
import { defineRule } from './registry.mjs';
import { backtick, calleeOf, classDocsUrl, declarationFor, exclusive, inFunc, isTestFile, nodePathOf, receiverOf, some, statementOf, unwrap } from './util.mjs';

const isPlayer = (type) => /^AudioStreamPlayer(?:2D|3D)?$/.test(type);

/** Names of sounds that are meant to replace each other: the music, the ambience, the voice. */
const REPLACES = /music|bgm|theme|ambien|loop|track|voice|dialog|narrat|speech|jingle|stinger|soundtrack|song|radio|playlist/i;

/** The functions that run once, where a player is set up. */
const SETUP = ['_ready', '_init', '_enter_tree'];

const writesName = (target, name) => (target.type === 'Name' && target.name === name) || (target.type === 'Attr' && target.obj.type === 'Self' && target.name === name);

/**
 * What names one persistent player: its node path (`$Sfx`, `%Sfx` and a variable set to one of them
 * are the same player), `self` for the script that is on the player, or a member variable that is only
 * set up once. Null for a player that is picked or made on the way (`pool[i]`, a loop variable, a
 * parameter, a local `.new()`), which may be a different player each time.
 */
function playerKey(ctx, recv) {
  if (!recv || recv.type === 'Self') return 'self';
  const e = unwrap(recv);
  let name = null;
  if (e.type === 'Name') {
    const local = declarationFor(e, e.name);
    if (local) {
      const init = local.decl.type === 'VarDecl' ? local.decl.init : null;
      const path = init ? nodePathOf(ctx, init) : null;
      return path === null ? null : `path:${path}`;
    }
    name = e.name;
  } else if (e.type === 'Attr' && e.obj.type === 'Self') name = e.name;
  if (name !== null) {
    const decl = ctx.model.vars.get(name);
    if (!decl || ctx.nodes('Assign').some((a) => writesName(a.target, name) && !inFunc(a, ...SETUP))) return null;
    const path = decl.init ? nodePathOf(ctx, decl.init) : null;
    return path === null ? `var:${name}` : `path:${path}`;
  }
  const path = nodePathOf(ctx, e);
  return path === null ? null : `path:${path}`;
}

/** A `play()` on a persistent audio player: `{ call, recv, key, found }`, else null. */
function playOf(ctx, call) {
  const c = calleeOf(call);
  if (c.name !== 'play' || call.args.length > 1) return null;
  if ((!c.recv || c.recv.type === 'Self') && ctx.resolver.lookupMember(ctx.model, 'play').source !== 'native') return null;
  const key = playerKey(ctx, c.recv);
  const found = key === null ? null : receiverOf(ctx, c.recv, isPlayer);
  return found ? { call, recv: c.recv, key, found } : null;
}

/** A `stream = …` on a persistent audio player: `{ node, recv, key, found }`, else null. */
function streamOf(ctx, a) {
  if (a.op !== '=') return null;
  const t = a.target;
  let recv = null;
  if (t.type === 'Name') {
    if (t.name !== 'stream' || declarationFor(t, 'stream') || ctx.resolver.lookupMember(a._cls ?? ctx.model, 'stream').source !== 'native') return null;
  } else if (t.type === 'Attr' && t.name === 'stream') recv = t.obj;
  else return null;
  const key = playerKey(ctx, recv);
  const found = key === null ? null : receiverOf(ctx, recv, isPlayer);
  return found ? { node: a, recv, key, found } : null;
}

const isText = (e) => e?.type === 'Literal' && e.kind === 'string';

/** True when the sound that is given comes from outside (a parameter, a lookup, a computed path) and so may differ each time. */
function varies(ctx, e, depth = 0) {
  const x = unwrap(e);
  if (x.type === 'Index') return true;
  if (x.type === 'Call') {
    const c = calleeOf(x);
    if (c.name === 'new' && c.recv?.type === 'Name' && c.recv.name.startsWith('AudioStream')) return false; // a stream made here, a polyphonic or random one
    const path = x.args[0]?.type === 'Name' ? ctx.model.consts.get(x.args[0].name)?.init : x.args[0];
    return !((c.name === 'preload' || c.name === 'load') && isText(path));
  }
  if (x.type === 'Name') {
    const local = declarationFor(x, x.name);
    if (!local) return false; // a member or a constant: one particular sound
    const init = local.decl.type === 'VarDecl' ? local.decl.init : null;
    return init && depth < 2 ? varies(ctx, init, depth + 1) : true; // a parameter or a loop variable
  }
  return false;
}

/** True when the function looks at whether a sound is playing, so it plays after asking. */
const asksPlaying = (fn) => some(fn, (n) => (n.type === 'Attr' && (n.name === 'playing' || n.name === 'get_playback_position')) || (n.type === 'Name' && n.name === 'playing') || (n.type === 'Call' && calleeOf(n).name === 'is_playing'));

/** What a player is named, in the scenes and in the code, for telling whether it is meant to replace its sound. */
function replacesItsSound(ctx, key, found, recv) {
  const names = [key, recv ? ctx.text(recv) : '', ...found.nodes.map((n) => `${n.name} ${propertyOf(n, 'bus')?.raw ?? ''}`)];
  return names.some((t) => REPLACES.test(t)) || found.nodes.some((n) => propertyOf(n, 'autoplay')?.raw === 'true');
}

const where = (ctx, nodes) => nodes.map((n) => ctx.file.position(n.s).line).join(', ');

function adviceSwap() {
  return `Do not send sounds that can overlap through one player. Give each its own AudioStreamPlayer node, keep a small pool of players and play on one that is not ${backtick('playing')}, or make a player when the sound starts, ${backtick('add_child()')} it, and free it when its ${backtick('finished')} signal comes. One player can also take an ${backtick('AudioStreamPolyphonic')} stream: call ${backtick('play()')} on the player once, then ${backtick('play_stream()')} on its ${backtick('get_stream_playback()')} for each sound. Raising ${backtick('max_polyphony')} does not help here, it only lets the same sound overlap itself. A player for music or speech, where the new sound is meant to replace the old one, can stay as it is.`;
}

/** The pairs (a `stream` write and the `play()` that follows it with nothing awaited between) of the script, by player. */
function pairsOf(ctx) {
  const plays = ctx.nodes('Call').map((c) => playOf(ctx, c)).filter(Boolean);
  if (!plays.length) return new Map();
  const stops = ctx.nodes('Call').filter((c) => calleeOf(c).name === 'stop' && c.args.length === 0).map((c) => ({ call: c, key: playerKey(ctx, calleeOf(c).recv) }));
  const awaits = ctx.nodes('Await');
  const groups = new Map();
  for (const a of ctx.nodes('Assign')) {
    const w = streamOf(ctx, a);
    if (!w) continue;
    const play = plays
      .filter((p) => p.key === w.key && p.call._fn === a._fn && p.call._lambda === a._lambda && p.call.s > a.e)
      .sort((x, y) => x.call.s - y.call.s)[0];
    if (!play || exclusive(a, play.call)) continue;
    if (awaits.some((x) => x._fn === a._fn && x.s > a.e && x.s < play.call.s)) continue;
    if (stops.some((x) => x.key === w.key && x.call._fn === a._fn && x.call.s < play.call.s)) continue;
    if (a._fn && asksPlaying(a._fn)) continue;
    if (!groups.has(w.key)) groups.set(w.key, { found: w.found, recv: w.recv, pairs: [] });
    groups.get(w.key).pairs.push({ write: a, play: play.call, varies: varies(ctx, a.value) });
  }
  return groups;
}

/** The first two pairs that run in one go: one block, nothing awaited from the first write to the second play. */
function sameFrame(ctx, pairs) {
  const awaits = ctx.nodes('Await');
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [x, y] = [pairs[i], pairs[j]];
      const block = statementOf(x.write)._p?.body;
      if (!block || statementOf(y.write)._p?.body !== block || statementOf(x.play)._p?.body !== block || statementOf(y.play)._p?.body !== block) continue;
      if (x.play.s > y.write.s || awaits.some((a) => a._fn === x.write._fn && a.s > x.write.s && a.s < y.play.s)) continue;
      return [x, y];
    }
  }
  return null;
}

/** True when the pairs are one function telling a story: each sound is awaited before the next one starts. */
function sequence(ctx, pairs) {
  if (pairs.length < 2 || pairs.some((p) => p.write._fn !== pairs[0].write._fn)) return false;
  const awaits = ctx.nodes('Await');
  return pairs.slice(1).every((next, i) => awaits.some((a) => a._fn === next.write._fn && a.s > pairs[i].play.s && a.s < next.write.s));
}

function checkSwaps(ctx, rule) {
  for (const [key, g] of pairsOf(ctx)) {
    if (replacesItsSound(ctx, key, g.found, g.recv)) continue;
    const pairs = g.pairs.sort((x, y) => x.write.s - y.write.s);
    const both = sameFrame(ctx, pairs);
    const varying = pairs.find((p) => p.varies);
    const sounds = new Set(pairs.map((p) => ctx.text(p.write.value))).size;
    if (!both && !varying && (sounds < 2 || sequence(ctx, pairs))) continue;
    const own = !g.recv || g.recv.type === 'Self';
    const who = own ? 'This script' : backtick(ctx.text(g.recv));
    const first = pairs[0];
    const fn = first.write._fn;
    const lines = where(ctx, pairs.map((p) => p.write));
    const message = both
      ? `${who} gets ${backtick('stream')} and ${backtick('play()')} twice in a row (lines ${where(ctx, both.map((p) => p.write))}) with nothing awaited between: the second sound replaces the first on the same player, and the first is never heard. Measured: one sound, not two, even with ${backtick('max_polyphony')} 4.`
      : `${who} is one ${g.found.type} that is handed a different ${backtick('stream')} before ${backtick('play()')}${varying ? ` (${backtick(`${fn?.name ?? ''}()`)} plays whatever sound it is given)` : ` (on lines ${lines})`}. A new stream cuts the sound that is still playing, whatever ${backtick('max_polyphony')} is, so two sounds close together cut each other off.`;
    ctx.report(rule, {
      s: first.write.s, e: first.write.e,
      message,
      fix: { tier: 'manual', note: adviceSwap() },
      confidence: both ? 'high' : 'medium',
      facts: { player: g.found.type, receiver: own ? 'self' : ctx.text(g.recv), lines: pairs.map((p) => ctx.file.position(p.write.s).line), sameFrame: !!both },
      docs: [classDocsUrl(ctx.target, g.found.type, `class-${g.found.type.toLowerCase()}-property-stream`)],
    });
  }
}

// ---- play() in a loop -----------------------------------------------------------------------

/** The loop a call runs in, within its function (a lambda runs later, so it is not part of the loop). */
function loopOf(call) {
  for (let n = call._p; n && n.type !== 'FuncDecl'; n = n._p) {
    if (n.type === 'Lambda') return null;
    if (n.type === 'For' || n.type === 'While') return n;
  }
  return null;
}

/** The `max_polyphony` a scene node is given: its value, or the default of 1. */
function polyphonyOf(node) {
  const raw = propertyOf(node, 'max_polyphony')?.raw;
  return raw === undefined ? 1 : Number(raw);
}

function checkLoops(ctx, rule) {
  const reported = new Set();
  for (const call of ctx.nodes('Call')) {
    const play = playOf(ctx, call);
    if (!play || !play.found.nodes.length) continue;
    const loop = loopOf(call);
    if (!loop) continue;
    if (some(loop, (n) => n.type === 'Await' || n.type === 'Break' || n.type === 'Return')) continue;
    if (play.found.nodes.some((n) => !(polyphonyOf(n) <= 1)) || (call._fn && asksPlaying(call._fn))) continue;
    if (replacesItsSound(ctx, play.key, play.found, play.recv)) continue;
    if (reported.has(`${play.key}@${loop.s}`)) continue;
    reported.add(`${play.key}@${loop.s}`);
    const own = !play.recv || play.recv.type === 'Self';
    const who = own ? 'This script' : backtick(ctx.text(play.recv));
    const node = play.found.nodes[0];
    ctx.report(rule, {
      s: call.s, e: call.e,
      message: `${backtick(ctx.text(call))} runs once for each round of the loop in ${backtick(`${call._fn?.name ?? ''}()`)}, in one frame, and ${who} has the default ${backtick('max_polyphony')} of 1 (${backtick(node.name)} in ${backtick(node.sceneRes.slice(node.sceneRes.lastIndexOf('/') + 1))}): each play replaces the one before it, so the sound is heard once however many rounds there are. Measured: three plays in one frame were as loud as one.`,
      fix: { tier: 'manual', note: `Raise ${backtick('max_polyphony')} on ${backtick(node.name)} (Inspector, Playback, Max Polyphony, or ${backtick(`${own ? 'max_polyphony' : `${ctx.text(play.recv)}.max_polyphony`} = 4`)} in code) so that the plays overlap, or play the sound once, after the loop.` },
      confidence: 'medium',
      severity: 'advisory',
      facts: { player: play.found.type, receiver: own ? 'self' : ctx.text(play.recv), function: call._fn?.name ?? null, maxPolyphony: 1 },
      docs: [classDocsUrl(ctx.target, play.found.type, `class-${play.found.type.toLowerCase()}-property-max-polyphony`)],
    });
  }
}

defineRule({
  id: 'G016',
  family: 'G',
  title: 'Sounds on one audio player that cut each other off',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  languages: ['gdscript'],
  summary: 'One AudioStreamPlayer that is handed a different `stream` before each `play()` (a sound-effect function with a sound parameter), or `play()` in a loop on a player whose `max_polyphony` is the default 1: the sounds cut each other off.',
  why: 'An AudioStreamPlayer has one `stream` and keeps `max_polyphony` copies of it going, 1 by default. Handing it a different `stream` before `play()` cuts the sound that is still playing, whatever `max_polyphony` is.\n\nMeasured on 4.2.2 and 4.7.2: a second `play()` of the same stream while the first still played cut it at `max_polyphony` 1 and let them overlap at 4, and three `play()` calls in one frame were as loud as one at 1 and +9.5 dB louder at 4. Giving a playing player a different `stream` and calling `play()` cut the earlier sound even at `max_polyphony` 4 (AudioStreamPlayer and AudioStreamPlayer2D; a 3D player could not be measured with the Dummy audio driver), so raising `max_polyphony` does not repair a `play_sfx(sound)` that sends every sound through one player: two sounds that land close together, a hit and a coin, a shot and an explosion, replace each other. `stream = A; play(); stream = B; play()` in one frame was heard as one sound at `max_polyphony` 1 and at 4. A second player for the second sound overlapped normally, and so did two `play_stream()` calls on a player with an AudioStreamPolyphonic stream. The rule looks only at a player that stays (a scene node, a member variable set up once, the node the script is on), not at one made for the call or taken from a pool. It is quiet for a player named for music, ambience, voice or dialogue, one that starts by itself, and a `play()` that asks `playing` first or follows `stop()`. The loop form needs the scene to show the player node with the default polyphony, nothing awaited in the loop, and no mention of `max_polyphony` in the script.',
  check(ctx, rule) {
    const { file, model } = ctx;
    if (ctx.project.config.isGodot3 || file.thirdParty || isTestFile(file.rel) || model.flags.tool) return;
    if (!file.src.includes('play')) return;
    if (!file.src.includes('max_polyphony')) checkLoops(ctx, rule);
    checkSwaps(ctx, rule);
  },
});
