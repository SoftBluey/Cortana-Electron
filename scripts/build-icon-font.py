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
from fontTools.ttLib import TTFont

# Segoe MDL2 Assets code point -> Fluent System Icons name (the 20px regular cut is used).
ICONS = {
    0xE0A6: 'arrow_left', 0xE121: 'clock', 0xE700: 'navigation', 0xE70B: 'note', 0xE70D: 'chevron_down',
    0xE70E: 'chevron_up', 0xE711: 'dismiss', 0xE713: 'settings', 0xE73A: 'checkbox_checked', 0xE73E: 'checkmark',
    0xE74D: 'delete', 0xE76C: 'chevron_right', 0xE77B: 'person', 0xE787: 'calendar_ltr', 0xE80F: 'home',
    0xE82D: 'notebook', 0xE8F1: 'library', 0xE8FD: 'text_bullet_list_ltr', 0xE939: 'person_feedback',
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
for table in font['cmap'].tables:
    table.cmap = dict(mapping)
font.flavor = 'woff'
output = Path(__file__).resolve().parent.parent / 'fonts' / 'cortana-icons.woff'
font.save(output)
print(f'{output}: {len(mapping)} icons, {output.stat().st_size} bytes')
