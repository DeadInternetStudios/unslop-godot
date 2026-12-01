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
      instanceOf: this.instanceOf, unknown: this.unknown, unit: this.unit, props: this.props,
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
