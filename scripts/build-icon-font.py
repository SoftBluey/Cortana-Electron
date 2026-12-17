#!/usr/bin/env python3
"""Rebuild fonts/cortana-icons.woff, the icon fallback for systems without Segoe MDL2 Assets.

Takes the glyphs Cortana uses from Microsoft's MIT-licensed Fluent System Icons
(https://github.com/microsoft/fluentui-system-icons/tree/67e6dec1ee956af3ab4c746a2b3bb6a2e5520a44/fonts,
FluentSystemIcons-Regular.ttf and FluentSystemIcons-Regular.json). The selected glyphs map
to the Segoe MDL2 Assets code points used by Cortana. Needs fontTools:

    python3 scripts/build-icon-font.py FluentSystemIcons-Regular.ttf FluentSystemIcons-Regular.json
"""
import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

# Segoe MDL2 Assets code point -> Fluent System Icons name (the 20px regular cut is used).
ICONS = {
    0xE0A6: 'arrow_left', 0xE121: 'clock', 0xE700: 'navigation', 0xE70B: 'note', 0xE70D: 'chevron_down',
    0xE70E: 'chevron_up', 0xE711: 'dismiss', 0xE713: 'settings', 0xE720: 'mic', 0xE72A: 'arrow_right', 0xE73A: 'checkbox_checked', 0xE73E: 'checkmark',
    0xE74D: 'delete', 0xE76C: 'chevron_right', 0xE77B: 'person', 0xE787: 'calendar_ltr', 0xE80F: 'home',
    0xE768: 'play', 0xE769: 'pause', 0xE892: 'previous', 0xE893: 'next', 0xE895: 'arrow_sync',
    0xE8D5: 'folder', 0xE8D6: 'music_note_2', 0xE8D7: 'music_note_1',
    0xE82D: 'book', 0xE8F1: 'library', 0xE8FD: 'text_bullet_list_ltr', 0xE939: 'person_feedback',
}

source, names = sys.argv[1], json.loads(Path(sys.argv[2]).read_text())
fluent = {target: names[f'ic_fluent_{name}_20_regular'] for target, name in ICONS.items()}
font = TTFont(source)
glyphs = font.getBestCmap()
mapping = {target: glyphs[code] for target, code in fluent.items()}

options = subset.Options(notdef_outline=True, name_IDs=[1, 2, 4, 6, 13, 14], layout_features=[], glyph_names=False)
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=fluent.values())
subsetter.subset(font)
# The Cortana music symbol combines a single eighth note and a beamed pair.
glyphs = font.getGlyphSet()
pen = TTGlyphPen(None)
em = font['head'].unitsPerEm
for code, scale, x, y in [(0xE8D7, .76, -.12, .24), (0xE8D6, .81, .27, -.02)]:
    glyphs[mapping[code]].draw(TransformPen(pen, (scale, 0, 0, scale, x * em, y * em)))
music = mapping[0xE8D6]
font['glyf'][music] = pen.glyph()
font['glyf'][music].recalcBounds(font['glyf'])
font['hmtx'][music] = (em, font['glyf'][music].xMin)
font.recalcTimestamp = False
# The original Notebook is a closed book with a label (MDL2 Dictionary).
book = mapping[0xE82D]
pen = TTGlyphPen(None)
glyphs[book].draw(TransformPen(pen, (1.4, 0, 0, 1.2, -.2 * em, -.073 * em)))
font['glyf'][book] = pen.glyph()
font['glyf'][book].recalcBounds(font['glyf'])
font['hmtx'][book] = (em, font['glyf'][book].xMin)
for table in font['cmap'].tables:
    table.cmap = dict(mapping)
font.flavor = 'woff'
output = Path(__file__).resolve().parent.parent / 'fonts' / 'cortana-icons.woff'
font.save(output)
print(f'{output}: {len(mapping)} icons, {output.stat().st_size} bytes')
