"""Adapt the pinned Emscripten glue for one or more independent viewer canvases."""
from pathlib import Path
import sys

raw, output = map(Path, sys.argv[1:])
js = raw.read_text(encoding="utf-8")
# SDL always asks for #canvas. The caller supplies its own element, often without
# an id. Keep the override local to this module so comparisons can use two views.
for original, replacement in [
    ('var domElement=specialHTMLTargets[target]',
     'var domElement=target==="#canvas"?Module.canvas:specialHTMLTargets[target]'),
    ('_emscripten_get_device_pixel_ratio=()=>devicePixelRatio',
     '_emscripten_get_device_pixel_ratio=()=>Module.renderSize?1:devicePixelRatio'),
    ('var rect=getBoundingClientRect(target);HEAPF64[width>>3]=rect.width',
     'var rect=(target===Module.canvas&&Module.renderSize)||getBoundingClientRect(target);'
     'HEAPF64[width>>3]=rect.width'),
]:
    if js.count(original) != 1:
        raise ValueError(f"Unexpected Emscripten output near {original}")
    js = js.replace(original, replacement)
factory = Path(__file__).with_name("factory.js").read_text(encoding="utf-8")
output.write_text(js + "\n" + factory, encoding="utf-8")
