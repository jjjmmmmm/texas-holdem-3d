"""Build the independently editable tavern and render milestone views with Blender."""
import argparse
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import layout as plan
from studio import (
    ROOT, OLD_TEXTURES, assign, box, camera, collection, illuminate, material, pbr, rect, text, texture,
)


def build_architecture(g, m):
    west, south, east, north = plan.ROOM
    split_x, split_y = plan.VIP_DIVIDE
    height, thick = plan.HEIGHT, .18
    structure, roof = g["architecture"], g["roof"]
    skin = {"brick": 2.0, "walnut": 1.15, "plaster": 2.1}

    def section(name, axis, position, a, b, z0, z1, finish, thickness=thick):
        if b - a < .001 or z1 - z0 < .001:
            return
        offset = (a + b) / 2
        size = (b - a, thickness, z1 - z0) if axis == "x" else (thickness, b - a, z1 - z0)
        center = (offset, position, (z0 + z1) / 2) if axis == "x" else (position, offset, (z0 + z1) / 2)
        return box(name, center, size, m[finish], structure, .006 if thickness > .075 else .003,
                   uv=skin.get(finish, 1.0), grain_along_z=finish == "walnut")

    def wall(name, axis, pos, start, end, openings, finish="brick", inside=1):
        cursor = start
        for tag, left, right, sill, head, glazing in openings:
            section(name, axis, pos, cursor, left, 0, height, finish)
            section(name + " · sill " + tag, axis, pos, left, right, 0, sill, finish)
            section(name + " · header " + tag, axis, pos, left, right, head, height, finish)
            trim = "metal" if glazing else "walnut"
            for x in [left + .026, right - .026]:
                section(tag + " jamb", axis, pos, x - .026, x + .026, sill, head, trim, .21)
            section(tag + " head", axis, pos, left, right, head - .054, head, trim, .21)
            section(tag + " threshold", axis, pos, left, right, sill, sill + .028, trim, .21)
            if glazing == "window":
                section(tag + " architectural glass 16 mm", axis, pos, left + .044, right - .044,
                        sill + .025, head - .045, "window", .016)
                for i in [1, 2]:
                    x = left + (right - left) * i / 3
                    section(tag + " mullion", axis, pos, x - .018, x + .018, sill, head, "metal", .075)
                section(tag + " timber ledge", axis, pos + inside * .075, left - .045, right + .045, sill, sill + .05, "walnut", .33)
            elif glazing == "entry":
                # Both leaves are folded against the reveals for the open-door layout.
                for side in [-1, 1]:
                    x = (left + .060) if side < 0 else (right - .060)
                    leaf_at = (x, pos + .36, head / 2)
                    box(tag + " open glass leaf", leaf_at, (.018, .73, head - .16), m["window"], structure, .005)
                    for offset in [-.35, .35]:
                        box(tag + " leaf stile", (x, leaf_at[1] + offset, leaf_at[2]),
                            (.074, .044, head - .11), m["metal"], structure, .007)
                    for z in [.075, head - .080]:
                        box(tag + " leaf rail", (x, leaf_at[1], z), (.073, .76, .066), m["metal"], structure, .006)
                    box(tag + " vertical brass grip", (x - side * .041, leaf_at[1] + .237, 1.08),
                        (.037, .037, .33), m["brass"], structure, .010)
            else:
                # Door hinges along the right jamb and is parked open for the circulation route.
                if axis == "x":
                    # 52 mm jamb, 3 mm reveal. The rebated stops block oblique sightlines
                    # without baking a closed wall into the free-roam route.
                    hx, hy, _ = plan.VIP_HINGE
                    span = right - left - .110
                    x, y = hx - .030, hy + span/2
                    box(tag+" moving leaf", (x,y,head/2-.013), (.060,span,head-.090),
                        m["walnut"],structure,.004,grain_along_z=True)
                    for edge in (left+.061,right-.061):
                        box(tag+" stop", (edge,pos-.055,head/2),(.023,.050,head-.04),m["walnut"],structure,.002)
                    for z in (.036,head-.062):
                        box(tag+" stop", ((left+right)/2,pos-.055,z),(span,.050,.021),m["walnut"],structure,.002)
                    for side in (-1,1):
                        for z,h in ((.53,.68),(1.55,.96)):
                            box(tag+" moving raised field", (x+side*.032,y,z),(.008,span-.25,h),
                                m["walnut"],structure,.003,grain_along_z=True)
                            for dz in (-h/2,h/2):
                                box(tag+" moving brass inlay",(x+side*.036,y,z+dz),(.003,span-.248,.005),
                                    m["brass"],structure,.001)
                        box(tag+" moving backplate",(x+side*.034,hy+span-.085,1.027),
                            (.009,.047,.176),m["brass"],structure,.004)
                        box(tag+" moving spindle",(x+side*.058,hy+span-.085,1.06),
                            (.052,.023,.025),m["brass"],structure,.006)
                        box(tag+" moving lever",(x+side*.086,hy+span-.136,1.06),
                            (.022,.136,.025),m["brass"],structure,.007)
                else:
                    section(tag + " steel escape door leaf", axis, pos, left + .040, right - .041, .038, head - .055, "metal", .082)
                    box(tag + " push bar", (pos + .071, (left + right)/2, 1.04), (.092, .91, .065), m["brass"], structure, .018)
            cursor = right
        section(name, axis, pos, cursor, end, 0, height, finish)
        cursor = start
        for _, left, right, sill, *_ in openings:
            stop = left if sill < .20 else right
            section(name + " skirting", axis, pos + inside * .105, cursor, stop, .007, .124, "walnut", .035)
            cursor = right
        section(name + " skirting", axis, pos + inside * .105, cursor, end, .007, .124, "walnut", .035)

    rect("Structural slab", plan.ROOM, -.151, .222, m["plaster"], structure)
    # The two finished surfaces meet at one transition. Neither extends under the other.
    tile = (split_x + .10, 4.42, east, north)
    for i, bounds in enumerate([(west, south, east, tile[1]), (west, tile[1], tile[0], north)]):
        rect(f"Wide-plank smoked oak {i+1}", bounds, -.019, .038, m["floor"], structure, uv=2.15)
    rect("Inset grouted bar floor", tile, -.018, .036, m["tile"], structure, uv=2.0)
    box("Flush bronze floor transition", ((tile[0]+east)/2, tile[1], .001), (east-tile[0], .026, .006), m["brass"], structure)

    wall("Street facade", "x", south, west, east, [
        ("Poker street window", -2.52, .79, .53, 2.78, "window"),
        ("Street entrance", *plan.ENTRY, 0, 2.48, "entry"),
        ("Lounge street window", 5.44, 8.15, .49, 2.78, "window"),
    ])
    wall("Lounge side wall", "y", east, south, north, [
        ("Lounge corner window", -.87, 2.72, .57, 2.85, "window"),
    ], inside=-1)
    wall("West public wall", "y", west, south, split_y, [("Side egress", *plan.EXIT, 0, 2.28, None)])
    wall("VIP west solid wall", "y", west, split_y, north, [], "walnut")
    wall("VIP rear wall", "x", north, west, split_x, [], "walnut", inside=-1)
    wall("Bar rear masonry", "x", north, split_x, east, [], inside=-1)
    wall("VIP public facade", "x", split_y, west + .09, split_x, [
        ("VIP entry", *plan.VIP_OPENING, 0, 2.29, None),
    ], "walnut", inside=-1)
    wall("VIP east acoustic partition", "y", split_x, split_y, north - .09, [], "walnut", inside=1)

    for x in [-2.87, 2.61, 8.39]:
        for y in [south + .15, north - .16]:
            box("Blackened steel post", (x, y, height / 2), (.20, .23, height), m["metal"], structure, .015)
    for y in [-2.25, 1.25, 3.17, 6.85]:
        box("Steel cross beam web", ((west + east) / 2, y, 3.49), (east-west, .068, .20), m["metal"], roof, .006)
        for z in [3.37, 3.61]:
            box("Steel beam flange", ((west + east) / 2, y, z), (east-west, .235, .028), m["metal"], roof, .004)
    rect("Complete acoustic ceiling", (west, south, east, north), height + .07, .14, m["ceiling"], roof)
    for y in [3.39, 7.69]:
        box("VIP dropped ceiling edge", ((west + split_x)/2, y, 3.42), (split_x-west, .39, .21), m["walnut"], roof, .011)
    for x in [west + .22, split_x - .19]:
        box("VIP dropped ceiling return", (x, 5.54, 3.42), (.40, 4.27, .21), m["walnut"], roof, .011)

    # Exterior light and visible entrance apron. The backdrop is outside the room and below roof height.
    vista = material("Rain-wet street beyond glass", (.28, .29, .33), .80)
    texture(vista, OLD_TEXTURES / "cobblestone_street_night.jpg", "Base Color")
    surface = vista.node_tree.nodes.get("Principled BSDF")
    image_texture = next(node for node in vista.node_tree.nodes if node.type == "TEX_IMAGE")
    vista.node_tree.links.new(image_texture.outputs["Color"], surface.inputs["Emission Color"])
    surface.inputs["Emission Strength"].default_value = .20
    # Meter UVs on an 11.8 × 3.0 m backplate use one horizontal cycle.
    backdrop = box("Street view across the pavement", (2.45, south - 2.45, 1.38), (13.1, .07, 2.88), vista, g["exterior"])
    for uv in backdrop.data.uv_layers.active.data:
        uv.uv[0] = (uv.uv[0] + 4.10) / 13.1
        uv.uv[1] = (uv.uv[1] + .06) / 2.88
    rect("Entrance apron", (west, south - 1.92, east, south), -.035, .06, m["tile"], g["exterior"], uv=2.0)
    rect("Side exit step", (west - .98, 1.48, west, 3.12), -.037, .065, m["tile"], g["exterior"], uv=2.0)


