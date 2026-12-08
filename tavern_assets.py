"""Build the tavern GLB and editable Blender scene in the project directory."""
import math
import random
from array import array
from collections import defaultdict
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


ROOT = Path(__file__).resolve().parent
MAPS = ROOT / 'assets' / 'tavern_materials'
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(135)
groups = defaultdict(list)


def material(name, color, roughness=0.65, metallic=0, glow=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    if not mat.node_tree:
        mat.use_nodes = True
    pbr = mat.node_tree.nodes.get('Principled BSDF')
    pbr.inputs['Base Color'].default_value = (*color, 1)
    pbr.inputs['Roughness'].default_value = roughness
    pbr.inputs['Metallic'].default_value = metallic
    if glow:
        pbr.inputs['Emission Color'].default_value = (*color, 1)
        pbr.inputs['Emission Strength'].default_value = glow
    return mat


def image_node(mat, filename, linear=False):
    nodes = mat.node_tree.nodes
    node = nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(str(MAPS / filename), check_existing=True)
    if linear:
        node.image.colorspace_settings.name = 'Non-Color'
    return node


def photographed_material(name, asset, roughness, bump, *, diffuse=True, rough_map=False, glow=0):
    mat = material(name, (1, 1, 1), roughness, glow=glow)
    pbr = mat.node_tree.nodes.get('Principled BSDF')
    links = mat.node_tree.links
    if diffuse:
        color = image_node(mat, asset + '_Diffuse.jpg')
        links.new(color.outputs['Color'], pbr.inputs['Base Color'])
    if bump:
        detail = image_node(mat, asset + '_nor_gl.jpg', linear=True)
        normal = mat.node_tree.nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value = bump
        links.new(detail.outputs['Color'], normal.inputs['Color'])
        links.new(normal.outputs['Normal'], pbr.inputs['Normal'])
    if rough_map:
        rough = image_node(mat, asset + '_Rough.jpg', linear=True)
        links.new(rough.outputs['Color'], pbr.inputs['Roughness'])
    return mat


walnut = material('Dark walnut', (0.14, 0.059, 0.029))
oak = material('Oiled walnut edges', (0.28, 0.136, 0.065), 0.43)
shadow = material('Dark recess', (0.047, 0.025, 0.017))
plaster = material('Smoked sage plaster', (0.072, 0.14, 0.14))
burgundy = material('Burgundy wool', (0.20, 0.042, 0.043))
sage = material('Woven sage', (0.15, 0.21, 0.17))
brass = material('Soft brass', (0.42, 0.25, 0.09), 0.34, 0.62)
linen = material('Amber linen', (0.84, 0.53, 0.27), 0.78, glow=0.58)
ivory = material('Ivory ceramic', (0.79, 0.66, 0.47), 0.47)
ear = material('Warm grey ceramic', (0.36, 0.25, 0.21), 0.50)
glass = material('Mottled door glass', (0.022, 0.059, 0.055), 0.38, glow=0.20)
rain = material('Window glass droplets', (0.19, 0.23, 0.23), 0.23, metallic=0.44)
green_bottle = material('Olive glass', (0.063, 0.126, 0.062), 0.18, metallic=.09)
amber_bottle = material('Amber glass', (0.31, 0.112, 0.029), 0.18, metallic=.07)
light_glass = material('Pale soda', (0.57, 0.78, 0.66), 0.20)
clear_glass = material('Clear thick crystal', (.97, .99, 1.0), .078)
crystal = clear_glass.node_tree.nodes.get('Principled BSDF')
crystal.inputs['Transmission Weight'].default_value = 1
crystal.inputs['IOR'].default_value = 1.46
crystal.inputs['Coat Weight'].default_value = .28
ice = material('Frosted ice', (.60, .77, .81), .21)
whisky = material('Amber whisky liquid', (.38, .113, .025), .14)
wine = material('Ruby wine liquid', (.24, .017, .034), .15)
beer = material('Honey ale liquid', (.63, .268, .061), .18)
foam = material('Ale and espresso foam', (.79, .53, .30), .46)
soda = material('Pale citrus liquid', (.54, .62, .25), .17)
cocktail = material('Red orange cocktail liquid', (.59, .082, .023), .13)
gin = material('Pale gin liquid', (.56, .69, .70), .18)
lime = material('Lime rind', (.25, .38, .075), .49)
orange = material('Orange peel', (.80, .31, .036), .57)
coffee_dark = material('Coffee surface', (.067, .027, .014), .21)
steel = material('Brushed bar steel', (.34, .33, .29), .25, metallic=.73)
bar_glow = material('Under-shelf amber', (.78, .36, .12), .45, glow=1.9)
floorboards = photographed_material('Oiled oak floor', 'wood_floor', .50, .30)
wood_finish = photographed_material('Tavern walnut', 'wood_table_worn', .46, .41, rough_map=True)
velvet = photographed_material('Wine-red velvet', 'velour_velvet', .82, .29)
wool = photographed_material('Wool weave', 'poly_wool_herringbone', .89, .24)
plaster_finish = photographed_material('Aged plaster', 'painted_plaster_wall', .78, .25)
shade = photographed_material('Woven lampshade', 'rough_linen', .78, .31, diffuse=False)
shade.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.59, .405, .225, 1)
shade.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value = (1.0, .53, .20, 1)
shade.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = .46
night = material('Night through the window', (.023, .035, .043), .30, glow=.85)
night_image = image_node(night, 'cobblestone_street_night.jpg')
night.node_tree.links.new(night_image.outputs['Color'], night.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'])
rug_wool = material('Burgundy rug yarn', (.35, .19, .145))
physical = {
    walnut: (wood_finish, (.72, .67, .59)),
    oak: (wood_finish, (1., .90, .76)),
    shadow: (wood_finish, (.31, .27, .23)),
    burgundy: (velvet, (.69, .44, .48)),
    sage: (wool, (.47, .61, .48)),
    rug_wool: (wool, (.41, .21, .16)),
    plaster: (plaster_finish, (.30, .46, .43)),
}


def register(obj, mat, group):
    obj.data.materials.append(mat)
    groups[group].append(obj)
    return obj


def box(name, at, size, mat, group='Room', radius=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if radius:
        mod = obj.modifiers.new('Rounded edges', 'BEVEL')
        mod.width = radius
        mod.segments = 3
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return register(obj, mat, group)


def cylinder(name, at, size, mat, group='Room', top=None):
    radius, depth = size
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=radius, radius2=radius if top is None else top, depth=depth, location=at)
    obj = bpy.context.object
    obj.name = name
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    return register(obj, mat, group)


def oval(name, at, axes, mat, group):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=at)
    obj = bpy.context.object
    obj.name = name
    obj.scale = axes
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return register(obj, mat, group)


