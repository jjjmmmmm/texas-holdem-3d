# -*- coding: utf-8 -*-
"""poker_assets.py —— 3D 德州扑克全部资产的 Blender 生成脚本（bpy）

一键运行（后台）：
    blender --background --python poker_assets.py
建议带上退出码，便于 CI 判断成败：
    blender --background --python-exit-code 1 --python poker_assets.py
可选：附加 ``-- --render-preview`` 额外输出 previews/*.png 预览图（不影响交付物）。

产出：
    assets/*.glb          赌桌 / 筹码×4 / 筹码堆×4 / 庄家钮×3 / 牌背 / 座椅（4 把）
    poker_scene.blend     工程文件：隐藏的资产源集合 + 摆好的展示场景
    assets/manifest.json  面数、包围盒、关键尺寸参数（供打包脚本与 README 使用）

硬性约束（脚本内全部断言，任何一条不满足即失败退出，不会静默通过）：
    * 每个网格 Watertight：每条边恰好 2 个面、每个壳体有向体积为正、无游离点/边/面
    * 全部资产唯一三角面总和 ≤ 50000
    * 贴图边长 ≤ 1024
    * 每个资产的包围盒尺寸与设计值偏差 ≤ 1%
    * 材质全部为 Principled BSDF（PBR）
"""
import json
import math
import os
import pathlib
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# ----------------------------------------------------------------------------
# 0. 路径
# ----------------------------------------------------------------------------
try:
    HERE = os.path.dirname(os.path.realpath(__file__))
except NameError:  # 从 Blender 文本编辑器运行时没有 __file__
    HERE = os.getcwd()
ASSET_DIR = os.path.join(HERE, "assets")
BLEND_PATH = os.path.join(HERE, "poker_scene.blend")
PREVIEW_DIR = os.path.join(HERE, "previews")
RENDER_PREVIEW = "--render-preview" in sys.argv


def safe_path(subdir, filename):
    """在脚本目录的子目录内拼出一个文件路径。

    filename 只允许是纯文件名（不含目录分隔符，不是 "." / ".."），
    落点规范化后必须正好位于目标目录内，否则直接报错。
    """
    if not filename or filename != os.path.basename(filename) or filename in (".", ".."):
        raise RuntimeError("非法文件名: %r" % filename)
    if not subdir or os.path.isabs(subdir) or ".." in subdir.replace("\\", "/").split("/"):
        raise RuntimeError("非法子目录: %r" % subdir)
    root = os.path.realpath(os.path.join(HERE, subdir))
    full = os.path.realpath(os.path.join(root, filename))
    if os.path.dirname(full) != root:
        raise RuntimeError("路径越界: %s" % full)
    return full


def log(*args):
    print("[poker_assets]", *args)


def require(cond, msg):
    if not cond:
        raise AssertionError(msg)


# ----------------------------------------------------------------------------
# 1. 设计参数（单位：米）
# ----------------------------------------------------------------------------
CFG = {
    # 赌桌：体育场形（两个半圆 + 两段直边）
    "felt_top_z": 0.750,        # 毛毡面高度
    "felt_half_len": 0.450,     # 直段半长
    "felt_radius": 0.720,       # 毛毡半宽（半圆半径）
    "felt_thickness": 0.045,    # 毛毡板厚
    "rail_inner_gap": 0.006,    # 毛毡边到桌沿内壁的缝隙（放灯带）
    "rail_width": 0.130,        # 毛毡边到桌沿外缘的总距离（含上面的缝隙）→ 桌子外廓 2.600 × 1.700
    "rail_top": 0.033,          # 桌沿高出毛毡
    "rail_bottom": 0.045,       # 桌沿低于毛毡
    "cup_radius": 0.0425,       # 杯托半径
    "cup_depth": 0.024,         # 杯托深度
    # 筹码
    "chip_radius": 0.0195,      # 39mm
    "chip_thick": 0.0033,       # 3.3mm
    "chip_relief": 0.0003,      # 顶面数字浮雕高度
    "stack_counts": (5, 10, 25, 50),
    # 庄家钮 / 盲注钮
    "button_radius": 0.0245,
    "button_thick": 0.0055,
    "button_relief": 0.0002,
    # 扑克牌（标准 2.5" x 3.5"）
    "card_w": 0.0635,
    "card_h": 0.0889,
    "card_t": 0.0012,
    # 座椅
    "chair_seat_w": 0.520,
    "chair_seat_d": 0.500,
    "chair_gap": 0.060,         # 座面前缘到桌沿外缘的距离
    # 座位方位（俯视，从 +X 轴逆时针）：玩家在下沿，顺时针依次 左 / 对面 / 右
    "seat_angles_deg": (270.0, 180.0, 90.0, 0.0),
}

MAX_TOTAL_TRIS = 50000
MAX_TEXTURE = 1024
DIM_TOL = 0.01

DENOMS = (
    # 面值, 名称, 本体色(线性RGB), 边条纹色, 数字色
    (25, "red", (0.720, 0.050, 0.055), (0.930, 0.930, 0.910), (0.960, 0.960, 0.960)),
    (100, "blue", (0.035, 0.150, 0.620), (0.930, 0.930, 0.910), (0.960, 0.960, 0.960)),
    (500, "black", (0.022, 0.022, 0.028), (0.930, 0.930, 0.910), (0.960, 0.960, 0.960)),
    (1000, "gold", (0.850, 0.560, 0.060), (0.960, 0.950, 0.900), (0.090, 0.040, 0.015)),
)

# 每个资产的设计包围盒（X, Y, Z，米）。实测偏差 > 1% 即断言失败。
EXPECTED_DIMS = {
    "table": (2.600, 1.700, 0.783),
    "chip": (0.039, 0.039, 0.0036),
    "button": (0.049, 0.049, 0.0057),
    "card_back": (0.0635, 0.0889, 0.0012),
}

# ----------------------------------------------------------------------------
# 2. 网格工具（全部基于 bmesh，保证封闭流形）
# ----------------------------------------------------------------------------


def iter_shells(bm):
    """按连通性拆分壳体（面列表）。调用前需 index_update。"""
    seen = set()
    for f in bm.faces:
        if f.index in seen:
            continue
        comp = [f]
        seen.add(f.index)
        i = 0
        while i < len(comp):
            for e in comp[i].edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index)
                        comp.append(nf)
            i += 1
        yield comp


def shell_volume(faces):
    """有向体积（散度定理），外朝向为正。"""
    vol = 0.0
    for f in faces:
        vs = f.verts
        p0 = vs[0].co
        for i in range(1, len(vs) - 1):
            vol += p0.dot(vs[i].co.cross(vs[i + 1].co))
    return vol / 6.0


