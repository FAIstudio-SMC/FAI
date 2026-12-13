"""
Line House: FAI STUDIO concept study for the "Line to Place" prototype.

An original, unbuilt house conceived for the prototype. It begins as one line:
a travertine wall running east along the north edge of the site. The wall is
cut once (the entrance) and, at its end, turns back on itself like the stroke of
the FAI monogram (the I that becomes the U of STUDIO) to enclose a court of
water. A thin roof plane is laid against the wall, held by ten bronze columns
and separated from the wall by a slot of skylight; beneath it, a single glass
room with a walnut "cabinet" at its centre.

Everything is built procedurally here: one source for the line drawing, the
white model, the baked lighting and the Cycles renders.

Blender coordinates: x east, y north, z up, metres. (glTF export converts to
three.js' y up: three x = x, three y = z, three z = -y.)

Usage (Blender 4.5 LTS, headless):
  blender -b --factory-startup -P scripts/line-to-place/build_house.py -- \
      --tex public/lab/line-to-place/textures --out <dir> \
      [--glb] [--bake] [--lm 2048] [--bake-samples 256] \
      [--render place] [--samples 128] [--res 1600x1000] [--blend <file>]
"""

import bpy
import bmesh
import json
import math
import os
import sys
from math import cos, pi, radians, sin

from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def flag(name):
    return name in argv


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


TEX = os.path.abspath(opt("--tex", "public/lab/line-to-place/textures"))
# Maps only Blender uses (normals, the bouclé roughness) stay out of public/.
TEX_BLENDER = os.path.abspath(opt("--tex-blender", "scripts/line-to-place/textures"))
OUT = os.path.abspath(opt("--out", "out"))
os.makedirs(OUT, exist_ok=True)

# --------------------------------------------------------------------------
# The design (metres). Module 1.2 m; datums from the garden.
# --------------------------------------------------------------------------
M = 1.2
FLOOR = 0.45      # plinth top = interior floor (three risers)
SOFFIT = 3.90     # underside of the roof (clear height 3.45)
ROOF_TOP = 4.32   # roof slab 420
WALL_TOP = 4.80   # the wall rises past the roof: it is the older, longer line
WT = 0.60         # wall thickness
CUT = FLOOR + 1.2  # plan cut height

ROOF = dict(x0=14.4, x1=43.2, y0=-13.2, y1=-0.6)      # 28.8 x 12.6, slot of 300 to the wall
GLASS = dict(x0=18.0, x1=39.6, y0=-9.6, y1=-WT / 2)   # one glass room, 21.6 x 9.3
COL_X = [16.8, 22.8, 28.8, 34.8, 40.8]
COL_Y = [-1.5, -11.4]
COL_R = 0.08
U_C = (54.0, -6.0)  # centre of the turn
U_R = 6.0           # centreline radius of the turn
POOL_R = 4.2

# Sun: early afternoon from the south-south-west (static; one light for every
# state). It lights the wall's south face outside and inside the court, so the
# line is brightest where it turns, and draws the mullions across the floor.
SUN_AZ = 205.0  # degrees clockwise from north
SUN_EL = 32.0

SCENE = bpy.context.scene

# --------------------------------------------------------------------------
# Scene
# --------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
SCENE = bpy.context.scene
SCENE.unit_settings.system = "METRIC"
SCENE.render.engine = "CYCLES"
SCENE.cycles.device = "CPU"

COLL = bpy.data.collections.new("house")
SCENE.collection.children.link(COLL)
AUX = bpy.data.collections.new("aux")  # render-only (ground, portals, emitters)
SCENE.collection.children.link(AUX)

# --------------------------------------------------------------------------
# Materials (Cycles node trees). three.js rebuilds its own from the same
# textures, keyed by material name.
# --------------------------------------------------------------------------
MATS = {}


def tex_path(name):
    for folder in (TEX, TEX_BLENDER):
        path = os.path.join(folder, name)
        if os.path.exists(path):
            return path
    raise FileNotFoundError(name)


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    MATS[name] = m
    return m, nt, out


def image_node(nt, file, non_color=False):
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(tex_path(file), check_existing=True)
    if non_color:
        n.image.colorspace_settings.name = "Non-Color"
    n.interpolation = "Linear"
    return n


def vmath(nt, op, a=None, b=None, value=None):
    n = nt.nodes.new("ShaderNodeVectorMath")
    n.operation = op
    for i, src in enumerate((a, b)):
        if src is None:
            continue
        if isinstance(src, (tuple, list)):
            n.inputs[i].default_value = src
        else:
            nt.links.new(src, n.inputs[i])
    return n


def smath(nt, op, a=None, b=None, c=None):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, src in enumerate((a, b, c)):
        if src is None:
            continue
        if isinstance(src, (int, float)):
            n.inputs[i].default_value = src
        else:
            nt.links.new(src, n.inputs[i])
    return n


def blocks_network(nt, block, tile, joint):
    """UV in metres -> per-block random offset (breaks repetition), block tint
    and a fine joint mask. Mirrors the GLSL in line-to-place-materials.ts."""
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UVMap"
    uv = uvn.outputs["UV"]
    cells = vmath(nt, "DIVIDE", uv, (block[0], block[1], 1.0))
    cell = vmath(nt, "FLOOR", cells.outputs[0])
    noise = nt.nodes.new("ShaderNodeTexWhiteNoise")
    noise.noise_dimensions = "3D"
    nt.links.new(cell.outputs[0], noise.inputs["Vector"])
    rnd = noise.outputs["Color"]
    scaled = vmath(nt, "MULTIPLY", uv, (1.0 / tile, 1.0 / tile, 1.0))
    texuv = vmath(nt, "ADD", scaled.outputs[0], rnd)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(rnd, sep.inputs[0])
    tint = smath(nt, "MULTIPLY_ADD", sep.outputs[2], 0.09, 0.95)
    jmask = None
    if joint > 0:
        frac = vmath(nt, "FRACTION", cells.outputs[0])
        sxyz = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(frac.outputs[0], sxyz.inputs[0])
        dists = []
        for axis, size in ((0, block[0]), (1, block[1])):
            f = sxyz.outputs[axis]
            inv = smath(nt, "SUBTRACT", 1.0, f)
            near = smath(nt, "MINIMUM", f, inv.outputs[0])
            dists.append(smath(nt, "MULTIPLY", near.outputs[0], size))
        d = smath(nt, "MINIMUM", dists[0].outputs[0], dists[1].outputs[0])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.interpolation_type = "SMOOTHSTEP"
        nt.links.new(d.outputs[0], mr.inputs["Value"])
        mr.inputs["From Min"].default_value = joint * 0.5
        mr.inputs["From Max"].default_value = joint * 1.5
        mr.inputs["To Min"].default_value = 1.0
        mr.inputs["To Max"].default_value = 0.0
        jmask = mr.outputs["Result"]
    return texuv.outputs[0], tint.outputs[0], jmask