def palette():
    return {
        "brick": pbr("Excavated red brick and lime mortar", "factory_brick", normal=.93),
        "walnut": pbr("Smoked walnut veneer", "smoked_walnut_veneer"),
        "plaster": pbr("Mineral plaster", "painted_plaster_wall", old=True),
        "floor": pbr("Oil-finished plank floor", "wood_floor", old=True, normal=.46),
        "tile": pbr("Slip-resistant brown terrazzo", "terrazzo_tiles"),
        "leather": pbr("Chestnut pull-up leather", "brown_leather", normal=.35),
        "darkLeather": material("Charcoal leather", (.025, .016, .012), .52),
        "metal": material("Graphite powder coat", (.034, .029, .022), .40, .62),
        "brass": material("Brushed aged brass", (.44, .235, .070), .33, .77),
        "steel": material("Satin stainless steel", (.48, .50, .50), .26, .93),
        "ceiling": material("Carbon plaster ceiling", (.052, .041, .032), .86),
        "window": material("Low-iron glazing", (.68, .78, .79), .14, transmission=.94, alpha=.32),
        "frosted": material("Acid etched glass panel", (.47, .53, .49), .37, transmission=.78, alpha=.56),
        "amber": material("2700 K lamp diffuser", (1.0, .55, .20), .46, emission=2.8),
        "linen": material("Flax lamp shade", (.56, .41, .23), .68, emission=.24),
    }


