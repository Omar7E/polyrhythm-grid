#!/bin/sh
# Exports the web build to build/web and gzips the wasm. Run from the godot/ folder.
set -e
rm -rf build/web && mkdir -p build/web
godot --headless --export-release "Web" build/web/index.html
python3 tools/web_post.py build/web