def pbr(name, color, rough, normal, tile, tint, rough_range, normal_strength,
        block=None, joint=0.0, rotate=False, sat=1.0, sheen=0.0, spec=0.5):
    m, nt, out = new_mat(name)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    if block:
        texuv, btint, jmask = blocks_network(nt, block, tile, joint)
    else:
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "UVMap"
        texuv = vmath(nt, "MULTIPLY", uvn.outputs["UV"], (1.0 / tile, 1.0 / tile, 1.0)).outputs[0]
        btint, jmask = None, None
    if rotate:  # grain across the other axis (vertical veneer)
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0, 0, pi / 2)
        nt.links.new(texuv, mp.inputs["Vector"])
        texuv = mp.outputs[0]
    c = image_node(nt, color)
    nt.links.new(texuv, c.inputs["Vector"])
    col = c.outputs["Color"]
    if sat != 1.0:
        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.inputs["Saturation"].default_value = sat
        nt.links.new(col, hsv.inputs["Color"])
        col = hsv.outputs["Color"]
    mul = vmath(nt, "MULTIPLY", col, tint)
    col = mul.outputs[0]
    if btint is not None:
        sc = vmath(nt, "SCALE", col)
        nt.links.new(btint, sc.inputs["Scale"])
        col = sc.outputs[0]
    if jmask is not None:
        dark = vmath(nt, "MULTIPLY", col, (0.72, 0.7, 0.68))
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        nt.links.new(jmask, mix.inputs["Factor"])
        nt.links.new(col, mix.inputs[6])
        nt.links.new(dark.outputs[0], mix.inputs[7])
        col = mix.outputs[2]
    nt.links.new(col, bsdf.inputs["Base Color"])
    if rough:
        r = image_node(nt, rough, non_color=True)
        nt.links.new(texuv, r.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        nt.links.new(r.outputs["Color"], mr.inputs["Value"])
        mr.inputs["To Min"].default_value = rough_range[0]
        mr.inputs["To Max"].default_value = rough_range[1]
        nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = rough_range[1]
    if normal:
        n = image_node(nt, normal, non_color=True)
        nt.links.new(texuv, n.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nm.uv_map = "UVMap"
        nt.links.new(n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if sheen:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    bsdf.inputs["Specular IOR Level"].default_value = spec
    return m


def flat(name, color, rough=0.5, metallic=0.0, emission=None):
    m, nt, out = new_mat(name)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission[0], 1)
        bsdf.inputs["Emission Strength"].default_value = emission[1]
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    return m


def make_materials():
    # One stone from outside to in: vein-cut travertine, honed, stack-bonded
    # in 1200 x 600 blocks with tight joints.
    pbr("travertine", "travertine_color.jpg", "travertine_rough.jpg", "travertine_normal.jpg",
        tile=1.2, tint=(1.0, 0.97, 0.93), rough_range=(0.42, 0.62), normal_strength=0.4,
        block=(1.2, 0.6), joint=0.004)
    pbr("travertine_floor", "travertine_color.jpg", "travertine_rough.jpg", "travertine_normal.jpg",
        tile=1.2, tint=(1.0, 0.97, 0.93), rough_range=(0.3, 0.5), normal_strength=0.3,
        block=(1.2, 0.6), joint=0.003)
    pbr("walnut", "walnut_color.jpg", "walnut_rough.jpg", "walnut_normal.jpg",
        tile=0.9, tint=(0.72, 0.64, 0.6), rough_range=(0.38, 0.6), normal_strength=0.35,
        block=(2.4, 0.07), sat=1.05)
    pbr("walnut_panel", "walnut_color.jpg", "walnut_rough.jpg", "walnut_normal.jpg",
        tile=0.9, tint=(0.66, 0.58, 0.54), rough_range=(0.32, 0.5), normal_strength=0.3,
        block=(0.6, 2.7), joint=0.006, rotate=True, sat=1.05)
    pbr("boucle", "boucle_color.jpg", "boucle_rough.jpg", "boucle_normal.jpg",
        tile=0.25, tint=(1.0, 0.95, 0.86), rough_range=(0.85, 1.0), normal_strength=0.9,
        sat=0.35, sheen=0.5, spec=0.3)
    pbr("wool", "wool_color.jpg", None, "wool_normal.jpg",
        tile=0.6, tint=(1.04, 0.98, 0.9), rough_range=(1.0, 1.0), normal_strength=0.6,
        sat=0.7, sheen=0.3, spec=0.2)
    pbr("gravel", "gravel_color.jpg", None, "gravel_normal.jpg",
        tile=1.6, tint=(1.0, 0.97, 0.92), rough_range=(0.9, 0.9), normal_strength=0.5,
        sat=0.22, spec=0.3)
    # Grounds (render only): pale gravel garden.
    pbr("ground", "gravel_color.jpg", None, "gravel_normal.jpg",
        tile=2.0, tint=(0.92, 0.88, 0.82), rough_range=(0.95, 0.95), normal_strength=0.6,
        sat=0.3, spec=0.3)
    flat("bronze", (0.42, 0.29, 0.16), rough=0.32, metallic=1.0)
    flat("soffit", (0.02, 0.018, 0.016), rough=0.9)
    flat("shadow_gap", (0.012, 0.011, 0.01), rough=0.8)
    flat("paper", (0.8, 0.8, 0.8), rough=1.0)
    flat("lamp", (1.0, 0.9, 0.75), rough=0.5, emission=((1.0, 0.78, 0.55), 6.0))

    # Architectural glass: transparent to light and shadow, glossy at grazing angles.
    m, nt, out = new_mat("glass")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    gl = nt.nodes.new("ShaderNodeBsdfGlossy")
    gl.inputs["Roughness"].default_value = 0.0
    fr = nt.nodes.new("ShaderNodeFresnel")
    fr.inputs["IOR"].default_value = 1.52
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fr.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])

    # Water, flush with the stone.
    m, nt, out = new_mat("water")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.55, 0.68, 0.64, 1)
    bsdf.inputs["Transmission Weight"].default_value = 1.0
    bsdf.inputs["IOR"].default_value = 1.333
    bsdf.inputs["Roughness"].default_value = 0.015
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 6.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.035
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])


