#!/usr/bin/env python3
"""After a Godot web export: ship index.wasm and index.pck as gzipped base64 text.

Some static hosts (including claude.ai artifacts) serve only a fixed list of file types and cap file
size, so the binaries go out as index.wasm.gz.txt / index.pck.gz.txt and a small fetch shim in
index.html turns them back into the bytes Godot's loader expects."""
import base64, gzip, os, sys
d = sys.argv[1] if len(sys.argv) > 1 else "build/web"
for name in ("index.wasm", "index.pck"):
    p = os.path.join(d, name)
    data = open(p, "rb").read()
    open(p + ".gz.txt", "wb").write(base64.encodebytes(gzip.compress(data, 9)))
    os.remove(p)
    print(name, len(data), "->", os.path.getsize(p + ".gz.txt"))
shim = """<script>
// index.wasm and index.pck ship as gzipped base64 text; fetch, decode and inflate them for Godot.
(function () {
  const of = window.fetch.bind(window);
  function unb64(text) {
    const s = text.replace(/[^A-Za-z0-9+/=]/g, '');
    const out = new Uint8Array(Math.floor(s.length * 3 / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0));
    let o = 0;
    const CH = 1 << 20;
    for (let i = 0; i < s.length; i += CH) {
      const bin = atob(s.slice(i, i + CH));
      for (let k = 0; k < bin.length; k++) out[o++] = bin.charCodeAt(k);
    }
    return out;
  }
  window.fetch = async function (u, o) {
    const s = typeof u === 'string' ? u : (u && u.url) || '';
    const m = s.split('?')[0].match(/index\\.(wasm|pck)$/);
    if (!m) return of(u, o);
    const r = await of(s.split('?')[0] + '.gz.txt', o);
    if (!r.ok) return r;
    const gz = unb64(await r.text());
    const ds = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(ds).arrayBuffer());
    const type = m[1] === 'wasm' ? 'application/wasm' : 'application/octet-stream';
    return new Response(buf, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(buf.length) } });
  };
})();
</script>
"""
p = os.path.join(d, "index.html")
html = open(p).read()
if ".gz.txt" not in html:
    html = html.replace('<script src="index.js"></script>', shim + '<script src="index.js"></script>', 1)
    open(p, "w").write(html)
