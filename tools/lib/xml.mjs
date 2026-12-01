// A small XML reader for Godot's class reference files (doc/classes/*.xml).
//
// It builds an element tree of tag names and attributes and ignores text,
// because the facts generator never needs prose: descriptions are BBCode that
// we do not copy (and must not copy, see facts/NOTICE). Comments, CDATA, the
// prolog and DOCTYPE are skipped. Attribute values are entity-decoded.

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body] : whole;
  });
}

export class XmlError extends Error {}

/**
 * Parse an XML document into { name, attrs, children } (text is dropped).
 * Throws XmlError when the document is not well formed enough to trust.
 */
export function parseXml(src) {
  const root = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt === -1) break;
    i = lt + 1;
    const c = src.charCodeAt(i);
    if (c === 33 /* ! */) {
      if (src.startsWith('!--', i)) {
        const end = src.indexOf('-->', i + 3);
        if (end === -1) throw new XmlError('unterminated comment');
        i = end + 3;
      } else if (src.startsWith('![CDATA[', i)) {
        const end = src.indexOf(']]>', i + 8);
        if (end === -1) throw new XmlError('unterminated CDATA');
        i = end + 3;
      } else {
        const end = src.indexOf('>', i);
        if (end === -1) throw new XmlError('unterminated declaration');
        i = end + 1;
      }
      continue;
    }
    if (c === 63 /* ? */) {
      const end = src.indexOf('?>', i);
      if (end === -1) throw new XmlError('unterminated processing instruction');
      i = end + 2;
      continue;
    }
    if (c === 47 /* / */) {
      const end = src.indexOf('>', i);
      if (end === -1) throw new XmlError('unterminated closing tag');
      const name = src.slice(i + 1, end).trim();
      const top = stack[stack.length - 1];
      if (stack.length === 1 || top.name !== name) {
        throw new XmlError(`mismatched closing tag </${name}> inside <${top.name}>`);
      }
      stack.pop();
      i = end + 1;
      continue;
    }
    // Opening tag.
    let j = i;
    while (j < n) {
      const cc = src.charCodeAt(j);
      if (cc === 32 || cc === 9 || cc === 10 || cc === 13 || cc === 47 || cc === 62) break;
      j++;
    }
    const name = src.slice(i, j);
    if (!name) throw new XmlError('empty tag name');
    const attrs = {};
    let selfClose = false;
    for (;;) {
      while (j < n) {
        const cc = src.charCodeAt(j);
        if (cc === 32 || cc === 9 || cc === 10 || cc === 13) j++;
        else break;
      }
      if (j >= n) throw new XmlError(`unterminated tag <${name}`);
      const cc = src.charCodeAt(j);
      if (cc === 62) { j++; break; }
      if (cc === 47) {
        if (src.charCodeAt(j + 1) !== 62) throw new XmlError(`stray / in <${name}`);
        selfClose = true;
        j += 2;
        break;
      }
      let k = j;
      while (k < n) {
        const ck = src.charCodeAt(k);
        if (ck === 61 || ck === 32 || ck === 9 || ck === 10 || ck === 13 || ck === 62 || ck === 47) break;
        k++;
      }
      const attr = src.slice(j, k);
      while (k < n && /\s/.test(src[k])) k++;
      if (src[k] !== '=') { attrs[attr] = ''; j = k; continue; }
      k++;
      while (k < n && /\s/.test(src[k])) k++;
      const quote = src[k];
      if (quote !== '"' && quote !== "'") throw new XmlError(`unquoted attribute ${attr} in <${name}>`);
      const close = src.indexOf(quote, k + 1);
      if (close === -1) throw new XmlError(`unterminated attribute ${attr} in <${name}>`);
      attrs[attr] = decodeEntities(src.slice(k + 1, close));
      j = close + 1;
    }
    const el = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(el);
    if (!selfClose) stack.push(el);
    i = j;
  }
  if (stack.length !== 1) throw new XmlError(`unclosed <${stack[stack.length - 1].name}>`);
  return root.children[0] ?? null;
}

/** Child elements of `el` with the given tag name. */
export function kids(el, name) {
  return el.children.filter((c) => c.name === name);
}

/** All descendant elements (depth first) with the given tag name. */
export function* descendants(el, name) {
  for (const c of el.children) {
    if (c.name === name) yield c;
    yield* descendants(c, name);
  }
}
