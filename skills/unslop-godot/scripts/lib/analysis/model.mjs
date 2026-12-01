// A script as the checker sees it: its members, what it extends, and how a
// name looks up through the script's own base classes and then the engine's.

const ONREADY = '@onready';

export function annotationNames(node) {
  return (node.annotations ?? []).map((a) => a.name);
}

export function hasAnnotation(node, name) {
  return (node.annotations ?? []).some((a) => a.name === name);
}

export class ClassModel {
  constructor({ name = null, node = null, parent = null, path = null }) {
    this.name = name;
    this.node = node; // Script or ClassDecl
    this.parent = parent; // enclosing ClassModel for inner classes
    this.path = path; // res:// path of the script
    this.className = null; // global class_name
    this.extendsDecl = null; // { kind: 'class' | 'path', value }
    this.vars = new Map();
    this.consts = new Map();
    this.funcs = new Map();
    this.signals = new Map();
    this.enums = new Map();
    this.enumValues = new Map();
    this.namedEnumValues = new Map();
    this.inner = new Map();
    this.salvaged = new Map(); // names declared on lines that did not parse
    this.flags = { tool: false, abstract: false, icon: null };
    this.unparsed = [];
    this.duplicates = [];
  }

  /** Every name this class declares itself. */
  declares(name) {
    return this.vars.has(name) || this.consts.has(name) || this.funcs.has(name) || this.signals.has(name)
      || this.enums.has(name) || this.enumValues.has(name) || this.inner.has(name) || this.salvaged.has(name);
  }

  own(name) {
    if (this.vars.has(name)) return { kind: 'var', node: this.vars.get(name), owner: this };
    if (this.funcs.has(name)) return { kind: 'func', node: this.funcs.get(name), owner: this };
    if (this.consts.has(name)) return { kind: 'const', node: this.consts.get(name), owner: this };
    if (this.signals.has(name)) return { kind: 'signal', node: this.signals.get(name), owner: this };
    if (this.enumValues.has(name)) return { kind: 'enumValue', node: this.enumValues.get(name), owner: this };
    if (this.enums.has(name)) return { kind: 'enum', node: this.enums.get(name), owner: this };
    if (this.inner.has(name)) return { kind: 'class', node: this.inner.get(name).node, model: this.inner.get(name), owner: this };
    if (this.salvaged.has(name)) return { kind: 'salvaged', node: null, owner: this, declaredAs: this.salvaged.get(name) };
    return null;
  }
}

function collect(model, body) {
  const seen = (map, name, node) => {
    if (map.has(name)) model.duplicates.push({ name, node, first: map.get(name) });
    else map.set(name, node);
  };
  for (const stmt of body) {
    switch (stmt.type) {
      case 'ExtendsDecl': model.extendsDecl ??= stmt.target; break;
      case 'ClassNameDecl':
        model.className = stmt.name;
        model.classNameNode = stmt;
        if (stmt.extends) model.extendsDecl ??= stmt.extends;
        break;
      case 'AnnotationStmt':
        if (stmt.annotation.name === '@tool') model.flags.tool = true;
        else if (stmt.annotation.name === '@abstract') model.flags.abstract = true;
        else if (stmt.annotation.name === '@icon') model.flags.icon = stmt.annotation.args?.[0]?.value ?? true;
        break;
      case 'VarDecl':
        if (stmt.isConst) seen(model.consts, stmt.name, stmt);
        else seen(model.vars, stmt.name, stmt);
        break;
      case 'FuncDecl': seen(model.funcs, stmt.name, stmt); break;
      case 'SignalDecl': seen(model.signals, stmt.name, stmt); break;
      case 'EnumDecl':
        // Only an unnamed enum puts its values in the class scope; `enum A {X}` is used as `A.X`.
        if (stmt.name) seen(model.enums, stmt.name, stmt);
        for (const v of stmt.values) (stmt.name ? model.namedEnumValues : model.enumValues).set(v.name, { enumDecl: stmt, node: v });
        break;
      case 'ClassDecl': {
        const inner = new ClassModel({ name: stmt.name, node: stmt, parent: model, path: model.path });
        inner.extendsDecl = stmt.extends;
        collect(inner, stmt.body);
        model.inner.set(stmt.name, inner);
        break;
      }
      case 'Unparsed':
        model.unparsed.push(stmt);
        if (stmt.declares) model.salvaged.set(stmt.declares.name, stmt.declares.kind);
        break;
      default: break;
    }
  }
}

/** Build the model for a parsed script. */
export function buildModel(ast, { path = null } = {}) {
  const model = new ClassModel({ node: ast, path });
  collect(model, ast.body);
  return model;
}

export { ONREADY };