# --------------------------------------------------------------------------
# Geometry helpers. Objects are built in world coordinates (identity transform).
# UVMap is in metres along each surface (u along, v up/across): the materials
# turn it into blocks and texture coordinates.
# --------------------------------------------------------------------------
def planar_uv(bm, uvl):
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            co = loop.vert.co
            if ax == 2:
                loop[uvl].uv = (co.x, co.y)
            elif ax == 0:
                loop[uvl].uv = (co.y, co.z)
            else:
                loop[uvl].uv = (co.x, co.z)


def to_object(bm, name, mats, coll=None, uv="planar", closed=True, bevel=None, layer="", smooth=False):
    if closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    uvl = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    if uv == "planar":
        planar_uv(bm, uvl)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    (coll or COLL).objects.link(ob)
    ob["layer"] = layer
    if bevel:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel[0]
        mod.segments = bevel[1]
        mod.limit_method = "ANGLE"
        mod.angle_limit = radians(30)
        mod.use_clamp_overlap = True
        if len(bevel) > 2:
            mod.profile = bevel[2]
    return ob


def add_box(bm, x0, x1, y0, y1, z0, z1):
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        v.co.x = x0 + (v.co.x + 0.5) * (x1 - x0)
        v.co.y = y0 + (v.co.y + 0.5) * (y1 - y0)
        v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)
    return res


def box(name, x0, x1, y0, y1, z0, z1, mats, **kw):
    bm = bmesh.new()
    add_box(bm, x0, x1, y0, y1, z0, z1)
    return to_object(bm, name, mats, **kw)


def boxes(name, specs, mats, **kw):
    bm = bmesh.new()
    for s in specs:
        add_box(bm, *s)
    return to_object(bm, name, mats, **kw)


def prism_bm(poly, z0, z1):
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, z0)) for x, y in poly]
    top = [bm.verts.new((x, y, z1)) for x, y in poly]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for i in range(len(poly)):
        j = (i + 1) % len(poly)
        bm.faces.new([bot[i], bot[j], top[j], top[i]])
    return bm


def arc(cx, cy, r, a0, a1, n, include_start=True):
    pts = []
    for i in range(0 if include_start else 1, n + 1):
        a = radians(a0 + (a1 - a0) * i / n)
        pts.append((cx + r * cos(a), cy + r * sin(a)))
    return pts


def stations(segments):
    """Centreline stations (position, tangent, distance along) of a path made
    of lines and arcs; arcs are traversed from a0 to a1 (degrees)."""
    out, s = [], 0.0
    for seg in segments:
        if seg[0] == "line":
            p0, p1, n = Vector(seg[1]), Vector(seg[2]), seg[3]
            d = p1 - p0
            t = d.normalized()
            for i in range(n + 1):
                if out and i == 0:
                    continue
                out.append((p0 + d * (i / n), t, s + d.length * i / n))
            s += d.length
        else:
            _, c, r, a0, a1, n = seg
            sign = -1.0 if a1 < a0 else 1.0
            for i in range(n + 1):
                if out and i == 0:
                    continue
                a = radians(a0 + (a1 - a0) * i / n)
                p = Vector((c[0] + r * cos(a), c[1] + r * sin(a)))
                t = Vector((-sin(a), cos(a))) * sign
                out.append((p, t, s + r * abs(radians(a1 - a0)) * i / n))
            s += r * abs(radians(a1 - a0))
    return out, s


def sweep_wall(name, segs, z0, z1, t, mat):
    """A wall of thickness t swept along a centreline; UV u = distance along
    the line, v = height (sides) or offset (top/bottom). Closed solid."""
    pts, length = stations(segs)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rows = []
    for p, tg, s in pts:
        nl = Vector((-tg.y, tg.x))
        L, R = p + nl * (t / 2), p - nl * (t / 2)
        rows.append((bm.verts.new((R.x, R.y, z0)), bm.verts.new((R.x, R.y, z1)),
                     bm.verts.new((L.x, L.y, z1)), bm.verts.new((L.x, L.y, z0)), s))

    def face(vs, uvs):
        f = bm.faces.new(vs)
        for loop, uv in zip(f.loops, uvs):
            loop[uvl].uv = uv

    h = t / 2
    for a, b in zip(rows, rows[1:]):
        sa, sb = a[4], b[4]
        face([a[0], b[0], b[1], a[1]], [(sa, z0), (sb, z0), (sb, z1), (sa, z1)])
        face([a[1], b[1], b[2], a[2]], [(sa, -h), (sb, -h), (sb, h), (sa, h)])
        face([a[2], b[2], b[3], a[3]], [(sa, z1), (sb, z1), (sb, z0), (sa, z0)])
        face([a[3], b[3], b[0], a[0]], [(sa, h), (sb, h), (sb, -h), (sa, -h)])
    a, b = rows[0], rows[-1]
    face([a[3], a[2], a[1], a[0]], [(h, z0), (h, z1), (-h, z1), (-h, z0)])
    face([b[0], b[1], b[2], b[3]], [(-h, z0), (-h, z1), (h, z1), (h, z0)])
    ob = to_object(bm, name, [mat], uv=None, bevel=(0.01, 2), layer="wall")
    ob["length"] = round(length, 3)
    return ob