def groups():
    arch = collection("00_Architecture")
    return {
        "architecture": arch, "roof": collection("Ceiling and beams", arch), "exterior": collection("Street and steps", arch),
        "entrance": collection("01_Entrance"), "standard": collection("02_Standard_Poker"),
        "vip": collection("03_VIP_Poker"), "bar": collection("04_Bar"), "lounge": collection("05_Lounge"),
        "decor": collection("06_Decorations"), "light": collection("07_Lighting"),
        "camera": collection("08_Cameras"), "props": collection("09_Props"),
    }


def block_out(g):
    group = collection("Planning envelopes")
    clay = material("Clay / ordinary", (.10, .18, .16))
    timber = material("Clay / furniture", (.30, .17, .10))
    lounge = material("Clay / upholstery", (.18, .09, .05))
    for name, bounds, z, high, mat in [
        ("Ordinary table gauge", (-1.30, -.65, 1.30, .65), .58, .35, clay),
        ("VIP table gauge", (-1.83, 4.93, .97, 6.33), .58, .35, clay),
        ("Front worktop outline", plan.FRONT_BAR, .51, 1.02, timber),
        ("Rear worktop outline", plan.BACK_BAR, .51, 1.02, timber),
        ("Reception outline", plan.RECEPTION, .47, .94, timber),
        ("Waiting outline", plan.WAITING, .25, .50, lounge),
        ("Lounge long sofa gauge", (7.68, .01, 8.33, 2.48), .37, .74, lounge),
        ("Lounge coffee table gauge", (6.15, .28, 7.20, 1.33), .22, .44, timber),
        ("Lounge settee gauge", (5.30, 2.26, 7.07, 3.06), .37, .74, lounge),
    ]:
        rect(name, bounds, z, high, mat, group, .02)