def orient_outward(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for faces in iter_shells(bm):
        if shell_volume(faces) < 0.0:
            bmesh.ops.reverse_faces(bm, faces=faces)


def apply_shading(bm, sharp_deg):
    """平滑着色 + 按二面角标锐边（5.x 没有 set_sharp_from_angle，手工实现）。"""
    lim = math.radians(sharp_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0.0) < lim


def bm_to_object(bm, name, coll, sharp_deg=35.0):
    bm.verts.index_update()
    bm.faces.index_update()
    bm.edges.index_update()
    orient_outward(bm)
    apply_shading(bm, sharp_deg)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def part_mesh(bm, name):
    """把零件 bmesh 转成临时 Mesh（保留平滑标记与材质索引），供合并。"""
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.validate()
    return me


def merge_parts(parts, name, coll, sharp_deg=35.0):
    bm = bmesh.new()
    for me in parts:
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    return bm_to_object(bm, name, coll, sharp_deg)


def xform(bm, verts, matrix=None, offset=(0.0, 0.0, 0.0)):
    if matrix is not None:
        bmesh.ops.rotate(bm, cent=(0.0, 0.0, 0.0), matrix=matrix, verts=verts)
    if offset != (0.0, 0.0, 0.0):
        bmesh.ops.translate(bm, vec=Vector(offset), verts=verts)


def revolve_bm(profile, segs):
    """绕 Z 轴旋转成型（手工生成环顶点，由构造保证流形）。

    profile 为 (r, z) 列表：首尾在轴上 -> 球拓扑（带极点）；首尾重合且 r>0 -> 环拓扑。
    """
    closed = (profile[0][0] > 0.0 and abs(profile[0][0] - profile[-1][0]) < 1e-12
              and abs(profile[0][1] - profile[-1][1]) < 1e-12)
    pts = profile[:-1] if closed else profile
    bm = bmesh.new()
    rings = []
    for (r, z) in pts:
        if r < 1e-12:
            pole = bm.verts.new((0.0, 0.0, z))
            rings.append([pole] * segs)
        else:
            rings.append([bm.verts.new((r * math.cos(2.0 * math.pi * i / segs),
                                        r * math.sin(2.0 * math.pi * i / segs), z)) for i in range(segs)])
    n = len(pts)
    for j in range(n if closed else n - 1):
        jn = (j + 1) % n
        for i in range(segs):
            i2 = (i + 1) % segs
            quad = []
            for v in (rings[j][i], rings[j][i2], rings[jn][i2], rings[jn][i]):
                if v not in quad:
                    quad.append(v)
            if len(quad) >= 3:
                bm.faces.new(quad)
    return bm


def cylinder_bm(radius, z0, z1, segs=24):
    return revolve_bm([(0.0, z0), (radius, z0), (radius, z1), (0.0, z1)], segs)


def rounded_box_bm(size, radius, segs):
    bm = bmesh.new()
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.scale(bm, vec=Vector(size), verts=verts)
    edges = set(e for v in verts for e in v.link_edges)
    bmesh.ops.bevel(bm, geom=list(edges) + list(verts), offset=radius, offset_type='OFFSET',
                    segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True, loop_slide=True)
    return bm


def add_sweep(bm, profile, path, uv_layer=None, uv_tile=1.0, color_fn=None):
    """把闭合截面 profile [(n, z)] 沿闭合路径 path [(x, y, nx, ny)] 扫掠成环拓扑封闭网格。"""
    k, m = len(path), len(profile)
    rings = [[bm.verts.new((x + n * nx, y + n * ny, z)) for (n, z) in profile]
             for (x, y, nx, ny) in path]
    if uv_layer is not None:
        acc = [0.0]
        for j in range(m):
            a, b = profile[j], profile[(j + 1) % m]
            acc.append(acc[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        total = acc[-1]
    for i in range(k):
        r0, r1 = rings[i], rings[(i + 1) % k]
        for j in range(m):
            jn = (j + 1) % m
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            if uv_layer is not None:
                u0, u1 = uv_tile * i / k, uv_tile * (i + 1) / k
                uv = ((u0, acc[j] / total), (u0, acc[j + 1] / total),
                      (u1, acc[j + 1] / total), (u1, acc[j] / total))
                for loop, co in zip(f.loops, uv):
                    loop[uv_layer].uv = co
            if color_fn is not None:
                for loop, pj in zip(f.loops, (j, jn, jn, j)):
                    loop[color_fn.layer] = color_fn(profile[pj])
    return rings


def stadium_path(half_len, radius, n_straight, n_arc):
    """体育场轮廓（俯视逆时针不保证，朝向由 orient_outward 统一）。返回 (x, y, 外法线nx, ny)。"""
    pts = []
    for i in range(n_straight):
        pts.append((-half_len + 2.0 * half_len * i / n_straight, radius, 0.0, 1.0))
    for i in range(n_arc):
        a = math.pi / 2.0 - math.pi * i / n_arc
        pts.append((half_len + radius * math.cos(a), radius * math.sin(a), math.cos(a), math.sin(a)))
    for i in range(n_straight):
        pts.append((half_len - 2.0 * half_len * i / n_straight, -radius, 0.0, -1.0))
    for i in range(n_arc):
        a = -math.pi / 2.0 - math.pi * i / n_arc
        pts.append((-half_len + radius * math.cos(a), radius * math.sin(a), math.cos(a), math.sin(a)))
    return pts


def arc_pts(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def add_stroke(bm, path, half_w, z0, z1, closed=False, color_layer=None, color=None, sharp=None):
    """把 2D 笔画路径扫掠成矩形截面实体（开放路径带端盖），用于数字/字母浮雕。"""
    pts = [Vector((p[0], p[1])) for p in path]
    if closed and len(pts) > 2 and (pts[0] - pts[-1]).length < 1e-9:
        pts.pop()                     # 去掉与起点重合的闭合点，避免零长度退化面
    n = len(pts)
    dirs = []
    for i in range(n if closed else n - 1):
        d = pts[(i + 1) % n] - pts[i]
        d.normalize()
        dirs.append(d)
    normals = []
    for i in range(n):
        if closed:
            dp, dn = dirs[(i - 1) % len(dirs)], dirs[i % len(dirs)]
        elif i == 0:
            dp = dn = dirs[0]
        elif i == n - 1:
            dp = dn = dirs[-1]
        else:
            dp, dn = dirs[i - 1], dirs[i]
        nprev = Vector((-dp.y, dp.x))
        nnext = Vector((-dn.y, dn.x))
        m = nprev + nnext
        if m.length < 1e-12:
            m = nnext
        m.normalize()
        m *= 1.0 / max(m.dot(nnext), 0.25)
        normals.append(m * half_w)
    rings = []
    for i in range(n):
        p, nv = pts[i], normals[i]
        rings.append((bm.verts.new((p.x - nv.x, p.y - nv.y, z0)),
                      bm.verts.new((p.x + nv.x, p.y + nv.y, z0)),
                      bm.verts.new((p.x + nv.x, p.y + nv.y, z1)),
                      bm.verts.new((p.x - nv.x, p.y - nv.y, z1))))
    faces = []
    for i in range(n if closed else n - 1):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for j in range(4):
            faces.append(bm.faces.new((r0[j], r0[(j + 1) % 4], r1[(j + 1) % 4], r1[j])))
    if not closed:
        faces.append(bm.faces.new(rings[0][::-1]))
        faces.append(bm.faces.new(rings[-1]))
    for f in faces:
        f.smooth = True
        if sharp is not None:
            for e in f.edges:
                e.smooth = False
        if color_layer is not None:
            for loop in f.loops:
                loop[color_layer] = color
    return faces


def paint_faces(ob, face_rgba):
    """按面写入顶点色（FLOAT_COLOR / CORNER / 名称 Col）。face_rgba: (F,4) 数组或 可调用 f->rgba。"""
    me = ob.data
    nf = len(me.polygons)
    counts = np.empty(nf, dtype=np.int32)
    me.polygons.foreach_get("loop_total", counts)
    if callable(face_rgba):
        cols = np.array([face_rgba(poly) for poly in me.polygons], dtype=np.float32)
    else:
        cols = np.asarray(face_rgba, dtype=np.float32)
    require(cols.shape == (nf, 4), "顶点色数组长度与面数不符")
    arr = np.repeat(cols, counts, axis=0)
    ca = me.color_attributes.get("Col") or me.color_attributes.new("Col", 'FLOAT_COLOR', 'CORNER')
    ca.data.foreach_set("color", np.ascontiguousarray(arr).ravel())
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = 0


def mesh_volume(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    vol = bm.calc_volume(signed=True)
    bm.free()
    return vol


def mesh_bounds(me):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for v in me.vertices:
        for i in range(3):
            lo[i] = min(lo[i], v.co[i])
            hi[i] = max(hi[i], v.co[i])
    return lo, hi


def boolean_plausible(op, ba, va, bb, vb, br, vr, tol=2e-6):
    """布尔结果合理性：包围盒必须落在理论包络内，体积必须落在理论区间内（防止"流形碎片"蒙混过关）。"""
    def inside(inner_lo, inner_hi, lo, hi):
        return all(inner_lo[i] >= lo[i] - tol and inner_hi[i] <= hi[i] + tol for i in range(3))
    if op == 'UNION':
        lo = Vector((min(ba[0][i], bb[0][i]) for i in range(3)))
        hi = Vector((max(ba[1][i], bb[1][i]) for i in range(3)))
        return inside(br[0], br[1], lo, hi) and max(va, vb) * 0.97 <= vr <= (va + vb) * 1.02
    if op == 'DIFFERENCE':
        return inside(br[0], br[1], ba[0], ba[1]) and max(va - vb, 0.0) * 0.97 <= vr <= va * 1.005
    return inside(br[0], br[1], bb[0], bb[1]) and 0.0 <= vr <= min(va, vb) * 1.005


def apply_boolean(target, operand, operation, solver="MANIFOLD"):
    """布尔运算并把结果写回 target（后台模式不依赖 operator 上下文）。

    结果必须既流形又合理（体积/包围盒落在理论区间内）；先用 solver，失败则自动换另一种求解器重试，
    仍失败则断言错误。操作体应是单个无自相交的封闭壳体（多个零件请逐个调用）。
    """
    # TRANSFER 模式按材质本体转移面材质：先把操作体的材质并入 target 的槽位，保证索引稳定
    for slot in operand.material_slots:
        if slot.material is not None and slot.material.name not in [m.name for m in target.data.materials if m]:
            target.data.materials.append(slot.material)
    original = target.data
    ba, va = mesh_bounds(original), mesh_volume(original)
    bb, vb = mesh_bounds(operand.data), mesh_volume(operand.data)
    require(va > 0.0 and vb > 0.0, "布尔输入体积异常: %s=%.3g %s=%.3g" % (target.name, va, operand.name, vb))
    tried = []
    last = None
    me_eval = None
    for cand in (solver, "EXACT", "MANIFOLD"):
        if cand in tried:
            continue
        tried.append(cand)
        mod = target.modifiers.new("bool", 'BOOLEAN')
        mod.operation = operation
        mod.solver = cand
        mod.object = operand
        mod.material_mode = 'TRANSFER'
        dg = bpy.context.evaluated_depsgraph_get()
        me_eval = bpy.data.meshes.new_from_object(target.evaluated_get(dg), preserve_all_data_layers=True,
                                                  depsgraph=dg)
        target.modifiers.remove(mod)
        ok, last = mesh_watertight(me_eval)
        if ok:
            br, vr = mesh_bounds(me_eval), mesh_volume(me_eval)
            if not boolean_plausible(operation, ba, va, bb, vb, br, vr):
                ok = False
                last = dict(last, volume=vr, expected_min=max(va, vb), reason="结果体积/包围盒超出理论区间")
        if ok:
            break
        bpy.data.meshes.remove(me_eval)
        me_eval = None
    if me_eval is None:
        raise AssertionError("布尔 %s 失败（%s / %s）: %s" % (operation, target.name, operand.name, last))
    if cand != solver:
        log("提示: %s 的布尔改用 %s 求解器" % (target.name, cand))
    target.data = me_eval
    base_name = original.name
    if original.users == 0:
        bpy.data.meshes.remove(original)
    me_eval.name = base_name
    # 结果重新按角度标锐边
    bm = bmesh.new()
    bm.from_mesh(me_eval)
    bm.verts.index_update()
    bm.faces.index_update()
    bm.edges.index_update()
    orient_outward(bm)
    apply_shading(bm, 35.0)
    bm.to_mesh(me_eval)
    bm.free()
    me_eval.validate()
    me_eval.update()
    nmat = max(1, len(target.data.materials))
    require(all(p.material_index < nmat for p in me_eval.polygons), "布尔结果存在越界材质索引")
    return target


# ----------------------------------------------------------------------------
# 3. 程序化贴图（numpy 光栅化，无任何外部图片）
# ----------------------------------------------------------------------------


def _hash01(a, b, seed):
    v = np.sin(a * 12.9898 + b * 78.233 + seed * 37.719) * 43758.5453
    return v - np.floor(v)


def value_noise(X, Y, cell_x, cell_y, seed, period_cells=None):
    """值噪声。period_cells 给出沿 X 的周期格数时，X 方向可无缝平铺。"""
    gx = X / cell_x
    gy = Y / cell_y
    ix = np.floor(gx)
    iy = np.floor(gy)
    fx = gx - ix
    fy = gy - iy
    fx = fx * fx * (3.0 - 2.0 * fx)
    fy = fy * fy * (3.0 - 2.0 * fy)
    if period_cells:
        ix = np.mod(ix, period_cells)
        ix1 = np.mod(ix + 1.0, period_cells)
    else:
        ix1 = ix + 1.0
    iy1 = iy + 1.0
    v00 = _hash01(ix, iy, seed)
    v10 = _hash01(ix1, iy, seed)
    v01 = _hash01(ix, iy1, seed)
    v11 = _hash01(ix1, iy1, seed)
    return (v00 * (1.0 - fx) + v10 * fx) * (1.0 - fy) + (v01 * (1.0 - fx) + v11 * fx) * fy


def fractal_noise(X, Y, cell, octaves, seed, gain=0.5):
    total = np.zeros(np.broadcast(X, Y).shape, np.float64)
    amp, norm, c = 1.0, 0.0, cell
    for o in range(octaves):
        total += amp * value_noise(X, Y, c, c, seed + o * 13)
        norm += amp
        amp *= gain
        c *= 0.5
    return total / norm


def sd_round_rect(X, Y, w, h, r):
    qx = np.abs(X) - (w / 2.0 - r)
    qy = np.abs(Y) - (h / 2.0 - r)
    return np.hypot(np.maximum(qx, 0.0), np.maximum(qy, 0.0)) + np.minimum(np.maximum(qx, qy), 0.0) - r


def polygon_mask(X, Y, poly):
    """射线法点在多边形内（奇偶规则）。"""
    inside = np.zeros(X.shape, dtype=bool)
    n = len(poly)
    for i in range(n):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % n]
        if y0 == y1:
            continue
        xint = (x1 - x0) * (Y - y0) / (y1 - y0) + x0
        inside ^= ((y0 > Y) != (y1 > Y)) & (X < xint)
    return inside


class Painter:
    """numpy 画布。行 0 对应 y 范围顶端；一切距离都在世界单位下计算，避免各向异性拉伸。"""

    def __init__(self, w, h, xr, yr, bg):
        self.w, self.h = w, h
        self.x0, self.x1 = xr
        self.y0, self.y1 = yr
        self.rgb = np.empty((h, w, 3), np.float32)
        self.rgb[:] = np.asarray(bg, np.float32)
        xs = self.x0 + (np.arange(w, dtype=np.float64) + 0.5) / w * (self.x1 - self.x0)
        ys = self.y1 - (np.arange(h, dtype=np.float64) + 0.5) / h * (self.y1 - self.y0)
        self.X = np.broadcast_to(xs[None, :], (h, w))
        self.Y = np.broadcast_to(ys[:, None], (h, w))
        self.pix = math.sqrt((self.x1 - self.x0) / w * (self.y1 - self.y0) / h)

    def to_image(self, name):
        """转成打包进 .blend 的 8 位 sRGB 图像。

        注意：新建的 byte 图像默认就是 sRGB，写入像素之后不能再改 colorspace（会让生成式图像重建缓冲区，
        把像素冲掉）。打包后回读首像素校验，防止"全黑贴图"静默通过。
        """
        require(max(self.w, self.h) <= MAX_TEXTURE, "贴图边长超过 %d: %s" % (MAX_TEXTURE, name))
        buf = np.empty((self.h, self.w, 4), np.float32)
        buf[..., :3] = self.rgb[::-1]      # Blender 像素行自下而上
        buf[..., 3] = 1.0
        img = bpy.data.images.new(name, width=self.w, height=self.h, alpha=False, float_buffer=False)
        require(img.colorspace_settings.name == 'sRGB', "新建图像色彩空间不是 sRGB: %s" % img.colorspace_settings.name)
        img.pixels.foreach_set(buf.ravel())
        img.pack()
        require(img.packed_file is not None, "贴图打包失败: %s" % name)
        head = np.array(img.pixels[0:4], dtype=np.float32)
        require(np.max(np.abs(head - buf.ravel()[0:4])) < 1.0 / 255.0, "贴图像素回读不一致: %s" % name)
        return img

    def fill(self, mask, color, alpha=1.0):
        a = np.asarray(mask, np.float64)
        if alpha != 1.0:
            a = a * alpha
        a = a[..., None]
        self.rgb = (self.rgb * (1.0 - a) + np.asarray(color, np.float64) * a).astype(np.float32)

    def coverage(self, dist, width):
        return np.clip((width * 0.5 + 0.5 * self.pix - dist) / self.pix, 0.0, 1.0)

    def sd_fill(self, sdf, color, alpha=1.0):
        self.fill(np.clip((0.5 * self.pix - sdf) / self.pix, 0.0, 1.0), color, alpha)

    def sd_line(self, sdf, width, color, alpha=1.0):
        """沿有符号距离场的零等值线描边（内部对 sdf 取绝对值，sdf 为负表示 inside）。"""
        self.fill(self.coverage(np.abs(sdf), width), color, alpha)

    def _window(self, x0, y0, x1, y1, pad):
        kx = (self.x1 - self.x0) / self.w
        ky = (self.y1 - self.y0) / self.h
        ia = max(0, int(math.floor((min(x0, x1) - pad - self.x0) / kx)))
        ib = min(self.w, int(math.ceil((max(x0, x1) + pad - self.x0) / kx)) + 1)
        ja = max(0, int(math.floor((self.y1 - (max(y0, y1) + pad)) / ky)))
        jb = min(self.h, int(math.ceil((self.y1 - (min(y0, y1) - pad)) / ky)) + 1)
        return (slice(ja, jb), slice(ia, ib))

    def stroke(self, pts, width, color, closed=False, alpha=1.0):
        """圆头圆角折线笔画（只在包围盒内计算）。"""
        P = np.asarray(pts, np.float64)
        if closed and len(P) > 2 and np.hypot(*(P[0] - P[-1])) < 1e-12:
            P = P[:-1]
        if closed:
            P = np.vstack([P, P[:1]])
        win = self._window(P[:, 0].min(), P[:, 1].min(), P[:, 0].max(), P[:, 1].max(), width + 3.0 * self.pix)
        if win[0].start >= win[0].stop or win[1].start >= win[1].stop:
            return
        Xs, Ys = self.X[win], self.Y[win]
        d = np.full(Xs.shape, 1e9, np.float64)
        for (x0, y0), (x1, y1) in zip(P[:-1], P[1:]):
            dx, dy = x1 - x0, y1 - y0
            L2 = dx * dx + dy * dy
            if L2 < 1e-18:
                continue
            t = np.clip(((Xs - x0) * dx + (Ys - y0) * dy) / L2, 0.0, 1.0)
            np.minimum(d, np.hypot(Xs - x0 - t * dx, Ys - y0 - t * dy), out=d)
        a = (np.clip((width * 0.5 + 0.5 * self.pix - d) / self.pix, 0.0, 1.0) * alpha)[..., None]
        self.rgb[win] = (self.rgb[win] * (1.0 - a) + np.asarray(color, np.float64) * a).astype(np.float32)


def _arc(cx, cy, rx, ry, a0, a1, n):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def _join(*parts):
    out = []
    for part in parts:
        for p in part:
            if out and abs(p[0] - out[-1][0]) < 1e-9 and abs(p[1] - out[-1][1]) < 1e-9:
                continue
            out.append(p)
    return out


# 笔画字体：单位方框（x,y ∈ [-0.5,0.5]，y 向上），每项为 (路径点, 是否闭合)。n 控制圆弧采样密度。
GLYPHS = {
    "0": lambda n: [(_arc(0, 0, 0.30, 0.44, 0, 360, 4 * n)[:-1], True)],
    "1": lambda n: [([(-0.20, 0.22), (0.03, 0.46)], False), ([(0.03, 0.50), (0.03, -0.50)], False)],
    "2": lambda n: [(_join(_arc(0, 0.12, 0.34, 0.38, 160, 20, n), [(-0.36, -0.50), (0.36, -0.50)]), False)],
    "5": lambda n: [(_join([(0.36, 0.50), (-0.36, 0.50), (-0.36, 0.08)],
                           _arc(0, -0.21, 0.36, 0.29, 125, -165, n)), False)],
    "D": lambda n: [(_join([(-0.30, -0.50), (-0.30, 0.50)], _arc(-0.30, 0, 0.66, 0.50, 90, -90, n)), True)],
    "S": lambda n: [(_join(_arc(0, 0.25, 0.36, 0.25, -20, 270, n), _arc(0, -0.25, 0.36, 0.25, 90, -160, n)), False)],
    "B": lambda n: [([(-0.28, -0.50), (-0.28, 0.50)], False),
                    (_arc(-0.28, 0.25, 0.56, 0.25, 90, -90, max(2, n // 2)), False),
                    (_arc(-0.28, -0.25, 0.60, 0.25, 90, -90, max(2, n // 2)), False)],
    "E": lambda n: [([(0.40, 0.50), (-0.38, 0.50), (-0.38, -0.50), (0.40, -0.50)], False),
                    ([(-0.38, 0.0), (0.30, 0.0)], False)],
    "H": lambda n: [([(-0.38, -0.50), (-0.38, 0.50)], False), ([(0.38, -0.50), (0.38, 0.50)], False),
                    ([(-0.38, 0.0), (0.38, 0.0)], False)],
    "L": lambda n: [([(-0.38, 0.50), (-0.38, -0.50), (0.40, -0.50)], False)],
    "M": lambda n: [([(-0.46, -0.50), (-0.46, 0.50), (0.0, -0.02), (0.46, 0.50), (0.46, -0.50)], False)],
    "O": lambda n: [(_arc(0, 0, 0.36, 0.50, 0, 360, 4 * n)[:-1], True)],
    "T": lambda n: [([(-0.42, 0.50), (0.42, 0.50)], False), ([(0.0, 0.50), (0.0, -0.50)], False)],
    "X": lambda n: [([(-0.40, -0.50), (0.40, 0.50)], False), ([(-0.40, 0.50), (0.40, -0.50)], False)],
    "A": lambda n: [([(-0.42, -0.50), (0.0, 0.50), (0.42, -0.50)], False), ([(-0.25, -0.14), (0.25, -0.14)], False)],
    "N": lambda n: [([(-0.40, -0.50), (-0.40, 0.50), (0.40, -0.50), (0.40, 0.50)], False)],
    "I": lambda n: [([(0.0, -0.50), (0.0, 0.50)], False)],
    "'": lambda n: [([(0.0, 0.50), (0.0, 0.22)], False)],
}
CHAR_ADV = {c: 0.84 for c in GLYPHS}
CHAR_ADV.update({"1": 0.62, "'": 0.34, "M": 0.98, "I": 0.40, " ": 0.50})

# 黑桃轮廓（单位方框），用于桌面徽记与牌背
SPADE = [(0.00, 0.52), (0.07, 0.33), (0.16, 0.17), (0.27, 0.04), (0.37, -0.07), (0.42, -0.18),
         (0.39, -0.28), (0.30, -0.34), (0.19, -0.34), (0.08, -0.28), (0.06, -0.22), (0.07, -0.33),
         (0.11, -0.43), (0.21, -0.52), (-0.21, -0.52), (-0.11, -0.43), (-0.07, -0.33), (-0.06, -0.22),
         (-0.08, -0.28), (-0.19, -0.34), (-0.30, -0.34), (-0.39, -0.28), (-0.42, -0.18), (-0.37, -0.07),
         (-0.27, 0.04), (-0.16, 0.17), (-0.07, 0.33)]


def _place(pts, gx, gy, h, rot):
    c, s = math.cos(rot), math.sin(rot)
    return [(gx + (px * c - py * s) * h, gy + (px * s + py * c) * h) for (px, py) in pts]


def draw_glyph(p, ch, gx, gy, h, rot, width_ratio, color, alpha=1.0, n_arc=14):
    for pts, closed in GLYPHS[ch](n_arc):
        p.stroke(_place(pts, gx, gy, h, rot), width_ratio * h, color, closed, alpha)


def draw_text(p, text, h, cx, cy, color, alpha=1.0, width_ratio=0.18, shadow=True):
    """水平排布的笔画文字，(cx, cy) 为整体中心。"""
    adv = [CHAR_ADV[c] * h for c in text]
    if shadow:
        draw_text(p, text, h, cx + 0.0012, cy - 0.0012, (0.012, 0.120, 0.062), 0.45 * alpha,
                  width_ratio, False)
    x = -sum(adv) / 2.0
    for c, a in zip(text, adv):
        if c != " ":
            draw_glyph(p, c, cx + x + a / 2.0, cy, h, 0.0, width_ratio, color, alpha)
        x += a


def draw_arc_text(p, text, h, cx, cy, radius, mid_deg, color, alpha=1.0, width_ratio=0.18, smile=False):
    """沿圆弧排布，阅读顺序始终从左到右。

    smile=False 为拱形（字顶朝外）：最左的字母角度最大，逐字递减；
    smile=True 为下弯月形（字顶朝圆心）：最左的字母角度最小，逐字递增。
    """
    adv = [CHAR_ADV[c] * h for c in text]
    span = sum(adv) / radius
    sign = 1.0 if smile else -1.0
    ang = math.radians(mid_deg) - sign * span / 2.0
    for c, a in zip(text, adv):
        step = a / radius
        mid = ang + sign * step / 2.0
        gx, gy = cx + radius * math.cos(mid), cy + radius * math.sin(mid)
        rot = mid + math.pi / 2.0 if smile else mid - math.pi / 2.0
        if c != " ":
            if not smile:
                draw_glyph(p, c, gx + 0.0012, gy - 0.0012, h, rot, width_ratio, (0.012, 0.120, 0.062), 0.45 * alpha)
            draw_glyph(p, c, gx, gy, h, rot, width_ratio, color, alpha)
        ang += sign * step


def make_felt_texture():
    """绿色毛毡 + TEXAS HOLD'EM 徽记 + 盲注线，并把灯带的暖光烘焙到毛毡边缘。"""
    hl, r = CFG["felt_half_len"], CFG["felt_radius"]
    Lx, Ly = 2.0 * (hl + r), 2.0 * r
    p = Painter(MAX_TEXTURE, MAX_TEXTURE, (-Lx / 2, Lx / 2), (-Ly / 2, Ly / 2), (0, 0, 0))
    X, Y = p.X, p.Y
    grain = fractal_noise(X, Y, 0.0018, 3, 11)
    mottle = fractal_noise(X, Y, 0.07, 3, 29)
    lum = 1.0 + (grain - 0.5) * 0.16 + (mottle - 0.5) * 0.12
    rgb = np.array([0.043, 0.400, 0.208])[None, None, :] * lum[..., None]
    sdf = np.hypot(X - np.clip(X, -hl, hl), Y) - r          # 到毛毡边缘的有向距离
    t = np.clip(1.0 + sdf / 0.06, 0.0, 1.0)
    rgb = rgb + np.array([0.150, 0.118, 0.032])[None, None, :] * (t ** 3.0)[..., None]
    vig = 1.0 - 0.07 * np.clip(np.hypot(X / (Lx / 2), Y / (Ly / 2)), 0.0, 1.0)
    p.rgb = (rgb * vig[..., None]).astype(np.float32)

    ink, shade, gold = (0.945, 0.910, 0.760), (0.012, 0.120, 0.062), (0.870, 0.715, 0.380)

    def oval(rx, ry, width, dashed=False):
        rho = np.hypot(X / rx, Y / ry)
        m = p.coverage(np.abs(rho - 1.0) * ry, width)
        if dashed:
            m = m * (np.mod(np.arctan2(Y / ry, X / rx) * 36.0 / (2.0 * math.pi), 1.0) < 0.6)
        return m

    def shadowed(mask):
        p.fill(np.roll(mask, (1, 1), axis=(0, 1)), shade, 0.5)

    emblem = oval(0.470, 0.278, 0.0030)
    for m in (oval(0.955, 0.520, 0.0045), oval(0.895, 0.468, 0.0024, dashed=True), emblem):
        shadowed(m)
    p.fill(np.hypot(X / 0.470, Y / 0.278) < 1.0, (0.070, 0.455, 0.255), 0.55)
    p.fill(oval(0.955, 0.520, 0.0045), gold, 0.92)                       # 盲注线
    p.fill(oval(0.895, 0.468, 0.0024, dashed=True), gold, 0.70)
    p.fill(emblem, ink, 0.95)
    draw_arc_text(p, "TEXAS", 0.072, 0.0, 0.040, 0.172, 90.0, ink)       # 拱形主标题
    draw_arc_text(p, "HOLD'EM", 0.064, 0.0, 0.100, 0.180, 270.0, ink, smile=True)
    p.fill(polygon_mask(X, Y, [(px * 0.086, 0.078 + py * 0.086) for (px, py) in SPADE]), ink)
    draw_text(p, "NO LIMIT", 0.024, 0.0, -0.180, ink)
    draw_text(p, "BLIND LINE", 0.018, 0.0, 0.478, gold, 0.95)
    draw_text(p, "BLIND LINE", 0.018, 0.0, -0.478, gold, 0.95)
    return p


def make_wood_texture():
    """深胡桃木纹：沿 u 方向平铺（贴到桌沿时 UV 的 u 重复 6 次）。"""
    p = Painter(MAX_TEXTURE, 256, (0.0, 1.0), (0.0, 1.0), (0, 0, 0))
    X, Y = p.X, p.Y
    warp = value_noise(X, Y, 0.25, 0.5, 5, period_cells=4)
    fine = value_noise(X, Y, 1.0 / 12.0, 0.012, 17, period_cells=12)
    streak = value_noise(X, Y, 1.0 / 6.0, 0.004, 23, period_cells=6)
    rings = 0.5 + 0.5 * np.sin(2.0 * math.pi * (Y * 11.0 + 1.6 * warp))
    lum = 0.74 + 0.30 * (rings ** 2.0) * (0.5 + 0.5 * fine) + 0.14 * (streak - 0.5) + 0.06 * (fine - 0.5)
    p.rgb = (np.array([0.215, 0.112, 0.056])[None, None, :] * lum[..., None]).astype(np.float32)
    return p


def make_cardback_texture():
    """牌背：菱形几何纹路 + 金/深蓝双色描边 + 黑桃徽章。"""
    W, H = CFG["card_w"], CFG["card_h"]
    p = Painter(MAX_TEXTURE, MAX_TEXTURE, (-W / 2, W / 2), (-H / 2, H / 2), (0, 0, 0))
    X, Y = p.X, p.Y
    cream, navy, gold, gold2 = (0.940, 0.920, 0.860), (0.052, 0.082, 0.235), (0.760, 0.560, 0.180), (0.945, 0.805, 0.390)
    grain = fractal_noise(X, Y, 0.0012, 2, 3)
    p.rgb = (np.array(cream)[None, None, :] * (1.0 + (grain - 0.5) * 0.06)[..., None]).astype(np.float32)

    def sd_rr(inset, r):
        return sd_round_rect(X, Y, W - 2 * inset, H - 2 * inset, r)

    p.sd_line(sd_rr(0.0034, 0.0020), 0.00070, gold)      # 第一道描边：金
    p.sd_line(sd_rr(0.0050, 0.0018), 0.00055, navy)      # 第二道描边：深蓝
    panel = sd_rr(0.0066, 0.0016)
    p.sd_fill(panel, navy)
    p.sd_line(sd_rr(0.0082, 0.0014), 0.00022, gold2)
    a = 0.0064
    u = (X + Y) / a
    v = (X - Y) / a
    ru = np.mod(u, 1.0)
    rv = np.mod(v, 1.0)
    fu = np.abs(ru - 0.5)                      # 到格心的距离（格单位）
    fv = np.abs(rv - 0.5)
    bu = np.minimum(ru, 1.0 - ru)              # 到格线（单元格边界）的距离
    bv = np.minimum(rv, 1.0 - rv)
    lattice = p.coverage(np.minimum(bu, bv) * a, 0.00022)
    node = np.mod(np.floor(u) + np.floor(v), 2.0) < 0.5
    du = fu * a / math.sqrt(2.0)
    dv = fv * a / math.sqrt(2.0)
    diamond = np.clip((0.0015 - (du + dv)) / p.pix, 0.0, 1.0)
    inside = panel < 0.0
    p.fill(lattice * inside, gold, 0.90)
    p.fill(diamond * node * inside, gold2)
    p.sd_line(sd_rr(0.0084, 0.0014), 0.00022, gold2)
    # 中央椭圆徽章：深蓝底 + 金色双环 + 黑桃
    rho = np.hypot(X / 0.0140, Y / 0.0182)
    p.sd_fill((rho - 1.0) * 0.0182 + 0.0007, navy)
    p.sd_line((rho - 1.0) * 0.0182, 0.00045, gold2)
    p.sd_line((np.hypot(X / 0.0127, Y / 0.0169) - 1.0) * 0.0169, 0.00018, gold)
    p.fill(polygon_mask(X, Y, [(px * 0.021, py * 0.021) for (px, py) in SPADE]), gold2)
    return p



# ----------------------------------------------------------------------------
# 4. 资产构建
# ----------------------------------------------------------------------------
CHIP_SEGS = 36          # 6 个边缘条纹 × (2 段条纹 + 4 段底色)
STACK_JITTER = 0.00008  # 筹码堆内每枚筹码的水平微偏（米），让堆叠看起来自然


def new_collection(name, parent):
    coll = bpy.data.collections.new(name)
    parent.children.link(coll)
    return coll


def seat_dirs():
    """四个座位从桌心出发的方向（俯视，+X 右、+Y 远）。"""
    return [(math.cos(math.radians(a)), math.sin(math.radians(a))) for a in CFG["seat_angles_deg"]]


def rail_extent(dx, dy):
    """从桌心沿方向 (dx,dy) 到桌沿外缘的距离（体育场轮廓）。"""
    hl = CFG["felt_half_len"]
    rout = CFG["felt_radius"] + CFG["rail_width"]
    ax, ay = abs(dx), abs(dy)
    if ay > 1e-12 and rout * ax / ay <= hl:
        return rout / ay
    c = hl * ax
    return c + math.sqrt(c * c + rout * rout - hl * hl)


def text_strokes(text, height):
    """把一串笔画字展开为居中排布的笔画列表 [(点列, 是否闭合)]。"""
    total = sum(CHAR_ADV[c] for c in text)
    x = -total * height / 2.0
    out = []
    for ch in text:
        adv = CHAR_ADV[ch] * height
        for pts, closed in GLYPHS[ch](6):
            out.append(([(x + adv / 2.0 + px * height, py * height) for (px, py) in pts], closed))
        x += adv
    return out


def build_relief(coll, name, strokes, half_w, z0, z1, color):
    """每个笔画各成一个带顶点色的封闭实体对象（之后逐个布尔并集，避免操作体自身相交）。"""
    objs = []
    for i, (pts, closed) in enumerate(strokes):
        bm = bmesh.new()
        layer = bm.loops.layers.float_color.new("Col")
        add_stroke(bm, pts, half_w, z0, z1, closed, layer, color)
        objs.append(bm_to_object(bm, "%s_%d" % (name, i), coll, 60.0))
    return objs


def union_all(target, objs, material):
    """把 objs 逐个并集进 target（单一材质场景），并清理临时对象。"""
    if material is not None and material.name not in [m.name for m in target.data.materials if m]:
        target.data.materials.append(material)
    for ob in objs:
        if material is not None:
            ob.data.materials.append(material)
        apply_boolean(target, ob, 'UNION')
        me = ob.data
        bpy.data.objects.remove(ob)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    return target


def build_table(coll, mats):
    """体育场形赌桌：毛毡板 + 木桌沿（含金属杯托、底封板）+ 灯带 + 柔光带 + 底座。"""
    C = CFG
    H, hl, r = C["felt_top_z"], C["felt_half_len"], C["felt_radius"]
    n0 = C["rail_inner_gap"]
    n1 = C["rail_width"]                 # 桌沿外缘到毛毡边的距离
    top, bot = H + C["rail_top"], H - C["rail_bottom"]
    objs = []

    # ---- 毛毡板：顶面平面 UV，承载 Logo / 盲注线贴图
    path = stadium_path(hl, r, 32, 48)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    ring_t = [bm.verts.new((x, y, H)) for (x, y, _, _) in path]
    ring_b = [bm.verts.new((x, y, H - C["felt_thickness"])) for (x, y, _, _) in path]
    k = len(path)
    faces = [bm.faces.new(ring_t), bm.faces.new(ring_b)]
    for i in range(k):
        j = (i + 1) % k
        faces.append(bm.faces.new((ring_t[i], ring_t[j], ring_b[j], ring_b[i])))
    for f in faces:
        for loop in f.loops:
            loop[uv].uv = ((loop.vert.co.x + hl + r) / (2.0 * (hl + r)), (loop.vert.co.y + r) / (2.0 * r))
    felt = bm_to_object(bm, "Felt", coll, 35.0)
    felt.data.materials.append(mats["felt"])
    felt["felt_top_z"] = H
    felt["felt_half_len"] = hl
    felt["felt_radius"] = r
    felt["rail_width"] = C["rail_width"]
    felt["rail_top_z"] = top
    objs.append(felt)

    # ---- 木质桌沿：单一闭合截面（含底封板）沿体育场轮廓扫掠
    prof = [(-0.020, bot - 0.005), (n1 - 0.002, bot - 0.005), (n1 - 0.002, bot), (n1 - 0.006, bot),
            (n1, bot + 0.010)]
    prof += arc_pts(n1 - 0.014, top - 0.014, 0.014, 0, 90, 3)[1:]
    prof.append((n0 + 0.016, top))
    prof += arc_pts(n0 + 0.016, top - 0.016, 0.016, 90, 180, 3)[1:]
    prof += [(n0, bot + 0.0005), (-0.020, bot + 0.0005)]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    add_sweep(bm, prof, stadium_path(hl, r, 32, 48), uv, uv_tile=6.0)
    rail = bm_to_object(bm, "Rail", coll, 35.0)
    rail.data.materials.append(mats["wood"])

    # ---- 金属杯托：每个座位正前方一个，布尔差集挖孔，孔壁与孔底材质由刀体（金属）转移
    bm = bmesh.new()
    rc = C["cup_depth"]
    cups = []
    nc = (n0 + n1) / 2.0
    for (dx, dy) in seat_dirs():
        if abs(dx) < 0.5:
            cx, cy = 0.0, (r + nc) * dy
        else:
            cx, cy = (hl + r + nc) * dx, 0.0
        cups.append((cx, cy))
        cut = revolve_bm([(0.0, top - rc), (C["cup_radius"], top - rc), (C["cup_radius"], top + 0.010),
                          (0.0, top + 0.010)], 40)
        bmesh.ops.translate(cut, vec=Vector((cx, cy, 0.0)), verts=cut.verts)
        tmp = part_mesh(cut, "cup_cut")
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    cutter = bm_to_object(bm, "CupCutter", coll, 35.0)
    cutter.data.materials.append(mats["metal"])
    apply_boolean(rail, cutter, 'DIFFERENCE')
    bpy.data.objects.remove(cutter)
    rail["cup_xy"] = [v for c in cups for v in c]
    objs.append(rail)

    # ---- 底座
    ped_prof = [(0.0, 0.0), (0.400, 0.0), (0.420, 0.012), (0.420, 0.030), (0.400, 0.042), (0.160, 0.042),
                (0.100, 0.075), (0.100, 0.620), (0.150, 0.665), (0.240, 0.695), (0.240, H - 0.040),
                (0.0, H - 0.040)]
    ped = bm_to_object(revolve_bm(ped_prof, 40), "Pedestal", coll, 35.0)
    ped.data.materials.append(mats["dark_metal"])
    objs.append(ped)

    # ---- 灯带：嵌在毛毡与桌沿之间缝隙里的细环（自发光）
    bm = bmesh.new()
    add_sweep(bm, [(0.0008, H - 0.004), (n0 - 0.0008, H - 0.004), (n0 - 0.0008, H + 0.0035), (0.0008, H + 0.0035)],
              stadium_path(hl, r, 16, 32))
    led = bm_to_object(bm, "LedStrip", coll, 40.0)
    led.data.materials.append(mats["led"])
    objs.append(led)

    # ---- 柔光带：贴着毛毡的极薄封闭环带，顶点色 alpha 从灯带向内衰减
    bm = bmesh.new()
    layer = bm.loops.layers.float_color.new("Col")
    z0, z1 = H + 0.0002, H + 0.0005

    def fade(pn, _layer=layer):
        t = max(0.0, min(1.0, (pn[0] + 0.060) / 0.0594))
        return (1.0, 0.80, 0.45, t * t * 0.5)
    fade.layer = layer
    add_sweep(bm, [(-0.060, z0), (-0.024, z0), (-0.0006, z0), (-0.0006, z1), (-0.024, z1), (-0.060, z1)],
              stadium_path(hl, r, 12, 24), color_fn=fade)
    glow = bm_to_object(bm, "LedGlow", coll, 40.0)
    glow.data.materials.append(mats["glow"])
    objs.append(glow)
    return objs


def chair_params():
    C = CFG
    return dict(
        seat=(C["chair_seat_w"], C["chair_seat_d"], 0.100), seat_zc=0.450,
        plate=(0.500, 0.500, 0.022), plate_c=(0.0, -0.020, 0.395),
        back=(0.500, 0.085, 0.640), back_center=(0.0, -0.270, 0.880), back_tilt_deg=9.0, back_r=0.030,
        upright=(0.030, 0.016, 0.340), upright_x=0.150, upright_y=-0.260, upright_zc=0.550,
        column_r=0.028, column_z=(0.075, 0.400),
        hub_r=0.045, hub_z=(0.035, 0.090),
        spoke=(0.040, 0.250, 0.022), spoke_zc=0.056, spoke_n=5, spoke_rc=0.125,
        wheel_r=0.027, wheel_w=0.020, wheel_dist=0.220,
    )


def chair_expected_dims(P):
    """由零件参数解析推算的设计包围盒（独立于网格构建代码，用作 1% 校验基准）。"""
    (bw, bd, bh), (bx, by, bz) = P["back"], P["back_center"]
    r, a = P["back_r"], math.radians(P["back_tilt_deg"])
    cz = bh / 2.0 - r
    y_rear = by + ((-bd / 2.0 + r) * math.cos(a) - cz * math.sin(a)) - r          # 靠背后倾后的最后点
    z_top = bz + ((bd / 2.0 - r) * math.sin(a) + cz * math.cos(a)) + r             # 靠背顶点
    half_w = max(bw, P["seat"][0]) / 2.0
    spoke_reach = P["spoke_rc"] + P["spoke"][1] / 2.0
    half_w = max(half_w, spoke_reach * math.cos(math.radians(18.0)), P["wheel_dist"] + P["wheel_r"])
    y_front = max(P["seat"][1] / 2.0, spoke_reach, P["wheel_dist"] + P["wheel_r"])
    return (2.0 * half_w, y_front - y_rear, z_top)


def build_chair(coll, mats):
    """皮质高背转椅：坐垫 + 靠背 + 支柱 + 五星脚轮底座。零件逐个布尔并集成单一壳体。"""
    P = chair_params()

    def box(size, center, r, segs, rot=None):
        bm = rounded_box_bm(size, r, segs)
        xform(bm, bm.verts, rot, center)
        return part_mesh(bm, "chair_part")

    def cyl(radius, z0, z1, center, rot=None, segs=24):
        bm = cylinder_bm(radius, z0, z1, segs)
        xform(bm, bm.verts, rot, center)
        return part_mesh(bm, "chair_part")

    rot_x = Matrix.Rotation(math.radians(P["back_tilt_deg"]), 3, 'X')
    chair = merge_parts([box(P["seat"], (0.0, 0.0, P["seat_zc"]), 0.035, 4)], "Chair", coll)
    # (零件网格, 材质索引)：0 = 皮质，1 = 金属
    parts = [
        (box(P["plate"], P["plate_c"], 0.008, 2), 1),
        (box(P["back"], P["back_center"], P["back_r"], 4, rot_x), 0),
        (box(P["upright"], (P["upright_x"], P["upright_y"], P["upright_zc"]), 0.005, 2), 1),
        (box(P["upright"], (-P["upright_x"], P["upright_y"], P["upright_zc"]), 0.005, 2), 1),
        (cyl(P["column_r"], P["column_z"][0], P["column_z"][1], (0.0, 0.0, 0.0)), 1),
        (cyl(P["hub_r"], P["hub_z"][0], P["hub_z"][1], (0.0, 0.0, 0.0)), 1),
    ]
    for k in range(P["spoke_n"]):
        a = math.radians(90.0 + 360.0 * k / P["spoke_n"])
        sw, sl, st = P["spoke"]
        bm = rounded_box_bm((sw, sl, st), 0.008, 2)
        xform(bm, bm.verts, Matrix.Rotation(a - math.pi / 2.0, 3, 'Z'),
              (P["spoke_rc"] * math.cos(a), P["spoke_rc"] * math.sin(a), P["spoke_zc"]))
        parts.append((part_mesh(bm, "chair_part"), 1))
        # 脚轮：轴向沿切线方向（先绕 X 转 90° 让轴从 Z 变为 -Y，再绕 Z 转到切线方向）
        wheel_rot = Matrix.Rotation(a, 3, 'Z') @ Matrix.Rotation(math.pi / 2.0, 3, 'X')
        parts.append((cyl(P["wheel_r"], -P["wheel_w"] / 2.0, P["wheel_w"] / 2.0,
                          (P["wheel_dist"] * math.cos(a), P["wheel_dist"] * math.sin(a), P["wheel_r"]),
                          wheel_rot, 20), 1))
    chair.data.materials.append(mats["leather"])
    chair.data.materials.append(mats["chair_metal"])
    for me, mat_index in parts:
        part = bpy.data.objects.new("ChairPart", me)
        coll.objects.link(part)
        part.data.materials.append(mats["leather"])
        part.data.materials.append(mats["chair_metal"])
        for poly in part.data.polygons:
            poly.material_index = mat_index
        apply_boolean(chair, part, 'UNION')
        me_name = me.name
        bpy.data.objects.remove(part)
        if bpy.data.meshes.get(me_name) is not None and bpy.data.meshes[me_name].users == 0:
            bpy.data.meshes.remove(bpy.data.meshes[me_name])
    chair.name = "Chair"
    chair.data.name = "Chair"
    ok, info = check_watertight(chair)
    require(ok and info["shells"] == 1, "座椅并集后应为单一 Watertight 壳体: %s" % info)
    chair["seat_height"] = P["seat_zc"] + P["seat"][2] / 2.0
    chair["back_height"] = chair_expected_dims(P)[2]
    return chair


def chip_profile():
    C = CFG
    R, T = C["chip_radius"], C["chip_thick"]
    b, g = 0.0005, 0.00028                 # 边缘倒角 / 环形凹槽深度
    rg1, rg2 = 0.0132, 0.0146              # 顶/底面环形凹槽半径
    rr, rd = 0.0118, 0.00045               # 底面中心凹槽（容纳下一枚筹码的浮雕数字）
    r1, r2 = 0.0098, 0.0104                # 顶面细环
    pts = [(0.0, rd), (rr, rd), (rr, 0.0), (rg1, 0.0), (rg1, g), (rg2, g), (rg2, 0.0), (R - b, 0.0)]
    pts += arc_pts(R - b, b, b, -90, 0, 3)[1:]
    pts += arc_pts(R - b, T - b, b, 0, 90, 3)[1:]
    pts += [(rg2, T), (rg2, T - g), (rg1, T - g), (rg1, T), (r2, T), (r1, T), (0.0, T)]
    return pts


def denom_info(denom):
    return [d for d in DENOMS if d[0] == denom][0]


def build_chip(coll, mats, denom):
    """单枚筹码：旋转成型的本体（边缘条纹 / 环形凹槽 用顶点色与几何表现）+ 浮雕面值（布尔并集）。"""
    C = CFG
    R, T = C["chip_radius"], C["chip_thick"]
    _, _, body, stripe, digit = denom_info(denom)
    bm = bmesh.new()
    bm.from_mesh(part_mesh(revolve_bm(chip_profile(), CHIP_SEGS), "chip_body"))
    chip = bm_to_object(bm, "Chip_%d" % denom, coll, 40.0)
    dark = tuple(c * 0.42 for c in body)
    seg = 2.0 * math.pi / CHIP_SEGS

    def color_of(poly):
        c = poly.center
        r = math.hypot(c.x, c.y)
        in_stripe = int((math.atan2(c.y, c.x) % (2.0 * math.pi)) / seg) % 6 < 2
        if r >= 0.0146 - 1e-7:                                   # 侧壁 + 倒角 + 顶/底外环
            return (*(stripe if in_stripe else body), 1.0)
        if r >= 0.0132 - 1e-7 or (c.z < 0.00045 + 1e-6 and r < 0.0132):
            return (*dark, 1.0)                                   # 凹槽与底面中心
        if r >= 0.0098 - 1e-7 and c.z > T * 0.5:
            return (*stripe, 1.0)                                 # 顶面细环
        return (*body, 1.0)
    paint_faces(chip, color_of)

    text = str(denom)
    height = min(0.0090, 0.0177 / sum(CHAR_ADV[c] for c in text))
    union_all(chip, build_relief(coll, "ChipGlyph", text_strokes(text, height), 0.105 * height,
                                 T - 0.00025, T + C["chip_relief"], (*digit, 1.0)), mats["token"])
    require(check_watertight(chip)[1]["shells"] == 1, "筹码并集后应为单一壳体")
    chip["denomination"] = denom
    chip["radius"] = R
    chip["thickness"] = T
    chip["relief"] = C["chip_relief"]
    return chip


def build_stack(coll, chip_mesh, count):
    """筹码堆：VERTS 实例化父物体 + 共享筹码网格的子物体，导出为 EXT_mesh_gpu_instancing。"""
    T = CFG["chip_thick"]
    rng = np.random.RandomState(1000 + count)
    bm = bmesh.new()
    for k in range(count):
        bm.verts.new((float(rng.uniform(-STACK_JITTER, STACK_JITTER)),
                      float(rng.uniform(-STACK_JITTER, STACK_JITTER)), k * T))
    pts_me = bpy.data.meshes.new("chipstack_%d_pts" % count)
    bm.to_mesh(pts_me)
    bm.free()
    parent = bpy.data.objects.new("chipstack_%d" % count, pts_me)
    coll.objects.link(parent)
    parent.instance_type = 'VERTS'
    parent["count"] = count
    parent["pitch"] = T
    child = bpy.data.objects.new("chipstack_%d_chip" % count, chip_mesh)
    coll.objects.link(child)
    child.parent = parent
    return parent, child


BUTTONS = (
    # (文件名, 字样, 环色)
    ("button_dealer", "D", (0.030, 0.030, 0.035)),
    ("button_sb", "SB", (0.040, 0.180, 0.700)),
    ("button_bb", "BB", (0.740, 0.055, 0.060)),
)


def build_button(coll, mats, label, ring_color):
    """庄家钮 / 盲注钮：白色圆盘 + 彩色侧壁与外环 + 浮雕字样。"""
    C = CFG
    R, T = C["button_radius"], C["button_thick"]
    b = 0.0008
    prof = [(0.0, 0.0), (R - b, 0.0)]
    prof += arc_pts(R - b, b, b, -90, 0, 3)[1:]
    prof += arc_pts(R - b, T - b, b, 0, 90, 3)[1:]
    prof.append((0.0, T))
    bm = bmesh.new()
    bm.from_mesh(part_mesh(revolve_bm(prof, 40), "button"))
    ob = bm_to_object(bm, "Button_" + label, coll, 40.0)
    white = (0.930, 0.920, 0.880)

    def color_of(poly):
        c = poly.center
        r = math.hypot(c.x, c.y)
        if c.z < T - 0.0012 and r > R - 0.004:
            return (*ring_color, 1.0)
        if r >= 0.0205:
            return (*ring_color, 1.0)
        return (*white, 1.0)
    paint_faces(ob, color_of)
    height = 0.026 if len(label) == 1 else 0.0155
    union_all(ob, build_relief(coll, "ButtonGlyph", text_strokes(label, height), 0.11 * height,
                               T - 0.0002, T + C["button_relief"], (*ring_color, 1.0)), mats["token"])
    require(check_watertight(ob)[1]["shells"] == 1, "按钮并集后应为单一壳体")
    ob["label"] = label
    ob["radius"] = R
    ob["thickness"] = T
    return ob


def build_card(coll, mats):
    """扑克牌薄片：正面（白）材质 0，背面与侧边（花纹贴图）材质 1。"""
    C = CFG
    W, H, T, cr = C["card_w"], C["card_h"], C["card_t"], 0.0045
    n = 6
    outline = []
    for (cx, cy, a0) in ((W / 2 - cr, H / 2 - cr, 0), (-W / 2 + cr, H / 2 - cr, 90),
                         (-W / 2 + cr, -H / 2 + cr, 180), (W / 2 - cr, -H / 2 + cr, 270)):
        for i in range(n):
            a = math.radians(a0 + 90.0 * i / n)
            outline.append((cx + cr * math.cos(a), cy + cr * math.sin(a)))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    top = [bm.verts.new((x, y, T)) for (x, y) in outline]
    bot = [bm.verts.new((x, y, 0.0)) for (x, y) in outline]
    k = len(outline)
    f_top = bm.faces.new(top)
    f_bot = bm.faces.new(bot)
    sides = [bm.faces.new((top[i], top[(i + 1) % k], bot[(i + 1) % k], bot[i])) for i in range(k)]
    for f in [f_top, f_bot] + sides:
        for loop in f.loops:
            loop[uv].uv = ((loop.vert.co.x + W / 2) / W, (loop.vert.co.y + H / 2) / H)
    for f in sides:
        f.material_index = 1
    f_bot.material_index = 1
    card = bm_to_object(bm, "Card", coll, 35.0)
    card.data.materials.append(mats["card_face"])
    card.data.materials.append(mats["card_back"])
    card["width"] = W
    card["height"] = H
    card["thickness"] = T
    return card



# ----------------------------------------------------------------------------
# 5. 材质 / 校验 / 导出
# ----------------------------------------------------------------------------
def make_material(name, color=(0.8, 0.8, 0.8), roughness=0.5, metallic=0.0, emission=None,
                  emission_strength=0.0, coat=0.0, image=None, alpha=1.0, vertex_alpha=False,
                  vertex_color=False):
    """统一 PBR 材质：Principled BSDF（Base Color / Roughness / Metallic）。

    vertex_color: 用 "Col" 顶点色乘 Base Color（筹码 / 按钮）。
    vertex_alpha: 柔光带，颜色与 alpha 都来自 "Col" 顶点色。
    """
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:          # 旧版 Blender 兼容（5.x 默认即节点材质）
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    require(bsdf is not None, "材质 %s 缺少 Principled BSDF" % name)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if coat:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if image is not None:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        require(image.packed_file is not None, "材质 %s 引用的贴图未打包" % name)
        nt.links.new(tc.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if vertex_alpha or vertex_color:
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
        if vertex_alpha:
            nt.links.new(attr.outputs["Alpha"], bsdf.inputs["Alpha"])
    mat.use_backface_culling = True
    if alpha < 1.0 or vertex_alpha:
        mat.surface_render_method = 'BLENDED'
    return mat


def build_materials():
    felt_img = make_felt_texture().to_image("tex_felt")
    wood_img = make_wood_texture().to_image("tex_wood")
    card_img = make_cardback_texture().to_image("tex_card_back")
    return {
        "felt": make_material("Felt", roughness=0.92, image=felt_img),
        "wood": make_material("Wood", roughness=0.32, coat=0.35, image=wood_img),
        "metal": make_material("CupHolder", color=(0.80, 0.80, 0.82), roughness=0.28, metallic=1.0),
        "dark_metal": make_material("DarkBronze", color=(0.14, 0.10, 0.07), roughness=0.42, metallic=0.9),
        "led": make_material("LedStrip", color=(1.0, 0.82, 0.48), roughness=0.40,
                             emission=(1.0, 0.72, 0.36), emission_strength=6.0),
        "glow": make_material("LedGlow", color=(1.0, 0.80, 0.45), roughness=0.50,
                              emission=(1.0, 0.72, 0.36), emission_strength=1.0, vertex_alpha=True),
        "token": make_material("CasinoToken", color=(1.0, 1.0, 1.0), roughness=0.32, coat=0.30, vertex_color=True),
        "leather": make_material("Leather", color=(0.135, 0.024, 0.030), roughness=0.44, coat=0.22),
        "chair_metal": make_material("ChairMetal", color=(0.12, 0.115, 0.11), roughness=0.38, metallic=1.0),
        "card_face": make_material("CardFace", color=(0.94, 0.94, 0.92), roughness=0.45),
        "card_back": make_material("CardBack", roughness=0.42, image=card_img),
    }


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def unique_tris(objects):
    """一组导出对象里不重复网格的三角面总和。"""
    seen, total = set(), 0
    for ob in objects:
        me = ob.data
        if me is None or me.name in seen:
            continue
        seen.add(me.name)
        total += tri_count(me)
    return total


def mesh_watertight(me):
    """Watertight 判定：每条边恰好 2 个面、无游离点、每个壳体有向体积为正、无零面积面。"""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.index_update()
    bm.edges.index_update()
    bm.faces.index_update()
    bad_edges = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    loose_verts = sum(1 for v in bm.verts if not v.link_edges)
    shells = list(iter_shells(bm))
    negative = sum(1 for faces in shells if shell_volume(faces) <= 0.0)
    zero = sum(1 for f in bm.faces if f.calc_area() <= 0.0)
    bm.free()
    ok = len(shells) > 0 and bad_edges == 0 and loose_verts == 0 and negative == 0 and zero == 0
    return ok, dict(shells=len(shells), bad_edges=bad_edges, loose_verts=loose_verts,
                    negative_shells=negative, zero_area=zero)


def check_watertight(ob):
    return mesh_watertight(ob.data)


def mesh_bbox(ob):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    mw = ob.matrix_world
    for v in ob.data.vertices:
        w = mw @ v.co
        for i in range(3):
            lo[i] = min(lo[i], w[i])
            hi[i] = max(hi[i], w[i])
    return lo, hi


def objects_bbox(objects):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for ob in objects:
        a, b = mesh_bbox(ob)
        for i in range(3):
            lo[i] = min(lo[i], a[i])
            hi[i] = max(hi[i], b[i])
    return lo, hi


def stack_bbox(parent, child):
    """筹码堆包围盒 = 子物体（筹码）包围盒平移到每个实例顶点上后的并集。"""
    a, b = mesh_bbox(child)
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for v in parent.data.vertices:
        for i in range(3):
            lo[i] = min(lo[i], a[i] + v.co[i])
            hi[i] = max(hi[i], b[i] + v.co[i])
    return lo, hi


def assert_dims(label, lo, hi, expected, tol=DIM_TOL):
    """实测包围盒与设计尺寸逐轴比较，偏差超过 tol（1%）即断言失败。"""
    dims = tuple(hi[i] - lo[i] for i in range(3))
    for axis, (got, exp) in enumerate(zip(dims, expected)):
        require(abs(got - exp) <= tol * exp,
                "尺寸偏差超过 %.0f%%: %s 轴%s 实测 %.5f m / 设计 %.5f m" % (tol * 100, label, "XYZ"[axis], got, exp))
    return dims


def export_glb(filename, objects):
    path = safe_path("assets", filename)
    for ob in bpy.data.objects:
        ob.select_set(False)
    for ob in objects:
        ob.hide_set(False)
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, use_visible=False, export_apply=True,
        export_texcoords=True, export_materials='EXPORT', export_image_format='JPEG', export_jpeg_quality=90,
        export_vertex_color='ACTIVE', export_extras=True, export_cameras=False, export_lights=False,
        export_animations=False, export_skins=False, export_morph=False, export_gpu_instances=True,
    )
    require(os.path.isfile(path) and os.path.getsize(path) > 0, "GLB 未生成: %s" % filename)
    return filename


def read_glb_info(filename):
    """读回 GLB 的 JSON 块做二次校验（面数、顶点色、扩展等）。只读 assets/ 目录内经 safe_path 限定的文件。"""
    path = safe_path("assets", filename)
    with open(path, "rb") as fh:
        data = fh.read()
    require(data[:4] == b"glTF", "GLB 魔数错误: %s" % filename)
    jlen = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + jlen].decode("utf-8"))
    tris = 0
    for mesh in doc.get("meshes", []):
        for prim in mesh["primitives"]:
            if "indices" in prim:
                tris += doc["accessors"][prim["indices"]]["count"] // 3
            else:
                tris += doc["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
    return dict(bytes=len(data), mesh_tris=tris, meshes=len(doc.get("meshes", [])), nodes=len(doc.get("nodes", [])),
                materials=len(doc.get("materials", [])), images=[im.get("mimeType") for im in doc.get("images", [])],
                extensions=doc.get("extensionsUsed", []), doc=doc)


def glb_primitives(info):
    return [prim for mesh in info["doc"]["meshes"] for prim in mesh["primitives"]]


def check_vertex_color(info, want_alpha=False):
    """want_alpha=False：要求所有 primitive 都带 COLOR_0（筹码/钮）；
    want_alpha=True：要求存在带 RGBA 顶点色且 alphaMode=BLEND 的 primitive（赌桌柔光带）。"""
    prims = glb_primitives(info)
    colored = [p for p in prims if "COLOR_0" in p["attributes"]]
    if not want_alpha:
        require(len(colored) == len(prims), "GLB 有 %d/%d 个 primitive 缺少顶点色 COLOR_0" % (len(prims) - len(colored), len(prims)))
        return
    require(colored, "GLB 缺少带顶点色的 primitive（柔光带）")
    types = {info["doc"]["accessors"][p["attributes"]["COLOR_0"]]["type"] for p in colored}
    require("VEC4" in types, "柔光带的顶点色应为 VEC4（带 alpha），实测 %s" % types)
    modes = {info["doc"]["materials"][p["material"]].get("alphaMode", "OPAQUE") for p in colored}
    require("BLEND" in modes, "柔光带材质应为 alphaMode=BLEND，实测 %s" % modes)



# ----------------------------------------------------------------------------
# 6. 工程文件场景 / 预览 / 主流程
# ----------------------------------------------------------------------------
def look_at(ob, target):
    """让对象的 -Z 轴指向 target。新建对象的 matrix_world 尚未求值，因此直接用 location。"""
    direction = Vector(target) - Vector(ob.location)
    require(direction.length > 1e-9, "look_at: 目标与位置重合")
    ob.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def assemble_scene():
    """SRC 下的资产源集合保持隐藏；SHOW 用集合实例摆出完整牌桌。"""
    scene = bpy.context.scene
    show = new_collection("SHOW", scene.collection)

    def inst(name, source, loc=(0.0, 0.0, 0.0), rot_z=0.0):
        ob = bpy.data.objects.new(name, None)
        ob.instance_type = 'COLLECTION'
        ob.instance_collection = bpy.data.collections[source]
        ob.empty_display_size = 0.04
        ob.location = loc
        ob.rotation_euler = (0.0, 0.0, rot_z)
        show.objects.link(ob)
        return ob

    H = CFG["felt_top_z"]
    inst("Table", "table")
    for i, (dx, dy) in enumerate(seat_dirs()):
        d = rail_extent(dx, dy) + CFG["chair_gap"] + CFG["chair_seat_d"] / 2.0
        inst("Chair_%d" % i, "chair", (dx * d, dy * d, 0.0), math.atan2(dy, dx) + math.pi / 2.0)
    for k, denom in enumerate([d[0] for d in DENOMS]):
        inst("Chip_%d" % denom, "chip_%d" % denom, (-0.36 + 0.075 * k, -0.30, H))
    for k, count in enumerate(CFG["stack_counts"]):
        inst("Stack_%d" % count, "chipstack_%d" % count, (-0.36 + 0.075 * k, -0.13, H))
    for k, (fname, label, _) in enumerate(BUTTONS):
        inst("Button_%s" % label, fname, (0.30 + 0.075 * k, -0.30, H))
    inst("Card", "card_back", (0.16, -0.16, H))
    # 资产源集合都在坐标原点，会和展示用的实例重叠（比如源椅子正好立在桌面中心）。
    # "视口中隐藏"不影响渲染，所以渲染也要一并隐藏，保证 .blend 里 F12 渲染出来的是干净的整桌。
    bpy.context.view_layer.layer_collection.children["SRC"].hide_viewport = True
    bpy.data.collections["SRC"].hide_render = True


def build_stage(floor_material):
    """只为 .blend 工程与预览图服务：相机、三点布光、地面。不参与导出。"""
    scene = bpy.context.scene
    stage = new_collection("STAGE", scene.collection)

    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12.0)
    floor = bm_to_object(bm, "Floor", stage, 35.0)
    floor.data.materials.append(floor_material)

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 30.0
    cam = bpy.data.objects.new("Camera", cam_data)
    stage.objects.link(cam)
    cam.location = (2.7, -3.5, 2.3)
    scene.camera = cam
    look_at(cam, (0.0, 0.0, 0.80))

    def light(name, kind, loc, energy, color, target=(0.0, 0.0, 0.78), size=None, spot_deg=None):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        data.color = color
        if size is not None:
            data.size = size
        if spot_deg is not None:
            data.spot_size = math.radians(spot_deg)
            data.spot_blend = 0.6
        ob = bpy.data.objects.new(name, data)
        stage.objects.link(ob)
        ob.location = loc
        look_at(ob, target)
        return ob

    light("KeySpot", 'SPOT', (0.0, -0.4, 3.1), 1800.0, (1.0, 0.86, 0.68), spot_deg=62.0)   # 顶部聚光
    light("FillArea", 'AREA', (-3.2, -1.5, 2.3), 160.0, (0.55, 0.70, 1.0), size=3.0)        # 冷色补光
    light("RimArea", 'AREA', (0.6, 3.6, 2.0), 260.0, (0.60, 0.75, 1.0), size=2.5)           # 轮廓逆光
    world = bpy.data.worlds.new("World")
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = (0.004, 0.005, 0.009, 1.0)
    scene.world = world
    return cam


def render_previews(cam):
    """可选：渲染预览图并导出贴图 PNG（-- --render-preview）。失败只提示，不影响交付物。"""
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    for cand in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        if cand in engines:
            scene.render.engine = cand
            break
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = 'PNG'
    for img in bpy.data.images:
        if img.name.startswith("tex_"):
            img.filepath_raw = safe_path("previews", img.name + ".png")
            img.file_format = 'PNG'
            img.save()
    shots = (
        ("overview", (2.7, -3.5, 2.3), (0.0, 0.0, 0.80), 30.0),
        ("top", (0.0, 0.0, 5.2), (0.0, 0.0, 0.75), 38.0),
        ("tokens", (0.10, -0.92, 1.30), (-0.12, -0.22, 0.75), 50.0),
        ("chair", (1.9, -2.2, 1.5), (0.0, -1.15, 0.70), 40.0),
    )
    for name, loc, target, lens in shots:
        cam.location = loc
        cam.data.lens = lens
        look_at(cam, target)
        scene.render.filepath = safe_path("previews", name + ".png")
        bpy.ops.render.render(write_still=True)
        log("预览图:", scene.render.filepath)


def print_report(rows, total):
    bar = "=" * 112
    print("")
    print(bar)
    print("  资产校验报告（Watertight / 面数 / 包围盒 均已通过断言）")
    print(bar)
    print("  %-16s %-18s %8s %5s %10s  %-28s %s" % ("资产", "文件", "三角面", "实例", "渲染三角面", "包围盒 X×Y×Z (m)", "大小"))
    for r in rows:
        dims = " × ".join("%.4f" % d for d in r["dims"])
        print("  %-16s %-18s %8d %5d %10d  %-28s %.1f KB" % (
            r["label"], r["id"] + ".glb", r["tris"], r["instances"], r["tris"] * r["instances"], dims,
            r["bytes"] / 1024.0))
    print(bar)
    print("  唯一网格三角面合计: %d / %d" % (total, MAX_TOTAL_TRIS))
    print("  场景内渲染三角面合计: %d" % sum(r["tris"] * r["instances"] for r in rows))
    print("  贴图: tex_felt 1024×1024, tex_wood 1024×256, tex_card_back 1024×1024（上限 %d）" % MAX_TEXTURE)
    print(bar)
    print("")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(ASSET_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.name = "Poker"
    src = new_collection("SRC", scene.collection)
    mats = build_materials()
    rows = []
    T = CFG["chip_thick"]

    def finish_asset(asset_id, label, check_objs, expected, export_objs=None, instanced=1, bbox=None):
        """Watertight -> 尺寸 -> 导出 -> 读回校验 -> 记账。"""
        for ob in check_objs:
            if ob.type == 'MESH' and len(ob.data.polygons) > 0:
                ok, info = check_watertight(ob)
                require(ok, "%s / %s 不是 Watertight: %s" % (label, ob.name, info))
        lo, hi = bbox if bbox is not None else objects_bbox(check_objs)
        dims = assert_dims(label, lo, hi, expected)
        objs = export_objs or check_objs
        info = read_glb_info(export_glb(asset_id + ".glb", objs))
        tris = unique_tris(objs)
        require(info["mesh_tris"] == tris,
                "%s GLB 内三角面 %d 与 Blender 网格 %d 不一致" % (asset_id, info["mesh_tris"], tris))
        rows.append(dict(id=asset_id, label=label, file="assets/%s.glb" % asset_id, tris=tris,
                         instances=instanced, dims=[round(d, 5) for d in dims], bytes=info["bytes"],
                         nodes=info["nodes"], materials=info["materials"], extensions=info["extensions"]))
        return info

    # ---- 1. 赌桌
    table_objs = build_table(new_collection("table", src), mats)
    info = finish_asset("table", "赌桌", table_objs, EXPECTED_DIMS["table"])
    require("KHR_materials_emissive_strength" in info["extensions"], "灯带自发光未导出")
    require(len(info["images"]) == 2, "赌桌应内嵌毛毡与木纹两张贴图")
    check_vertex_color(info, want_alpha=True)
    cup_xy = list(table_objs[1]["cup_xy"])

    # ---- 2. 座椅（1 把源模型，4 把 90° 等距围绕桌面）
    chair = build_chair(new_collection("chair", src), mats)
    chair_exp = chair_expected_dims(chair_params())
    placed = []
    c_chairs = new_collection("chairs", src)
    for i, (dx, dy) in enumerate(seat_dirs()):
        d = rail_extent(dx, dy) + CFG["chair_gap"] + CFG["chair_seat_d"] / 2.0
        ob = bpy.data.objects.new("chair_seat%d" % i, chair.data)
        c_chairs.objects.link(ob)
        ob.location = (dx * d, dy * d, 0.0)
        ob.rotation_euler = (0.0, 0.0, math.atan2(dy, dx) + math.pi / 2.0)
        ob["seat"] = i
        placed.append(ob)
    finish_asset("chairs", "座椅 ×4", [chair], chair_exp, export_objs=placed, instanced=4)

    # ---- 3. 筹码（四种面值）
    chip_meshes = {}
    for denom, color_name, *_ in DENOMS:
        chip = build_chip(new_collection("chip_%d" % denom, src), mats, denom)
        chip_meshes[denom] = chip.data
        info = finish_asset("chip_%d" % denom, "筹码 %d(%s)" % (denom, color_name), [chip], EXPECTED_DIMS["chip"])
        check_vertex_color(info)
        require(info["materials"] == 1, "单枚筹码应为单一材质（单次 draw call）")

    # ---- 4. 筹码堆（5 / 10 / 25 / 50 枚，GPU 实例）
    chip_h = CFG["chip_thick"] + CFG["chip_relief"]
    for count in CFG["stack_counts"]:
        parent, child = build_stack(new_collection("chipstack_%d" % count, src), chip_meshes[25], count)
        expected = (2 * CFG["chip_radius"] + 2 * STACK_JITTER, 2 * CFG["chip_radius"] + 2 * STACK_JITTER,
                    (count - 1) * T + chip_h)
        info = finish_asset("chipstack_%d" % count, "筹码堆 %d 枚" % count, [child], expected,
                            export_objs=[parent, child], instanced=count, bbox=stack_bbox(parent, child))
        require("EXT_mesh_gpu_instancing" in info["extensions"], "筹码堆应以 GPU 实例扩展导出")
        check_vertex_color(info)

    # ---- 5. 庄家钮 / 盲注钮
    for fname, label, ring in BUTTONS:
        ob = build_button(new_collection(fname, src), mats, label, ring)
        info = finish_asset(fname, "按钮 " + label, [ob], EXPECTED_DIMS["button"])
        check_vertex_color(info)

    # ---- 6. 扑克牌背
    card = build_card(new_collection("card_back", src), mats)
    info = finish_asset("card_back", "扑克牌背", [card], EXPECTED_DIMS["card_back"])
    require(len(info["images"]) == 1 and all("TEXCOORD_0" in p["attributes"] for p in glb_primitives(info)),
            "牌背贴图 / UV 未导出")

    total = sum(r["tris"] for r in rows)
    require(total <= MAX_TOTAL_TRIS, "总三角面 %d 超过上限 %d" % (total, MAX_TOTAL_TRIS))

    # ---- 工程文件
    cam = build_stage(make_material("Floor", color=(0.020, 0.019, 0.022), roughness=0.55))
    assemble_scene()
    blend_path = safe_path(".", "poker_scene.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    log("已保存工程:", blend_path)

    manifest = dict(
        params=dict(felt_top_z=CFG["felt_top_z"], felt_half_len=CFG["felt_half_len"], felt_radius=CFG["felt_radius"],
                    rail_width=CFG["rail_width"], chip_radius=CFG["chip_radius"], chip_thick=CFG["chip_thick"],
                    chip_relief=CFG["chip_relief"], card_w=CFG["card_w"], card_h=CFG["card_h"], card_t=CFG["card_t"],
                    button_radius=CFG["button_radius"], seat_angles_deg=list(CFG["seat_angles_deg"]), cup_xy=cup_xy),
        assets=rows, total_unique_tris=total,
    )
    manifest_path = pathlib.Path(safe_path("assets", "manifest.json"))
    require(manifest_path.parent.resolve() == pathlib.Path(ASSET_DIR).resolve(), "manifest 落点不在 assets/ 内")
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    if RENDER_PREVIEW:
        try:
            os.makedirs(PREVIEW_DIR, exist_ok=True)
            render_previews(cam)
        except Exception as exc:  # 预览只是辅助，不阻断交付
            log("预览渲染失败（不影响交付物）:", repr(exc))

    print_report(rows, total)


if __name__ == "__main__":
    main()