def apply_modifiers(ob):
    """Bake the evaluated mesh (modifiers applied) into the object."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    me.name = old.name
    bpy.data.meshes.remove(old)


def recompute_planar(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.normal_update()
    uvl = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    planar_uv(bm, uvl)
    bm.to_mesh(ob.data)
    bm.free()


# --------------------------------------------------------------------------
# The house
# --------------------------------------------------------------------------
def pool_poly(r=POOL_R, n=32):
    cx, cy = U_C
    return [(46.8, cy + r)] + arc(cx, cy, r, 90, -90, n) + [(46.8, cy - r)]


def build_house():
    cx, cy = U_C

    # 1. The line: a travertine wall, cut once for the entrance, turning at its end.
    sweep_wall("wall_west", [("line", (0.0, 0.0), (14.4, 0.0), 12)], 0.0, WALL_TOP, WT, "travertine")
    sweep_wall("wall_turn", [
        ("line", (15.6, 0.0), (cx, 0.0), 32),
        ("arc", U_C, U_R, 90.0, -90.0, 64),
        ("line", (cx, cy - U_R), (45.6, cy - U_R), 7),
    ], 0.0, WALL_TOP, WT, "travertine")

    # 2. The plinth: one stone floor from the garden steps to the court of water.
    # The plinth tucks 10 mm into the wall (no coincident faces).
    e = WT / 2 - 0.01
    ri = U_R - e
    poly = ([(12.0, -e), (14.39, -e), (14.39, WT / 2), (15.61, WT / 2), (15.61, -e)]
            + arc(cx, cy, ri, 90, -90, 64) + [(cx, -15.6), (12.0, -15.6)])
    # arc() starts at (cx, -e): the straight run (15.61 .. cx) is implied.
    plinth = to_object(prism_bm(poly, 0.0, FLOOR), "plinth", ["travertine_floor"], layer="plinth")
    cutter = to_object(prism_bm(pool_poly(), -0.2, FLOOR + 0.2), "pool_cutter", ["paper"])
    mod = plinth.modifiers.new("pool", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    apply_modifiers(plinth)
    bpy.data.objects.remove(cutter)
    recompute_planar(plinth)
    plinth.modifiers.new("Bevel", "BEVEL").width = 0.008
    plinth.modifiers["Bevel"].limit_method = "ANGLE"

    # Garden steps along the south edge, and the three risers up through the cut.
    boxes("steps", [
        (12.0, cx, -16.0, -15.6, 0.0, 0.30),
        (12.0, cx, -16.4, -16.0, 0.0, 0.15),
        (14.4, 15.6, WT / 2, WT / 2 + 0.4, 0.0, 0.30),
        (14.4, 15.6, WT / 2 + 0.4, WT / 2 + 0.8, 0.0, 0.15),
    ], ["travertine_floor"], bevel=(0.006, 1), layer="plinth")

    # 3. The court of water: basin (inward faces only) and the surface, brimming.
    bm = prism_bm(pool_poly(), -0.85, FLOOR)
    top = max(bm.faces, key=lambda f: f.calc_center_median().z)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[top], context="FACES")
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    to_object(bm, "pool_basin", ["travertine_floor"], closed=False, layer="pool")
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, y, FLOOR - 0.02)) for x, y in reversed(pool_poly())])
    to_object(bm, "water", ["water"], closed=False, layer="water")

    # 4. The roof plane: gravel above, bronze edge, laid 300 clear of the wall.
    bm = bmesh.new()
    add_box(bm, ROOF["x0"], ROOF["x1"], ROOF["y0"], ROOF["y1"], SOFFIT, ROOF_TOP)
    bm.normal_update()
    for f in bm.faces:
        f.material_index = 1 if f.normal.z > 0.5 else (2 if f.normal.z < -0.5 else 0)
    to_object(bm, "roof", ["bronze", "gravel", "soffit"], bevel=(0.006, 1), layer="roof")
    box("skylight", ROOF["x0"], ROOF["x1"], ROOF["y1"], -WT / 2, ROOF_TOP - 0.03, ROOF_TOP - 0.01,
        ["glass"], layer="glass")

    # Walnut ceiling: boards running with the wall, inside and out.
    pitch, w, d = 0.07, 0.046, 0.04
    specs, y = [], ROOF["y1"] - 0.06
    while y - w > ROOF["y0"] + 0.06:
        specs.append((ROOF["x0"] + 0.06, ROOF["x1"] - 0.06, y - w, y, SOFFIT - d, SOFFIT))
        y -= pitch
    boxes("ceiling", specs, ["walnut"], layer="ceiling")

    # 5. Ten bronze columns.
    bm = bmesh.new()
    for x in COL_X:
        for y in COL_Y:
            h = SOFFIT - FLOOR
            bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24,
                                  radius1=COL_R, radius2=COL_R, depth=h,
                                  matrix=Matrix.Translation((x, y, FLOOR + h / 2)))
    to_object(bm, "columns", ["bronze"], layer="column", smooth=True)

    # 6. The glass room: floor-to-ceiling panes between slim bronze mullions.
    g = GLASS
    top_z = SOFFIT - d
    panes, mull = [], []
    n = 9
    for k in range(n):
        x0, x1 = g["x0"] + (g["x1"] - g["x0"]) * k / n, g["x0"] + (g["x1"] - g["x0"]) * (k + 1) / n
        panes.append((x0 + 0.025, x1 - 0.025, g["y0"] - 0.01, g["y0"] + 0.01, FLOOR, top_z))
    for k in range(n + 1):
        x = g["x0"] + (g["x1"] - g["x0"]) * k / n
        mull.append((x - 0.025, x + 0.025, g["y0"] - 0.06, g["y0"] + 0.06, FLOOR, top_z))
    for xg in (g["x0"], g["x1"]):
        for k in range(3):
            y0 = g["y1"] + (g["y0"] - g["y1"]) * k / 3
            y1 = g["y1"] + (g["y0"] - g["y1"]) * (k + 1) / 3
            panes.append((xg - 0.01, xg + 0.01, min(y0, y1) + 0.025, max(y0, y1) - 0.025, FLOOR, top_z))
            if k > 0:
                mull.append((xg - 0.06, xg + 0.06, y0 - 0.025, y0 + 0.025, FLOOR, top_z))
    boxes("glazing", panes, ["glass"], layer="glass")
    boxes("mullions", mull, ["bronze"], layer="frame")

    # 7. The cabinet: a walnut volume standing free under the ceiling.
    box("cabinet", 28.2, 31.8, -7.8, -4.2, FLOOR + 0.08, FLOOR + 2.7, ["walnut_panel"],
        bevel=(0.004, 1), layer="cabinet")
    box("cabinet_base", 28.24, 31.76, -7.76, -4.24, FLOOR, FLOOR + 0.08, ["shadow_gap"], layer="cabinet")

    # The wall offers a seat, outside along the garden and inside along the room.
    boxes("benches", [
        (3.6, 10.8, -WT / 2 - 0.48, -WT / 2, 0.0, 0.45),
        (19.2, 25.2, -WT / 2 - 0.45, -WT / 2, FLOOR, FLOOR + 0.42),
    ], ["travertine"], bevel=(0.006, 1), layer="bench")


def build_furniture():
    F = FLOOR + 0.015
    box("rug", 21.3, 26.5, -7.45, -3.55, FLOOR, F, ["wool"], layer="furniture")

    soft = (0.05, 4, 0.5)
    # Sofa (3.2 m), facing west to the evening light, its back to the cabinet.
    # A walnut tray, proud of the upholstery, carries it.
    box("sofa_base", 24.9, 26.0, -7.12, -3.88, F, F + 0.07, ["walnut"], bevel=(0.004, 1), layer="furniture")
    # The cushions interpenetrate but never share a face: coplanar faces would
    # shadow each other in Cycles (black patches).
    boxes("sofa", [
        (24.94, 25.9, -7.08, -5.51, F + 0.07, F + 0.4),
        (24.94, 25.9, -5.49, -3.92, F + 0.07, F + 0.4),
        (25.64, 25.97, -7.09, -3.91, F + 0.07, F + 0.76),
        (24.92, 25.98, -7.1, -6.86, F + 0.07, F + 0.58),
        (24.92, 25.98, -4.14, -3.9, F + 0.07, F + 0.58),
    ], ["boucle"], bevel=soft, layer="furniture")

    # Two lounge chairs facing it.
    for i, cy in enumerate((-4.7, -6.3)):
        cx = 22.15
        box(f"chair_base_{i}", cx - 0.44, cx + 0.44, cy - 0.44, cy + 0.44, F, F + 0.07, ["walnut"],
            bevel=(0.004, 1), layer="furniture")
        boxes(f"chair_{i}", [
            (cx - 0.40, cx + 0.42, cy - 0.40, cy + 0.40, F + 0.07, F + 0.4),
            (cx - 0.42, cx - 0.18, cy - 0.41, cy + 0.41, F + 0.07, F + 0.74),
            (cx - 0.41, cx + 0.36, cy - 0.42, cy - 0.29, F + 0.07, F + 0.56),
            (cx - 0.41, cx + 0.36, cy + 0.29, cy + 0.42, F + 0.07, F + 0.56),
        ], ["boucle"], bevel=(0.06, 4, 0.5), layer="furniture")

    # A low table cut from the same stone.
    box("table_low", 23.4, 24.3, -6.3, -4.7, F, F + 0.3, ["travertine"], bevel=(0.008, 2), layer="furniture")

    # Dining: walnut table on two slab legs, eight chairs, a bronze light.
    box("dining_top", 34.5, 37.5, -5.95, -4.85, FLOOR + 0.69, FLOOR + 0.74, ["walnut"],
        bevel=(0.004, 1), layer="furniture")
    boxes("dining_legs", [
        (34.86, 34.94, -5.72, -5.08, FLOOR, FLOOR + 0.69),
        (37.06, 37.14, -5.72, -5.08, FLOOR, FLOOR + 0.69),
    ], ["walnut"], layer="furniture")
    seats, frames = [], []
    for x in (35.1, 36.0, 36.9):
        for side in (1, -1):
            yc = -5.4 + side * 0.85
            seats.append((x - 0.23, x + 0.23, yc - 0.23, yc + 0.23, FLOOR + 0.40, FLOOR + 0.46))
            yb = yc + side * 0.21
            frames.append((x - 0.23, x + 0.23, yb - 0.02, yb + 0.02, FLOOR + 0.46, FLOOR + 0.84))
            for lx in (x - 0.2, x + 0.2):
                for ly in (yc - 0.2, yc + 0.2):
                    frames.append((lx - 0.016, lx + 0.016, ly - 0.016, ly + 0.016, FLOOR, FLOOR + 0.40))
    for x, side in ((34.1, -1), (37.9, 1)):
        seats.append((x - 0.23, x + 0.23, -5.63, -5.17, FLOOR + 0.40, FLOOR + 0.46))
        xb = x + side * 0.21
        frames.append((xb - 0.02, xb + 0.02, -5.63, -5.17, FLOOR + 0.46, FLOOR + 0.84))
        for lx in (x - 0.2, x + 0.2):
            for ly in (-5.6, -5.2):
                frames.append((lx - 0.016, lx + 0.016, ly - 0.016, ly + 0.016, FLOOR, FLOOR + 0.40))
    boxes("dining_seats", seats, ["boucle"], bevel=(0.02, 3, 0.5), layer="furniture")
    boxes("dining_frames", frames, ["walnut"], layer="furniture")
    boxes("pendant", [
        (34.8, 37.2, -5.43, -5.37, FLOOR + 2.1, FLOOR + 2.14),
        (35.19, 35.21, -5.41, -5.39, FLOOR + 2.14, SOFFIT - 0.04),
        (36.79, 36.81, -5.41, -5.39, FLOOR + 2.14, SOFFIT - 0.04),
    ], ["bronze"], layer="furniture")
    box("pendant_light", 34.82, 37.18, -5.42, -5.38, FLOOR + 2.096, FLOOR + 2.1, ["lamp"],
        coll=AUX, layer="emitter")


def ground_bm(x0, x1, y0, y1):
    """A ground sheet open over the pool (the basin lies below it)."""
    hx0, hx1 = 46.8, U_C[0] + POOL_R
    hy0, hy1 = U_C[1] - POOL_R, U_C[1] + POOL_R
    bm = bmesh.new()
    for a, b, c, d in ((x0, x1, y0, hy0), (x0, x1, hy1, y1), (x0, hx0, hy0, hy1), (hx1, x1, hy0, hy1)):
        bm.faces.new([bm.verts.new(v) for v in ((a, c, 0), (b, c, 0), (b, d, 0), (a, d, 0))])
    return bm


def build_aux():
    # Garden ground for renders (three.js keeps the page as its ground).
    to_object(ground_bm(-90, 150, -110, 90), "ground", ["ground"], coll=AUX, closed=False, layer="ground")
    # The page: receives the white model's shadows in the bake.
    x0, x1, y0, y1 = -14.0, 78.0, -28.0, 18.0
    ob = to_object(ground_bm(x0, x1, y0, y1), "paper", ["paper"], closed=False, layer="paper")
    ob["extent"] = [x0, x1, y0, y1]


# --------------------------------------------------------------------------
# Light and cameras
# --------------------------------------------------------------------------
def sun_vector():
    az, el = radians(SUN_AZ), radians(SUN_EL)
    return Vector((sin(az) * cos(el), cos(az) * cos(el), sin(el)))


def build_light(sky_strength=1.0, sun_strength=4.5):
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = sun_strength
    sun.angle = radians(0.7)
    sun.color = (1.0, 0.95, 0.88)
    ob = bpy.data.objects.new("sun", sun)
    AUX.objects.link(ob)
    ob.rotation_euler = sun_vector().to_track_quat("Z", "Y").to_euler()

    world = bpy.data.worlds.new("sky")
    SCENE.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_disc = False
    sky.sun_elevation = radians(SUN_EL)
    # Nishita measures the sun's rotation from +y, counter-clockwise (towards -x).
    sky.sun_rotation = radians(-SUN_AZ) % (2 * pi)
    sky.air_density = 1.2
    sky.dust_density = 2.0
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = sky_strength
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])

    # Portals in the openings guide the sky into the room (render only).
    g = GLASS
    for name, loc, rot, size in (
        ("portal_s", ((g["x0"] + g["x1"]) / 2, g["y0"] - 0.1, (FLOOR + SOFFIT) / 2), (radians(-90), 0, 0), (g["x1"] - g["x0"], SOFFIT - FLOOR)),
        ("portal_w", (g["x0"] - 0.1, (g["y0"] + g["y1"]) / 2, (FLOOR + SOFFIT) / 2), (radians(-90), 0, radians(90)), (g["y1"] - g["y0"], SOFFIT - FLOOR)),
        ("portal_e", (g["x1"] + 0.1, (g["y0"] + g["y1"]) / 2, (FLOOR + SOFFIT) / 2), (radians(-90), 0, radians(-90)), (g["y1"] - g["y0"], SOFFIT - FLOOR)),
        ("portal_slot", ((ROOF["x0"] + ROOF["x1"]) / 2, -0.45, ROOF_TOP + 0.05), (pi, 0, 0), (ROOF["x1"] - ROOF["x0"], 0.3)),
    ):
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.shape = "RECTANGLE"
        lamp.size, lamp.size_y = size
        lamp.cycles.is_portal = True
        ob = bpy.data.objects.new(name, lamp)
        ob.location = loc
        ob.rotation_euler = rot
        AUX.objects.link(ob)


CAMERAS = {
    # In the gallery along the wall, looking east: the wall runs out of the room,
    # past the glass, and turns into the court at the end of the view.
    "place": dict(pos=(18.95, -2.95, FLOOR + 1.22), target=(44.0, -3.25, FLOOR + 1.22),
                  lens=24.0, shift_y=0.0),
}


def build_cameras():
    for name, c in CAMERAS.items():
        cam = bpy.data.cameras.new(name)
        cam.lens = c["lens"]
        cam.sensor_width = 36.0
        cam.sensor_fit = "HORIZONTAL"
        cam.shift_y = c.get("shift_y", 0.0)
        cam.clip_start = 0.05
        cam.clip_end = 400.0
        ob = bpy.data.objects.new("cam_" + name, cam)
        AUX.objects.link(ob)
        ob.location = c["pos"]
        d = Vector(c["target"]) - Vector(c["pos"])
        ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# --------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------
def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]


def export_glb(path, objs, apply):
    select(objs)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=apply,
        export_texcoords=True, export_normals=True, export_materials="EXPORT",
        export_image_format="NONE", export_extras=True, export_yup=True,
        export_cameras=False, export_lights=False, export_animations=False,
        export_vertex_color="NONE",
    )


def house_objects():
    return [o for o in COLL.all_objects if o.type == "MESH"]


# --------------------------------------------------------------------------
# Lightmaps: white model, Cycles GI, one atlas for the house + one for the page
# --------------------------------------------------------------------------
def lightmap_pack(objs, size, margin_px, piece=12.0):
    """Lightmap UVs from the true-scale UVMap: its islands (split into pieces of
    at most `piece` metres along u) are shelf-packed at one texel density.
    Returns the transform of every chart, keyed by (object name, face index)."""
    from collections import defaultdict
    charts, meshes = [], []
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        uvl = bm.loops.layers.uv["UVMap"]
        lm = bm.loops.layers.uv.get("Lightmap") or bm.loops.layers.uv.new("Lightmap")
        parent = list(range(len(bm.faces)))

        def find(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        bucket = [math.floor(sum(l[uvl].uv.x for l in f.loops) / len(f.loops) / piece) for f in bm.faces]
        for e in bm.edges:
            if len(e.link_faces) != 2:
                continue
            f1, f2 = e.link_faces
            if bucket[f1.index] != bucket[f2.index]:
                continue
            same = True
            for v in e.verts:
                a = next(l[uvl].uv for l in f1.loops if l.vert == v)
                b = next(l[uvl].uv for l in f2.loops if l.vert == v)
                if (a - b).length > 1e-4:
                    same = False
                    break
            if same:
                parent[find(f1.index)] = find(f2.index)
        groups = defaultdict(list)
        hidden = []
        for f in bm.faces:
            # Undersides resting on the ground or the floor are never seen.
            if f.normal.z < -0.5 and f.calc_center_median().z < FLOOR + 0.02:
                hidden.append(f)
                continue
            groups[find(f.index)].append(f)
        for f in hidden:
            for l in f.loops:
                l[lm].uv = (0.5 / size, 0.5 / size)
        for faces in groups.values():
            us = [l[uvl].uv for f in faces for l in f.loops]
            u0, u1 = min(u.x for u in us), max(u.x for u in us)
            v0, v1 = min(u.y for u in us), max(u.y for u in us)
            w, h = max(u1 - u0, 1e-3), max(v1 - v0, 1e-3)
            charts.append(dict(obj=o, faces=faces, uvl=uvl, lm=lm, u0=u0, v0=v0, u1=u1, v1=v1,
                               rot=h > w, w=max(w, h), h=min(w, h)))
        meshes.append((o, bm))

    def pack(d):
        order = sorted(range(len(charts)), key=lambda i: -charts[i]["h"])
        x = y = row = 0
        pos = {}
        for i in order:
            c = charts[i]
            w = math.ceil(c["w"] * d) + 2 * margin_px
            h = math.ceil(c["h"] * d) + 2 * margin_px
            if w > size:
                return None
            if x + w > size:
                x, y, row = 0, y + row, 0
            if y + h > size:
                return None
            pos[i] = (x + margin_px, y + margin_px)
            x += w
            row = max(row, h)
        return pos

    lo, hi = 1.0, 400.0
    for _ in range(30):
        mid = (lo + hi) / 2
        if pack(mid):
            lo = mid
        else:
            hi = mid
    d = lo
    pos = pack(d)
    transforms = {}
    for i, c in enumerate(charts):
        px, py = pos[i]
        t = dict(px=px, py=py, d=d, size=size, rot=c["rot"], u0=c["u0"], v0=c["v0"], u1=c["u1"], v1=c["v1"])
        for f in c["faces"]:
            transforms[(c["obj"].name, f.index)] = t
            for l in f.loops:
                l[c["lm"]].uv = chart_uv(t, l[c["uvl"]].uv)
    for o, bm in meshes:
        bm.to_mesh(o.data)
        bm.free()
    print(f"[bake] packed {len(charts)} charts at {d:.1f} texels/m")
    return transforms, d


def chart_uv(t, uv):
    if t["rot"]:
        a, b = uv.y - t["v0"], t["u1"] - uv.x
    else:
        a, b = uv.x - t["u0"], uv.y - t["v0"]
    return ((t["px"] + a * t["d"]) / t["size"], (t["py"] + b * t["d"]) / t["size"])


def map_onto(ob, t):
    """Give `ob` the lightmap of a horizontal chart (planar x, y): the ceiling
    boards borrow the soffit's light, baked as if they were not there."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    lm = bm.loops.layers.uv.get("Lightmap") or bm.loops.layers.uv.new("Lightmap")
    for f in bm.faces:
        for l in f.loops:
            co = l.vert.co
            l[lm].uv = chart_uv(t, Vector((co.x, co.y)))
    bm.to_mesh(ob.data)
    bm.free()


