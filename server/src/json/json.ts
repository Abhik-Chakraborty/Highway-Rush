/**
 * Small, dependency-free JSON reader/writer — a faithful port of the Java
 * com.highwayrush.json.Json. Objects become plain objects, arrays become
 * arrays, numbers become JS numbers. The writer keeps the original's behaviour:
 * numbers are rounded to three decimals, and `<`, `>`, `&` and control
 * characters are escaped, so the output is identical on the wire.
 */

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

// ---------------------------------------------------------------- parse
export function parse(s: string): JsonValue {
  const p = new Parser(s);
  p.ws();
  const v = p.value();
  p.ws();
  if (p.i !== s.length) throw new Error('Trailing characters at ' + p.i);
  return v;
}

export function parseObject(s: string): JsonObject {
  const o = parse(s);
  if (o === null || typeof o !== 'object' || Array.isArray(o)) {
    throw new Error('Expected a JSON object');
  }
  return o;
}

class Parser {
  readonly s: string;
  i = 0;
  depth = 0;

  constructor(s: string) {
    this.s = s;
  }

  ws(): void {
    while (this.i < this.s.length && isWhitespace(this.s.charCodeAt(this.i))) this.i++;
  }

  value(): JsonValue {
    if (this.i >= this.s.length) throw this.err('Unexpected end');
    const c = this.s[this.i];
    switch (c) {
      case '{':
        return this.object();
      case '[':
        return this.array();
      case '"':
        return this.string();
      case 't':
        this.expect('true');
        return true;
      case 'f':
        this.expect('false');
        return false;
      case 'n':
        this.expect('null');
        return null;
      default:
        if (c === '-' || (c >= '0' && c <= '9')) return this.number();
        throw this.err("Unexpected character '" + c + "'");
    }
  }

  object(): JsonObject {
    if (++this.depth > 32) throw this.err('Too deeply nested');
    this.i++; // {
    const m: JsonObject = {};
    this.ws();
    if (this.peek('}')) {
      this.i++;
      this.depth--;
      return m;
    }
    for (;;) {
      this.ws();
      if (!this.peek('"')) throw this.err('Expected key');
      const k = this.string();
      this.ws();
      if (!this.peek(':')) throw this.err("Expected ':'");
      this.i++;
      this.ws();
      m[k] = this.value();
      this.ws();
      if (this.peek(',')) {
        this.i++;
        continue;
      }
      if (this.peek('}')) {
        this.i++;
        this.depth--;
        return m;
      }
      throw this.err("Expected ',' or '}'");
    }
  }

  array(): JsonValue[] {
    if (++this.depth > 32) throw this.err('Too deeply nested');
    this.i++; // [
    const a: JsonValue[] = [];
    this.ws();
    if (this.peek(']')) {
      this.i++;
      this.depth--;
      return a;
    }
    for (;;) {
      this.ws();
      a.push(this.value());
      this.ws();
      if (this.peek(',')) {
        this.i++;
        continue;
      }
      if (this.peek(']')) {
        this.i++;
        this.depth--;
        return a;
      }
      throw this.err("Expected ',' or ']'");
    }
  }

  string(): string {
    this.i++; // opening quote
    let b = '';
    for (;;) {
      if (this.i >= this.s.length) throw this.err('Unterminated string');
      const c = this.s[this.i++];
      if (c === '"') return b;
      if (c === '\\') {
        if (this.i >= this.s.length) throw this.err('Bad escape');
        const e = this.s[this.i++];
        switch (e) {
          case '"':
            b += '"';
            break;
          case '\\':
            b += '\\';
            break;
          case '/':
            b += '/';
            break;
          case 'b':
            b += '\b';
            break;
          case 'f':
            b += '\f';
            break;
          case 'n':
            b += '\n';
            break;
          case 'r':
            b += '\r';
            break;
          case 't':
            b += '\t';
            break;
          case 'u':
            if (this.i + 4 > this.s.length) throw this.err('Bad unicode escape');
            b += String.fromCharCode(parseInt(this.s.substring(this.i, this.i + 4), 16));
            this.i += 4;
            break;
          default:
            throw this.err('Bad escape');
        }
      } else {
        b += c;
      }
    }
  }

  number(): number {
    const st = this.i;
    if (this.peek('-')) this.i++;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if ((c >= '0' && c <= '9') || c === '.' || c === 'e' || c === 'E' || c === '+' || c === '-') this.i++;
      else break;
    }
    const n = Number(this.s.substring(st, this.i));
    if (Number.isNaN(n)) throw this.err('Bad number');
    return n;
  }

  expect(w: string): void {
    if (!this.s.startsWith(w, this.i)) throw this.err('Expected ' + w);
    this.i += w.length;
  }

  peek(c: string): boolean {
    return this.i < this.s.length && this.s[this.i] === c;
  }

  err(m: string): Error {
    return new Error(m + ' at ' + this.i);
  }
}

function isWhitespace(code: number): boolean {
  // matches Java Character.isWhitespace for the characters JSON uses
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0b || code === 0x0c;
}

// ---------------------------------------------------------------- write
export function write(v: unknown): string {
  const b: string[] = [];
  writeValue(b, v);
  return b.join('');
}

function writeValue(b: string[], v: unknown): void {
  if (v === null || v === undefined) {
    b.push('null');
    return;
  }
  if (typeof v === 'string') {
    quote(b, v);
    return;
  }
  if (typeof v === 'boolean') {
    b.push(v ? 'true' : 'false');
    return;
  }
  if (typeof v === 'number') {
    num(b, v);
    return;
  }
  if (Array.isArray(v)) {
    b.push('[');
    for (let k = 0; k < v.length; k++) {
      if (k > 0) b.push(',');
      writeValue(b, v[k]);
    }
    b.push(']');
    return;
  }
  if (v instanceof Map) {
    b.push('{');
    let first = true;
    for (const [key, value] of v) {
      if (!first) b.push(',');
      first = false;
      quote(b, String(key));
      b.push(':');
      writeValue(b, value);
    }
    b.push('}');
    return;
  }
  if (typeof v === 'object') {
    b.push('{');
    let first = true;
    for (const key of Object.keys(v as Record<string, unknown>)) {
      if (!first) b.push(',');
      first = false;
      quote(b, key);
      b.push(':');
      writeValue(b, (v as Record<string, unknown>)[key]);
    }
    b.push('}');
    return;
  }
  quote(b, String(v));
}

function num(b: string[], d: number): void {
  if (Number.isNaN(d) || !Number.isFinite(d)) {
    b.push('0');
    return;
  }
  if (Number.isInteger(d) && Math.abs(d) < 1e15) {
    b.push(String(d));
    return;
  }
  // three decimals is plenty for positions and speeds
  const r = Math.round(d * 1000.0) / 1000.0;
  if (Number.isInteger(r)) b.push(String(r));
  else b.push(String(r));
}

function quote(b: string[], s: string): void {
  b.push('"');
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    const code = s.charCodeAt(k);
    switch (c) {
      case '"':
        b.push('\\"');
        break;
      case '\\':
        b.push('\\\\');
        break;
      case '\n':
        b.push('\\n');
        break;
      case '\r':
        b.push('\\r');
        break;
      case '\t':
        b.push('\\t');
        break;
      default:
        if (code < 0x20 || c === '<' || c === '>' || c === '&') {
          b.push('\\u' + code.toString(16).padStart(4, '0'));
        } else {
          b.push(c);
        }
    }
  }
  b.push('"');
}
