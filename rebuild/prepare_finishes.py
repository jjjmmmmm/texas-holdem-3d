"""Create game-ready colour variants while retaining the source colour and normal maps."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

directory = Path(__file__).resolve().parent
library = directory / "library"
floor = directory.parent / "assets" / "tavern_materials" / "wood_floor_Diffuse.jpg"
for name, source, tint in [
    ("smoked_walnut_veneer", library / "smoked_walnut_veneer-Diffuse.jpg", (.59, .50, .45)),
    ("wood_floor", floor, (.63, .55, .47)),
    ("brown_leather", library / "brown_leather-Diffuse.jpg", (.70, .61, .54)),
    ("factory_brick", library / "factory_brick-Diffuse.jpg", (.88, .76, .68)),
    ("terrazzo_tiles", library / "terrazzo_tiles-Diffuse.jpg", (.77, .72, .67)),
]:
    picture = Image.open(source).convert("RGB")
    bands = [channel.point([round((value / 255) ** 1.04 * 255 * factor) for value in range(256)])
             for channel, factor in zip(picture.split(), tint)]
    Image.merge("RGB", bands).save(library / f"{name}-finish.jpg", quality=89, optimize=True)

wool = Image.open(directory.parent / "assets/tavern_materials/poly_wool_herringbone_Diffuse.jpg").convert("L")
for label, base in [("baize", (31, 78, 66)), ("vip-baize", (20, 66, 55))]:
    channels = [wool.point([max(0, min(255, color + round((value - 118) * .19))) for value in range(256)]) for color in base]
    Image.merge("RGB", channels).save(library / f"{label}-cloth.jpg", quality=89, optimize=True)

labels = Image.new("RGB", (1024, 512))
pen = ImageDraw.Draw(labels)
title_font = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", 33)
mark_font = ImageFont.truetype("C:/Windows/Fonts/georgia.ttf", 15)
backgrounds = ["#d5ba79", "#d2c3a2", "#375b4d", "#953b2a", "#f0dfbc", "#312720", "#b2ad8a", "#203f48"]
brands = ["OLD MALT", "BLACK RYE", "IRIS GIN", "NO. SEVEN", "CITRUS", "ASH PORT", "VERMUT", "DRY CUT"]
for i, (brand, bg) in enumerate(zip(brands, backgrounds)):
    x, y = (i%4)*256, (i//4)*256
    ink = "#423020" if i in [0, 1, 4, 6] else "#e9cf9b"
    pen.rectangle((x, y, x+255, y+255), fill=bg)
    pen.rounded_rectangle((x+14, y+12, x+241, y+243), radius=10, outline=ink, width=2)
    pen.text((x+128, y+52), "PRIVATE STOCK", fill=ink, font=mark_font, anchor="mm")
    pen.text((x+128, y+120), brand, fill=ink, font=title_font, anchor="mm")
    pen.line((x+52,y+161,x+204,y+161), fill=ink, width=2)
    pen.text((x+128, y+202), "SMALL BATCH  /  750 ML", fill=ink, font=mark_font, anchor="mm")
labels.save(library / "bar-labels.jpg", quality=91, optimize=True)
