"""
Palette to Room — art-direction previews (not production assets): blockout furniture in the still life's
materials, rendered small and fast for approval of the composition.

    blender -b --factory-startup -P scripts/palette-to-room/concept_previews.py -- \
        --concept felt|palette --tex scripts/palette-to-room/textures --out <dir> --res 1280x800 --samples 32
        [--name <file>] [--passes 1]

felt:    one FAI-style velvet barrel chair before an arched plaster niche; its velvet falls from above and
         pools beside it; a bronze sphere rests in the seat; the turned walnut table beside.
palette: a designer's material palette in focus in the foreground; the room made of it behind, soft.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_still_life as sl  # noqa: E402  (materials, helpers, render settings)

CONCEPT = sl.opt("--concept", "felt")


# ---------------------------------------------------------------------------
# Blockout helpers
# ---------------------------------------------------------------------------
def soft_box(name, mat, size, loc, rot_z=0.0, n=6.0, cuts=14, idx=sl.IDX_OBJECT, dent=None):
    """A rounded box (a superellipsoid, `n` sets how square): upholstery and soft pieces.
    dent = (x, y, radius, depth) presses the top in, as a weight would."""
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    bmesh.ops.create_cube(bm, size=2.0, calc_uvs=True)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    sx, sy, sz = (s / 2 for s in size)
    for v in bm.verts:
        x, y, z = v.co
        k = (abs(x) ** n + abs(y) ** n + abs(z) ** n) ** (-1.0 / n)
        v.co = Vector((x * k * sx, y * k * sy, z * k * sz))
        if dent and v.co.z > 0:
            dx, dy, r, depth = dent
            d = math.hypot(v.co.x - dx, v.co.y - dy)
            if d < r * 1.6:
                t = max(0.0, 1 - (d / r) ** 2)
                v.co.z -= depth * t ** 1.4 - depth * 0.12 * math.exp(-((d - r) / (0.25 * r)) ** 2)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = sl.link_obj(name, me)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    sl.smooth(obj)
    obj.data.materials.append(mat)
    obj.pass_index = idx
    return obj


def hard_box(name, mat, size, loc, rot_z=0.0, bevel=0.006):
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    bmesh.ops.create_cube(bm, size=1.0, calc_uvs=True)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = sl.link_obj(name, me)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    b = obj.modifiers.new("Bevel", "BEVEL")
    b.width = bevel
    b.segments = 3
    obj.data.materials.append(mat)
    obj.pass_index = sl.IDX_OBJECT
    return obj


def cylinder(name, mat, r0, r1, h, loc, seg=48):
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=h, calc_uvs=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = sl.link_obj(name, me)
    obj.location = (loc[0], loc[1], loc[2] + h / 2)
    for p in obj.data.polygons:
        p.use_smooth = abs(p.normal.z) < 0.5
    b = obj.modifiers.new("Bevel", "BEVEL")
    b.width = min(0.006, h / 4)
    b.segments = 3
    b.limit_method = "ANGLE"
    obj.data.materials.append(mat)
    obj.pass_index = sl.IDX_OBJECT
    return obj


def place(objs, loc, rot_z):
    """Parents pieces to an empty so a whole piece of furniture can be placed and turned."""
    root = bpy.data.objects.new("Group", None)
    bpy.context.scene.collection.objects.link(root)
    for o in objs:
        o.parent = root
    root.location = loc
    root.rotation_euler = (0, 0, math.radians(rot_z))
    return root


# ---------------------------------------------------------------------------
# Furniture (after FAI pieces; blockouts)
# ---------------------------------------------------------------------------
def barrel_chair(m, ball=True):
    """After FAI's olive velvet lounge chair: a continuous rounded shell (back flowing into the arms),
    a deep seat cushion, walnut caps on the arm fronts, slim walnut legs."""
    R, arm, base_z, t = 0.37, 0.24, 0.2, 0.15
    path = []  # (x, y, outward normal x, y, top height)
    for i in range(8):
        y = -arm + arm * i / 8
        path.append((-R, y, -1.0, 0.0))
    for i in range(41):
        a = math.pi - math.pi * i / 40
        path.append((R * math.cos(a), R * math.sin(a), math.cos(a), math.sin(a)))
    for i in range(1, 9):
        path.append((R, -arm * i / 8, 1.0, 0.0))
    # Height: arms 0.62 at the front, rising to 0.76 at the back.
    sec = []
    for (x, y, nx, ny) in path:
        back = max(0.0, y) / R
        top = 0.62 + 0.14 * math.sin(back * math.pi / 2) ** 1.5
        sec.append((x, y, nx, ny, top))
    bm = bmesh.new()
    rings = []
    for (x, y, nx, ny, top) in sec:
        prof = []
        rr = 0.06
        # Rounded section: inner face up, round top, outer face down (n = offset along the normal).
        for j in range(5):
            a = math.pi - (math.pi / 2) * j / 4
            prof.append((-t / 2 + rr + rr * math.cos(a), top - rr + rr * math.sin(a)))
        for j in range(1, 5):
            a = math.pi / 2 - (math.pi / 2) * j / 4
            prof.append((t / 2 - rr + rr * math.cos(a), top - rr + rr * math.sin(a)))
        prof = [(-t / 2, base_z)] + prof + [(t / 2, base_z)]
        rings.append([bm.verts.new((x + nx * o, y + ny * o, z)) for (o, z) in prof])
    for a, b in zip(rings, rings[1:]):
        for j in range(len(a) - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        bm.faces.new((a[-1], b[-1], b[0], a[0]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("Chair shell")
    bm.to_mesh(me)
    shell = sl.link_obj("Chair shell", me)
    sl.smooth(shell)
    sub = shell.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = sub.render_levels = 2
    shell.data.materials.append(m["Velvet"])
    shell.pass_index = sl.IDX_VELVET
    parts = [shell]
    parts.append(soft_box("Chair base", m["Velvet"], (2 * R + 0.02, 0.62, 0.14), (0, -0.02, base_z + 0.07), n=5, idx=sl.IDX_VELVET))
    dent = (0.03, 0.02, 0.13, 0.055) if ball else None
    parts.append(soft_box("Chair seat", m["Velvet"], (2 * R - 0.12, 0.56, 0.15), (0, -0.05, base_z + 0.14 + 0.07), n=4, idx=sl.IDX_VELVET, dent=dent))
    for sx in (-1, 1):
        # A rounded walnut pad on the front of each arm, as on FAI's chair.
        parts.append(soft_box("Arm cap", m["Walnut dark"], (0.08, 0.045, 0.18), (sx * R, -arm - 0.012, 0.5), n=2.6, cuts=8))
        for sy in (-1, 1):
            leg = cylinder("Leg", m["Walnut dark"], 0.021, 0.015, base_z + 0.02, (sx * 0.29, sy * 0.21 - 0.02, 0.0), seg=24)
            leg.rotation_euler = (math.radians(-6 * sy), math.radians(6 * sx), 0)
            parts.append(leg)
    if ball:
        parts.append(sl.sphere("Bronze sphere", m["Bronze"], 0.11, (0.03, -0.03, base_z + 0.14 + 0.15 - 0.055 + 0.11 - 0.012), 5))
    return parts


def sofa(m):
    """After FAI's cognac leather sofa: a deep low base, two seat and two back cushions, square arms."""
    L, D = 2.3, 0.98
    parts = [hard_box("Sofa plinth", m["Walnut"], (L - 0.12, D - 0.12, 0.08), (0, 0, 0.04), bevel=0.01)]
    parts.append(soft_box("Sofa base", m["Leather"], (L, D, 0.22), (0, 0, 0.19), n=8))
    for sx in (-1, 1):
        parts.append(soft_box("Sofa arm", m["Leather"], (0.24, D, 0.42), (sx * (L / 2 - 0.12), 0, 0.5), n=7))
        parts.append(soft_box("Sofa seat", m["Leather"], (L / 2 - 0.24 - 0.01, D - 0.28, 0.17), (sx * (L / 4 - 0.06), -0.1, 0.38), n=5))
        b = soft_box("Sofa back", m["Leather"], (L / 2 - 0.24 - 0.01, 0.24, 0.44), (sx * (L / 4 - 0.06), D / 2 - 0.17, 0.6), n=5)
        b.rotation_euler = (math.radians(-9), 0, 0)
        parts.append(b)
    return parts