def bake_material(name, image):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
    bsdf.inputs["Color"].default_value = (0.8, 0.8, 0.8, 1)
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "Lightmap"
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = image
    nt.links.new(uvn.outputs[0], img.inputs["Vector"])
    nt.nodes.active = img
    return m


def save_lightmap(img, path, scale):
    """Denoise (OIDN, via the compositor) and store value/scale sRGB-encoded."""
    SCENE.use_nodes = True
    tree = SCENE.node_tree
    tree.nodes.clear()
    src = tree.nodes.new("CompositorNodeImage")
    src.image = img
    dn = tree.nodes.new("CompositorNodeDenoise")
    dn.use_hdr = True
    dn.prefilter = "NONE"
    ex = tree.nodes.new("CompositorNodeExposure")
    ex.inputs["Exposure"].default_value = math.log2(1.0 / scale)
    comp = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(src.outputs["Image"], dn.inputs["Image"])
    tree.links.new(dn.outputs["Image"], ex.inputs["Image"])
    tree.links.new(ex.outputs["Image"], comp.inputs["Image"])
    r = SCENE.render
    r.resolution_x, r.resolution_y = img.size
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.color_depth = "16"
    SCENE.view_settings.view_transform = "Standard"
    SCENE.view_settings.look = "None"
    SCENE.view_settings.exposure = 0.0
    SCENE.cycles.samples = 1
    r.filepath = path
    hidden = []
    SCENE.camera = SCENE.camera or bpy.data.objects["cam_place"]
    for o in SCENE.objects:  # the scene render itself is discarded: make it trivial
        if o.type == "MESH" and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    SCENE.use_nodes = False


