# Prints the SVG outline of a Material Symbols ligature from a font file, in font units (960 per em,
# y up), for tools/build-app-icons.mjs. Needs fontTools: pip install fonttools brotli.
#   python3 tools/glyph.py web/src/assets/fonts/material-symbols-rounded.woff2 widgets
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
font = TTFont(sys.argv[1]); name = sys.argv[2]
cmap = font.getBestCmap(); gs = font.getGlyphSet()
target = [cmap[ord(c)] for c in name]
gsub = font['GSUB'].table
found = None
for lookup in gsub.LookupList.Lookup:
    for st in lookup.SubTable:
        if st.LookupType == 7: st = st.ExtSubTable
        if getattr(st, 'LookupType', None) != 4: continue
        for first, ligs in st.ligatures.items():
            if first != target[0]: continue
            for lig in ligs:
                if lig.Component == target[1:]: found = lig.LigGlyph
print('glyph', found, 'upm', font['head'].unitsPerEm, file=sys.stderr)
g = gs[found]; bp = BoundsPen(gs); g.draw(bp); print('bounds', bp.bounds, file=sys.stderr)
pen = SVGPathPen(gs); g.draw(pen)
print(pen.getCommands())
