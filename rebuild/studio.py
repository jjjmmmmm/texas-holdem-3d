"""Shared Blender mesh, shading and camera operations for the tavern build."""
import math
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
LIBRARY = ROOT / "library"
OLD_TEXTURES = ROOT.parent / "assets" / "tavern_materials"


def collection(name, parent=None):
    existing = bpy.data.collections.get(name)
    if existing:
        return existing
    result = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(result)
    return result


def assign(obj, group, material=None):
    group.objects.link(obj)
    for current in list(obj.users_collection):
        if current != group:
            current.objects.unlink(obj)
    if material:
        obj.data.materials.append(material)
    return obj


def material(name, color, rough=.55, metal=0, *, emission=0, transmission=0, alpha=1):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, alpha)
    result.use_nodes = True
    surface = result.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Roughness"].default_value = rough
    surface.inputs["Metallic"].default_value = metal
    surface.inputs["Emission Color"].default_value = (*color, 1)
    surface.inputs["Emission Strength"].default_value = emission
    surface.inputs["Transmission Weight"].default_value = transmission
    surface.inputs["Alpha"].default_value = alpha
    return result


def texture(material, path, socket, *, strength=.62):
    tree = material.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(path), check_existing=True)
    bsdf = tree.nodes.get("Principled BSDF")
    if socket == "Base Color":
        tree.links.new(tex.outputs["Color"], bsdf.inputs[socket])
    else:
        tex.image.colorspace_settings.name = "Non-Color"
        if socket == "Normal":
            normal = tree.nodes.new("ShaderNodeNormalMap")
            normal.inputs["Strength"].default_value = strength
            tree.links.new(tex.outputs["Color"], normal.inputs["Color"])
            tree.links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
        else:
            tree.links.new(tex.outputs["Color"], bsdf.inputs[socket])


def pbr(name, asset, *, old=False, normal=.62):
    result = material(name, (.28, .20, .14))
    for key, channel in (("Diffuse", "Base Color"), ("nor_gl", "Normal"), ("Rough", "Roughness")):
        path = (OLD_TEXTURES / f"{asset}_{key}.jpg") if old else (LIBRARY / f"{asset}-{key}.jpg")
        adjusted = LIBRARY / f"{asset}-finish.jpg"
        if key == "Diffuse" and adjusted.exists():
            path = adjusted
        if path.exists():
            texture(result, path, channel, strength=normal)
    return result


def bevel(obj, amount, segments=3):
    if amount:
        edge = obj.modifiers.new("Milled edges", "BEVEL")
        edge.width = amount
        edge.segments = segments
        edge.affect = "EDGES"
        edge.harden_normals = True
        smooth = obj.modifiers.new("Face-weighted normals", "WEIGHTED_NORMAL")
        smooth.keep_sharp = True
    return obj


def mesh(name, vertices, faces, mat, group):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    return assign(bpy.data.objects.new(name, data), group, mat)


def box(name, at, size, mat, group, edge=0, *, uv=1.0, grain_along_z=False):
    x, y, z = (v / 2 for v in size)
    vertices = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z),
                (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
    obj = mesh(name, vertices, faces, mat, group)
    obj.location = at
    uvs = obj.data.uv_layers.new()
    for face in obj.data.polygons:
        for loop in face.loop_indices:
            a, b, c = vertices[obj.data.loops[loop].vertex_index]
            if abs(face.normal.z) > .5:
                u, v = a + at[0], b + at[1]
            else:
                position = b + at[1] if abs(face.normal.x) > .5 else a + at[0]
                u, v = (c + at[2], position) if grain_along_z else (position, c + at[2])
            uvs.data[loop].uv = (u / uv, v / uv)
    return bevel(obj, edge)


def rect(name, bounds, z, height, mat, group, edge=0, **opts):
    x, y, X, Y = bounds
    return box(name, ((x + X) / 2, (y + Y) / 2, z), (X - x, Y - y, height), mat, group, edge, **opts)


def lathe(name, at, profile, mat, group, *, steps=48, scale=(1, 1, 1)):
    verts = [(radius * math.cos(n * math.tau / steps), radius * math.sin(n * math.tau / steps), h)
             for radius, h in profile for n in range(steps)]
    faces = [tuple(reversed(range(steps)))]
    for k in range(len(profile) - 1):
        for n in range(steps):
            lo = k * steps
            hi = (k + 1) * steps
            nxt = (n + 1) % steps
            faces.append((lo + n, lo + nxt, hi + nxt, hi + n))
    faces.append(tuple(range((len(profile) - 1) * steps, len(profile) * steps)))
    obj = mesh(name, verts, faces, mat, group)
    obj.location, obj.scale = at, scale
    uvs = obj.data.uv_layers.new()
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
        for index in face.loop_indices:
            i = obj.data.loops[index].vertex_index
            u, v = (i % steps) / steps, verts[i][2]
            if u == 0 and any(k % steps == steps - 1 for k in face.vertices):
                u = 1
            if abs(face.normal.z) > .57:
                uvs.data[index].uv = (verts[i][0]*scale[0]/.54 + .5, verts[i][1]*scale[1]/.54 + .5)
            else:
                uvs.data[index].uv = (u, v / .48)
    return obj


def pipe(name, points, radius, mat, group):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.resolution_u = 2
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for pt, pos in zip(spline.points, points):
        pt.co = (*pos, 1)
    return assign(bpy.data.objects.new(name, curve), group, mat)


def text(name, value, at, height, mat, group, *, rotation=(0, 0, 0), relief=.001):
    font = bpy.data.curves.new(name, "FONT")
    font.body, font.size, font.align_x, font.align_y = value, height, "CENTER", "CENTER"
    font.extrude = relief
    font.bevel_depth = relief * .7
    obj = assign(bpy.data.objects.new(name, font), group, mat)
    obj.location, obj.rotation_euler = at, rotation
    return obj


def camera(name, at, aim, lens, group, ortho=False):
    datablock = bpy.data.cameras.new(name)
    obj = assign(bpy.data.objects.new(name, datablock), group)
    obj.location = at
    obj.rotation_euler = (Vector(aim) - obj.location).to_track_quat("-Z", "Y").to_euler()
    datablock.clip_start, datablock.clip_end = .06, 65
    if ortho:
        datablock.type, datablock.ortho_scale = "ORTHO", lens
        obj.rotation_euler = (0, 0, 0)
    else:
        datablock.lens = lens
    return obj


def illuminate(name, at, aim, color, power, size, group, *, shape="DISK"):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.color, data.shape, data.size = power, color, shape, size
    obj = assign(bpy.data.objects.new(name, data), group)
    obj.location = at
    obj.rotation_euler = (Vector(aim) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj
