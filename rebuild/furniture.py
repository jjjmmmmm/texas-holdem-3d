"""Custom poker furniture and region dispatch. All furnishings have real geometry."""
import math
from pathlib import Path
import bpy
from mathutils import Matrix, Vector

import layout as plan
from studio import (
    ROOT, LIBRARY, OLD_TEXTURES, assign, box, collection, illuminate, lathe, material, mesh, pipe, rect, text, texture,
)

TAU = math.tau
FELT_HEIGHT = .762
TABLES = {"standard": (2.60, 1.30, .112), "vip": (2.80, 1.40, .124)}


def empty(name, group, location=(0, 0, 0)):
    obj = assign(bpy.data.objects.new(name, None), group)
    obj.empty_display_size = .14
    obj.location = location
    return obj


def parent_new(group, existing, root):
    for obj in group.objects:
        if obj not in existing and obj != root and not obj.parent:
            obj.parent = root


def stadium(length, width, inset=0):
    radius, straight = width / 2 - inset, (length-width) / 2
    sides = []
    for side in [1, -1]:
        for i in range(41):
            a = -math.pi / 2 + i * math.pi / 40 + (0 if side == 1 else math.pi)
            sides.append((side * straight + radius * math.cos(a), radius * math.sin(a)))
    return sides


def table_profile(name, length, width, cross_section, mat, group, *, close_loop=False):
    boundaries = [stadium(length, width, inset) for inset, _ in cross_section]
    count = len(boundaries[0])
    vertices = [(x,y,z) for coords, (_,z) in zip(boundaries, cross_section) for x,y in coords]
    faces = []
    if not close_loop:
        faces.append(tuple(reversed(range(count))))
    for k in range(len(cross_section) if close_loop else len(cross_section)-1):
        lo, hi = k*count, ((k+1) % len(cross_section))*count
        faces.extend((lo+i, lo+(i+1)%count, hi+(i+1)%count, hi+i) for i in range(count))
    if not close_loop:
        faces.append(tuple(range(len(vertices)-count,len(vertices))))
    obj = mesh(name, vertices, faces, mat, group)
    uv = obj.data.uv_layers.new()
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
        for loop in face.loop_indices:
            x, y, _ = vertices[obj.data.loops[loop].vertex_index]
            uv.data[loop].uv = (x / .96, y / .96)
    return obj


