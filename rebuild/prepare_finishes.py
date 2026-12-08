"""Create game-ready colour variants while retaining the source colour and normal maps."""
from pathlib import Path
from PIL import Image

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
