// N001: a navigation query made in `_ready()`, in the frame the scene's navigation region is added.
//
// The navigation server takes a new region into its map on the physics frames after the region
// entered the tree, not at once. Measured on 4.2.2 and 4.7.2 (tools/probes/navigation-sync.gd): a query
// made in the frame the region was added answered with nothing: no points for `map_get_path`, the origin
// for `map_get_closest_point` and `map_get_closest_point_to_segment`, a zero vector for
// `map_get_closest_point_normal`, an invalid RID for `map_get_closest_point_owner`. The first useful answer
// came after 1 physics frame on 4.2.2 and 4 to 6 on 4.7.2. 4.2.2 prints "NavigationServer map query
// failed because it was made before first map synchronization." for each of them.
//
// A NavigationAgent does not have the problem: it asks again every time it is asked for the next path
// position, and a body that set `target_position` in `_ready()` moved as early as one that waited for a
// physics frame (tools/probes/navigation-agent-loop.gd). The knowledge base's claim that such an agent
// does not move is not what the engine does, so the rule is about the one-shot server query only.
//
// The rule needs evidence that the region comes in at the same time: a NavigationRegion with a mesh in the
// scene tree the script is part of, or a region the function itself makes before the query.

import { defineRule } from './registry.mjs';
import { propertyOf } from '../project/scene-tree.mjs';
import { backtick, calleeOf, classDocsUrl, declarationFor, inFunc, isTestFile, livePlacesOf } from './util.mjs';

const QUERIES = ['map_get_path', 'map_get_closest_point', 'map_get_closest_point_owner', 'map_get_closest_point_normal', 'map_get_closest_point_to_segment'];
const FUNCTIONS = ['_ready', '_enter_tree'];
const MESH = { '2D': 'navigation_polygon', '3D': 'navigation_mesh' };

/** Words in the function that say it waits, or asks whether the map is ready. */
const WAITS = new Set(['map_get_iteration_id', 'map_changed', 'physics_frame', 'process_frame', 'create_timer']);

/** The first region (of the dimension) that enters the tree together with the script: `{ node, root }`, else null. */
function regionBeside(ctx, dim) {
  const cls = `NavigationRegion${dim}`;
  for (const place of livePlacesOf(ctx, ctx.file)) {
    for (const node of [place.root, ...place.root.descendants()]) {
      if (node.type && (node.type === cls || ctx.facts.isSubclassOf(node.type, cls)) && propertyOf(node, MESH[dim])) return { node, root: place.root };
    }
  }
  return null;
}

/** True when the function makes a region of the dimension before `call`: `NavigationRegion2D.new()`. */
function makesRegion(ctx, call, dim) {
  const cls = `NavigationRegion${dim}`;
  return ctx.nodes('Call').some((c) => {
    const k = calleeOf(c);
    return c._fn === call._fn && !c._lambda && c.s < call.s && k.name === 'new' && k.recv?.type === 'Name' && k.recv.name === cls;
  });
}

/** True when the function waits before `call`, or looks at whether the map is ready. */
function waitsBefore(ctx, call) {
  const fn = call._fn;
  if (ctx.nodes('Await').some((a) => a._fn === fn && a.s < call.s)) return true;
  return ctx.nodes('Name').some((n) => n._fn === fn && n.s < call.s && WAITS.has(n.name)) || ctx.nodes('Attr').some((a) => a._fn === fn && a.s < call.s && WAITS.has(a.name));
}

/** What to do instead, in the words of the project's version. */
function advice(ctx, dim, name) {
  const server = `NavigationServer${dim}`;
  const pathQuery = name === 'map_get_path';
  const ready = ctx.facts.resolve(server, 'map_get_iteration_id');
  const wait = pathQuery
    ? `ask again each physics frame until the answer has points (${backtick('while path.is_empty(): await get_tree().physics_frame')}, with a limit, because a path to an unreachable spot stays empty)`
    : ready
      ? `wait until ${backtick(`${server}.map_get_iteration_id(map) > 0`)}, checking each physics frame`
      : `ask again on later physics frames until the answer is not the origin`;
  return `Do not ask in ${backtick('_ready()')}. Ask when the answer is needed (a click, ${backtick('_physics_process()')}) and treat an empty answer as "not ready yet", or ${wait}. One ${backtick('await get_tree().physics_frame')} is not enough everywhere: the map was ready after 1 frame on 4.2.2 and after 4 to 6 on 4.7.2. A ${backtick(`NavigationAgent${dim}`)} asks again by itself: set ${backtick('target_position')} and call ${backtick('get_next_path_position()')} every physics frame.`;
}

