# Turns the lettering font into outlines the studio can carve: python3 tools/words.py
# Needs: pip install fonttools brotli
import json, pathlib
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
here = pathlib.Path(__file__).parent
font = TTFont(here / "../src/web/bowlby.woff2")
glyphs, names, unit = font.getGlyphSet(), font.getBestCmap(), 200 / font["head"].unitsPerEm

def outline(lines, gap=176):
    paths, width = [], 0
    for row, line in enumerate(lines):
        x = 0
        for letter in line:
            pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.1f}".rstrip("0").rstrip("."))
            glyphs[names[ord(letter)]].draw(TransformPen(pen, (unit, 0, 0, -unit, x, 160 + row * gap)))
            paths.append(pen.getCommands())
            x += glyphs[names[ord(letter)]].width * unit + 3
        width = max(width, x)
    return {"w": round(width), "h": 200 + gap * (len(lines) - 1), "d": "".join(paths)}

words = {"title": outline(["Sue", "anything."]), "objection": outline(["Objection!"])}
(here / "words.js").write_text("// Made by words.py from Bowlby One.\nexport const WORDS = " + json.dumps(words) + ";\n")
print({k: (v["w"], v["h"]) for k, v in words.items()})
