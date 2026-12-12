package com.highwayrush.json;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Small, dependency-free JSON reader/writer.
 * Objects become LinkedHashMap, arrays become ArrayList, numbers become Double.
 */
public final class Json {
    private Json() {}

    // ---------------------------------------------------------------- parse
    public static Object parse(String s) {
        Parser p = new Parser(s);
        p.ws();
        Object v = p.value();
        p.ws();
        if (p.i != s.length()) throw new IllegalArgumentException("Trailing characters at " + p.i);
        return v;
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> parseObject(String s) {
        Object o = parse(s);
        if (!(o instanceof Map)) throw new IllegalArgumentException("Expected a JSON object");
        return (Map<String, Object>) o;
    }

    private static final class Parser {
        final String s;
        int i;
        int depth;

        Parser(String s) { this.s = s; }

        void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }

        Object value() {
            if (i >= s.length()) throw err("Unexpected end");
            char c = s.charAt(i);
            switch (c) {
                case '{': return object();
                case '[': return array();
                case '"': return string();
                case 't': expect("true"); return Boolean.TRUE;
                case 'f': expect("false"); return Boolean.FALSE;
                case 'n': expect("null"); return null;
                default:
                    if (c == '-' || (c >= '0' && c <= '9')) return number();
                    throw err("Unexpected character '" + c + "'");
            }
        }

        Map<String, Object> object() {
            if (++depth > 32) throw err("Too deeply nested");
            i++; // {
            Map<String, Object> m = new LinkedHashMap<>();
            ws();
            if (peek('}')) { i++; depth--; return m; }
            while (true) {
                ws();
                if (!peek('"')) throw err("Expected key");
                String k = string();
                ws();
                if (!peek(':')) throw err("Expected ':'");
                i++;
                ws();
                m.put(k, value());
                ws();
                if (peek(',')) { i++; continue; }
                if (peek('}')) { i++; depth--; return m; }
                throw err("Expected ',' or '}'");
            }
        }

        List<Object> array() {
            if (++depth > 32) throw err("Too deeply nested");
            i++; // [
            List<Object> a = new ArrayList<>();
            ws();
            if (peek(']')) { i++; depth--; return a; }
            while (true) {
                ws();
                a.add(value());
                ws();
                if (peek(',')) { i++; continue; }
                if (peek(']')) { i++; depth--; return a; }
                throw err("Expected ',' or ']'");
            }
        }

        String string() {
            i++; // opening quote
            StringBuilder b = new StringBuilder();
            while (true) {
                if (i >= s.length()) throw err("Unterminated string");
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c == '\\') {
                    if (i >= s.length()) throw err("Bad escape");
                    char e = s.charAt(i++);
                    switch (e) {
                        case '"': b.append('"'); break;
                        case '\\': b.append('\\'); break;
                        case '/': b.append('/'); break;
                        case 'b': b.append('\b'); break;
                        case 'f': b.append('\f'); break;
                        case 'n': b.append('\n'); break;
                        case 'r': b.append('\r'); break;
                        case 't': b.append('\t'); break;
                        case 'u':
                            if (i + 4 > s.length()) throw err("Bad unicode escape");
                            b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                            i += 4;
                            break;
                        default: throw err("Bad escape");
                    }
                } else {
                    b.append(c);
                }
            }
        }

        Double number() {
            int st = i;
            if (peek('-')) i++;
            while (i < s.length()) {
                char c = s.charAt(i);
                if ((c >= '0' && c <= '9') || c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-') i++;
                else break;
            }
            try {
                return Double.parseDouble(s.substring(st, i));
            } catch (NumberFormatException ex) {
                throw err("Bad number");
            }
        }

        void expect(String w) {
            if (!s.startsWith(w, i)) throw err("Expected " + w);
            i += w.length();
        }

        boolean peek(char c) { return i < s.length() && s.charAt(i) == c; }

        IllegalArgumentException err(String m) { return new IllegalArgumentException(m + " at " + i); }
    }

    // ---------------------------------------------------------------- write
    public static String write(Object v) {
        StringBuilder b = new StringBuilder(128);
        write(b, v);
        return b.toString();
    }

    @SuppressWarnings("unchecked")
    private static void write(StringBuilder b, Object v) {
        if (v == null) { b.append("null"); return; }
        if (v instanceof String str) { quote(b, str); return; }
        if (v instanceof Boolean bo) { b.append(bo ? "true" : "false"); return; }
        if (v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) { b.append(v); return; }
        if (v instanceof Number n) { num(b, n.doubleValue()); return; }
        if (v instanceof Map<?, ?> m) {
            b.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> e : m.entrySet()) {
                if (!first) b.append(',');
                first = false;
                quote(b, String.valueOf(e.getKey()));
                b.append(':');
                write(b, e.getValue());
            }
            b.append('}');
            return;
        }
        if (v instanceof Iterable<?> it) {
            b.append('[');
            boolean first = true;
            for (Object o : it) {
                if (!first) b.append(',');
                first = false;
                write(b, o);
            }
            b.append(']');
            return;
        }
        if (v instanceof Object[] arr) {
            b.append('[');
            for (int k = 0; k < arr.length; k++) {
                if (k > 0) b.append(',');
                write(b, arr[k]);
            }
            b.append(']');
            return;
        }
        if (v instanceof double[] arr) {
            b.append('[');
            for (int k = 0; k < arr.length; k++) {
                if (k > 0) b.append(',');
                num(b, arr[k]);
            }
            b.append(']');
            return;
        }
        quote(b, v.toString());
    }

    private static void num(StringBuilder b, double d) {
        if (Double.isNaN(d) || Double.isInfinite(d)) { b.append('0'); return; }
        if (d == Math.rint(d) && Math.abs(d) < 1e15) { b.append((long) d); return; }
        // three decimals is plenty for positions and speeds
        double r = Math.round(d * 1000.0) / 1000.0;
        if (r == Math.rint(r)) b.append((long) r);
        else b.append(r);
    }

    private static void quote(StringBuilder b, String s) {
        b.append('"');
        for (int k = 0; k < s.length(); k++) {
            char c = s.charAt(k);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20 || c == '<' || c == '>' || c == '&') b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
    }
}
