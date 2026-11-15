// Canonical JSON: keys sorted by UTF-16 code units, no whitespace, undefined omitted.
// Same output as the reference `canon` of the design notes, but iterative, so deeply nested input cannot
// overflow the call stack. Cyclic input throws a TypeError (the reference never terminates).
export function canonicalJson(root) {
  const isNode = (v) => v !== null && typeof v === "object";
  if (!isNode(root)) return JSON.stringify(root);
  const onPath = new Set();
  const open = (v) => {
    if (onPath.has(v)) throw new TypeError("canonicalJson: cyclic structure");
    onPath.add(v);
    const arr = Array.isArray(v);
    const keys = arr
      ? null
      : Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .sort();
    return { v, arr, keys, i: 0, parts: [], prefix: "" };
  };
  const stack = [open(root)];
  for (;;) {
    const f = stack[stack.length - 1];
    const n = f.arr ? f.v.length : f.keys.length;
    if (f.i >= n) {
      stack.pop();
      onPath.delete(f.v);
      const s = (f.arr ? "[" : "{") + f.parts.join(",") + (f.arr ? "]" : "}");
      if (stack.length === 0) return s;
      const p = stack[stack.length - 1];
      p.parts.push(p.arr ? s : p.prefix + s);
      continue;
    }
    let child;
    if (f.arr) {
      child = f.v[f.i];
    } else {
      const k = f.keys[f.i];
      child = f.v[k];
      f.prefix = JSON.stringify(k) + ":";
    }
    f.i++;
    if (isNode(child)) {
      stack.push(open(child));
    } else {
      const s = JSON.stringify(child);
      // Mirrors the reference: Array#join renders undefined as "", string concat as "undefined".
      f.parts.push(f.arr ? s : f.prefix + s);
    }
  }
}
