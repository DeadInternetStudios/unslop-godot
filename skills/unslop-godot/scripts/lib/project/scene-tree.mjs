// Which nodes a scene really has. A scene file lists only its own nodes: an instanced
// scene (`instance=ExtResource(...)`) brings the nodes of another file, and an inherited
// scene starts from its base's tree. This module expands both, so a rule can ask "does a
// node called Sprite2D sit below the node this script is attached to?".
//
// Everything is certain or marked unknown. A subtree that cannot be read (the instanced
// file is missing or broken, the nesting is circular) is flagged `unknown`, and a lookup
// that reaches it answers "cannot tell", never "missing".

const MAX_NODES = 50_000;

class TreeNode {
  constructor({ name, type = null, sceneRes, sceneNode = null }) {
    this.name = name;
    this.type = type;
    this.parent = null;
    this.children = new Map();
    this.scriptRes = null; // res:// path of the attached script file
    this.scriptEmbedded = false; // the script lives inside the scene file
    this.scriptScene = null; // the scene file that attaches the script
    this.unique = false;
    this.groups = [];
    this.instanceOf = null; // res:// path of the scene this node is an instance of
    this.unknown = false; // children cannot be listed
    this.unit = false; // root of a scene or of an instanced scene (owner of unique names)
    this.sceneRes = sceneRes; // the scene file this node was written in
    this.sceneNode = sceneNode; // the parsed node block
    this.props = null;
    this.connectionsIn = []; // `[connection]` lines whose target is this node: { signal, method, rel, scene, line }; `rel` is the path from this node to the one the signal comes from
    this.processMode = null; // the number a scene gives `process_mode` (0 inherit, 1 pausable, 2 when paused, 3 always, 4 disabled); null when it never says
    this.canvasLayer = null; // the number a scene gives `layer` (NaN when written some other way); null when it never says
    this.reordered = false; // a scene put this node somewhere other than the end with `index=`
    this.layers = []; // every node block that wrote this node, first the scene that defines it, then each scene that instances it: { decl, scene }
  }

  get path() {
    const parts = [];
    for (let n = this; n?.parent; n = n.parent) parts.unshift(n.name);
    return parts.join('/') || '.';
  }

  clone(parent = null, rename = null) {
    const copy = new TreeNode({ name: rename ?? this.name, type: this.type, sceneRes: this.sceneRes, sceneNode: this.sceneNode });
    Object.assign(copy, {
      scriptRes: this.scriptRes, scriptEmbedded: this.scriptEmbedded, scriptScene: this.scriptScene, unique: this.unique, groups: [...this.groups],
      instanceOf: this.instanceOf, unknown: this.unknown, unit: this.unit, props: this.props, processMode: this.processMode, connectionsIn: [...this.connectionsIn],
      canvasLayer: this.canvasLayer, reordered: this.reordered, layers: [...this.layers],
    });
    copy.parent = parent;
    for (const [k, child] of this.children) copy.children.set(k, child.clone(copy));
    return copy;
  }

  *descendants() {
    for (const child of this.children.values()) {
      yield child;
      yield* child.descendants();
    }
  }

  /** The node that owns unique names for this one: the closest scene root at or above it. */
  get owner() {
    let n = this;
    while (n.parent && !n.unit) n = n.parent;
    return n;
  }
}

export { TreeNode };

/**
 * What `process_mode` makes of a node once the nodes above it are counted: 1 pausable, 2 when
 * paused, 3 always, 4 disabled, or null when a scene wrote something this cannot read.
 * "Inherit" takes the parent's mode, and the root of the tree is pausable.
 */
export function effectiveProcessMode(node) {
  for (let n = node; n; n = n.parent) {
    if (Number.isNaN(n.processMode)) return null;
    if (n.processMode) return n.processMode;
  }
  return 1;
}

/**
 * The value a scene gives a node's property: `{ raw, scene, line, s, e }` (`s` to `e` is the whole
 * `key = value` text in `scene`), or null when no scene writes it. A
 * scene that instances another one writes over what the instanced scene says, so the last layer
 * that has the property wins; `scene` is the file that layer is written in.
 */