def pixels(img):
    import numpy as np
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(-1, 4)[:, :3]


def percentile(img, q):
    import numpy as np
    lum = pixels(img).max(axis=1)
    lum = lum[lum > 1e-4]
    return float(np.percentile(lum, q)) if lum.size else 1.0


def lit_rgb(img, q):
    """Colour of the fully lit page (per channel), for exact page white on the web."""
    import numpy as np
    px = pixels(img)
    lum = px.max(axis=1)
    lit = px[lum >= np.percentile(lum[lum > 1e-4], q)]
    return [float(v) for v in lit.mean(axis=0)]


def bake(size, samples):
    skip = ("glass", "water", "paper", "ceiling")
    objs = [o for o in house_objects() if o.get("layer") not in skip]
    print(f"[bake] lightmap UVs for {len(objs)} objects")
    transforms, density = lightmap_pack(objs, size, margin_px=4)
    roof = bpy.data.objects["roof"]
    soffit = next(i for i, p in enumerate(roof.data.polygons) if p.normal.z < -0.5)
    map_onto(bpy.data.objects["ceiling"], transforms[("roof", soffit)])
    modifiers = [m for o in SCENE.objects for m in getattr(o, "modifiers", []) if m.show_render]
    for m in modifiers:  # the web model is unbevelled: bake exactly that
        m.show_render = False

    paper = bpy.data.objects["paper"]
    puv = paper.data.uv_layers.new(name="Lightmap")
    for loop in paper.data.loops:  # planar 0..1 over the sheet
        co = paper.data.vertices[loop.vertex_index].co
        x0, x1, y0, y1 = paper["extent"]
        puv.data[loop.index].uv = ((co.x - x0) / (x1 - x0), (co.y - y0) / (y1 - y0))

    SCENE.cycles.samples = samples
    SCENE.cycles.use_adaptive_sampling = False
    SCENE.cycles.max_bounces = 6
    SCENE.cycles.diffuse_bounces = 4
    SCENE.cycles.glossy_bounces = 0
    SCENE.cycles.caustics_reflective = False
    SCENE.cycles.caustics_refractive = False
    SCENE.render.bake.margin = 6
    SCENE.render.bake.margin_type = "EXTEND"
    SCENE.render.bake.use_clear = True

    for o in SCENE.objects:  # glass, water and boards let the light through; render-only extras off
        if o.get("layer") in ("glass", "water", "ground", "emitter", "ceiling"):
            o.hide_render = True

    originals = {o.name: [s.material for s in o.material_slots] for o in objs + [paper]}
    img_h = bpy.data.images.new("lm_house", size, size, float_buffer=True, alpha=False)
    img_p = bpy.data.images.new("lm_paper", size, size // 2, float_buffer=True, alpha=False)
    mh, mp = bake_material("bake_house", img_h), bake_material("bake_paper", img_p)
    for o in objs:
        for s in o.material_slots:
            s.material = mh
    for s in paper.material_slots:
        s.material = mp

    for target, img, label in ((objs, img_h, "house"), ([paper], img_p, "paper")):
        select(target)
        print(f"[bake] {label}: {img.size[0]}x{img.size[1]} @ {samples} spp")
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="Lightmap",
                            margin=6, use_clear=True, target="IMAGE_TEXTURES")

    # One scale for both: a fully lit horizontal surface reads 1.0 on the page.
    unlit = percentile(img_p, 99.5)
    scale = max(percentile(img_h, 99.9), unlit) * 1.02
    save_lightmap(img_h, os.path.join(OUT, "lightmap-house.png"), scale)
    save_lightmap(img_p, os.path.join(OUT, "lightmap-paper.png"), scale)

    for name, mats in originals.items():
        o = bpy.data.objects[name]
        for s, m in zip(o.material_slots, mats):
            s.material = m
    for o in SCENE.objects:
        if o.get("layer") in ("glass", "water", "ground", "emitter", "ceiling"):
            o.hide_render = False
    for m in modifiers:
        m.show_render = True
    lit = [v / scale for v in lit_rgb(img_p, 97.0)]
    return dict(scale=scale, paperLit=lit, paper=list(paper["extent"]), texelsPerMetre=density)