defineRule({
  id: 'N001',
  family: 'N',
  title: 'A navigation query before the map has taken the scene in',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  languages: ['gdscript'],
  needsProject: true,
  summary: '`NavigationServer2D.map_get_path()` (or a closest-point query) in `_ready()` of a scene that has its own NavigationRegion: the map has not taken the region in yet, so the answer is empty: no path points, or the origin.',
  why: 'The navigation server takes a new NavigationRegion into its map on the physics frames after the region entered the tree, not in the frame it was added. A one-shot query made in `_ready()` of a scene that brings its own region is made before that, and the answer is empty.\n\nMeasured on 4.2.2 and 4.7.2: `map_get_path` gave no points, `map_get_closest_point` and `map_get_closest_point_to_segment` gave the origin, `map_get_closest_point_normal` a zero vector and `map_get_closest_point_owner` an invalid RID; the first useful answer came after 1 physics frame on 4.2.2 and after 4 to 6 on 4.7.2. 4.2.2 also prints "NavigationServer map query failed because it was made before first map synchronization." and 4.7.2 prints the same for the closest-point queries. A script that keeps the empty path walks nowhere, and one that keeps the origin sends things to the corner of the map. Awaiting `NavigationServer.map_changed` did not help on 4.7.2 (the path was still empty afterwards), and one `await get_tree().physics_frame` is not enough there either. A NavigationAgent is not affected: it updates its path whenever it is asked for the next position, and a body whose `target_position` was set in `_ready()` started moving in physics frame 2 on 4.2.2 and 4 on 4.7.2, as early as one that waited a frame. So the rule is only about the server query, only in `_ready()` and `_enter_tree()`, only when a NavigationRegion with a mesh sits in the same scene tree (or the function makes one), and it stays quiet when the function awaits anything first or asks `map_get_iteration_id`. A map that has already been used by an earlier scene may answer from the old data instead of with nothing.',
  check(ctx, rule) {
    const { file, model } = ctx;
    if (ctx.project.config.isGodot3 || file.thirdParty || isTestFile(file.rel) || model.flags.tool) return;
    if (!file.src.includes('NavigationServer')) return;
    for (const call of ctx.nodes('Call')) {
      const c = calleeOf(call);
      if (!QUERIES.includes(c.name) || c.recv?.type !== 'Name' || !/^NavigationServer[23]D$/.test(c.recv.name)) continue;
      if (declarationFor(c.recv, c.recv.name) || model.vars.has(c.recv.name) || model.consts.has(c.recv.name)) continue;
      const dim = c.recv.name.slice(-2);
      if (!inFunc(call, ...FUNCTIONS) || !ctx.facts.resolve(c.recv.name, c.name)) continue;
      if (waitsBefore(ctx, call)) continue;
      const beside = regionBeside(ctx, dim);
      const made = !beside && makesRegion(ctx, call, dim);
      if (!beside && !made) continue;
      const where = beside ? `${backtick(beside.node.name)} in ${backtick(beside.node.sceneRes.slice(beside.node.sceneRes.lastIndexOf('/') + 1))}` : 'the one this function just made';
      const answer = c.name === 'map_get_path' ? 'an empty path (no points)' : c.name === 'map_get_closest_point_owner' ? 'an invalid RID' : c.name === 'map_get_closest_point_normal' ? 'a zero vector' : 'the origin';
      ctx.report(rule, {
        s: call.s, e: call.e,
        message: `${backtick(`${c.recv.name}.${c.name}(...)`)} runs in ${backtick(`${call._fn.name}()`)}, in the same frame as the ${backtick(`NavigationRegion${dim}`)} (${where}) is added. The map takes a new region in on the physics frames after that (1 on 4.2.2, 4 to 6 on 4.7.2), so this query gets ${answer}.`,
        fix: { tier: 'manual', note: advice(ctx, dim, c.name) },
        confidence: 'high',
        facts: { query: c.name, function: call._fn.name, dimension: dim, region: beside ? beside.node.path : null },
        docs: [classDocsUrl(ctx.target, `NavigationServer${dim}`, `class-navigationserver${dim.toLowerCase()}-method-${c.name.replaceAll('_', '-')}`)],
      });
    }
  },
});
