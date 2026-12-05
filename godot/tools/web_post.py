#!/usr/bin/env python3
"""After a Godot web export: gzip the wasm (hosts cap single files) and teach index.html to unpack it."""
import gzip, os, sys
d = sys.argv[1] if len(sys.argv) > 1 else "build/web"
wasm = os.path.join(d, "index.wasm")
with open(wasm, "rb") as f, gzip.open(wasm + ".gz", "wb", 9) as g:
    g.write(f.read())
os.remove(wasm)
shim = """<script>
// index.wasm ships gzipped; fetch the .gz and inflate it (or pass it through if the host already did).
(function () {
  const of = window.fetch.bind(window);
  window.fetch = async function (u, o) {
    const s = typeof u === 'string' ? u : (u && u.url) || '';
    if (!s.split('?')[0].endsWith('index.wasm')) return of(u, o);
    const r = await of(s.replace('index.wasm', 'index.wasm.gz'), o);
    let buf = new Uint8Array(await r.arrayBuffer());
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      buf = new Uint8Array(await new Response(ds).arrayBuffer());
    }
    return new Response(buf, { status: 200, headers: { 'Content-Type': 'application/wasm', 'Content-Length': String(buf.length) } });
  };
})();
</script>
"""
p = os.path.join(d, "index.html")
html = open(p).read()
if "index.wasm.gz" not in html:
    html = html.replace('<script src="index.js"></script>', shim + '<script src="index.js"></script>', 1)
    open(p, "w").write(html)
print("ok", os.path.getsize(wasm + ".gz"))
