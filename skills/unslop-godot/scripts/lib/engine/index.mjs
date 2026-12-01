// Per-file index built once after annotation: every node knows its parent, the
// function it sits in and the class it belongs to, and nodes are grouped by
// type so each rule can ask for just the kind it cares about.

import { forEachChild } from '../gdscript/parser.mjs';

export function indexFile(file) {
  if (file._index) return file._index;
  const byType = new Map();
  const all = [];
  const model = file.model;

  const visit = (node, parent, fn, cls, lambdaDepth) => {
    node._p = parent;
    node._fn = fn;
    node._cls = cls;
    node._lambda = lambdaDepth;
    all.push(node);
    let list = byType.get(node.type);
    if (!list) byType.set(node.type, (list = []));
    list.push(node);

    let nextFn = fn;
    let nextCls = cls;
    let nextLambda = lambdaDepth;
    if (node.type === 'FuncDecl') { nextFn = node; nextLambda = 0; }
    else if (node.type === 'Lambda') nextLambda = lambdaDepth + 1;
    else if (node.type === 'ClassDecl') {
      nextCls = cls.inner.get(node.name) ?? cls;
      nextFn = null;
    }
    forEachChild(node, (c) => visit(c, node, nextFn, nextCls, nextLambda));
  };

  for (const stmt of file.ast.body) visit(stmt, file.ast, null, model, 0);
  file._index = { all, byType };
  return file._index;
}
