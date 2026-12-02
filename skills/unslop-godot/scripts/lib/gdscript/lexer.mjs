// A GDScript 4 tokenizer that understands what raw-line regexes do not:
// strings in every flavour (r"", &"", ^"", triple quotes), comments, line
// continuations, bracket nesting, node path literals ($Sprite, %Unique) that
// must never be read as type names, and Python-style INDENT/DEDENT blocks,
// including multi-line lambdas that start inside a call's parentheses.
//
// It never throws. Anything it cannot read becomes an `error` token.

export const KEYWORDS = new Set([
  'if', 'elif', 'else', 'for', 'while', 'match', 'when', 'break', 'continue', 'pass', 'return',
  'class', 'class_name', 'extends', 'is', 'in', 'as', 'self', 'signal', 'func', 'static', 'const',
  'enum', 'var', 'await', 'assert', 'breakpoint', 'preload', 'void', 'super',
  'and', 'or', 'not', 'true', 'false', 'null',
]);

const OPERATORS = [
  '**=', '<<=', '>>=', '...',
  '->', ':=', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '**',
];
const SINGLE = new Set('+-*/%=<>!&|^~.,:;()[]{}@$?'.split(''));

const IDENT_START = /[\p{L}_]/u;
const IDENT_REST = /[\p{L}\p{N}_]/u;
const IDENT_RE = /[\p{L}_][\p{L}\p{N}_]*/uy;

const TAB = 9;
const LF = 10;
const CR = 13;
const SPACE = 32;
const HASH = 35;
const DQUOTE = 34;
const SQUOTE = 39;
const BACKSLASH = 92;

const isDigit = (c) => c >= 48 && c <= 57;
const isQuote = (c) => c === DQUOTE || c === SQUOTE;

/**
 * Tokens carry: t (type), v (text), s/e (source offsets), l (line), c (column).
 * Types: ident kw num str nodepath unique annot op newline indent dedent error eof.
 * Strings also carry prefix, quote, triple, ok and content.
 */