def coffee_table(m):
    """After FAI's travertine coffee table on walnut slabs: a long faceted top."""
    w, d, th = 1.15, 0.72, 0.06
    pts = [(-w / 2, 0), (-w / 2 + 0.2, d / 2), (w / 2 - 0.2, d / 2), (w / 2, 0), (w / 2 - 0.2, -d / 2), (-w / 2 + 0.2, -d / 2)]
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, 0.36)) for x, y in pts]
    top = [bm.verts.new((x, y, 0.36 + th)) for x, y in pts]
    for i in range(6):
        j = (i + 1) % 6
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bm.faces.new(top)
    bm.faces.new(bot[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("Coffee top")
    bm.to_mesh(me)
    topo = sl.link_obj("Coffee top", me)
    bv = topo.modifiers.new("Bevel", "BEVEL")
    bv.width = 0.008
    bv.segments = 3
    topo.data.materials.append(m["Travertine"])
    topo.pass_index = sl.IDX_OBJECT
    legs = [hard_box("Coffee leg", m["Walnut"], (0.07, 0.42, 0.36), (sx * 0.34, 0, 0.18), bevel=0.01) for sx in (-1, 1)]
    return [topo] + legs


def arc_lamp(m, h=2.05, reach=1.5):
    """An arc floor lamp: a thin bronze arc from a travertine base to a domed shade."""
    base = cylinder("Lamp base", m["Travertine"], 0.17, 0.16, 0.05, (0, 0, 0))
    curve = bpy.data.curves.new("Lamp arc", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.011
    curve.bevel_resolution = 3
    sp = curve.splines.new("BEZIER")
    sp.bezier_points.add(1)
    p0, p1 = sp.bezier_points
    p0.co = (0, 0, 0.05)
    p0.handle_left = (0, 0, -0.5)
    p0.handle_right = (0, 0, h * 0.9)
    p1.co = (reach, 0, h - 0.25)
    p1.handle_left = (reach * 0.55, 0, h + 0.25)
    p1.handle_right = (reach * 1.2, 0, h - 0.6)
    arc = bpy.data.objects.new("Lamp arc", curve)
    bpy.context.scene.collection.objects.link(arc)
    arc.data.materials.append(m["Bronze"])
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.24)
    for v in list(bm.verts):
        if v.co.z < -0.002:
            bm.verts.remove(v)
    me = bpy.data.meshes.new("Lamp shade")
    bm.to_mesh(me)
    shade = sl.link_obj("Lamp shade", me)
    sl.smooth(shade)
    sol = shade.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.008
    shade.location = (reach, 0, h - 0.5)
    shade.data.materials.append(lamp_shade_mat())
    bulb = bpy.data.lights.new("Lamp bulb", "POINT")
    bulb.energy = 18
    bulb.color = (1.0, 0.82, 0.62)
    bulb.shadow_soft_size = 0.06
    bo = bpy.data.objects.new("Lamp bulb", bulb)
    bpy.context.scene.collection.objects.link(bo)
    bo.location = (reach, 0, h - 0.47)
    return [base, arc, shade, bo]


def lamp_shade_mat():
    mat = bpy.data.materials.get("Shade")
    if mat:
        return mat
    m = sl.Mat("Shade")
    m.set(Roughness=0.35, **{"Base Color": sl.srgb("#efe9df"), "Coat Weight": 0.3})
    return m.m


def rug(m, size, loc):
    mat = bpy.data.materials.get("Rug") or rug_mat()
    obj = soft_box("Rug", mat, (size[0], size[1], 0.018), loc, n=12, cuts=4)
    return obj


def rug_mat():
    m = sl.Mat("Rug")
    m.mapping(1 / 0.05)
    noise = m.node("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    m.link(m.coord, noise.inputs["Vector"])
    col = m.node("ShaderNodeMix", data_type="RGBA")
    col.inputs[6].default_value = sl.srgb("#cbbda5")
    col.inputs[7].default_value = sl.srgb("#d8ccb6")
    m.link(noise.outputs["Fac"], col.inputs["Factor"])
    m.link(col.outputs[2], m.bsdf.inputs["Base Color"])
    nm = m.normal(sl.tex_path("wool_boucle", "wool_boucle_nor_gl_2k.jpg"), 0.6)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(Roughness=1.0, **{"Sheen Weight": 0.5})
    return m.m


def velvet_fountain(mat, xn, y_back, top, w_top=0.12, w_bot=0.86, path=None, pleats=9, step=0.02, nu=64):
    """A length of velvet gathered at the crown of a niche, falling in pleats that fan out to the floor,
    heaping where it lands and running out across the floor in a tongue (`path`: a cubic Bezier in plan,
    from the foot of the fall to the tip)."""
    rb = 0.18
    fall = top - rb
    p0, p1, p2, p3 = (Vector((x, y)) for x, y in path)
    # Arc length of the floor run.
    pts = [((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + (t ** 3) * p3
           for t in (i / 400 for i in range(401))]
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + (b - a).length)
    run = cum[-1]

    def floor_at(d):
        k = 1
        while k < len(cum) - 1 and cum[k] < d:
            k += 1
        a, b = pts[k - 1], pts[k]
        f = (d - cum[k - 1]) / max(1e-9, cum[k] - cum[k - 1])
        c = a.lerp(b, min(1.0, max(0.0, f)))
        t = (b - a).normalized()
        return c, t

    def phase(u, relax=0.0):
        return 2 * math.pi * (pleats * (1 - 0.25 * relax) * u + 0.09 * math.sin(2 * math.pi * 1.7 * u + 0.3) + 0.6 * relax)

    def depth(u, ph):
        """The pleats' depth across the width, uneven as cloth is: some pleats deep, some shallow."""
        amp = 1 + 0.42 * math.sin(2 * math.pi * 1.3 * u + 0.7) + 0.22 * math.sin(2 * math.pi * 3.7 * u + 2.0)
        return amp * (0.65 * math.sin(ph) + 0.35 * math.sin(2.3 * ph + 1.1))

    bend_len = math.pi * rb / 2
    total = fall + bend_len + run
    ns = int(total / step)
    bm = bmesh.new()
    rows = []
    for i in range(ns + 1):
        s = total * i / ns
        row = []
        for j in range(nu + 1):
            u = j / nu
            if s <= fall:
                f = s / fall
                w = w_top + (w_bot - w_top) * f ** 0.55
                a = (0.025 + 0.05 * f) * (w / w_bot) ** 0.7
                ph = phase(u)
                x = xn + (u - 0.5) * w + 0.04 * math.sin(math.pi * f) * math.sin(1.7 * s + 2.2 * u)
                y = y_back - a * depth(u, ph)
                z = top - s
            elif s <= fall + bend_len:
                phi = (s - fall) / rb
                a = 0.075
                d = a * depth(u, phase(u))
                x = xn + (u - 0.5) * w_bot
                y = y_back - rb + rb * math.cos(phi) - math.cos(phi) * d
                z = rb - rb * math.sin(phi) + math.sin(phi) * abs(d)
            else:
                dist = s - fall - bend_len
                q = dist / run
                c, t = floor_at(dist)
                lat = Vector((-t.y, t.x))
                spread = 1 + 0.22 * math.sin(min(1.0, q * 2.2) * math.pi / 2)
                if q > 0.6:
                    spread *= math.sqrt(max(0.0, 1 - ((q - 0.6) / 0.4) ** 2)) * 0.8 + 0.2
                w = w_bot * spread
                ph = phase(u, q)
                env = math.sin(math.pi * u) ** 0.6
                fold = 0.06 * (1 - 0.5 * q) * (0.5 + 0.5 * depth(u, ph) / 1.6) * env
                heap = 0.1 * math.exp(-(dist / 0.36) ** 2) * env
                ripple = 0.026 * (0.5 + 0.5 * math.sin(2 * math.pi * dist / 0.62 + 3.1 * math.sin(2.2 * u))) * env * (1 - 0.4 * q)
                p = c + lat * ((u - 0.5) * w) + t * (0.06 * math.sin(ph) * env * (1 - q))
                x, y = p.x, p.y
                z = 0.006 + fold + heap + ripple
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for i in range(ns):
        for j in range(nu):
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("Velvet fall")
    bm.to_mesh(me)
    obj = sl.link_obj("Velvet fall", me)
    sl.smooth(obj)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.005
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = sub.render_levels = 1
    obj.data.materials.append(mat)
    obj.pass_index = sl.IDX_VELVET
    return obj



# ---------------------------------------------------------------------------
# Sets
# ---------------------------------------------------------------------------
def niche_room(m, xn=0.0, wall_y=1.6, arch_w=1.0, spring=2.3, depth=0.45, floor_mat=None):
    """A plaster room: floor, a wall with a tall arched niche at x = xn (where the velvet comes from)."""
    floor = hard_box("Floor", floor_mat or m["Plaster"], (12, 12, 0.1), (0, wall_y - 4, -0.05), bevel=0.0)
    floor.modifiers.clear()
    floor.pass_index = sl.IDX_WALL
    wall = hard_box("Wall", m["Plaster"], (12, 0.3, 6), (0, wall_y + 0.15, 3), bevel=0.0)
    wall.modifiers.clear()
    wall.pass_index = sl.IDX_WALL
    # The niche: a box and a cylinder cut out of the wall, with a back wall behind.
    r = arch_w / 2
    dy = 0.34 + depth
    cut = hard_box("Cut", m["Plaster"], (arch_w, dy, spring + 0.02), (xn, wall_y + dy / 2 - 0.02, spring / 2 - 0.01), bevel=0.0)
    cut.modifiers.clear()
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=96, radius1=r, radius2=r, depth=dy)
    me = bpy.data.meshes.new("Cut arch")
    bm.to_mesh(me)
    arch = sl.link_obj("Cut arch", me)
    arch.rotation_euler = (math.radians(90), 0, 0)
    arch.location = (xn, wall_y + dy / 2 - 0.02, spring)
    for c in (cut, arch):
        mod = wall.modifiers.new("Niche", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.object = c
        mod.solver = "EXACT"
        c.hide_render = True
        c.display_type = "WIRE"
    back = hard_box("Niche back", m["Plaster"], (arch_w + 0.4, 0.1, spring + r + 0.4), (xn, wall_y + depth + 0.05, (spring + r + 0.4) / 2), bevel=0.0)
    back.modifiers.clear()
    back.pass_index = sl.IDX_WALL
    for o in (floor, wall, back):
        for p in o.data.polygons:
            p.use_smooth = False
    return wall


def felt(m):
    """The velvet pours from the crown of a tall niche, heaps on the floor and runs out to the chair it
    upholsters: the material arriving at its form. A bronze sphere's weight presses the seat."""
    xn, wall_y, depth = -0.95, 1.6, 0.45
    niche_room(m, xn=xn, wall_y=wall_y, arch_w=0.95, spring=1.95, depth=depth, floor_mat=m["Travertine floor"])
    cx, cy = 0.42, -0.3
    place(barrel_chair(m), (cx, cy, 0.0), -22)
    place([sl.side_table(m["Walnut"], (0, 0, 0))], (1.18, 0.12, 0.0), 0)
    y_back = wall_y + depth - 0.16
    path = ((xn, y_back - 0.18), (xn + 0.02, wall_y - 0.75), (cx - 1.0, cy - 0.32), (cx - 0.3, cy - 0.14))
    velvet_fountain(m["Velvet"], xn, y_back, 2.38, path=path)
    # Light: a tall soft key from high front-left (it rakes the pleats and models the chair); a warm source
    # light at the niche's crown, where the velvet comes from; a rim from the right for the velvet's edge.
    key = sl.area("Key", (1.4, 2.2), (-3.3, -0.8, 2.6), (0.2, 0.0, 0.6), float(sl.opt("--key", "380")), (1.0, 0.87, 0.74))
    key.data.spread = math.radians(70)
    sl.area("Crown", (0.5, 0.25), (xn, wall_y + depth - 0.08, 2.36), (xn, wall_y + depth - 0.2, 0.0), 70, (1.0, 0.8, 0.58))
    rim = sl.area("Rim", (0.3, 1.2), (2.0, 0.9, 1.3), (0.4, -0.3, 0.45), 90, (1.0, 0.94, 0.86))
    rim.data.spread = math.radians(35)
    sl.area("Fill", (3.0, 2.0), (1.5, -5.0, 1.2), (0.3, 0.4, 0.6), 9, (0.92, 0.95, 1.0))
    world(0.010)
    cam = sl.camera((0.2, -4.0, 0.9), (0.2, 1.0, 0.9), 36, 3.75)
    cam.data.shift_y = 0.02
    cam.data.dof.aperture_fstop = 7.1


def palette(m):
    """The designer's palette on a travertine plinth, in focus in the foreground (the bronze sphere pressing
    the velvet, as in the still life); behind, softly, the room made of exactly these materials."""
    plain_room(m, wall_y=2.3, floor_mat=m["Travertine floor"])
    place(sofa(m), (0.05, 1.6, 0.0), 0)
    place(coffee_table(m), (0.05, 0.62, 0.0), 3)
    place(barrel_chair(m, ball=False), (1.45, 0.45, 0.0), -40)
    place([sl.side_table(m["Walnut"], (0, 0, 0))], (-1.45, 1.55, 0.0), 0)
    place([rug(m, (3.0, 2.1), (0, 0, 0))], (0.1, 0.85, 0.009), 2)
    place(arc_lamp(m, h=2.1, reach=1.45), (-1.95, 1.25, 0.0), 22)
    # The palette.
    px, py, ph, rz = -0.22, -1.6, 0.62, -6
    sl.block(m["Travertine"], (0.78, 0.44, ph), (px, py, ph / 2), rz)
    top = ph
    rot = Matrix.Rotation(math.radians(rz), 3, "Z")

    def at(lx, ly, z):  # a point on the plinth, in its own turned frame
        v = rot @ Vector((lx, ly, 0))
        return (px + v.x, py + v.y, z)

    # Velvet laid across the top and falling over the front edge; the bronze sphere's weight on it.
    drape("Swatch velvet", m["Velvet"], at(-0.04, -0.22 + 0.006, top), rz, 0.15, 0.3, 0.34, edge_r=0.006)
    sl.sphere("Swatch bronze", m["Bronze"], 0.05, at(-0.04, -0.06, top + 0.006 + 0.05 - 0.004), 5)
    soft_box("Swatch leather", m["Leather"], (0.26, 0.08, 0.012), at(0.14, -0.1, top + 0.006), rot_z=rz + 16, n=8, cuts=8)
    hard_box("Swatch walnut", m["Walnut"], (0.18, 0.07, 0.03), at(0.2, 0.07, top + 0.015), rot_z=rz - 24, bevel=0.004)
    sl.sphere("Swatch boucle", m["Boucle"], 0.048, at(0.06, 0.1, top + 0.048), 6)
    soft_box("Swatch plaster", m["Plaster"], (0.12, 0.12, 0.018), at(-0.25, 0.08, top + 0.009), rot_z=rz + 8, n=10, cuts=6)
    # Light: a soft key from the left (the window side of the room), a rim from the right, the lamp.
    key = sl.area("Key", (1.8, 2.4), (-3.6, -0.6, 2.6), (0.0, 0.6, 0.5), float(sl.opt("--key", "420")), (1.0, 0.87, 0.74))
    key.data.spread = math.radians(80)
    rim = sl.area("Rim", (0.4, 1.6), (2.6, 1.4, 1.6), (0.6, 0.6, 0.5), 110, (1.0, 0.94, 0.86))
    rim.data.spread = math.radians(40)
    sl.area("Fill", (3.0, 2.0), (1.5, -5.0, 1.3), (0.0, 0.5, 0.6), 14, (0.92, 0.95, 1.0))
    world(0.012)
    cam = sl.camera((0.02, -2.7, 0.8), (-0.05, 1.0, 0.6), 42, 1.08)
    cam.data.shift_y = 0.0
    cam.data.dof.aperture_fstop = float(sl.opt("--fstop", "2.8"))


def drape(name, mat, origin, rot_z, width, run, drop, edge_r=0.02, th=0.006, idx=sl.IDX_VELVET):
    """A strip of cloth lying on a top surface and falling over its front edge, softly waved.
    Local frame: the edge runs along x at y = 0, z = 0; the top is +y, the face falls to -z."""
    # The profile in (y, z) with its outward normal: along the top, round the edge, down the face.
    pts = [(run * (1 - i / 24), 0.0, 0.0, 1.0) for i in range(25)]
    for i in range(1, 11):
        a = (math.pi / 2) * i / 10
        pts.append((-edge_r * math.sin(a), -edge_r * (1 - math.cos(a)), -math.sin(a), math.cos(a)))
    for i in range(1, 25):
        pts.append((-edge_r, -edge_r - drop * i / 24, -1.0, 0.0))
    clear = th / 2 + 0.004  # the cloth's mid-surface stands clear of the stone by half its thickness and more
    nu = 16
    bm = bmesh.new()
    rows = []
    for k, (y, z, ny, nz) in enumerate(pts):
        t = k / (len(pts) - 1)
        hang = max(0.0, -z) / (drop + edge_r)
        row = []
        for j in range(nu + 1):
            u = j / nu - 0.5
            # Lying: a faint ripple; hanging: soft vertical folds standing off the face.
            lift = 0.004 * (0.5 + 0.5 * math.sin(2 * math.pi * (1.2 * u + 1.5 * t))) * (1 - min(1.0, 3 * hang))
            fold = 0.012 * (0.5 + 0.5 * math.sin(2 * math.pi * 2.0 * u + 0.6)) * min(1.0, 3 * hang)
            off = clear + lift + fold
            row.append(bm.verts.new((u * width * (1 + 0.15 * hang), y + ny * off, z + nz * off)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(nu):
            bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = sl.link_obj(name, me)
    sl.smooth(obj)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = th
    sol.offset = 0.0
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = sub.render_levels = 1
    obj.location = origin
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    obj.data.materials.append(mat)
    obj.pass_index = idx
    return obj


def plain_room(m, wall_y, floor_mat):
    floor = hard_box("Floor", floor_mat, (12, 12, 0.1), (0, wall_y - 5, -0.05), bevel=0.0)
    floor.modifiers.clear()
    floor.pass_index = sl.IDX_WALL
    wall = hard_box("Wall", m["Plaster"], (12, 0.3, 6), (0, wall_y + 0.15, 3), bevel=0.0)
    wall.modifiers.clear()
    wall.pass_index = sl.IDX_WALL


def world(v):
    w = bpy.data.worlds.new("World")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (v, v * 0.86, v * 0.72, 1)
    bpy.context.scene.world = w


bpy.ops.wm.read_factory_settings(use_empty=True)
mats = {
    "Plaster": sl.plaster(),
    "Travertine": sl.travertine(),
    "Velvet": sl.velvet(sl.opt("--velvet", "dark")),
    "Bronze": sl.bronze(),
    "Walnut": sl.walnut(),
    "Leather": sl.leather(),
    "Boucle": sl.boucle(),
}


def variant_of(mat, name, colors=None, scale=None):
    """A copy of a material with its colour mix (and texture scale) changed."""
    v = mat.copy()
    v.name = name
    for nd in v.node_tree.nodes:
        if colors and nd.bl_idname == "ShaderNodeMix" and nd.data_type == "RGBA":
            if nd.blend_type == "MULTIPLY":
                nd.inputs[6].default_value = sl.srgb(colors[0])
            elif len(colors) > 1:
                nd.inputs[6].default_value = sl.srgb(colors[0])
                nd.inputs[7].default_value = sl.srgb(colors[1])
        if scale and nd.bl_idname == "ShaderNodeMapping":
            nd.inputs["Scale"].default_value = (scale, scale, scale)
    return v


mats["Walnut dark"] = variant_of(mats["Walnut"], "Walnut dark", colors=("#2c150b",))
mats["Travertine floor"] = variant_of(mats["Travertine"], "Travertine floor", scale=1 / 1.8)
# A warmer, slightly deeper lime plaster than the still life's, so the olive and walnut read richly against it.
mats["Plaster"] = variant_of(mats["Plaster"], "Plaster deep", colors=("#b29f82", "#bfad91"))
# Concept velvet: the sheen kept to the grazing edges so the body reads deep olive, as on FAI's chair.
_v = mats["Velvet"].node_tree.nodes["Principled BSDF"].inputs
_v["Sheen Weight"].default_value = float(sl.opt("--sheen", "0.4"))
{"felt": felt, "palette": palette}[CONCEPT](mats)
sl.render()