def ring(name, at, radius, section, mat, group):
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=8, location=at, major_radius=radius, minor_radius=section)
    obj = bpy.context.object
    obj.name = name
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return register(obj, mat, group)


def turned_profile(name, at, profile, mat, group, segments=32):
    verts = [(radius * math.cos(i * math.tau / segments), radius * math.sin(i * math.tau / segments), z)
             for radius, z in profile for i in range(segments)]
    faces = []
    for k in range(len(profile) - 1):
        for i in range(segments):
            j = (i + 1) % segments
            row = k * segments
            faces.append((row + i, row + j, row + segments + j, row + segments + i))
    faces.append(tuple(range(segments - 1, -1, -1)))
    faces.append(tuple(range(len(verts) - segments, len(verts))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = at
    bpy.context.collection.objects.link(obj)
    for polygon in mesh.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    return register(obj, mat, group)


def text(value, at, size, mat, group='Backdrop', yaw=0):
    bpy.ops.object.text_add(location=at, rotation=(math.pi / 2, 0, yaw))
    obj = bpy.context.object
    obj.data.body = value
    obj.data.align_x = 'CENTER'
    obj.data.size = size
    obj.data.resolution_u = 3
    obj.data.extrude = 0.0008 if size > .03 else 0.0
    bpy.ops.object.convert(target='MESH')
    return register(bpy.context.object, mat, group)


# 桌心原点。南门留出 1.18 米实际墙洞，入口外侧仍有门槛和背景。
west, east, south, north = -5.05, 5.47, -4.25, 3.96
room_x, room_y = (west + east) / 2, (south + north) / 2
box('Oak plank floor', (room_x, room_y, -.028), (east - west + .15, north - south + .15, .05), floorboards)
box('Plaster ceiling', (room_x, room_y, 3.44), (east - west, north - south, .12), plaster, 'Backdrop')
for x in [-4.12, -2.35, -.57, 1.20, 2.97, 4.76]:
    box('Ceiling joist', (x, room_y, 3.31), (.16, north - south, .18), walnut, 'Backdrop', .012)

box('Rug', (0, 0, 0.001), (3.22, 2.32, 0.015), rug_wool, radius=0.007)
for center, size in [((0, 1.10), (3.11, .021)), ((0, -1.10), (3.11, .021)), ((1.55, 0), (.021, 2.20)), ((-1.55, 0), (.021, 2.20))]:
    box('Rug stitched border', (*center, 0.01), (*size, 0.003), brass)
for side in [-1, 1]:
    for i in range(33):
        x = (i - 16) * 0.091
        box('Rug fringe', (x, side * 1.185, 0.004), (.020, .049, .005), ear)

south_door = (.51, 1.69)
for y, inward, segments in [(north, -1, [(west, east)]), (south, 1, [(west, south_door[0]), (south_door[1], east)])]:
    for start, end in segments:
        middle, length = (start + end) / 2, end - start
        box('Plastered wall', (middle, y, 1.69), (length, .18, 3.38), plaster, 'Backdrop')
        box('Wall paneling', (middle, y + inward * .13, .41), (length, .12, .82), walnut, 'Backdrop')
        for z in [.065, .80, 2.97]:
            box('Wall rail', (middle, y + inward * .184, z), (length, .105, .064), oak, 'Backdrop', .008)
        for i in range(int(length / .59)):
            box('Wainscot stile', (start + .32 + i * .59, y + inward * .22, .45), (.047, .04, .66), oak, 'Backdrop')
box('Entrance lintel wall', (1.10, south, 2.78), (1.18, .18, 1.21), plaster, 'Backdrop')
for x, inward in [(west, 1), (east, -1)]:
    box('Plastered side wall', (x, room_y, 1.69), (.18, north - south, 3.38), plaster, 'Backdrop')
    box('Wall paneling', (x + inward * .13, room_y, .41), (.12, north - south - .2, .82), walnut, 'Backdrop')
    for z in [.065, .80, 2.97]:
        box('Wall rail', (x + inward * .184, room_y, z), (.105, north - south - .2, .064), oak, 'Backdrop', .008)
    for i in range(13):
        box('Wainscot stile', (x + inward * .22, south + .43 + i * .59, .45), (.04, .047, .66), oak, 'Backdrop')


def window(x, z, side=False):
    def xyz(u, w, v):
        return (x + u, w + north - 2.50, z + v) if not side else (west + 3.0 - w - .42, x + u, z + v)

    def part(name, u, w, v, width, depth, height, mat):
        dim = (width, depth, height) if not side else (depth, width, height)
        return box(name, xyz(u, w, v), dim, mat, 'Backdrop')
    part('Recessed frame', 0, 2.248, 0, 1.64, .15, 1.36, walnut)
    pane = bpy.data.meshes.new('Window night backplate')
    pane.from_pydata([xyz(u, 2.154, v) for u, v in [(-.741, -.599), (.741, -.599), (.741, .599), (-.741, .599)]], [], [(0, 1, 2, 3)])
    pane.update()
    uv = pane.uv_layers.new(name='UVMap')
    crop = [(.10, .34), (.90, .34), (.90, .82), (.10, .82)] if not side else [(.22, .20), (.85, .20), (.85, .64), (.22, .64)]
    for loop, value in zip(uv.data, crop):
        loop.uv = value
    pane_obj = bpy.data.objects.new('Recessed glass backplate', pane)
    bpy.context.collection.objects.link(pane_obj)
    register(pane_obj, night, 'Backdrop')
    for i in range(32):
        part('Fine rain streak', rng.uniform(-.73, .73), 2.143, rng.uniform(-.55, .56), rng.uniform(.0012, .0021), .002, rng.uniform(.018, .063), rain)
    for u in [-.74, 0, .74]:
        part('Window mullion', u, 2.105, 0, .038, .046, 1.22, walnut)
    for v in [-.59, 0, .59]:
        part('Window rail', 0, 2.102, v, 1.51, .046, .042, walnut)
    part('Window sill', 0, 2.08, -.64, 1.7, .25, .073, oak)
    for flip in [-1, 1]:
        verts, faces = [], []
        rows, cols = 26, 42
        for row in range(rows + 1):
            t = row / rows
            pinch = math.exp(-((t - .37) / .145) ** 2)
            for col in range(cols + 1):
                s = col / cols
                u = flip * (.666 + pinch * .069 + s * (.36 - pinch * .135))
                w = 1.995 + math.sin(s * math.tau * 5.2 + t * .75 * (1 - s)) * (.031 - pinch * .016)
                v = -.67 + t * 1.405 + math.sin(s * 27) * .015 * (1 - t) ** 5
                verts.append(xyz(u, w, v))
        for row in range(rows):
            for col in range(cols):
                i = row * (cols + 1) + col
                faces.append((i, i + 1, i + cols + 2, i + cols + 1) if flip == 1 else (i + 1, i, i + cols + 1, i + cols + 2))
        cloth = bpy.data.meshes.new('Curtain cloth')
        cloth.from_pydata(verts, [], faces)
        cloth.update()
        cloth.uv_layers.new(name='UVMap')
        obj = bpy.data.objects.new('Gathered velvet curtain', cloth)
        bpy.context.collection.objects.link(obj)
        register(obj, burgundy, 'Backdrop')
        for polygon in cloth.polygons:
            polygon.use_smooth = True
        part('Tie back', flip * .842, 1.94, -.155, .24, .036, .023, brass)
    part('Curtain rail', 0, 1.96, .75, 2.12, .05, .052, oak)


window(-3.58, 1.52)
window(-1.95, 1.49, side=True)
window(1.48, 1.49, side=True)

for x in south_door:
    box('Entrance oak jamb', (x, south + .045, 1.11), (.103, .23, 2.22), oak, 'Backdrop', .012)
box('Entrance oak head', (1.10, south + .045, 2.17), (1.26, .22, .12), oak, 'Backdrop', .012)
box('Entrance oak leaf', (1.10, south - .005, 1.06), (1.065, .112, 2.12), walnut, 'Backdrop', .02)
box('Entrance frosted light', (1.10, south + .056, 1.54), (.83, .025, .63), glass, 'Backdrop', .018)
for x in [.87, 1.10, 1.33]:
    box('Entrance window bar', (x, south + .074, 1.54), (.032, .027, .65), oak, 'Backdrop', .004)
box('Entrance brass threshold', (1.10, south + .11, .015), (1.15, .28, .022), brass, 'Backdrop', .007)
oval('Entrance handle', (1.48, south + .103, 1.05), (.033, .024, .033), brass, 'Backdrop')
box('Door mat', (1.10, -3.67, .009), (1.58, .71, .024), sage, 'Backdrop', .016)

back_wall_start = len(groups['Backdrop'])
box('Door frame', (.26, 2.29, 1.02), (.84, .12, 2.03), oak, 'Backdrop', .015)
box('Dark door', (.26, 2.206, 1.02), (.73, .084, 1.93), shadow, 'Backdrop', .016)
box('Door glass', (.26, 2.156, 1.34), (.48, .018, .89), glass, 'Backdrop', .009)
for z in [1.06, 1.28, 1.50, 1.72]:
    box('Door mullion', (.26, 2.14, z), (.51, .023, .023), walnut, 'Backdrop')
oval('Door handle', (.54, 2.115, .88), (.034, .029, .034), brass, 'Backdrop')

box('Back bar cabinet', (1.78, 2.17, .53), (1.88, .38, .93), walnut, 'Backdrop', .035)
box('Back bar worktop', (1.78, 2.11, 1.00), (1.96, .58, .073), oak, 'Backdrop', .026)
for i in range(4):
    x = 1.12 + .44 * i
    box('Bar cupboard panel', (x, 1.971, .53), (.36, .035, .62), shadow, 'Backdrop', .02)
    box('Cupboard handle', (x, 1.94, .73), (.12, .039, .025), brass, 'Backdrop', .008)
for z in [1.39, 1.85]:
    box('Bottle shelf', (1.82, 2.24, z), (1.78, .36, .05), oak, 'Backdrop', .012)
    for i in range(10):
        x = 1.02 + .164 * i + rng.uniform(-.02, .02)
        h = rng.uniform(.108, .228)
        mat = rng.choice([green_bottle, amber_bottle])
        y = 2.15 + rng.uniform(-.018, .050)
        width = rng.uniform(.030, .052)
        neck = width * rng.uniform(.30, .50)
        turned_profile('Glass bottle', (x, y, z + .025), [
            (width * .83, 0), (width, .010), (width, h * .65),
            (width * .91, h * .74), (neck * 1.08, h * .83), (neck, h), (neck * 1.22, h + .008),
        ], mat, 'Backdrop')
        cylinder('Bottle closure', (x, y, z + h + .036), (neck * 1.04, .010), shadow if i % 3 else brass, 'Backdrop')
        cylinder('Paper bottle label', (x, y, z + .060 + h * .10), (width + .001, h * .25), ivory if i % 3 else burgundy, 'Backdrop')
text('LATE HOURS', (1.76, 2.367, 2.12), .127, linen)

box('Side table cabinet', (-4.16, -.24, .34), (.50, .47, .68), walnut, radius=.025)
box('Side table top', (-4.16, -.24, .71), (.58, .53, .071), oak, radius=.035)
for i in range(3):
    pos = (-4.30 + .105 * i, -.15, .77)
    cylinder('Sugar jar', pos, (.043, .077), light_glass)
    cylinder('Jar lid', (pos[0], pos[1], .824), (.043, .021), brass)

for x, z, width in [(-.49, 1.58, .32), (-.39, 2.09, .37), (-2.58, 1.40, .38)]:
    box('Photograph frame', (x, 2.278, z), (width, .081, .28), oak, 'Backdrop', .009)
    box('Photograph mat', (x, 2.227, z), (width * .84, .021, .223), ivory, 'Backdrop')
    box('Night photograph', (x, 2.211, z), (width * .66, .013, .15), shadow, 'Backdrop')
    for k in range(4):
        box('Silhouette in photograph', (x + (k - 1.5) * .045, 2.196, z - .01), (.024, .01, .075), ear, 'Backdrop', .004)
for obj in groups['Backdrop'][back_wall_start:]:
    obj.location.y += north - 2.50


def lamp(x, y, base, group='Room'):
    cylinder('Lamp base', (x, y, base + .023), (.115, .041), brass, group)
    cylinder('Lamp stalk', (x, y, base + .152), (.018, .23), brass, group)
    cylinder('Linen lampshade', (x, y, base + .345), (.143, .19), shade, group, .085)
    ring('Shade piping', (x, y, base + .252), .141, .0044, brass, group)
    ring('Shade piping', (x, y, base + .438), .085, .0032, oak, group)


lamp(-4.22, -.32, .745)
lamp(2.54, 2.05 + north - 2.50, 1.04, 'Backdrop')
for x, y, back in [(-3.65, 2.29, 1), (-1.33, -3.75, -1)]:
    box('Bench seat', (x, y, .48), (.77, .42, .13), burgundy, radius=.035)
    box('Bench back', (x, y + back * .25, .75), (.78, .13, .40), burgundy, radius=.032)
    box('Bench frame', (x, y, .29), (.71, .36, .28), walnut, radius=.02)
    oval('Cushion', (x - .18, y + back * .11, .635), (.16, .11, .13), sage, 'Room').rotation_euler.y = .23

for x, y in [(-3.66, 1.54), (-3.66, -2.06)]:
    cylinder('Bistro table foot', (x, y, .060), (.29, .10), shadow)
    cylinder('Turned bistro base', (x, y, .391), (.098, .67), walnut, top=.064)
    cylinder('Round oak bistro top', (x, y, .749), (.455, .055), oak)
    cylinder('Candle saucer', (x + .11, y + .13, .787), (.065, .014), brass)
    cylinder('Candle in hurricane glass', (x + .11, y + .13, .828), (.052, .075), light_glass)
    oval('Candle flame', (x + .11, y + .13, .876), (.012, .012, .025), bar_glow, 'Room')
    cylinder('Leather coaster for two', (x - .20, y - .10, .781), (.061, .007), burgundy)
    cylinder('Leather coaster for two', (x + .21, y - .10, .781), (.061, .007), burgundy)

box('Coat rail', (-.54, -4.014, 1.67), (1.13, .08, .125), oak, radius=.015)
for x in [-.93, -.63, -.33, -.03]:
    oval('Brass coat peg', (x, -3.938, 1.67), (.045, .06, .035), brass, 'Room')
box('Entry console', (-.25, -3.88, .36), (.66, .33, .71), walnut, radius=.024)
box('Entry console ledge', (-.25, -3.88, .75), (.73, .39, .065), oak, radius=.019)
lamp(-.25, -3.86, .78)

# 客人面向东墙。服务侧在吧台与东墙之间。
bar = 'FrontBar'
box('Counter cabinet', (2.41, .17, .49), (.54, 2.32, .98), walnut, bar, .025)
box('Counter solid worktop', (2.37, .17, 1.013), (.71, 2.49, .085), oak, bar, .023)
box('Counter shadow line', (2.01, .17, .948), (.025, 2.42, .022), shadow, bar, .007)
box('Counter kick plate', (2.115, .17, .099), (.12, 2.32, .16), oak, bar, .017)
for i in range(34):
    y = -0.93 + i * .067
    box('Fluted walnut bar front', (2.126, y, .505), (.065, .048, .696), oak, bar, .015)
rail = cylinder('Solid brass foot rail', (2.018, .17, .198), (.018, 2.23), brass, bar)
rail.rotation_euler.x = math.pi / 2
for y in [-.81, .17, 1.15]:
    cylinder('Brass rail bracket', (2.062, y, .197), (.014, .105), brass, bar).rotation_euler.y = math.pi / 2
for y in [-1.00, 1.10]:
    for dy in [-.143, .143]:
        for dx in [-.12, .12]:
            box('Angled stool leg', (1.80 + dx, y + dy, .332), (.041, .042, .645), walnut, bar, .008).rotation_euler.y = dx * .48
    ring('Bar stool foot ring', (1.80, y, .213), .168, .011, brass, bar)
    cylinder('Bar stool timber seat', (1.80, y, .645), (.19, .052), oak, bar)
    oval('Bar stool velvet pad', (1.80, y, .679), (.177, .177, .052), burgundy, bar)

box('Service-side cabinet', (3.38, .17, .492), (.39, 2.34, .985), walnut, bar, .019)
box('Service-side worktop', (3.33, .17, .997), (.51, 2.38, .068), oak, bar, .016)
for y in [-.75, -.32, .11, .54, .97]:
    box('Service drawer face', (3.169, y, .785), (.027, .385, .184), oak, bar, .013)
    box('Service drawer pull', (3.134, y, .791), (.031, .085, .016), brass, bar, .006)
for y in [-1.022, 1.362]:
    box('Bar shelf upright', (3.39, y, 1.81), (.32, .043, 1.36), oak, bar, .008)
box('Dark stained bottle cabinet back', (3.482, .17, 1.765), (.045, 2.37, 1.43), shadow, bar, .007)
for y in [-.42, .17, .77]:
    box('Bottle cabinet rear stile', (3.453, y, 1.765), (.024, .032, 1.41), walnut, bar, .006)
for z in [1.41, 1.81, 2.225]:
    box('Bottle shelf with lip', (3.373, .17, z), (.35, 2.36, .065), oak, bar, .011)
    box('Warm light under shelf', (3.273, .17, z - .036), (.027, 2.22, .009), bar_glow, bar)
    for i in range(10):
        y = -.80 + i * .20 + rng.uniform(-.026, .026)
        h = rng.uniform(.17, .295)
        width = rng.uniform(.038, .059)
        neck = width * .37
        x = 3.32 + rng.uniform(-.075, .064)
        mat = [green_bottle, amber_bottle, glass][i % 3]
        turned_profile('Spirit bottle', (x, y, z + .038), [(width*.8, 0), (width, .012), (width, h*.65),
            (width*.88, h*.75), (neck, h*.87), (neck, h), (neck*1.16, h+.014)], mat, bar)
        cylinder('Brass or cork closure', (x, y, z + .054 + h), (neck*1.07, .012), brass if i % 2 else ear, bar)
        cylinder('Paper label', (x, y, z + .100), (width + .0012, h * .23), ivory, bar)
        text(['MALT', 'GIN', 'RYE', 'AMARO', 'ALE', 'VERM', 'DRY', 'PORT', 'RUM', 'BITTER'][i],
             (x - width - .002, y, z + .098), .016, shadow, bar, yaw=-math.pi / 2)

box('Espresso machine', (3.292, .94, 1.17), (.43, .43, .29), steel, bar, .035)
box('Espresso tray and drip grid', (3.066, .94, 1.048), (.132, .37, .024), brass, bar, .005)
for y in [.847, 1.024]:
    cylinder('Espresso group head', (3.077, y, 1.145), (.037, .031), steel, bar)
    cylinder('Porcelain espresso cup', (3.069, y, 1.318), (.037, .058), ivory, bar, .044)
box('Service rubber mat', (2.37, -.68, 1.059), (.431, .48, .008), shadow, bar, .008)
cylinder('Brushed shaker', (2.38, -.76, 1.143), (.042, .158), steel, bar, .035)
cylinder('Shaker cap', (2.38, -.76, 1.235), (.027, .027), brass, bar, .025)
box('Guest menu stand', (2.39, .99, 1.134), (.035, .23, .15), oak, bar, .009).rotation_euler.y = -.17
box('Menu card', (2.369, .99, 1.138), (.006, .192, .11), ivory, bar, .001).rotation_euler.y = -.17
for i in range(5):
    box('Fine print on the menu', (2.363, .986, 1.174 - .014 * i), (.003, .115 - (i % 2) * .021, .0018), ear, bar)

# 一把原点位于地面的酒馆木椅。按当前座位数布置其 Blender 资产实例。
chair = 'HouseChair'
box('Chair seat frame', (0, 0, .432), (.448, .420, .060), oak, chair, .025)
oval('Tuftless tapered upholstered seat', (0, .005, .469), (.229, .212, .060), burgundy, chair)
for sx in [-1, 1]:
    for sy in [-1, 1]:
        leg = box('Tapered walnut chair leg', (sx * .175, sy * .163, .211), (.049, .049, .420), walnut, chair, .010)
        leg.rotation_euler = (sy * .089, -sx * .082, 0)
    box('Chair side stretcher', (sx*.190, 0, .186), (.034, .324, .038), oak, chair, .008)
    post = box('Curved back upright', (sx*.177, -.202, .678), (.05, .048, .502), oak, chair, .021)
    post.rotation_euler.x = .12
box('Chair top rail', (0, -.236, .916), (.449, .065, .077), oak, chair, .032)
box('Chair back lower rail', (0, -.204, .656), (.366, .045, .046), oak, chair, .015)
back_pad = oval('Deep wine velvet back pad', (0, -.203, .788), (.184, .042, .129), burgundy, chair)
back_pad.rotation_euler.x = .105
bpy.context.view_layer.update()
for x, y, angle in [(-3.67, .81, 0), (-3.65, -2.80, -.06), (-3.66, -1.35, math.pi - .12)]:
    placement = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(angle, 4, 'Z')
    for original in groups[chair]:
        copy = original.copy()
        copy.name = 'Guest seating ' + original.name
        bpy.context.collection.objects.link(copy)
        copy.matrix_world = placement @ original.matrix_world
        groups['Room'].append(copy)

woven_verts, woven_faces = [], []
columns, rows = 18, 20
for row in range(rows + 1):
    for col in range(columns + 1):
        x = -3.79 + col * .020
        y = 2.29 - row * .014
        drop = max(0, row - 15) * .036
        woven_verts.append((x, y, .553 - drop + math.sin(col * .64) * (.004 + drop * .022)))
for row in range(rows):
    for col in range(columns):
        corner = row * (columns + 1) + col
        woven_faces.append((corner, corner + columns + 1, corner + columns + 2, corner + 1))
cloth = bpy.data.meshes.new('Draped wool throw')
cloth.from_pydata(woven_verts, [], woven_faces)
cloth.update()
throw = bpy.data.objects.new('Checked throw', cloth)
bpy.context.collection.objects.link(throw)
register(throw, ear, 'Room')
for mat in [sage, ivory, burgundy]:
    cloth.materials.append(mat)
for polygon in cloth.polygons:
    row, col = divmod(polygon.index, columns)
    polygon.material_index = 2 if col % 6 == 4 or row % 6 == 4 else ((col // 3 + row // 3) % 2) * 2 + 1

rabbit = 'Rabbit'
cylinder('Wool mat', (0, 0, .008), (.127, .016), sage, rabbit)
box('Woven pad', (0, 0, .019), (.242, .167, .025), burgundy, rabbit, .012)
for i in range(6):
    box('Woven pad stripe', (0, (i - 2.5) * .026, .032), (.226, .010, .001), ear, rabbit)
oval('Rabbit haunch', (-.040, .007, .096), (.111, .076, .069), ivory, rabbit)
oval('Rabbit tail', (-.144, .008, .094), (.041, .046, .038), ear, rabbit)
oval('Rabbit head', (.066, .007, .131), (.074, .066, .072), ivory, rabbit)
for side in [-1, 1]:
    group = 'EarNear' if side < 0 else 'EarFar'
    oval('Drooping ear', (.038, side * .056, .141), (.033, .019, .070), ear, group).rotation_euler.y = .29
    oval('Front paw', (.093, side * .038, .053), (.055, .032, .024), ivory, rabbit)
    oval('Rabbit eye', (.095, side * .061, .148), (.010, .006, .011), shadow, rabbit)
oval('Rabbit nose', (.136, 0, .113), (.014, .013, .010), ear, rabbit)

cylinder('Drink cork coaster', (0, 0, .003), (.072, .008), oak, 'Coaster')
turned_profile('Ceramic cup', (0, 0, 0), [(0.032, .009), (.040, .013), (.044, .023), (.050, .088),
    (.052, .103), (.048, .108), (.045, .104), (.042, .058), (.036, .023)], ivory, 'Coffee')
cylinder('Coffee surface', (0, 0, .096), (.046, .003), coffee_dark, 'Coffee')
ring('Crema at the coffee meniscus', (0, 0, .097), .043, .0015, foam, 'Coffee')
ring('Coffee cup rim', (0, 0, .106), .048, .005, ivory, 'Coffee')
ring('Coffee cup handle', (.052, 0, .060), .028, .009, ivory, 'Coffee').rotation_euler.x = math.pi / 2


def drinking_glass(group, base, inner, contents, liquid):
    turned_profile('Glass walls and solid foot', (0, 0, 0), base + list(reversed(inner)), clear_glass, group, 48)
    rim, height = inner[-1]
    rim_outer = base[-1][0]
    lip_color = material(group + ' rim highlights', (.84, .85, .80), .18, metallic=.21)
    ring('Polished lip', (0, 0, height), (rim + rim_outer) / 2, .0008, lip_color, group)
    if contents:
        turned_profile('Liquid body and meniscus', (0, 0, 0), contents, liquid, group, 48)


def add_ice(group, height, large=False):
    for x, y, z in [(-.012, -.009, height), (.016, .016, height+.006)]:
        size = .028 if large else .023
        cube = box('Rounded ice cube', (x, y, z), (size, size * .94, size * 1.02), ice, group, .0046)
        cube.rotation_euler = (rng.uniform(-.38, .40), rng.uniform(-.28, .28), rng.uniform(-1.1, 1.1))


def citrus(group, z, garnish):
    outer = cylinder('Citrus rind', (.036, .011, z), (.026, .004), garnish, group)
    outer.rotation_euler.y = .9
    inner = cylinder('Citrus pulp', (.034, .011, z+.0008), (.0215, .0042), foam if garnish == orange else soda, group)
    inner.rotation_euler.y = .9


tumbler_outer = [(.034, .005), (.040, .010), (.044, .022), (.046, .090), (.0458, .103)]
tumbler_inner = [(.034, .018), (.039, .025), (.0424, .092), (.0438, .103)]
drinking_glass('Whisky', tumbler_outer, tumbler_inner, [(.034, .019), (.0384, .029), (.0407, .058), (.0408, .060)], whisky)
add_ice('Whisky', .059, large=True)
citrus('Whisky', .066, orange)
drinking_glass('Negroni', tumbler_outer, tumbler_inner, [(.034, .019), (.0382, .029), (.041, .073), (.0413, .075)], cocktail)
add_ice('Negroni', .069)
citrus('Negroni', .101, orange)

wine_outer = [(.037, .005), (.046, .008), (.045, .013), (.009, .019), (.0065, .027), (.0065, .092), (.020, .104),
              (.043, .125), (.057, .157), (.056, .188), (.047, .226)]
wine_inner = [(.022, .114), (.0405, .130), (.054, .158), (.0533, .188), (.045, .226)]
drinking_glass('Wine', wine_outer, wine_inner, [(.023, .115), (.0398, .130), (.0525, .155), (.0531, .169), (.0536, .171)], wine)

ale_outer = [(.037, .005), (.042, .011), (.043, .025), (.049, .089), (.054, .174), (.052, .183)]
ale_inner = [(.037, .018), (.0393, .029), (.046, .090), (.0515, .169), (.050, .183)]
drinking_glass('Ale', ale_outer, ale_inner, [(.0365, .019), (.039, .03), (.0451, .090), (.0492, .146), (.0499, .153)], beer)
turned_profile('Continuous head of ale', (0, 0, 0), [(.0495, .149), (.0501, .157), (.0511, .169), (.046, .174)], foam, 'Ale')
for i in range(10):
    a = i * 2.399
    r = rng.uniform(.012, .036)
    oval('Small bubbles in ale head', (r * math.cos(a), r * math.sin(a), .174), (.004, .004, rng.uniform(.001, .003)), foam, 'Ale')

high_outer = [(.028, .005), (.035, .012), (.038, .022), (.041, .128), (.0405, .157)]
high_inner = [(.029, .018), (.034, .026), (.0385, .128), (.0387, .157)]
for group, liquid, garnish in [('Gin', gin, lime), ('Tonic', soda, orange)]:
    drinking_glass(group, high_outer, high_inner, [(.029, .021), (.0337, .028), (.0374, .120), (.0379, .124)], liquid)
    add_ice(group, .121)
    citrus(group, .151, garnish)
    for i in range(12):
        angle = i * 2.399
        z = rng.uniform(.047, .112)
        radius = .031 + (z - .047) * .053
        size = rng.uniform(.0015, .0030)
        oval('Carbonation microbubble', (math.cos(angle) * radius, math.sin(angle) * radius, z), (size, size, size), ice, group)

# 空杯陈列区与实际点单使用相同的玻璃材质。
bar_demo = turned_profile('Empty display goblet', (2.36, .73, 1.058), wine_outer + list(reversed(wine_inner)), clear_glass, bar, 48)

for obj in groups[bar]:
    obj.location.x += .65 if obj.location.x < 2.9 else 1.525

front_top = bpy.data.objects['Counter solid worktop']
rear_top = bpy.data.objects['Service-side worktop']
aisle = (rear_top.location.x - rear_top.dimensions.x / 2) - (front_top.location.x + front_top.dimensions.x / 2)
assert aisle >= 1.10 and aisle - .35 >= .60, f'服务通道净距不足：{aisle:.3f} m'
print(f'服务通道最近台面边 {aisle:.3f} m；抽屉打开 0.35 m 后余 {aisle - .35:.3f} m')

# 备货与清洗位放在东墙，和吧台后柜组成一条工作线。
box('Stock and glass cupboard', (4.94, 2.71, 1.04), (.66, 1.01, 2.06), walnut, 'Backdrop', .026)
for y in [2.49, 2.94]:
    box('Framed stock cupboard leaf', (4.585, y, 1.23), (.08, .42, 1.47), oak, 'Backdrop', .014)
    oval('Stock cupboard brass pull', (4.52, y + .12, 1.15), (.022, .028, .04), brass, 'Backdrop')
box('Wash cabinet', (4.94, -1.63, .431), (.55, .76, .86), walnut, 'Backdrop', .022)
box('Wash tray basin bottom', (4.92, -1.63, .883), (.41, .53, .024), steel, 'Backdrop', .01)
for y in [-1.905, -1.355]:
    box('Wash tray basin lip', (4.92, y, .943), (.46, .035, .122), steel, 'Backdrop', .007)
for x in [4.697, 5.143]:
    box('Wash tray basin lip', (x, -1.63, .943), (.035, .55, .122), steel, 'Backdrop', .007)
cylinder('Brass tap stem', (5.10, -1.65, 1.077), (.022, .27), brass, 'Backdrop')
cylinder('Brass tap spout', (5.04, -1.65, 1.21), (.019, .135), brass, 'Backdrop').rotation_euler.y = math.pi / 2

for x, y in [(-3.66, 1.54), (-3.66, -2.06), (3.55, .16)]:
    cylinder('Pendant drop rod', (x, y, 2.99), (.015, .66), brass, 'Backdrop')
    cylinder('Warm pendant globe', (x, y, 2.65), (.132, .065), bar_glow, 'Backdrop')
    cylinder('Brass pendant hood', (x, y, 2.711), (.182, .088), brass, 'Backdrop', .062)


def merge_group(name, objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    mesh = objects[0]
    bpy.context.view_layer.objects.active = mesh
    if len(objects) > 1:
        bpy.ops.object.join()
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    mesh.name = name
    return mesh


def bake_room_colors(obj):
    mesh = obj.data
    materials = list(mesh.materials)
    painted = material('Tavern painted surfaces', (1, 1, 1), 0.77)
    colors = mesh.color_attributes.new(name='Tavern colors', type='FLOAT_COLOR', domain='CORNER')
    uv = mesh.uv_layers.active or mesh.uv_layers.new(name='UVMap')
    colors_data = array('f', [1.0] * (4 * len(mesh.loops)))
    special = {brass, linen, glass, rain, floorboards, shade, night, steel, bar_glow, clear_glass}
    def target_for(mat):
        return physical[mat][0] if mat in physical else (mat if mat in special else painted)
    slots = list(dict.fromkeys(target_for(mat) for mat in materials))
    assignments = []
    for polygon in mesh.polygons:
        mat = materials[polygon.material_index]
        target = target_for(mat)
        assignments.append(slots.index(target))
        if target == painted:
            color = array('f', mat.diffuse_color)
        else:
            color = array('f', (*physical[mat][1], 1)) if mat in physical else None
        for i in polygon.loop_indices:
            if color is not None:
                colors_data[i * 4:i * 4 + 4] = color
            if mat in physical or target == floorboards:
                x, y, z = mesh.vertices[mesh.loops[i].vertex_index].co
                axis = polygon.normal
                if abs(axis.z) > .65:
                    u, v = x, y
                elif abs(axis.y) > abs(axis.x):
                    u, v = x, z
                else:
                    u, v = y, z
                scale = {wood_finish: 1.15, wool: .48, velvet: .33, plaster_finish: 1.8, floorboards: 2.15}[target]
                uv.data[i].uv = (u / scale, v / scale)
    colors.data.foreach_set('color', colors_data)
    mesh.materials.clear()
    for mat in slots:
        mesh.materials.append(mat)
    for polygon, slot in zip(mesh.polygons, assignments):
        polygon.material_index = slot


groups['Backdrop'].extend(groups.pop('Room'))
for name, objects in groups.items():
    obj = merge_group(name, objects)
    if name in {'Backdrop', 'FrontBar', 'HouseChair'}:
        bake_room_colors(obj)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'assets' / 'tavern.glb'), export_format='GLB',
                         use_selection=True, export_vertex_color='ACTIVE', export_cameras=False,
                         export_lights=False, export_animations=False)

table_asset = ROOT / 'assets' / 'table.glb'
if table_asset.is_file():
    bpy.ops.import_scene.gltf(filepath=str(table_asset))
    for obj in bpy.context.selected_objects:
        if obj.type == 'MESH' and any(mat.name == 'LedGlow' for mat in obj.data.materials):
            obj.hide_set(True)

for name in ['Rabbit', 'EarNear', 'EarFar']:
    bpy.data.objects[name].location = (1.27, -.82, .72)
for name in ['Coaster', 'Coffee']:
    bpy.data.objects[name].location = (-.52, -.60, .76)
for name in ['Whisky', 'Wine', 'Ale', 'Negroni', 'Gin', 'Tonic']:
    bpy.data.objects[name].hide_set(True)
chair_model = bpy.data.objects['HouseChair']
for i in range(6):
    angle = math.radians(270 - i * 60)
    item = chair_model if i == 0 else chair_model.copy()
    if i:
        bpy.context.collection.objects.link(item)
    item.location = (math.cos(angle) * 1.47, math.sin(angle) * 1.15, 0)
    item.rotation_euler.z = angle + math.pi / 2
for name, location, energy, color, size in [
    ('Ceiling light', (0, .3, 3.1), 530, (1.0, .79, .58), 3.5),
    ('Bar lamps', (3.95, .18, 2.5), 190, (1.0, .64, .34), 2.1),
    ('Guest pendants', (-3.7, -.15, 2.59), 190, (1.0, .61, .32), 3.2),
    ('Night window', (-1.8, 2.0, 1.7), 90, (.44, .69, 1.0), 1.8),
]:
    bpy.ops.object.light_add(type='AREA', location=location)
    obj = bpy.context.object
    obj.name = name
    obj.data.energy = energy
    obj.data.color = color
    obj.data.shape = 'DISK'
    obj.data.size = size
bpy.ops.object.camera_add(location=(1.8, -3.5, 2.35))
cam = bpy.context.object
cam.rotation_euler = (Vector((0.0, .68, .94)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 30
bpy.context.scene.camera = cam
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'tavern_scene.blend'))