export function tokenize(src) {
  const tokens = [];
  const comments = [];
  const errors = [];
  const n = src.length;
  const lineStarts = [0];

  let pos = 0;
  let line = 1;
  let lineStart = 0;
  let depth = 0;
  const ctxStack = [{ depth: 0, indents: [0] }];
  let pendingLambda = null; // { depth, closed } while reading `func (...)` inside brackets
  let continued = false; // the previous physical line ended with a backslash
  let hasTokens = false; // the current logical line has real tokens
  let atLineStart = true;
  let firstIndentChar = null;
  const mixedIndentLines = [];
  let sawTabIndent = false;
  let sawSpaceIndent = false;

  const ctx = () => ctxStack[ctxStack.length - 1];

  function push(t, v, s, e, extra) {
    continued = false;
    const tok = { t, v, s, e, l: line, c: s - lineStart + 1 };
    if (extra) Object.assign(tok, extra);
    tokens.push(tok);
    return tok;
  }

  function newlineAt(offset) {
    lineStarts.push(offset);
    line++;
    lineStart = offset;
  }

  function prevIsOperand() {
    const last = tokens[tokens.length - 1];
    if (!last) return false;
    switch (last.t) {
      case 'ident': case 'num': case 'str': case 'nodepath': case 'unique': return true;
      case 'kw': return last.v === 'self' || last.v === 'true' || last.v === 'false' || last.v === 'null' || last.v === 'super';
      case 'op': return last.v === ')' || last.v === ']' || last.v === '}';
      default: return false;
    }
  }

  function emitNewline(at) {
    if (!hasTokens) return;
    const last = tokens[tokens.length - 1];
    if (last && last.t !== 'newline') push('newline', '\n', at, at + 1);
    hasTokens = false;
  }

  function indentWidthOfCurrentLine() {
    let w = 0;
    for (let i = lineStart; i < n; i++) {
      const cc = src.charCodeAt(i);
      if (cc === TAB) w += 4;
      else if (cc === SPACE) w += 1;
      else break;
    }
    return w;
  }

  function readQuoted(open, quoteCode) {
    // `open` is the offset of the opening quote. Returns { end, terminated, triple }.
    const quote = String.fromCharCode(quoteCode);
    const triple = src.startsWith(quote.repeat(3), open);
    let p = open + (triple ? 3 : 1);
    let terminated = false;
    for (; p < n; p++) {
      const cc = src.charCodeAt(p);
      if (cc === BACKSLASH) { p++; continue; }
      if (triple) {
        if (cc === quoteCode && src.startsWith(quote.repeat(3), p)) { p += 3; terminated = true; break; }
      } else if (cc === quoteCode) { p++; terminated = true; break; }
    }
    // The engine lets a string with one quote run over a line end to its closing quote, so that is one token here.
    // A string that is never closed ends with its line, so one missing quote does not swallow the rest of the file.
    if (!terminated && !triple) {
      const eol = src.indexOf('\n', open);
      p = eol === -1 ? n : eol;
    }
    if (p > n) p = n;
    return { end: p, terminated, triple, quote };
  }

  function readQuotedPath(open) {
    const quote = src[open];
    let p = open + 1;
    while (p < n && src[p] !== quote && src[p] !== '\n') { if (src[p] === '\\') p++; p++; }
    if (src[p] === quote) p++;
    return p;
  }

  while (pos < n) {
    // ---- start of a physical line: indentation, blank lines, comment lines ----
    if (atLineStart) {
      atLineStart = false;
      const c = ctx();
      if (depth === c.depth) {
        let width = 0;
        let p = pos;
        let sawTab = false;
        let sawSpace = false;
        for (; p < n; p++) {
          const ch = src.charCodeAt(p);
          if (ch === TAB) { width += 4; sawTab = true; }
          else if (ch === SPACE) { width += 1; sawSpace = true; }
          else if (ch === CR || ch === 0xfeff) continue;
          else break;
        }
        const first = src.charCodeAt(p);
        if (p >= n || first === LF || first === HASH) {
          if (first === HASH) {
            const end = src.indexOf('\n', p);
            const stop = end === -1 ? n : end;
            comments.push({ line, col: p - lineStart + 1, s: p, e: stop, text: src.slice(p, stop), standalone: true });
            p = stop;
          }
          pos = p;
          if (pos < n) { pos++; newlineAt(pos); atLineStart = true; }
          continue;
        }
        if (sawTab || sawSpace) {
          const kind = sawTab && sawSpace ? 'mixed' : sawTab ? '\t' : ' ';
          if (sawTab) sawTabIndent = true;
          if (sawSpace) sawSpaceIndent = true;
          if (kind === 'mixed') mixedIndentLines.push(line);
          else if (firstIndentChar === null) firstIndentChar = kind;
          else if (kind !== firstIndentChar) mixedIndentLines.push(line);
        }
        pos = p;
        const top = c.indents[c.indents.length - 1];
        if (width > top) {
          c.indents.push(width);
          push('indent', '', pos, pos);
        } else if (width < top) {
          while (c.indents.length > 1 && width < c.indents[c.indents.length - 1]) {
            c.indents.pop();
            push('dedent', '', pos, pos);
          }
        }
      }
    }

    const ch = src.charCodeAt(pos);

    if (ch === SPACE || ch === TAB || ch === CR || ch === 0xfeff) { pos++; continue; }

    if (ch === LF) {
      if (depth === ctx().depth) emitNewline(pos);
      pos++;
      newlineAt(pos);
      atLineStart = true;
      continue;
    }

    if (ch === BACKSLASH) {
      let p = pos + 1;
      while (p < n && (src.charCodeAt(p) === SPACE || src.charCodeAt(p) === TAB || src.charCodeAt(p) === CR)) p++;
      if (p < n && src.charCodeAt(p) === LF) {
        pos = p + 1;
        newlineAt(pos);
        continued = true;
        continue;
      }
      push('error', '\\', pos, pos + 1);
      pos++;
      continue;
    }

    if (ch === HASH) {
      const end = src.indexOf('\n', pos);
      const stop = end === -1 ? n : end;
      comments.push({ line, col: pos - lineStart + 1, s: pos, e: stop, text: src.slice(pos, stop), standalone: !hasTokens });
      pos = stop;
      if (continued && pos < n) {
        // A comment-only line after a backslash keeps the logical line going.
        pos++;
        newlineAt(pos);
      }
      continue;
    }

    // ---- strings, with an optional r, & or ^ prefix ----
    let strPrefix = '';
    let strOpen = pos;
    let quoteCode = 0;
    if (isQuote(ch)) {
      quoteCode = ch;
    } else if (ch === 114 /* r */ && isQuote(src.charCodeAt(pos + 1))) {
      strPrefix = 'r';
      strOpen = pos + 1;
      quoteCode = src.charCodeAt(strOpen);
    } else if ((ch === 38 /* & */ || ch === 94 /* ^ */) && isQuote(src.charCodeAt(pos + 1)) && !prevIsOperand()) {
      strPrefix = String.fromCharCode(ch);
      strOpen = pos + 1;
      quoteCode = src.charCodeAt(strOpen);
    }
    if (quoteCode) {
      const { end, terminated, triple, quote } = readQuoted(strOpen, quoteCode);
      if (!terminated) errors.push({ line, message: 'unterminated string' });
      const tok = push('str', src.slice(pos, end), pos, end, { prefix: strPrefix, quote, triple, ok: terminated });
      tok.content = src.slice(strOpen + (triple ? 3 : 1), terminated ? end - (triple ? 3 : 1) : end);
      hasTokens = true;
      for (let i = pos; i < end; i++) if (src.charCodeAt(i) === LF) newlineAt(i + 1);
      pos = end;
      continue;
    }

    // ---- numbers ----
    if (isDigit(ch) || (ch === 46 && isDigit(src.charCodeAt(pos + 1)) && !prevIsOperand())) {
      let p = pos;
      if (ch === 48 && (src[p + 1] === 'x' || src[p + 1] === 'X')) {
        p += 2;
        while (p < n && /[0-9a-fA-F_]/.test(src[p])) p++;
      } else if (ch === 48 && (src[p + 1] === 'b' || src[p + 1] === 'B')) {
        p += 2;
        while (p < n && /[01_]/.test(src[p])) p++;
      } else {
        while (p < n && (isDigit(src.charCodeAt(p)) || src[p] === '_')) p++;
        if (src[p] === '.' && isDigit(src.charCodeAt(p + 1))) {
          p++;
          while (p < n && (isDigit(src.charCodeAt(p)) || src[p] === '_')) p++;
        } else if (src[p] === '.' && !IDENT_START.test(src[p + 1] ?? ' ') && src[p + 1] !== '.') {
          p++; // "1." is a float
        }
        if ((src[p] === 'e' || src[p] === 'E') && (isDigit(src.charCodeAt(p + 1)) || ((src[p + 1] === '+' || src[p + 1] === '-') && isDigit(src.charCodeAt(p + 2))))) {
          p += 2;
          while (p < n && isDigit(src.charCodeAt(p))) p++;
        }
      }
      push('num', src.slice(pos, p), pos, p);
      hasTokens = true;
      pos = p;
      continue;
    }

    // ---- identifiers and keywords ----
    if (IDENT_START.test(src[pos])) {
      IDENT_RE.lastIndex = pos;
      const word = IDENT_RE.exec(src)[0];
      const end = pos + word.length;
      push(KEYWORDS.has(word) ? 'kw' : 'ident', word, pos, end);
      hasTokens = true;
      if (word === 'func' && depth > 0) pendingLambda = { depth, closed: false };
      pos = end;
      continue;
    }

    // ---- annotations ----
    if (ch === 64 /* @ */ && IDENT_START.test(src[pos + 1] ?? ' ')) {
      IDENT_RE.lastIndex = pos + 1;
      const word = IDENT_RE.exec(src)[0];
      push('annot', `@${word}`, pos, pos + 1 + word.length);
      hasTokens = true;
      pos += 1 + word.length;
      continue;
    }

    // ---- node paths: $Name, $"Quoted/Name", $A/B/C, $../Sibling, $%Unique ----
    if (ch === 36 /* $ */) {
      let p = pos + 1;
      if (src[p] === '"' || src[p] === "'") {
        p = readQuotedPath(p);
      } else {
        if (src[p] === '%') p++;
        for (;;) {
          if (src[p] === '.' && src[p + 1] === '.' && src[p + 2] === '/') { p += 3; continue; }
          if (src[p] === '.' && src[p + 1] === '/') { p += 2; continue; }
          const seg = p;
          while (p < n && IDENT_REST.test(src[p])) p++;
          if (p === seg) break;
          if (src[p] === '/') { p++; if (src[p] === '"' || src[p] === "'") break; continue; }
          break;
        }
      }
      push('nodepath', src.slice(pos, p), pos, p);
      hasTokens = true;
      pos = p;
      continue;
    }

    // ---- %Name unique node reference (not the modulo operator) ----
    if (ch === 37 /* % */ && !prevIsOperand() && (IDENT_START.test(src[pos + 1] ?? ' ') || isQuote(src.charCodeAt(pos + 1)) || /^[ \t]+["']/.test(src.slice(pos + 1, pos + 40)))) {
      let p = pos + 1;
      while (src[p] === ' ' || src[p] === '\t') p++; // `% "Name"` is accepted too
      if (isQuote(src.charCodeAt(p))) p = readQuotedPath(p);
      else while (p < n && IDENT_REST.test(src[p])) p++;
      push('unique', src.slice(pos, p), pos, p);
      hasTokens = true;
      pos = p;
      continue;
    }

    // ---- operators and punctuation ----
    let op = null;
    for (const cand of OPERATORS) {
      if (src.startsWith(cand, pos)) { op = cand; break; }
    }
    if (!op && SINGLE.has(src[pos])) op = src[pos];
    if (!op) {
      push('error', src[pos], pos, pos + 1);
      errors.push({ line, message: `unexpected character ${JSON.stringify(src[pos])}` });
      pos++;
      continue;
    }

    if (op === ')' || op === ']' || op === '}') {
      // A closing bracket that ends a lambda body ends its block first.
      let c = ctx();
      while (ctxStack.length > 1 && depth - 1 < c.depth) {
        emitNewline(pos);
        while (c.indents.length > 1) { c.indents.pop(); push('dedent', '', pos, pos); }
        ctxStack.pop();
        c = ctx();
      }
      depth = Math.max(0, depth - 1);
      if (pendingLambda && depth === pendingLambda.depth) pendingLambda.closed = true;
    } else if (op === ',' && ctxStack.length > 1 && depth === ctx().depth) {
      // A comma at the lambda's own bracket level ends the lambda body and
      // continues the argument list: `f(func(): body, other_arg)`.
      const c = ctx();
      emitNewline(pos);
      while (c.indents.length > 1) { c.indents.pop(); push('dedent', '', pos, pos); }
      ctxStack.pop();
    }
    push('op', op, pos, pos + op.length);
    hasTokens = true;
    if (op === '(' || op === '[' || op === '{') depth++;
    if (op === ':' && pendingLambda && pendingLambda.closed && depth === pendingLambda.depth) {
      let p = pos + 1;
      while (p < n && (src.charCodeAt(p) === SPACE || src.charCodeAt(p) === TAB || src.charCodeAt(p) === CR)) p++;
      if (p >= n || src.charCodeAt(p) === LF || src.charCodeAt(p) === HASH) {
        ctxStack.push({ depth, indents: [indentWidthOfCurrentLine()] }); // multi-line lambda body
      }
      pendingLambda = null;
    }
    pos += op.length;
  }

  emitNewline(pos);
  for (let i = ctxStack.length - 1; i >= 0; i--) {
    const c = ctxStack[i];
    while (c.indents.length > 1) { c.indents.pop(); push('dedent', '', pos, pos); }
  }
  push('eof', '', n, n);

  return {
    tokens,
    comments,
    errors,
    lineStarts,
    indent: {
      char: firstIndentChar,
      usesTabs: sawTabIndent,
      usesSpaces: sawSpaceIndent,
      mixedLines: [...new Set(mixedIndentLines)],
    },
  };
}

/** Line number (1-based) of a source offset. */
export function lineOf(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}
