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

card_width, card_height = 192, 270
cards = Image.new("RGB", (5*card_width, card_height), "#f6efdd")
rank_font = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", 37)
suit_font = ImageFont.truetype("C:/Windows/Fonts/seguisym.ttf", 71)
small_suit = ImageFont.truetype("C:/Windows/Fonts/seguisym.ttf", 26)
for i, (rank, suit) in enumerate(zip(["A","K","Q","J","10"], "♠♥♦♣♠")):
    face = Image.new("RGB", (card_width, card_height), "#f6efdd")
    pen = ImageDraw.Draw(face)
    ink = "#9d222b" if suit in "♥♦" else "#292321"
    pen.rounded_rectangle((12,12,179,257), radius=11, outline="#c8b797", width=2)
    pen.ellipse((51,75,141,195), outline="#c3a366", width=2)
    pen.text((96,134),suit,fill=ink,font=suit_font,anchor="mm")
    corner = Image.new("RGBA",(42,70))
    marks = ImageDraw.Draw(corner)
    marks.text((21,21),rank,fill=ink,font=rank_font,anchor="mm")
    marks.text((21,54),suit,fill=ink,font=small_suit,anchor="mm")
    face.paste(corner, (12,13), corner)
    inverse = corner.rotate(180)
    face.paste(inverse, (138,187), inverse)
    cards.paste(face,(i*card_width,0))
cards.save(library / "showroom-cards.jpg", quality=95, optimize=True)

poster = Image.new("RGB", (620, 900), "#432a1d")
pen = ImageDraw.Draw(poster)
poster_title = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", 70)
poster_caps = ImageFont.truetype("C:/Windows/Fonts/georgia.ttf", 29)
pen.rectangle((23, 23, 597, 877), outline="#c09559", width=3)
pen.rectangle((39, 39, 581, 861), outline="#87643e", width=1)
for y, word in [(128,"LATE"),(214,"LAMP")]:
    pen.text((310,y),word,anchor="mm",font=poster_title,fill="#f0cf8f")
pen.line((155,278,465,278),fill="#b6874f",width=2)
pen.text((310,330),"POKER & SPIRITS",anchor="mm",font=poster_caps,fill="#c79a60")
pen.ellipse((177,398,443,664),fill="#2e2621",outline="#c09559",width=3)
pen.polygon([(310,432),(390,541),(366,573),(323,560),(339,617),(281,617),(297,560),(254,573),(230,541)],fill="#c09559")
pen.text((310,752),"TEXAS HOLD'EM",anchor="mm",font=poster_caps,fill="#f0cf8f")
pen.text((310,807),"LEAVE A LIGHT ON",anchor="mm",font=mark_font,fill="#c79a60")
poster.save(library / "house-poster.jpg", quality=91, optimize=True)

carpet = Image.new("RGB", (1280, 832), "#442525")
pen = ImageDraw.Draw(carpet)
for inset, colour, width in [(23,"#786045",8),(45,"#9f7351",4),(72,"#2e3630",14),(97,"#806442",3),(115,"#966a50",2)]:
    pen.rectangle((inset,inset,1279-inset,831-inset),outline=colour,width=width)
for x in range(161, 1140, 113):
    for y in range(147, 686, 107):
        size = 43
        pen.polygon([(x,y-size),(x+size,y),(x,y+size),(x-size,y)],outline="#957253",width=2)
        pen.polygon([(x,y-18),(x+18,y),(x,y+18),(x-18,y)],outline="#805842",width=2)
        pen.ellipse((x-4,y-4,x+4,y+4),fill="#9a784f")
fibre = wool.resize(carpet.size)
fibre_noise = [round((value-108)*.32) for value in range(256)]
carpet.putdata([tuple(max(0,min(255,c+fibre_noise[t])) for c in px) for px,t in zip(carpet.getdata(), fibre.getdata())])
carpet.save(library / "woven-house-rug.jpg", quality=91, optimize=True)