# --------------------------------------------------------------------------
# Renders
# --------------------------------------------------------------------------
def render(name, path, samples, res):
    SCENE.camera = bpy.data.objects["cam_" + name]
    r = SCENE.render
    r.resolution_x, r.resolution_y = res
    r.resolution_percentage = 100
    r.film_transparent = False
    r.filter_size = 1.2
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.color_depth = "16"
    r.filepath = path
    c = SCENE.cycles
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.02
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.max_bounces = 10
    c.diffuse_bounces = 5
    c.glossy_bounces = 4
    c.transmission_bounces = 8
    c.transparent_max_bounces = 16
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 8.0
    SCENE.view_settings.view_transform = "AgX"
    SCENE.view_settings.look = "AgX - Medium High Contrast"
    SCENE.view_settings.exposure = float(opt("--exposure", "1.4"))
    bpy.data.objects["paper"].hide_render = True
    print(f"[render] {name}: {res[0]}x{res[1]} @ {samples} spp")
    bpy.ops.render.render(write_still=True)


# --------------------------------------------------------------------------
def main():
    make_materials()
    build_house()
    build_furniture()
    build_aux()
    build_light()
    build_cameras()

    meta = dict(
        units="metres; three.js (x, y, z) = blender (x, z, -y)",
        datums=dict(floor=FLOOR, soffit=SOFFIT, roofTop=ROOF_TOP, wallTop=WALL_TOP, cut=CUT,
                    wallThickness=WT),
        roof=ROOF, glass=GLASS, columns=dict(x=COL_X, y=COL_Y, r=COL_R),
        turn=dict(centre=U_C, radius=U_R), pool=dict(radius=POOL_R),
        sun=dict(azimuth=SUN_AZ, elevation=SUN_EL, vector=list(sun_vector())),
        cameras=CAMERAS,
        lengths={o.name: o["length"] for o in COLL.all_objects if "length" in o},
    )

    # One web model for every state: unbevelled closed solids (the drawing's
    # edges, plan cut and poché come from the same geometry as the model).
    if flag("--bake"):
        meta["lightmap"] = bake(int(opt("--lm", "2048")), int(opt("--bake-samples", "256")))
    if flag("--glb"):
        export_glb(os.path.join(OUT, "house.glb"), house_objects(), apply=False)
        print("[glb] house.glb")

    if opt("--render"):
        res = tuple(int(v) for v in opt("--res", "1600x1000").split("x"))
        render(opt("--render"), os.path.join(OUT, f"render-{opt('--render')}.png"),
               int(opt("--samples", "128")), res)

    if opt("--blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opt("--blend")))

    with open(os.path.join(OUT, "house-meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print("[done]", OUT)


main()