def setup_views(g):
    cfg = {
        "entry": ((3.82, -2.88, 1.65), (1.74, 3.64, 1.25), 23),
        "facade": ((5.93, -5.20, 1.63), (3.84, -3.36, 1.90), 22),
        "overview": ((7.97, -2.80, 2.33), (1.36, 3.58, 1.18), 22),
        "plan": ((2.70, 2.275, 12), (2.70, 2.275, 0), 16.5),
        "standard": ((.12, -2.22, 1.50), (.04, .17, .90), 25),
        "vip": ((.11, 3.53, 1.53), (-.53, 5.98, 1.12), 24),
        "bar": ((5.71, 2.97, 1.58), (5.48, 6.96, 1.26), 29),
        "service": ((8.24, 6.63, 1.63), (4.88, 6.77, 1.10), 26),
        "lounge": ((4.09, .98, 1.58), (7.73, 1.20, 1.04), 27),
        "chips": ((.31, -.83, 1.19), (-.025, -.08, .78), 34),
        "bottles": ((6.22, 6.38, 1.59), (5.89, 7.63, 1.62), 40),
    }
    cams = {name: camera(name, at, aim, lens, g["camera"], name == "plan") for name, (at, aim, lens) in cfg.items()}
    for name, at, aim, color, power, size in [
        ("Street bounce", (2.34,-4.22,2.83), (2.65,1.65,.34), (.55,.69,1), 240, 4.7),
        ("Ceiling key / ordinary", (.20,-.13,3.28), (0,0,.2), (1,.83,.62), 315, 2.75),
        ("Reception warm accent", (5.8,-2.26,2.8), (5.8,-2.65,.6), (1,.68,.42), 145, 1.3),
        ("Public circulation ceiling wash", (2.91,2.35,3.25), (2.91,2.4,.1), (1,.78,.53), 245, 3.05),
        ("VIP key", (-.48,5.65,3.10), (-.42,5.60,.4), (1,.75,.49), 245, 2.3),
        ("Bar ceiling wash", (5.68,6.35,3.18), (5.63,6.9,.66), (1,.70,.39), 270, 3.7),
        ("Side window return", (8.21,1.39,2.54), (5.30,1.34,.4), (.68,.79,1), 155, 2.4),
        ("Lounge lamp ceiling return", (6.65,1.43,2.90), (7.65,1.6,.65), (1,.67,.41), 183, 2.40),
    ]:
        lamp = illuminate(name, at, aim, color, power, size, g["light"])
        lamp.visible_camera = False
        lamp.visible_transmission = False
        lamp.visible_glossy = False
    return cams


def configure_render(scene, resolution):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 22 if resolution <= 1200 else 48
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.refresh_devices()
        if any(device.type == "OPTIX" for device in prefs.devices):
            for device in prefs.devices:
                device.use = device.type == "OPTIX"
            scene.cycles.device = "GPU"
    except (TypeError, RuntimeError):
        pass
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 87
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = resolution
    scene.render.resolution_y = round(resolution * .60)


def render(scene, cams, views, stage, roof, exterior, resolution):
    for name in views:
        scene.camera = cams[name]
        top = name == "plan"
        roof.hide_render = exterior.hide_render = top
        scene.render.resolution_y = round(resolution * (.83 if top else .60))
        scene.render.filepath = str(ROOT / "previews" / f"{stage:02d}-{name}.jpg")
        bpy.ops.render.render(write_still=True)
    roof.hide_render = exterior.hide_render = False


def prepare_portable_paths():
    """Keep local directories out of packed texture records and the saved file browser."""
    # Blender's fixed-size path buffers can retain bytes after a shorter replacement.
    for image in bpy.data.images:
        for packed in image.packed_files:
            original = packed.filepath
            if not original or original.startswith("//"):
                continue
            relative = bpy.path.relpath(original, start=str(ROOT))
            packed.filepath = "/" * len(original.encode("utf-8"))
            packed.filepath = relative
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "FILE_BROWSER" and space.params:
                    space.params.directory = b"/" * len(space.params.directory)
                    space.params.directory = b"//"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", type=int, default=1)
    parser.add_argument("--views", default="plan,entry")
    parser.add_argument("--width", type=int, default=1024)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    plan.validate()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.world = bpy.data.worlds.new("Quiet overcast night")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.24,.31,.42,1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = .19
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = .25
    g, m = groups(), palette()
    texture(m["darkLeather"], ROOT / "library" / "brown_leather-nor_gl.jpg", "Normal", strength=.31)
    glazing = m["window"].node_tree.nodes.get("Principled BSDF")
    glazing.inputs["Specular IOR Level"].default_value = .08
    glazing.inputs["Roughness"].default_value = .23
    build_architecture(g, m)
    cams = setup_views(g)
    if args.stage == 1:
        block_out(g)
    else:
        from furniture import furnish
        furnish(args.stage, g, m)
    (ROOT / "previews").mkdir(exist_ok=True)
    configure_render(scene, args.width)
    scene.camera = cams["overview"]
    bpy.ops.file.pack_all()
    prepare_portable_paths()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "late_lamp.blend"))
    if args.views:
        render(scene, cams, args.views.split(","), args.stage, g["roof"], g["exterior"], args.width)


if __name__ == "__main__":
    main()