def boolean_hole(obj, cutter):
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new("Machined recess", "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.solver = "EXACT"
    modifier.object = cutter
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(cutter, do_unlink=True)


def make_poker_table(kind, coords, group, m):
    old = set(group.objects)
    deluxe = kind == "vip"
    length, width, trim = TABLES[kind]
    root = empty("VipTable" if deluxe else "StandardTable", group, (*coords, 0))
    felt = material("VIP bottle-green worsted" if deluxe else "Bottle-green worsted", (.02,.11,.075), .84)
    felt.node_tree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = .11
    texture(felt, LIBRARY / ("vip-baize-cloth.jpg" if deluxe else "baize-cloth.jpg"), "Base Color")
    texture(felt, OLD_TEXTURES / "poly_wool_herringbone_nor_gl.jpg", "Normal", strength=.25)
    gold = material("Muted old-gold cloth printing", (.48,.36,.17) if deluxe else (.42,.43,.31), .91)
    table_profile("Solid walnut apron", length, width, [(.045,.585),(.018,.606),(.004,.650),(.008,.682),(.035,.713)], m["walnut"], group)
    table_profile("Apron inlay", length, width, [(.015,.646),(.009,.650),(.009,.657),(.015,.663)], m["brass"], group, close_loop=True)
    table_profile("Cushioned baize surface", length, width, [(trim+.08,.716),(trim,.735),(trim-.004,FELT_HEIGHT)], felt, group)
    rail = table_profile("Tailored player elbow rail", length, width, [
        (.011,.674),(.001,.699),(0,.738),(.006,.775),(.024,.802),(trim-.027,.804),(trim-.009,.787),
        (trim,.773),(trim,.747),(trim-.014,.718),(trim-.026,.698),
    ], m["leather" if deluxe else "darkLeather"], group, close_loop=True)
    for y in [-1, 1]:
        for x in [-.52, .52]:
            pos = (x, y * (width / 2 - trim / 2), 0)
            cutter = lathe("Cutter", pos, [(.045,.696),(.045,.825)], None, group)
            boolean_hole(rail, cutter)
            lathe("Spun-metal cup socket and rolled edge", pos, [
                (.036,.696),(.040,.701),(.043,.791),(.050,.797),(.050,.803),
                (.044,.806),(.039,.803),(.036,.713),(.031,.709),
            ], m["brass" if deluxe else "steel"], group)
    for offset, z in [(trim-.019,.794),(.019,.797)]:
        line = stadium(length,width,offset)
        pipe("Leather welt bead", [(x,y,z) for x,y in line+[line[0]]], .0028, m["leather"], group)
    line = stadium(length, width, trim + .090)
    pipe("Printed betting line", [(x,y,FELT_HEIGHT+.001) for x,y in line+[line[0]]], .00125, gold, group)
    text("Cloth brand", "LATE LAMP", (0, .085, FELT_HEIGHT+.0002), .102, gold, group, relief=0)
    text("Cloth subtitle", "PRIVATE RESERVE" if deluxe else "HOLD'EM ROOM", (0, -.030, FELT_HEIGHT+.0002), .039, gold, group, relief=0)
    for x in [-.74,.74]:
        lathe("Turned solid timber column", (x,0,0), [
            (.158,.058),(.185,.089),(.180,.105),(.150,.138),(.118,.149),(.107,.198),
            (.114,.241),(.118,.312),(.102,.365),(.108,.431),(.146,.478),(.155,.550),(.148,.578),(.181,.597),
        ], m["walnut"], group)
        box("Trestle floor beam", (x,0,.078), (.29,.790,.122), m["walnut"], group, .045, grain_along_z=False)
        for y in [-.333,.333]:
            lathe("Rubber floor shoe", (x,y,0), [(.069,0),(.069,.026),(.056,.038)], m["metal"], group)
        lathe("Column top collar", (x,0,0), [(.148,.523),(.153,.529),(.153,.551),(.145,.556)], m["brass" if deluxe else "metal"], group)
    box("Longitudinal under-table stretch rail", (0,0,.252), (1.60,.124,.123), m["walnut"], group, .025)
    parent_new(group, old, root)
    root["felt_top_z"] = FELT_HEIGHT
    root["felt_radius"] = width / 2 - trim
    root["felt_half_len"] = (length - width) / 2
    root["rail_width"] = trim
    return root


def chair_template(kind, group, m):
    old = set(group.objects)
    deluxe = kind == "vip"
    w, back_h = (.565, .56) if deluxe else (.508, .48)
    leather = m["leather" if deluxe else "darkLeather"]
    root = empty("VipChair" if deluxe else "StandardChair", group)
    for x in [-.177,.177]:
        for y in [-.163,.162]:
            lean = .027 if x > 0 else -.027
            spread = .037 if y > 0 else -.044
            pipe("Tapered hardwood chair leg", [(x+lean,y+spread,.014),(x+.6*lean,y+.6*spread,.155),(x,y,.445)], .026, m["walnut"], group)
            lathe("Brass glide", (x+lean,y+spread,.002), [(.027,0),(.028,.015),(.026,.035)], m["brass"], group)
        pipe("Side stretcher", [(x+.012,-.198,.214),(x,.188,.236)], .013, m["walnut"], group)
        pipe("Back upright", [(x,-.176,.385),(x,-.255,.644),(x,-.315,.851)], .025, m["walnut"], group)
    lathe("Curved seat frame", (0,.019,0), [
        (.87,.373),(.96,.383),(1,.406),(1,.433),(.95,.449),
    ], m["walnut"], group, scale=(w/2.18,.241,1))
    lathe("Crowned leather cushion", (0,.020,0), [
        (.88,.429),(.98,.440),(1,.460),(.986,.479),(.93,.499),(.75,.514),(.45,.520),(.02,.521),
    ], leather, group, scale=(w/2.1,.245,1))
    angles = [i * TAU / 92 for i in range(93)]
    pipe("Upholstery seat seam", [(.968*w/2.1*math.cos(t), .020+.239*math.sin(t), .474) for t in angles], .0032, leather, group)

    buttons = [(u,v) for row,v in enumerate([.27,.51,.73]) for u in ([-.54,0,.54] if row != 1 else [-.31,.31])] if deluxe else [(-.32,.49),(.32,.49)]
    samples = 30

    def position(u, v, front):
        taper = .85 + .12 * math.sin(math.pi*v) + .15*v
        x = u * w/2 * taper
        z = .489 + back_h*v + .048*(1-u*u)*v**3
        y = -.210 - .090*v + .050*u*u
        round_edge = max(.11, math.sin(math.pi*v)**.45 * (1-u*u)**.43)
        bulge = .066*round_edge if front else -.041*round_edge
        if front:
            for bu,bv in buttons:
                du, dv = u-bu,v-bv
                bulge -= (.045 if deluxe else .022)*math.exp(-du*du/.019-dv*dv/.012)
                bulge -= .008*math.exp(-(du*1.4+dv*3.2)**2/.004-du*du/.11-dv*dv/.034)
        return x, y + bulge, z

    vertices = [position(-1 + 2*i/samples, j/samples, front)
                for front in [True,False] for j in range(samples+1) for i in range(samples+1)]
    stride, row = (samples+1)**2, samples+1
    faces = []
    for j in range(samples):
        for i in range(samples):
            k = j*row+i
            faces.extend([(k,k+row,k+row+1,k+1),(stride+k+1,stride+k+row+1,stride+k+row,stride+k)])
    border = (list(range(row)) + [j*row+samples for j in range(1,samples+1)]
              + [samples*row+i for i in reversed(range(samples))] + [j*row for j in reversed(range(1,samples))])
    for i, a in enumerate(border):
        b = border[(i+1)%len(border)]
        faces.append((a,b,b+stride,a+stride))
    pad = mesh("Joined tufted back upholstery", vertices, faces, leather, group)
    uv = pad.data.uv_layers.new()
    for face in pad.data.polygons:
        face.use_smooth = True
        for loop in face.loop_indices:
            x, _, z = vertices[pad.data.loops[loop].vertex_index]
            uv.data[loop].uv = (x/.49,z/.64)
    pipe("Back upholstery piping", [vertices[i] for i in border+[border[0]]], .0032, leather, group)
    for u,v in buttons:
        x,y,z = position(u,v,True)
        button = lathe("Leather button in tuft", (x,y-.004,z), [(.010,0),(.016,.003),(.014,.008),(.009,.011)], leather, group, steps=20)
        button.rotation_euler.x = -math.pi/2
    if deluxe:
        for side in [-1,1]:
            x = side * .236
            pipe("Bentwood arm support", [(x,.141,.424),(x,.138,.595),(x,.104,.643),(x,-.138,.66),(x,-.218,.71)], .023, m["walnut"], group)
            pipe("Leather arm wrap", [(x,.090,.672),(x,.042,.682),(x,-.08,.686),(x,-.153,.692)], .031, leather, group)
    parent_new(group, old, root)
    return root


def pose_seat(kind, count, seat):
    length, width, trim = TABLES[kind]
    angle = math.radians(270 - seat * 360 / count)
    a,b = abs(math.cos(angle)), abs(math.sin(angle))
    rad, span = width/2-trim, (length-width)/2
    if b > 1e-8 and rad*a/b <= span:
        radius = rad / b
    else:
        c = span*a
        radius = c + math.sqrt(c*c + rad*rad - span*span)
    reach = radius + trim + .26
    return math.cos(angle)*reach, math.sin(angle)*reach, angle + math.pi / 2


def check_seat_gaps(kind):
    half_w, half_d = (.30,.255) if kind == "vip" else (.268,.25)
    for count in range(2,9):
        bounds = []
        for seat in range(count):
            x, y, a = pose_seat(kind, count, seat)
            # Check the larger silhouette when all chairs are pulled back.
            u, v = (math.cos(a),math.sin(a)),(-math.sin(a),math.cos(a))
            x, y = x - .28*v[0], y - .28*v[1]
            corners = [(x+s*u[0]*half_w+t*v[0]*half_d,y+s*u[1]*half_w+t*v[1]*half_d) for s in [-1,1] for t in [-1,1]]
            bounds.append((corners,(u,v)))
        for i,(a,va) in enumerate(bounds):
            for b,vb in bounds[i+1:]:
                assert any(max(x*u+y*v for x,y in a)+.015 <= min(x*u+y*v for x,y in b) or
                           max(x*u+y*v for x,y in b)+.015 <= min(x*u+y*v for x,y in a)
                           for u,v in [*va,*vb]), (kind,count,i)


def add_chairs(kind, at, N, group, m, template_group):
    model = chair_template(kind, template_group, m)
    check_seat_gaps(kind)
    for n in range(N):
        x,y,angle = pose_seat(kind, N, n)
        pose = empty(f"{kind.title()} seat {n+1:02}", group, (at[0]+x,at[1]+y,0))
        pose.rotation_euler.z = angle
        for source in model.children:
            obj = source.copy()
            obj.name = f"{pose.name} · {source.name}"
            group.objects.link(obj)
            obj.parent = pose
    for obj in model.children:
        obj.hide_render = True
        obj.hide_set(True)
    model.hide_render = True
    model.hide_set(True)


def front_bar(g,m):
    group = g["bar"]
    old = set(group.objects)
    root = empty("FrontBar", group)
    x,y,X,Y = plan.FRONT_BAR
    rect("Continuous solid-wood serving top", plan.FRONT_BAR, 1.075, .094, m["walnut"], group, .034, uv=1.85)
    rect("Bar cabinet carcass", (x+.049,y+.090,X-.049,Y-.051), .512, 1.025, m["walnut"], group, .019)
    rect("Black recessed toe kick", (x+.100,y+.080,X-.08,Y-.03), .075, .134, m["metal"], group, .012)
    box("Brushed brass counter band", ((x+X)/2,y+.068,1.006),(X-x-.022,.025,.068),m["brass"],group,.008)
    for i in range(7):
        px = x + .33 + i*.66
        box("Mortised cabinet field panel", (px,y+.084,.527),(.59,.065,.735), m["walnut"],group,.021,grain_along_z=True)
        box("Raised walnut panel", (px,y+.045,.527),(.468,.042,.601), m["walnut"],group,.017,grain_along_z=True)
    rail_y = y - .148
    pipe("Brass boot rail", [(x+.14,rail_y,.199),(X-.14,rail_y,.199)], .022,m["brass"],group)
    for i in range(5):
        p = x+.26+i*1.03
        pipe("Foot rail support", [(p,rail_y,.199),(p,y-.098,.193),(p,y+.083,.217)], .013,m["brass"],group)
    parent_new(group, old, root)


def rear_bar(group,m):
    rect("Recessed rear worktop", plan.BACK_BAR, .958,.069,m["walnut"],group,.027,uv=1.78)
    x,y,X,Y = plan.BACK_BAR
    rect("Rear modular base", (x+.014,y+.035,X-.014,Y-.006), .458,.916, m["walnut"],group,.021)
    for i in range(8):
        px=x+.289+i*.580
        box("Inset rear cabinet drawer", (px,y+.019,.718),(.52,.028,.205),m["walnut"],group,.012)
        box("Brass drawer handle", (px,y-.007,.726),(.136,.033,.014),m["brass"],group,.006)
    for z in [1.37,1.79,2.22,2.66]:
        box("Long floating walnut bottle shelf", ((x+X)/2,7.66,z),(X-x-.17,.305,.071),m["walnut"],group,.013,uv=1.60)
        box("Shelf light undercut", ((x+X)/2,7.62,z-.043),(X-x-.23,.013,.010),m["amber"],group,.004)
    for x in [3.19,7.53]:
        box("Bottle case wall stile", (x,7.73,1.82),(.075,.218,2.15),m["walnut"],group,.009,grain_along_z=True)


def imported_model(asset):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.import_scene.gltf(filepath=str(LIBRARY / asset / f"{asset}.gltf"))
    return list(bpy.context.selected_objects)


def place_model(asset, name, at, size, angle, group):
    parts = imported_model(asset)
    vertices = [obj.matrix_world @ Vector(co) for obj in parts if obj.type == "MESH" for co in obj.bound_box]
    low = Vector(tuple(min(p[i] for p in vertices) for i in range(3)))
    high = Vector(tuple(max(p[i] for p in vertices) for i in range(3)))
    mid = (high+low)/2
    scale = [width / max(high[i]-low[i], .01) if width else 1 for i,width in enumerate(size)]
    goal = (Matrix.Translation(at) @ Matrix.Rotation(angle,4,"Z") @ Matrix.Diagonal((*scale,1))
            @ Matrix.Translation((-mid.x,-mid.y,-low.z)))
    root = empty(name, group)
    part_matrix = {item: item.matrix_world.copy() for item in parts}
    for item in parts:
        assign(item,group)
        item.name = name + " · " + item.name
        if not item.parent or item.parent not in parts:
            item.parent = root
            item.matrix_world = goal @ part_matrix[item]
    return root


def main_furniture(g,m):
    catalog = collection("Seat models", g["props"])
    make_poker_table("standard",plan.STANDARD,g["standard"],m)
    make_poker_table("vip",plan.VIP,g["vip"],m)
    add_chairs("standard",plan.STANDARD,8,g["standard"],m,catalog)
    add_chairs("vip",plan.VIP,8,g["vip"],m,catalog)
    front_bar(g,m)
    rear_bar(g["bar"],m)
    group = g["lounge"]
    place_model("sofa_02","Long Chesterfield", (7.91,1.10,.016), (2.40,.87,.84), -math.pi/2, group)
    place_model("sofa_02","Cognac settee", (6.40,2.83,.016), (1.78,.82,.76), 0, group)
    rect("Walnut tea table top", (6.06,.66,7.22,1.40), .448,.066,m["walnut"],group,.045)
    for x in [6.13,7.15]:
        for y in [.74,1.32]:
            lathe("Tea table inset taper", (x,y,0), [(.037,.016),(.041,.024),(.035,.075),(.030,.140),(.047,.416)], m["walnut"],group)
    rect("Reception cupboard", plan.RECEPTION, .480,.960,m["walnut"],g["entrance"],.036)
    rect("Reception solid top", (5.20,-2.98,6.64,-2.36), .978,.076,m["walnut"],g["entrance"],.025)


def furnish(stage,g,m):
    main_furniture(g,m)
    if stage >= 3:
        from bar import finish_bar
        finish_bar(g,m)
    if stage >= 4:
        from rooms import finish_rooms
        finish_rooms(g,m)