export function propertyOf(node, key) {
  for (let i = node.layers.length - 1; i >= 0; i--) {
    const { decl, scene } = node.layers[i];
    const p = decl.props?.get(key);
    if (p) return { raw: p.raw, scene, line: p.line, s: p.keyS, e: p.e };
  }
  return null;
}

/** The path that leads from `to` to `from` ("." for the same node, "Panel/Resume" below it, "../HUD" beside it), or null when they are in different trees. */
export function relativePath(to, from) {
  if (to === from) return '.';
  const above = [];
  for (let n = to; n; n = n.parent) above.push(n);
  const chain = [];
  for (let n = from; n; n = n.parent) {
    chain.push(n);
    const at = above.indexOf(n);
    if (at !== -1) return [...Array(at).fill('..'), ...chain.slice(0, -1).reverse().map((x) => x.name)].join('/') || '.';
  }
  return null;
}

/** `$"A/B"` and `$A/B` and `"A/B"` -> `A/B`. */
export function pathText(raw) {
  let s = raw.trim();
  if (s.startsWith('$')) s = s.slice(1);
  if (s.startsWith('%') && /^%\s*["']/.test(s)) s = `%${s.slice(1).trim()}`;
  const q = /^(%?)(["'])([\s\S]*)\2$/.exec(s);
  if (q) s = q[1] + q[3];
  return s;
}

export class SceneTrees {
  constructor(project) {
    this.project = project;
    this.cache = new Map();
    this.stack = [];
    this.count = 0;
    this._attachments = null;
  }

  /** The expanded tree of a scene: { root, problems, unknown }. `root` is null when the file cannot be used. */
  tree(res) {
    if (this.cache.has(res)) return this.cache.get(res);
    const out = this.build(res);
    this.cache.set(res, out);
    return out;
  }

  build(res) {
    const scene = this.project.scenes.get(res);
    const unusable = (reason) => ({ root: null, problems: [], unknown: true, reason });
    if (!scene || !scene.isScene) return unusable('missing');
    if (this.stack.includes(res)) return unusable('cycle');
    if (this.count > MAX_NODES) return unusable('too big');
    this.stack.push(res);
    try {
      return this.assemble(scene);
    } finally {
      this.stack.pop();
    }
  }

  extPath(scene, ref) {
    if (!ref) return null;
    const ext = scene.parsed.extResources.get(ref.id);
    return ext?.path ?? null;
  }

  assemble(scene) {
    const { parsed } = scene;
    const res = scene.res;
    const problems = [];
    const rootDecl = parsed.nodes.find((n) => n.parent === null);
    if (!rootDecl) return { root: null, problems, unknown: true, reason: 'no root' };

    let root;
    if (rootDecl.instance) {
      const baseRes = this.extPath(scene, rootDecl.instance);
      const base = baseRes ? this.tree(baseRes) : null;
      if (base?.root) {
        root = base.root.clone(null, rootDecl.name);
        root.instanceOf = baseRes;
      } else {
        root = new TreeNode({ name: rootDecl.name, sceneRes: res, sceneNode: rootDecl });
        root.unknown = true;
      }
    } else {
      root = new TreeNode({ name: rootDecl.name, type: rootDecl.type, sceneRes: res, sceneNode: rootDecl });
    }
    root.unit = true;
    this.apply(scene, root, rootDecl);

    for (const decl of parsed.nodes) {
      if (decl === rootDecl) continue;
      const found = decl.parent === '.' ? { node: root } : this.lookup(root, decl.parent);
      if (found.unknown) continue; // inside a scene Godot imports or one that cannot be read
      const parent = found.node;
      if (!parent) {
        problems.push({ kind: 'parent-missing', decl, parent: decl.parent });
        continue;
      }
      const makesNode = decl.type || decl.instance || decl.instancePlaceholder;
      if (!makesNode) {
        // A node written with no type changes one that comes from an instanced or inherited scene.
        const existing = parent.children.get(decl.name);
        if (existing) this.apply(scene, existing, decl);
        else if (!parent.unknown && !this.inheritsFrom(parent)) problems.push({ kind: 'override-missing', decl, parent: decl.parent });
        continue;
      }
      if (parent.unknown) continue;
      if (parent.children.has(decl.name) && !this.inheritsFrom(parent)) problems.push({ kind: 'duplicate-name', decl, parent: decl.parent });
      let node;
      if (decl.instance) {
        const instRes = this.extPath(scene, decl.instance);
        const inst = instRes ? this.tree(instRes) : null;
        if (inst?.root) {
          node = inst.root.clone(parent, decl.name);
          node.instanceOf = instRes;
          node.unit = true;
        } else {
          node = new TreeNode({ name: decl.name, sceneRes: res, sceneNode: decl });
          node.unknown = true;
          node.instanceOf = instRes;
          node.unit = true;
        }
      } else {
        node = new TreeNode({ name: decl.name, type: decl.type, sceneRes: res, sceneNode: decl });
        if (decl.instancePlaceholder) node.unknown = true;
      }
      node.parent = parent;
      parent.children.set(decl.name, node);
      this.count++;
      this.apply(scene, node, decl);
    }
    for (const c of parsed.connections) {
      if (!c.method) continue;
      const from = this.lookup(root, c.from).node;
      const to = this.lookup(root, c.to).node;
      if (!from || !to) continue;
      const rel = relativePath(to, from);
      if (rel !== null) to.connectionsIn.push({ signal: c.signal, method: c.method, rel, scene: res, line: c.line });
    }
    return { root, problems, unknown: false, scene: res };
  }

  inheritsFrom(node) {
    for (let n = node; n; n = n.parent) if (n.instanceOf) return true;
    return false;
  }

  /** Set what a node block says: script, unique name, groups. */
  apply(scene, node, decl) {
    node.sceneNode = decl;
    node.sceneRes = scene.res;
    node.layers.push({ decl, scene: scene.res });
    const script = decl.scriptRef;
    if (script) {
      node.scriptScene = scene.res;
      if (script.ref === 'SubResource') { node.scriptRes = null; node.scriptEmbedded = true; }
      else {
        node.scriptRes = this.extPath(scene, script);
        node.scriptEmbedded = false;
      }
    }
    if (decl.unique) node.unique = true;
    const mode = decl.props?.get('process_mode');
    if (mode) {
      const n = Number(mode.raw);
      node.processMode = Number.isInteger(n) && n >= 0 && n <= 4 ? n : NaN; // NaN: written some other way, so what it does cannot be told
    }
    const layer = decl.props?.get('layer');
    if (layer && (decl.type ?? node.type) !== null && /CanvasLayer|ParallaxBackground/.test(decl.type ?? node.type)) {
      const n = Number(layer.raw);
      node.canvasLayer = Number.isFinite(n) ? n : NaN;
    }
    if (decl.attrs?.has('index')) node.reordered = true;
    if (decl.groups.length) node.groups = [...new Set([...node.groups, ...decl.groups])];
    if (decl.type) node.type = decl.type;
  }

  /** A path written in a scene file ("Player/Sprite"), below `root`: { node }, { unknown } inside a subtree that cannot be listed, or { missing }. */
  lookup(root, path) {
    if (path === '.' || path === '') return { node: root };
    let cur = root;
    for (const part of path.split('/')) {
      if (part === '.' || part === '') continue;
      if (part === '..') {
        if (!cur.parent) return { missing: true };
        cur = cur.parent;
        continue;
      }
      if (cur.unknown) return { unknown: true };
      const next = cur.children.get(part);
      if (!next) return { missing: true };
      cur = next;
    }
    return { node: cur };
  }

  /**
   * Follow a path as `get_node` does, starting at `from`.
   * Returns { node } when found; { missing: { name, at } } when a node of that name is certainly not there;
   * { unknown: reason } when the answer cannot be known from the files.
   */
  resolve(from, path) {
    if (!path) return { unknown: 'empty' };
    if (path.startsWith('/')) return { unknown: 'absolute' };
    let cur = from;
    let parts = path.split('/');
    if (parts[0].startsWith('%')) {
      const name = parts[0].slice(1);
      const hit = this.findUnique(from, name);
      if (hit.unknown) return { unknown: 'unique' };
      if (!hit.node) return { missing: { name: `%${name}`, at: from.owner, unique: true } };
      cur = hit.node;
      parts = parts.slice(1);
    }
    for (const part of parts) {
      if (part === '.' || part === '') continue;
      if (part === '..') {
        if (!cur.parent) return { unknown: 'above' };
        cur = cur.parent;
        continue;
      }
      if (cur.unknown) return { unknown: 'subtree' };
      const next = cur.children.get(part);
      if (!next) return { missing: { name: part, at: cur } };
      cur = next;
    }
    return { node: cur };
  }

  /** `%Name`: the node with that unique name among those the same scene owns. */
  findUnique(from, name) {
    const owner = from.owner;
    let unknown = !!owner.unknown;
    const visit = (node) => {
      for (const child of node.children.values()) {
        if (child.unknown) unknown = true;
        if (child.unique && child.name === name) return child; // an instance's own name belongs to the scene that holds it
        if (child.unit) continue; // the names inside another scene are not visible from here
        const deeper = visit(child);
        if (deeper) return deeper;
      }
      return null;
    };
    const node = owner.unique && owner.name === name ? owner : visit(owner);
    return node ? { node } : { node: null, unknown };
  }

  /** The scene files that some other scene instances or inherits from: the places their nodes really live are the scenes that hold them. */
  instancedScenes() {
    if (!this._instanced) {
      this._instanced = new Set();
      for (const res of this.project.scenes.keys()) {
        const t = this.tree(res);
        if (!t.root) continue;
        for (const n of [t.root, ...t.root.descendants()]) if (n.instanceOf && n.instanceOf !== res) this._instanced.add(n.instanceOf);
      }
    }
    return this._instanced;
  }

  /**
   * Where a node block of some scene lands once scenes are put together: the scene that has it, and
   * every scene that instances that one, each as `{ res, node }` in that scene's expanded tree.
   */
  placesOf(decl) {
    if (!this._places) {
      this._places = new Map();
      for (const res of this.project.scenes.keys()) {
        const t = this.tree(res);
        if (!t.root) continue;
        for (const node of [t.root, ...t.root.descendants()]) {
          const d = node.sceneNode;
          if (!d) continue;
          if (!this._places.has(d)) this._places.set(d, []);
          this._places.get(d).push({ res, node });
        }
      }
    }
    return this._places.get(decl) ?? [];
  }

  /**
   * The order the engine gives the controls of a scene for clicks: the last one on top. Each node of
   * the expanded tree gets `{ layer, rank, view }`: the canvas layer it draws on (0 for the main one,
   * a CanvasLayer's `layer`, 1 when it has none), its place in tree order, and the SubViewport or
   * Window it lives in (null for the main one). A higher layer wins, then a later place in tree order
   * (measured with the engine on 4.2.2 and 4.7.2). `layer` is null where it cannot be told.
   */
  stacking(res) {
    this._stacking ??= new Map();
    if (this._stacking.has(res)) return this._stacking.get(res);
    const out = new Map();
    const t = this.tree(res);
    if (t.root) {
      const all = [t.root, ...t.root.descendants()];
      const shuffled = all.some((n) => n.reordered);
      const { facts } = this.project;
      const kind = (node, name) => !!node.type && (node.type === name || facts.isSubclassOf(node.type, name));
      let rank = 0;
      const visit = (node, layer, view) => {
        let here = layer;
        let inside = view;
        if (kind(node, 'CanvasLayer')) {
          const given = node.canvasLayer;
          here = given === null ? (kind(node, 'ParallaxBackground') ? -100 : 1) : Number.isNaN(given) ? null : given;
        }
        if (kind(node, 'Viewport') || kind(node, 'Window')) inside = node;
        out.set(node, { layer: shuffled ? null : here, rank: rank++, view: inside });
        for (const child of node.children.values()) visit(child, here, inside);
      };
      visit(t.root, 0, null);
    }
    this._stacking.set(res, out);
    return out;
  }

  /** Every place a script file is attached in any scene, with the scene tree expanded around it. */
  attachments(scriptRes) {
    if (!this._attachments) {
      this._attachments = new Map();
      for (const res of this.project.scenes.keys()) {
        const t = this.tree(res);
        if (!t.root) continue;
        const add = (node) => {
          if (!node.scriptRes) return;
          if (!this._attachments.has(node.scriptRes)) this._attachments.set(node.scriptRes, []);
          this._attachments.get(node.scriptRes).push({ scene: node.scriptScene ?? res, node });
        };
        add(t.root);
        for (const n of t.root.descendants()) add(n);
      }
    }
    return this._attachments.get(scriptRes) ?? [];
  }
}
