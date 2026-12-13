"""
Line to Place, round 7: the two-storey house. CONCEPT PREVIEW for art-direction approval, not a
production asset. A Blender blockout of the proposed house in its garden, seen from the live
study's finale station (az -30, el 0, fov 60, eye 2.4 m), plus clay frames for the storyboard.

The house: one stone line (a stacked-travertine spine along the north) and a row of bronze columns
two storeys tall hold the two floors. The ground floor is glass; the bedroom floor is a timber
volume with one framed window; the living room at the east end is a double-height glass corner
around a stone hearth that rises through the roof as the chimney. A timber deck steps down to a
lawn, a copper maple stands before the hearth, the garden is enclosed by trees, a cedar fence and
the stone line continuing as a garden wall.

  blender -b --factory-startup -P scripts/line-to-place/concept_two_storey.py -- \
      --out <dir> [--view place|stand] [--clay] [--stage rise|model] [--res 1280x800] [--samples 24]
      [--name file] [--exposure 0] [--plan-svg] [--window x0,x1,y0,y1 --depth (the web overscan)]

Everything is procedural except the CC0 textures in public/lab/line-to-place/textures and the CC0
Poly Haven scans in scripts/line-to-place/assets (fetch_assets.py).
"""

import bmesh
import bpy
import glob
import os
import random
import sys
from math import cos, pi, radians, sin, sqrt, tan

from mathutils import Matrix, Vector, noise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


def flag(name):
    return name in argv


OUT = os.path.abspath(opt("--out", "out"))
os.makedirs(OUT, exist_ok=True)
TEX = os.path.abspath(opt("--tex", "public/lab/line-to-place/textures"))
TEX_BLENDER = os.path.abspath(opt("--tex-blender", "scripts/line-to-place/textures"))
ASSETS = os.path.abspath(opt("--assets", "scripts/line-to-place/assets"))
VIEW = opt("--view", "place")
CLAY = flag("--clay")
STAGE = opt("--stage", "model")
RES = tuple(int(v) for v in opt("--res", "1280x800").split("x"))
SAMPLES = int(opt("--samples", "24"))
NAME = opt("--name", f"concept-{VIEW}{'-clay' if CLAY else ''}-{STAGE}")
GARDEN = not CLAY and not flag("--no-garden")

# --------------------------------------------------------------------------
# The design (metres; Blender x east, y north, z up). Module 1.2 m.
# --------------------------------------------------------------------------
FLOOR = 0.45      # ground floor = deck (three risers from the lawn)
SLAB1 = 3.70      # underside of the first floor
L1 = 4.05         # first floor
SOFFIT = 7.35     # underside of the roof
ROOF_TOP = 7.75
WALL_TOP = 8.40   # the line rises past the roof
CHIM_TOP = 9.45   # the hearth rises through it
WT = 0.6
GARDEN_WALL = 2.4

ROOF = dict(x0=15.6, x1=42.0, y0=-11.4, y1=-0.6)     # a 300 slot of sky to the line
COL_X = [16.8, 21.6, 26.4, 36.0, 40.8]                 # 4.8 bays; the hearth stands in for 31.2
COL_Y = -10.2
COL_R = 0.1
GY = -9.0         # south glass line, both floors (the bedroom volume stands 600 proud)
EX = 40.2         # east glass line (the living room)
WX = 17.4         # west wall
FIN = dict(x0=30.75, x1=31.65, y0=-10.2, y1=-3.6)     # the hearth: stone, through both floors
BOX = dict(x0=21.6, x1=30.75, y0=-9.6)                # the bedroom volume
WIN = dict(x0=24.0, x1=29.4, z0=4.55, z1=7.05)        # its one window
DECK = dict(x0=15.6, x1=42.6, y0=-14.8)
# The way in. The door stands in the colonnade bay framed by the bronze column at 26.4 and the stone
# hearth (which stands in for the column at 31.2), under the timber volume, its east jamb on the
# window's. The timber comes down to the ground here, and only here. One line runs from the lawn,
# up stone steps and across the deck, to the door: the arrival is drawn as the house was.
DOOR = dict(x0=27.6, x1=29.4, z1=FLOOR + 3.1)
DOOR_AXIS = (DOOR["x0"] + DOOR["x1"]) / 2
DOOR_OPEN = 34.0  # degrees: it stands open, a pivot set near the stone
ENTRY_X0 = 27.0   # the timber bay: from here to the hearth
STEP_X = ENTRY_X0  # the steps run from the entrance east, and round the corner
BED = dict(x0=15.6, x1=STEP_X, y0=-16.8)
MAPLE = (24.9, -16.0)  # beside the arrival, not before it
PATH_X = DOOR_AXIS     # stepping stones on the door's axis, from the lawn to the steps
PATH_Y = [-16.3 - 0.85 * k for k in range(12)]

# The finale station of the live study (photo.json), 3 m further from the line: the taller house
# stands back so the lawn reaches into the foreground. Same bearing, tilt, lens and eye height.
STATION = Vector((41.0365, -21.1875 - 3.0, 2.4))
AZ, EL, FOV, RISE, FIT_ASPECT = -30.0, 0.0, 60.0, 0.12, 1.6

SUN_AZ = float(opt("--sun-az", "228"))   # degrees clockwise from north: low, from the south-west
SUN_EL = float(opt("--sun-el", "13"))

bpy.ops.wm.read_factory_settings(use_empty=True)
SCENE = bpy.context.scene
SCENE.render.engine = "CYCLES"
SCENE.cycles.device = "CPU"
COLL = bpy.data.collections.new("concept")
SCENE.collection.children.link(COLL)
MATS = {}


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def lin(r, g, b):
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b))


def hexlin(h):
    h = h.lstrip("#")
    return lin(*(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    MATS[name] = m
    return m, nt, nt.nodes.new("ShaderNodeOutputMaterial")


def nd(nt, kind, inputs=None, **props):
    n = nt.nodes.new(kind)
    for k, v in props.items():
        setattr(n, k, v)
    for k, v in (inputs or {}).items():
        if isinstance(v, bpy.types.NodeSocket):
            nt.links.new(v, n.inputs[k])
        else:
            n.inputs[k].default_value = v
    return n


def image(name, non_color=False):
    for folder in (TEX, TEX_BLENDER):
        path = os.path.join(folder, name)
        if os.path.exists(path):
            img = bpy.data.images.load(path, check_existing=True)
            if non_color:
                img.colorspace_settings.name = "Non-Color"
            return img
    raise FileNotFoundError(name)


def mesh(name, verts, faces, mats, mat_index=None, smooth=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in mats:
        me.materials.append(m)
    if mat_index is not None:
        me.polygons.foreach_set("material_index", mat_index)
    if smooth is not None:
        me.polygons.foreach_set("use_smooth", smooth)
    me.update()
    return me


def link(me, loc=(0, 0, 0), rot_z=0.0, scale=1.0, name=None, layer=""):
    ob = bpy.data.objects.new(name or me.name, me)
    COLL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (0.0, 0.0, rot_z)
    ob.scale = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
    ob["layer"] = layer
    return ob


def bevel(ob, w=0.006, seg=2):
    mod = ob.modifiers.new("Bevel", "BEVEL")
    mod.width = w
    mod.segments = seg
    mod.limit_method = "ANGLE"
    mod.use_clamp_overlap = True
    mod.harden_normals = True
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def add_box(v, f, x0, x1, y0, y1, z0, z1):
    i = len(v)
    v += [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    f += [(i, i + 2, i + 3, i + 1), (i + 4, i + 5, i + 7, i + 6), (i, i + 1, i + 5, i + 4),
          (i + 2, i + 6, i + 7, i + 3), (i, i + 4, i + 6, i + 2), (i + 1, i + 3, i + 7, i + 5)]


def boxes(name, specs, mat, layer="", bev=0.0):
    v, f = [], []
    for s in specs:
        add_box(v, f, *s)
    ob = link(mesh(name, v, f, [MATS[mat] if isinstance(mat, str) else mat]), name=name, layer=layer)
    return bevel(ob, bev) if bev else ob


def box(name, x0, x1, y0, y1, z0, z1, mat, layer="", bev=0.0):
    return boxes(name, [(x0, x1, y0, y1, z0, z1)], mat, layer, bev)


def cylinder(name, mat, r, z0, z1, loc, seg=32, layer="", r1=None):
    bm = bmesh.new()
    h = z1 - z0
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r1 is None else r1, depth=h,
                          matrix=Matrix.Translation((loc[0], loc[1], z0 + h / 2)))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat] if isinstance(mat, str) else mat)
    for p in me.polygons:
        p.use_smooth = abs(p.normal.z) < 0.5
    return link(me, name=name, layer=layer)


def soft_box(name, mat, size, loc, rot_z=0.0, n=6.0, cuts=10, layer="furniture"):
    """A rounded box (a superellipsoid; `n` sets how square): upholstery."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    sx, sy, sz = (s / 2 for s in size)
    for v in bm.verts:
        x, y, z = v.co
        k = (abs(x) ** n + abs(y) ** n + abs(z) ** n) ** (-1.0 / n)
        v.co = Vector((x * k * sx, y * k * sy, z * k * sz))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    for p in me.polygons:
        p.use_smooth = True
    return link(me, loc, radians(rot_z), name=name, layer=layer)


def ring_mesh(name, R, r, mat, sides=10, n=96):
    v, f = [], []
    pts = [Vector((R * cos(2 * pi * i / n), R * sin(2 * pi * i / n), 0.0)) for i in range(n + 1)]
    tube(v, f, pts, [r] * (n + 1), sides)
    return mesh(name, v, f, [MATS[mat]], smooth=[True] * len(f))


def group(parts, loc, rot_z):
    root = bpy.data.objects.new("group", None)
    COLL.objects.link(root)
    for o in parts:
        o.parent = root
    root.location = loc
    root.rotation_euler = (0, 0, radians(rot_z))
    return root


def tube(verts, faces, pts, rads, sides):
    base, n = len(verts), None
    for i, p in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        t = (b - a).normalized()
        n = t.orthogonal().normalized() if n is None else (n - t * n.dot(t)).normalized()
        bn = t.cross(n)
        for k in range(sides):
            ang = 2 * pi * k / sides
            verts.append(p + (n * cos(ang) + bn * sin(ang)) * rads[i])
    for i in range(len(pts) - 1):
        for k in range(sides):
            a0, a1 = base + i * sides + k, base + i * sides + (k + 1) % sides
            faces.append((a0, a1, a1 + sides, a0 + sides))


# --------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------
def obj_vec(nt, tile, rot=False):
    tc = nd(nt, "ShaderNodeTexCoord")
    v = tc.outputs["Object"]
    if rot:  # grain up the face: swap the horizontal and the vertical
        v = nd(nt, "ShaderNodeMapping", {"Vector": v, "Rotation": (0.0, pi / 2, 0.0)}).outputs[0]
    return nd(nt, "ShaderNodeVectorMath", {0: v, "Scale": 1.0 / tile}, operation="SCALE").outputs[0]


def box_img(nt, file, vec, non_color=False):
    n = nd(nt, "ShaderNodeTexImage", {"Vector": vec})
    n.image = image(file, non_color)
    n.projection = "BOX"
    n.projection_blend = 0.3
    return n


def textured(name, file, tile, tint=(1, 1, 1), sat=1.0, val=1.0, rough=0.5, bump=0.15, spec=0.5,
             sheen=0.0, coat=0.0, rot=False):
    m, nt, out = new_mat(name)
    img = box_img(nt, file, obj_vec(nt, tile, rot))
    hs = nd(nt, "ShaderNodeHueSaturation", {"Color": img.outputs["Color"], "Saturation": sat, "Value": val})
    col = nd(nt, "ShaderNodeMix", {0: 1.0, 6: hs.outputs[0], 7: (*tint, 1)}, data_type="RGBA",
             blend_type="MULTIPLY").outputs[2]
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": rough, "Specular IOR Level": spec,
                                             "Sheen Weight": sheen, "Coat Weight": coat})
    if bump:
        bw = nd(nt, "ShaderNodeRGBToBW", {"Color": img.outputs["Color"]})
        bp = nd(nt, "ShaderNodeBump", {"Height": bw.outputs[0], "Strength": bump, "Distance": 0.004})
        nt.links.new(bp.outputs[0], b.inputs["Normal"])
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def coursed(name, file, tile, unit, gap, c1, c2, joint, axis="xz", rough=0.6, bump=0.4, depth=0.35,
            tint=(1, 1, 1), boost=1.45, sat=1.0):
    """Units laid in courses (a brick pattern): split-face stone, boards. Each unit its own tone and
    its own depth; the image gives the grain. axis: the plane of the face, in world metres."""
    m, nt, out = new_mat(name)
    tc = nd(nt, "ShaderNodeTexCoord")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": tc.outputs["Object"]})
    if axis == "xz":   # vertical faces of a wall along x or y
        u = nd(nt, "ShaderNodeMath", {0: sep.outputs["X"], 1: sep.outputs["Y"]}, operation="ADD").outputs[0]
        w = sep.outputs["Z"]
    elif axis == "zx":  # vertical boards
        u = sep.outputs["Z"]
        w = nd(nt, "ShaderNodeMath", {0: sep.outputs["X"], 1: sep.outputs["Y"]}, operation="ADD").outputs[0]
    elif axis == "xy":  # boards along x on a horizontal face
        u, w = sep.outputs["X"], sep.outputs["Y"]
    else:  # "yx": boards along y
        u, w = sep.outputs["Y"], sep.outputs["X"]
    uv = nd(nt, "ShaderNodeCombineXYZ", {"X": u, "Y": w}).outputs[0]
    common = {"Vector": uv, "Scale": 1.0, "Mortar Size": gap, "Mortar Smooth": 0.2, "Bias": 0.0,
              "Brick Width": unit[0], "Row Height": unit[1]}
    tone = nd(nt, "ShaderNodeTexBrick", {**common, "Color1": (*c1, 1), "Color2": (*c2, 1), "Mortar": (*joint, 1)},
              offset=0.41, offset_frequency=1, squash=1.0, squash_frequency=1)
    rnd = nd(nt, "ShaderNodeTexBrick", {**common, "Color1": (0, 0, 0, 1), "Color2": (1, 1, 1, 1), "Mortar": (0, 0, 0, 1)},
             offset=0.41, offset_frequency=1, squash=1.0, squash_frequency=1)
    img = box_img(nt, file, obj_vec(nt, tile))
    mul = nd(nt, "ShaderNodeMix", {0: 1.0, 6: tone.outputs["Color"], 7: img.outputs["Color"]}, data_type="RGBA",
             blend_type="MULTIPLY").outputs[2]
    col = nd(nt, "ShaderNodeVectorMath", {0: mul, "Scale": boost}, operation="SCALE").outputs[0]
    col = nd(nt, "ShaderNodeMix", {0: 1.0, 6: col, 7: (*tint, 1)}, data_type="RGBA", blend_type="MULTIPLY").outputs[2]
    if sat != 1.0:
        col = nd(nt, "ShaderNodeHueSaturation", {"Color": col, "Saturation": sat}).outputs[0]
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": rough, "Specular IOR Level": 0.4})
    face = nd(nt, "ShaderNodeMath", {0: 1.0, 1: tone.outputs["Fac"]}, operation="SUBTRACT")
    rb = nd(nt, "ShaderNodeSeparateColor", {"Color": rnd.outputs["Color"]})
    lift = nd(nt, "ShaderNodeMath", {0: rb.outputs[0], 1: depth, 2: 1.0 - depth}, operation="MULTIPLY_ADD")
    h = nd(nt, "ShaderNodeMath", {0: face.outputs[0], 1: lift.outputs[0]}, operation="MULTIPLY")
    nz = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 22.0, "Detail": 6.0})
    h2 = nd(nt, "ShaderNodeMath", {0: nz.outputs["Fac"], 1: 0.18, 2: h.outputs[0]}, operation="MULTIPLY_ADD")
    bp = nd(nt, "ShaderNodeBump", {"Height": h2.outputs[0], "Strength": bump, "Distance": 0.012})
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def plain(name, color, rough=0.5, spec=0.5, metallic=0.0, sheen=0.0, coat=0.0, bump=0.0):
    m, nt, out = new_mat(name)
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (*color, 1), "Roughness": rough, "Specular IOR Level": spec,
                                             "Metallic": metallic, "Sheen Weight": sheen, "Coat Weight": coat})
    if bump:
        tc = nd(nt, "ShaderNodeTexCoord")
        nz = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 60.0, "Detail": 6.0})
        bp = nd(nt, "ShaderNodeBump", {"Height": nz.outputs["Fac"], "Strength": bump, "Distance": 0.005})
        nt.links.new(bp.outputs[0], b.inputs["Normal"])
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def emitter(name, color, strength, base=None):
    m, nt, out = new_mat(name)
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (*(base or color), 1), "Roughness": 0.6,
                                             "Emission Color": (*color, 1), "Emission Strength": strength})
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def glass(name="glass", tint=(0.94, 0.97, 0.96), ior=1.75):
    """Thin-pane glass: transparent to light and shadow, Fresnel reflection from outside only."""
    m, nt, out = new_mat(name)
    tr = nd(nt, "ShaderNodeBsdfTransparent", {"Color": (*tint, 1)})
    gl = nd(nt, "ShaderNodeBsdfGlossy", {"Roughness": 0.0})
    fr = nd(nt, "ShaderNodeFresnel", {"IOR": ior})
    geo = nd(nt, "ShaderNodeNewGeometry")
    outer = nd(nt, "ShaderNodeMath", {0: 1.0, 1: geo.outputs["Backfacing"]}, operation="SUBTRACT")
    k = nd(nt, "ShaderNodeMath", {0: fr.outputs[0], 1: outer.outputs[0]}, operation="MULTIPLY")
    mix = nd(nt, "ShaderNodeMixShader", {0: k.outputs[0], 1: tr.outputs[0], 2: gl.outputs[0]})
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


def foliage(name, c0, c1, back=None, trans=0.3, rough=0.5, spec=0.3, tip=None):
    m, nt, out = new_mat(name)
    geo = nd(nt, "ShaderNodeNewGeometry")
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": geo.outputs["Random Per Island"]})
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = (*lin(*c0), 1), (*lin(*c1), 1)
    col = ramp.outputs["Color"]
    if tip:
        tc = nd(nt, "ShaderNodeTexCoord")
        sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": tc.outputs["Object"]})
        fz = nd(nt, "ShaderNodeMapRange", {"Value": sep.outputs["Z"], "From Min": 0.0, "From Max": tip[0]},
                interpolation_type="SMOOTHSTEP")
        col = nd(nt, "ShaderNodeMix", {0: fz.outputs["Result"], 6: col, 7: (*lin(*tip[1]), 1)},
                 data_type="RGBA").outputs[2]
    if back:
        col = nd(nt, "ShaderNodeMix", {0: geo.outputs["Backfacing"], 6: col, 7: (*lin(*back), 1)},
                 data_type="RGBA").outputs[2]
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": rough, "Specular IOR Level": spec})
    tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": col})
    mixs = nd(nt, "ShaderNodeMixShader", {0: trans, 1: bsdf.outputs[0], 2: tr.outputs[0]})
    nt.links.new(mixs.outputs[0], out.inputs["Surface"])
    return m


def mow_bands(nt, col):
    """A mown lawn's bands: 1.6 m wide, parallel to the house, a few percent lighter and darker."""
    geo = nd(nt, "ShaderNodeNewGeometry")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": geo.outputs["Position"]})
    ph = nd(nt, "ShaderNodeMath", {0: sep.outputs["Y"], 1: pi / 1.6}, operation="MULTIPLY")
    sn = nd(nt, "ShaderNodeMath", {0: ph.outputs[0]}, operation="SINE")
    k = nd(nt, "ShaderNodeMapRange", {"Value": sn.outputs[0], "From Min": -0.25, "From Max": 0.25,
                                      "To Min": 0.88, "To Max": 1.1}, interpolation_type="SMOOTHSTEP")
    return nd(nt, "ShaderNodeVectorMath", {0: col, "Scale": k.outputs["Result"]}, operation="SCALE").outputs[0]


def lawn_blade():
    m, nt, out = new_mat("blade")
    geo = nd(nt, "ShaderNodeNewGeometry")
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": geo.outputs["Random Per Island"]})
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = (*lin(0.19, 0.30, 0.08), 1), (*lin(0.34, 0.45, 0.13), 1)
    tc = nd(nt, "ShaderNodeTexCoord")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": tc.outputs["Object"]})
    fz = nd(nt, "ShaderNodeMapRange", {"Value": sep.outputs["Z"], "From Min": 0.0, "From Max": 0.06},
            interpolation_type="SMOOTHSTEP")
    dark = nd(nt, "ShaderNodeMix", {0: fz.outputs["Result"], 6: (*lin(0.10, 0.15, 0.05), 1), 7: ramp.outputs["Color"]},
              data_type="RGBA").outputs[2]
    col = mow_bands(nt, dark)
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": 0.5, "Specular IOR Level": 0.4})
    tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": col})
    mixs = nd(nt, "ShaderNodeMixShader", {0: 0.35, 1: bsdf.outputs[0], 2: tr.outputs[0]})
    nt.links.new(mixs.outputs[0], out.inputs["Surface"])
    return m


def lawn_ground():
    """The lawn as seen beyond its blades: two scales of green, a little dry here and there."""
    m, nt, out = new_mat("lawn_ground")
    tc = nd(nt, "ShaderNodeTexCoord")
    pos = tc.outputs["Object"]
    n1 = nd(nt, "ShaderNodeTexNoise", {"Vector": pos, "Scale": 0.18, "Detail": 4.0})
    n2 = nd(nt, "ShaderNodeTexNoise", {"Vector": pos, "Scale": 6.0, "Detail": 8.0})
    mixn = nd(nt, "ShaderNodeMix", {0: 0.45, 2: n1.outputs["Fac"], 3: n2.outputs["Fac"]}, data_type="FLOAT")
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": mixn.outputs[0]})
    e = ramp.color_ramp.elements
    e[0].position, e[1].position = 0.32, 0.68
    e[0].color, e[1].color = (*lin(0.17, 0.26, 0.07), 1), (*lin(0.30, 0.39, 0.12), 1)
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": mow_bands(nt, ramp.outputs["Color"]), "Roughness": 0.9,
                                             "Specular IOR Level": 0.3})
    bp = nd(nt, "ShaderNodeBump", {"Height": n2.outputs["Fac"], "Strength": 0.5, "Distance": 0.01})
    nt.links.new(bp.outputs[0], b.inputs["Normal"])
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def make_materials():
    stone_a, stone_b = lin(0.80, 0.76, 0.69), lin(0.66, 0.61, 0.54)
    coursed("ledgestone", "travertine_color.jpg", 1.2, (0.62, 0.105), 0.007, stone_a, stone_b,
            lin(0.47, 0.43, 0.38), axis="xz", rough=0.82, bump=0.6, depth=0.35)
    textured("travertine", "travertine_color.jpg", 1.2, tint=(1.0, 0.97, 0.93), rough=0.45, bump=0.1)
    textured("travertine_floor", "travertine_color.jpg", 1.6, tint=(1.0, 0.97, 0.93), rough=0.3, bump=0.05)
    textured("walnut", "walnut_color.jpg", 0.9, tint=(0.72, 0.64, 0.6), sat=1.05, rough=0.45)
    textured("walnut_v", "walnut_color.jpg", 0.9, tint=(0.70, 0.62, 0.58), sat=1.05, rough=0.45, rot=True)
    # Exterior timber: oiled thermo-ash, warmer and paler than the walnut within.
    coursed("deck", "walnut_color.jpg", 1.4, (2.4, 0.145), 0.006, lin(0.74, 0.67, 0.59), lin(0.64, 0.57, 0.50),
            lin(0.12, 0.09, 0.07), axis="xy", rough=0.6, bump=0.35, depth=0.2, boost=1.45, sat=0.85)
    coursed("soffit", "walnut_color.jpg", 1.4, (3.0, 0.095), 0.008, lin(0.84, 0.70, 0.56), lin(0.76, 0.62, 0.49),
            lin(0.10, 0.08, 0.06), axis="xy", rough=0.65, bump=0.2, depth=0.1, boost=1.6)
    textured("slat", "walnut_color.jpg", 1.2, tint=(0.85, 0.68, 0.56), sat=0.95, val=1.05, rough=0.55, rot=True)
    plain("backing", lin(0.09, 0.085, 0.08), rough=0.8)
    plain("render", lin(0.90, 0.87, 0.81), rough=0.85, bump=0.08)
    plain("plaster", lin(0.93, 0.91, 0.87), rough=0.9)
    plain("bronze", lin(0.42, 0.29, 0.17), rough=0.34, metallic=1.0)
    plain("bronze_dark", lin(0.18, 0.13, 0.09), rough=0.4, metallic=1.0)
    plain("roof_top", lin(0.36, 0.34, 0.31), rough=0.9)
    textured("boucle", "boucle_color.jpg", 0.25, tint=(1.0, 0.96, 0.89), sat=0.4, rough=0.95, bump=0.4, sheen=0.5, spec=0.3)
    textured("wool", "wool_color.jpg", 0.6, tint=(1.0, 0.95, 0.88), sat=0.6, rough=1.0, bump=0.3, sheen=0.3)
    plain("velvet", lin(0.33, 0.35, 0.20), rough=0.75, sheen=1.0, spec=0.3)       # FAI's olive velvet
    plain("linen", lin(0.90, 0.88, 0.83), rough=0.95, sheen=0.4, bump=0.05)
    plain("rust", lin(0.56, 0.27, 0.15), rough=0.9, sheen=0.5)
    # The canvas over the bed: broad, soft fields of ochre, rust and bone (an abstract in the
    # house's own colours), brushed.
    m, nt, out = new_mat("canvas")
    tc = nd(nt, "ShaderNodeTexCoord")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": tc.outputs["Object"]})
    band = nd(nt, "ShaderNodeMath", {0: sep.outputs["Z"], 1: 0.55}, operation="MULTIPLY")
    wob = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 1.4, "Detail": 2.0})
    f = nd(nt, "ShaderNodeMath", {0: band.outputs[0], 1: wob.outputs["Fac"]}, operation="ADD")
    fr = nd(nt, "ShaderNodeMath", {0: f.outputs[0], 1: 1.0}, operation="FRACT")
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": fr.outputs[0]})
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (*hexlin("#e9dfcc"), 1)
    e[1].position, e[1].color = 1.0, (*hexlin("#e9dfcc"), 1)
    for pos_, hx in ((0.3, "#c7924f"), (0.48, "#9a4a2a"), (0.62, "#e4d6bd"), (0.82, "#3b2f28")):
        el = e.new(pos_)
        el.color = (*hexlin(hx), 1)
    brush = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 40.0, "Detail": 4.0})
    bp = nd(nt, "ShaderNodeBump", {"Height": brush.outputs["Fac"], "Strength": 0.3, "Distance": 0.002})
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": ramp.outputs["Color"], "Roughness": 0.8,
                                             "Normal": bp.outputs[0]})
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    plain("terracotta", lin(0.66, 0.42, 0.30), rough=0.85, bump=0.1)
    plain("ceramic", lin(0.88, 0.85, 0.79), rough=0.3, coat=0.4)
    plain("soot", lin(0.03, 0.028, 0.026), rough=0.95)
    plain("soil", lin(0.16, 0.12, 0.09), rough=1.0, bump=0.3)
    plain("steel_edge", lin(0.12, 0.10, 0.09), rough=0.6, metallic=0.6)
    coursed("cedar", "walnut_color.jpg", 1.4, (0.098, 1.8), 0.012, lin(0.62, 0.56, 0.50), lin(0.52, 0.47, 0.42),
            lin(0.05, 0.04, 0.03), axis="zx", rough=0.8, bump=0.3, depth=0.2, boost=1.5, sat=0.55)
    glass()
    glass("glass_rail", tint=(0.9, 0.95, 0.94), ior=1.5)
    emitter("lamp", lin(1.0, 0.80, 0.58), 9.0)
    emitter("lamp_soft", lin(1.0, 0.78, 0.55), 3.5, base=lin(0.95, 0.92, 0.86))
    emitter("downlight", lin(1.0, 0.82, 0.62), 25.0)
    emitter("ember", lin(1.0, 0.42, 0.12), 14.0, base=lin(0.1, 0.05, 0.03))
    emitter("flame", lin(1.0, 0.62, 0.25), 22.0, base=lin(1.0, 0.6, 0.3))
    lawn_ground()
    lawn_blade()
    foliage("maple", (0.40, 0.11, 0.08), (0.64, 0.24, 0.12), back=(0.62, 0.24, 0.12), trans=0.45, rough=0.5)
    foliage("leaf_tree", (0.17, 0.25, 0.09), (0.36, 0.43, 0.16), back=(0.42, 0.46, 0.22), trans=0.35, rough=0.6)
    foliage("leaf_cypress", (0.10, 0.17, 0.07), (0.20, 0.27, 0.10), trans=0.2, rough=0.7)
    foliage("box_leaf", (0.13, 0.23, 0.07), (0.27, 0.38, 0.12), back=(0.35, 0.42, 0.2), trans=0.25, rough=0.55)
    foliage("olive_leaf", (0.36, 0.40, 0.28), (0.50, 0.54, 0.40), back=(0.70, 0.72, 0.62), trans=0.25, rough=0.55)
    foliage("grass_gold", (0.46, 0.50, 0.26), (0.62, 0.60, 0.36), trans=0.45, rough=0.6, tip=(0.7, (0.82, 0.76, 0.56)))
    plain("core", lin(0.06, 0.08, 0.04), rough=0.9)
    plain("bark", lin(0.30, 0.27, 0.24), rough=0.85, bump=0.6)
    plain("bark_maple", lin(0.22, 0.17, 0.15), rough=0.7, bump=0.3)
    plain("paper", lin(0.86, 0.83, 0.78), rough=1.0)
    plain("clay", (0.78, 0.77, 0.75), rough=0.8)


# --------------------------------------------------------------------------
# The house
# --------------------------------------------------------------------------
def build_house():
    # 1. The line: a stacked-travertine spine, two storeys along the house, a garden wall either side.
    boxes("spine", [(ROOF["x0"], ROOF["x1"], -WT / 2, WT / 2, 0.0, WALL_TOP)], "ledgestone", "wall")
    boxes("garden_wall", [(4.0, ROOF["x0"], -WT / 2, WT / 2, 0.0, GARDEN_WALL),
                          (ROOF["x1"], 58.0, -WT / 2, WT / 2, 0.0, GARDEN_WALL)], "ledgestone", "wall")

    # 2. The hearth: a stone fin through both floors and out to the colonnade; the fire faces the
    # living room. It rises through the roof as the chimney.
    f = FIN
    fz0, fz1 = FLOOR + 0.40, FLOOR + 1.05
    fy0, fy1 = -7.55, -5.65
    boxes("hearth", [
        (f["x0"], f["x1"], f["y0"], f["y1"], 0.0, fz0),
        (f["x0"], f["x1"], f["y0"], fy0, fz0, fz1),
        (f["x0"], f["x1"], fy1, f["y1"], fz0, fz1),
        (f["x0"], f["x1"], f["y0"], f["y1"], fz1, CHIM_TOP),
        (f["x0"], 31.2, fy0, fy1, fz0, fz1),
    ], "ledgestone", "hearth")
    box("firebox", 31.19, 31.21, fy0, fy1, fz0, fz1, "soot", "hearth")
    box("hearth_bench", f["x1"], f["x1"] + 0.55, GY + 0.0, -3.9, FLOOR, FLOOR + 0.40, "travertine", "hearth", bev=0.006)

    # 3. The floors: stone within, timber without, three risers down to the lawn round the corner.
    box("floor_in", WX, EX, GY, -WT / 2, 0.0, FLOOR, "travertine_floor", "floor")
    boxes("deck", [(DECK["x0"], DECK["x1"], DECK["y0"], GY, 0.0, FLOOR - 0.001),
                   (EX, DECK["x1"], GY, -WT / 2, 0.0, FLOOR - 0.001)], "deck", "floor")
    x1 = DECK["x1"]
    boxes("steps", [
        (STEP_X, x1 + 0.5, DECK["y0"] - 0.5, DECK["y0"], 0.0, 0.30),
        (x1, x1 + 0.5, DECK["y0"], -4.0, 0.0, 0.30),
        (STEP_X - 0.0, x1 + 1.0, DECK["y0"] - 1.0, DECK["y0"] - 0.5, 0.0, 0.15),
        (x1 + 0.5, x1 + 1.0, DECK["y0"] - 0.5, -4.0, 0.0, 0.15),
    ], "deck", "floor")
    # On the door's axis the steps and the deck turn to stone: a travertine runner, the door's width,
    # from the lawn to the threshold, where it meets the stone floor within.
    d = DOOR
    boxes("entry_stone", [
        (d["x0"], d["x1"], DECK["y0"] - 1.005, DECK["y0"] - 0.5, 0.0, 0.153),
        (d["x0"], d["x1"], DECK["y0"] - 0.505, DECK["y0"], 0.0, 0.303),
        (d["x0"], d["x1"], DECK["y0"] - 0.005, GY + 0.1, FLOOR - 0.04, FLOOR + 0.003),
    ], "travertine_floor", "floor", bev=0.004)

    # 4. Columns: five bronze columns, two storeys tall, one order for the whole front.
    for x in COL_X:
        cylinder(f"column_{x}", "bronze", COL_R, FLOOR, SOFFIT, (x, COL_Y), seg=32, layer="column")

    # 5. The first floor, lifted between the line and the columns; its edge a bronze line.
    box("slab1", WX, f["x0"], BOX["y0"], -WT / 2, SLAB1, L1, "plaster", "slab")
    box("slab1_edge", WX, f["x0"], BOX["y0"] - 0.02, BOX["y0"], SLAB1 - 0.02, L1 + 0.0, "bronze_dark", "slab")
    box("landing", f["x0"], 32.25, -1.5, -WT / 2, SLAB1 + 0.15, L1, "walnut", "slab")

    # 6. The roof: one thin plane, its timber soffit running inside and out, a bronze edge.
    r = ROOF
    v, fc = [], []
    add_box(v, fc, r["x0"], r["x1"], r["y0"], r["y1"], SOFFIT, ROOF_TOP)
    me = mesh("roof", v, fc, [MATS["bronze_dark"], MATS["roof_top"], MATS["soffit"]])
    for p in me.polygons:
        p.material_index = 1 if p.normal.z > 0.5 else (2 if p.normal.z < -0.5 else 0)
    link(me, name="roof", layer="roof")
    box("skylight", r["x0"], r["x1"], r["y1"], -WT / 2, ROOF_TOP - 0.03, ROOF_TOP - 0.01, "glass", "glass")

    # 7. Walls: the west end in lime render; the bedroom volume behind its timber slats.
    box("west_wall", WX - 0.3, WX, BOX["y0"], -WT / 2, 0.0, SOFFIT, "render", "wall2")
    b = BOX
    yb0, yb1 = b["y0"] + 0.1, b["y0"] + 0.16
    boxes("box_back", [(b["x0"], b["x1"], yb0, yb1, L1, WIN["z0"]), (b["x0"], b["x1"], yb0, yb1, WIN["z1"], SOFFIT),
                       (b["x0"], WIN["x0"], yb0, yb1, WIN["z0"], WIN["z1"]),
                       (WIN["x1"], b["x1"], yb0, yb1, WIN["z0"], WIN["z1"])], "backing", "box")
    box("box_west", b["x0"] - 0.12, b["x0"], b["y0"], -4.2, L1, SOFFIT, "slat", "box")
    slats, x = [], b["x0"] + 0.03
    while x < b["x1"] - 0.03:
        if not (WIN["x0"] - 0.05 < x < WIN["x1"] + 0.05):
            slats.append((x, x + 0.045, b["y0"], b["y0"] + 0.1, L1, SOFFIT))
        else:
            slats.append((x, x + 0.045, b["y0"], b["y0"] + 0.1, L1, WIN["z0"] - 0.0))
            slats.append((x, x + 0.045, b["y0"], b["y0"] + 0.1, WIN["z1"], SOFFIT))
        x += 0.15
    boxes("slats", slats, "slat", "box")
    # The framed window: a deep bronze surround, proud of the slats.
    w, t, p0 = WIN, 0.12, b["y0"] - 0.38
    boxes("window_frame", [
        (w["x0"] - t, w["x1"] + t, p0, b["y0"] + 0.1, w["z0"] - t, w["z0"]),
        (w["x0"] - t, w["x1"] + t, p0, b["y0"] + 0.1, w["z1"], w["z1"] + t),
        (w["x0"] - t, w["x0"], p0, b["y0"] + 0.1, w["z0"], w["z1"]),
        (w["x1"], w["x1"] + t, p0, b["y0"] + 0.1, w["z0"], w["z1"]),
    ], "bronze_dark", "frame", bev=0.004)
    box("window_glass", w["x0"], w["x1"], b["y0"] + 0.04, b["y0"] + 0.05, w["z0"], w["z1"], "glass", "glass")

    # 8. Glass: the ground floor between slim bronze frames; the living room's double-height corner
    # with one transom at the first floor; the loggia's balustrade and back wall.
    panes, mull = [], []

    def glass_run(x0, x1, y, z0, z1, n, transom=None, axis="x"):
        for k in range(n):
            a, c = x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n
            spans = [(z0, transom), (transom, z1)] if transom else [(z0, z1)]
            for za, zb in spans:
                if axis == "x":
                    panes.append((a + 0.02, c - 0.02, y - 0.01, y + 0.01, za + 0.02, zb - 0.02))
                else:
                    panes.append((y - 0.01, y + 0.01, a + 0.02, c - 0.02, za + 0.02, zb - 0.02))
        for k in range(n + 1):
            a = x0 + (x1 - x0) * k / n
            mull.append((a - 0.025, a + 0.025, y - 0.06, y + 0.06, z0, z1) if axis == "x"
                        else (y - 0.06, y + 0.06, a - 0.025, a + 0.025, z0, z1))
        for zz in ([z0, z1] + ([transom] if transom else [])):
            mull.append((x0, x1, y - 0.05, y + 0.05, zz - 0.03, zz + 0.03) if axis == "x"
                        else (y - 0.05, y + 0.05, x0, x1, zz - 0.03, zz + 0.03))

    glass_run(WX, ENTRY_X0, GY, FLOOR, SLAB1, 4)
    glass_run(f["x1"], EX, GY, FLOOR, SOFFIT, 4, transom=L1)
    glass_run(GY, -WT / 2, EX, FLOOR, SOFFIT, 4, transom=L1, axis="y")
    glass_run(WX, b["x0"] - 0.12, -4.2, L1, SOFFIT, 2)
    boxes("glazing", panes, "glass", "glass")
    boxes("mullions", mull, "bronze_dark", "frame")
    boxes("rail_glass", [(WX, b["x0"] - 0.12, b["y0"] + 0.04, b["y0"] + 0.06, L1, L1 + 1.05)], "glass_rail", "glass")
    boxes("rail_cap", [(WX, b["x0"] - 0.12, b["y0"] + 0.02, b["y0"] + 0.08, L1 + 1.05, L1 + 1.08)], "bronze_dark", "frame")
    # 8b. The entrance. The timber volume comes down to the ground in one bay, set back under its own
    # overhang (the canopy is the house, not an addition). The door is framed in the same deep bronze
    # as the window above it: the timber has two openings, one to look out of, one to come in by.
    d = DOOR
    ys0, ys1 = GY - 0.1, GY
    slats, x = [], ENTRY_X0 + 0.03
    while x < f["x0"] - 0.03:
        if d["x0"] - 0.14 < x < d["x1"] + 0.1:
            slats.append((x, x + 0.045, ys0, ys1, d["z1"] + 0.12, SLAB1))
        else:
            slats.append((x, x + 0.045, ys0, ys1, FLOOR, SLAB1))
        x += 0.15
    boxes("entry_slats", slats, "slat", "box")
    boxes("entry_back", [(ENTRY_X0, d["x0"] - 0.12, ys1, ys1 + 0.06, FLOOR, SLAB1),
                         (d["x1"] + 0.12, f["x0"], ys1, ys1 + 0.06, FLOOR, SLAB1),
                         (d["x0"] - 0.12, d["x1"] + 0.12, ys1, ys1 + 0.06, d["z1"] + 0.12, SLAB1)], "backing", "box")
    t, p0 = 0.12, GY - 0.34
    boxes("door_frame", [
        (d["x0"] - t, d["x1"] + t, p0, ys1 + 0.06, d["z1"], d["z1"] + t),
        (d["x0"] - t, d["x0"], p0, ys1 + 0.06, FLOOR, d["z1"]),
        (d["x1"], d["x1"] + t, p0, ys1 + 0.06, FLOOR, d["z1"]),
    ], "bronze_dark", "frame", bev=0.004)
    # The leaf: solid walnut, 1.8 by 3.1 m, on a pivot near the stone side; it stands open, the west
    # part turned in. A bronze pull the height of a person runs down its free edge.
    piv = d["x1"] - 0.38
    leaf_w = piv - d["x0"]
    parts = [box("door_leaf", -leaf_w + 0.01, d["x1"] - piv - 0.01, -0.035, 0.035, FLOOR + 0.01, d["z1"] - 0.01,
                 "walnut_v", "box", bev=0.003)]
    parts.append(box("door_pull", -leaf_w + 0.16, -leaf_w + 0.2, -0.13, -0.09, FLOOR + 0.75, FLOOR + 2.35,
                     "bronze", "frame", bev=0.004))
    for z in (FLOOR + 0.85, FLOOR + 2.25):
        parts.append(box("door_pull_post", -leaf_w + 0.17, -leaf_w + 0.19, -0.09, -0.035, z - 0.012, z + 0.012,
                         "bronze", "frame"))
    group(parts, (piv, GY + 0.04, 0.0), -DOOR_OPEN)
    # Within: a narrow hall along the stone, under the low first floor (3.25 m), opening at its end
    # into the living room's full height. A walnut screen keeps it from the dining room; seen through
    # the open door, it is the first thing lit.
    scr, y = [], GY + 0.25
    while y < -5.6:
        scr.append((ENTRY_X0 - 0.03, ENTRY_X0 + 0.03, y, y + 0.05, FLOOR, SLAB1))
        y += 0.11
    boxes("entry_screen", scr, "walnut_v", "interior")
    box("entry_bench", ENTRY_X0 + 0.04, ENTRY_X0 + 0.46, -8.7, -7.1, FLOOR, FLOOR + 0.44, "travertine", "interior",
        bev=0.006)
    cylinder("entry_vessel", "ceramic", 0.16, FLOOR + 0.44, FLOOR + 0.9, (ENTRY_X0 + 0.25, -7.45), seg=28,
             layer="interior", r1=0.09)

    # Inside the upper floor: the headboard wall (walnut), the corridor wall along the line.
    box("headboard_wall", b["x0"] + 0.2, b["x1"] - 0.2, -4.0, -3.88, L1, SOFFIT, "walnut_v", "interior")
    box("upper_east", b["x1"] - 0.12, b["x1"], -3.6, -WT / 2, L1, SOFFIT, "plaster", "interior")

    # 9. The stair: walnut treads cantilevered from the line, rising west to the landing.
    treads = []
    for k in range(1, 20):
        xc = 37.25 - 0.27 * (k - 1)
        z = FLOOR + 0.18 * k
        treads.append((xc - 0.15, xc + 0.15, -1.45, -WT / 2, z - 0.06, z))
    boxes("stair", treads, "walnut", "stair", bev=0.004)
    box("landing_rail", 30.75, 32.25, -1.52, -1.5, L1, L1 + 1.0, "glass_rail", "glass")


# --------------------------------------------------------------------------
# Furniture (after FAI pieces; blockouts)
# --------------------------------------------------------------------------
def barrel_chair(mat="velvet"):
    """After FAI's barrel lounge chair: one rounded shell, back into arms; walnut arm caps; slim legs."""
    R, arm, base_z, t = 0.37, 0.24, 0.2, 0.15
    path = [(-R, -arm + arm * i / 8, -1.0, 0.0) for i in range(8)]
    path += [(R * cos(pi - pi * i / 40), R * sin(pi - pi * i / 40), cos(pi - pi * i / 40), sin(pi - pi * i / 40))
             for i in range(41)]
    path += [(R, -arm * i / 8, 1.0, 0.0) for i in range(1, 9)]
    bm = bmesh.new()
    rings = []
    for (x, y, nx, ny) in path:
        top = 0.62 + 0.14 * sin(max(0.0, y) / R * pi / 2) ** 1.5
        rr, prof = 0.06, []
        for j in range(5):
            a = pi - (pi / 2) * j / 4
            prof.append((-t / 2 + rr + rr * cos(a), top - rr + rr * sin(a)))
        for j in range(1, 5):
            a = pi / 2 - (pi / 2) * j / 4
            prof.append((t / 2 - rr + rr * cos(a), top - rr + rr * sin(a)))
        prof = [(-t / 2, base_z)] + prof + [(t / 2, base_z)]
        rings.append([bm.verts.new((x + nx * o, y + ny * o, z)) for (o, z) in prof])
    for a, b in zip(rings, rings[1:]):
        for j in range(len(a) - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        bm.faces.new((a[-1], b[-1], b[0], a[0]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("chair_shell")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    for p in me.polygons:
        p.use_smooth = True
    shell = link(me, name="chair_shell", layer="furniture")
    sub = shell.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = sub.render_levels = 1
    parts = [shell,
             soft_box("chair_base", mat, (2 * R + 0.02, 0.62, 0.14), (0, -0.02, base_z + 0.07), n=5),
             soft_box("chair_seat", mat, (2 * R - 0.12, 0.56, 0.15), (0, -0.05, base_z + 0.21), n=4)]
    for sx in (-1, 1):
        parts.append(soft_box("arm_cap", "walnut", (0.08, 0.045, 0.18), (sx * R, -arm - 0.012, 0.5), n=2.6, cuts=6))
        for sy in (-1, 1):
            parts.append(cylinder("leg", "walnut", 0.02, 0.0, base_z + 0.02, (sx * 0.29, sy * 0.21 - 0.02), seg=12,
                                  layer="furniture", r1=0.015))
    return parts


def sofa(mat="boucle", L=3.2, D=1.05):
    """A long, low sofa: a walnut plinth, deep seat, low back, square arms. Faces -y."""
    parts = [soft_box("sofa_plinth", "walnut", (L - 0.1, D - 0.1, 0.08), (0, 0, 0.04), n=12, cuts=4)]
    parts.append(soft_box("sofa_base", mat, (L, D, 0.24), (0, 0, 0.2), n=8))
    for sx in (-1, 1):
        parts.append(soft_box("sofa_arm", mat, (0.26, D, 0.36), (sx * (L / 2 - 0.13), 0, 0.46), n=7))
    k = 3
    w = (L - 0.52) / k
    for i in range(k):
        x = -L / 2 + 0.26 + w * (i + 0.5)
        parts.append(soft_box("sofa_seat", mat, (w - 0.02, D - 0.3, 0.17), (x, -0.12, 0.40), n=5))
        b = soft_box("sofa_back", mat, (w - 0.02, 0.26, 0.42), (x, D / 2 - 0.18, 0.58), n=5)
        b.rotation_euler = (radians(-8), 0, 0)
        parts.append(b)
    return parts


def fit_inside(me, at, x0=None, x1=None, y0=None, y1=None, clear=0.25):
    """Move a planted pot from `at` just enough that the plant's crown stays `clear` inside the given
    walls or glass (the mesh is centred on its trunk, unrotated)."""
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    x, y = at
    if x1 is not None:
        x = min(x, x1 - clear - max(xs))
    if x0 is not None:
        x = max(x, x0 + clear - min(xs))
    if y0 is not None:
        y = max(y, y0 + clear - min(ys))
    if y1 is not None:
        y = min(y, y1 - clear - max(ys))
    print(f"[fit] {me.name}: crown x {min(xs):.2f}..{max(xs):.2f} y {min(ys):.2f}..{max(ys):.2f} -> pot at {x:.2f}, {y:.2f}")
    return x, y


def build_furniture():
    F = FLOOR
    # The living room: the sofa faces the garden, two barrel chairs turn to it, the fire at its side.
    box("rug", 33.3, 38.7, -7.7, -2.55, F, F + 0.015, "wool", "furniture")
    group(sofa(), (36.0, -3.15, F + 0.015), 0)
    group(barrel_chair(), (34.6, -6.75, F + 0.015), 180 + 24)
    group(barrel_chair(), (37.4, -6.75, F + 0.015), 180 - 24)
    group([soft_box("coffee", "travertine", (1.6, 0.85, 0.36), (0, 0, 0.18), n=10, cuts=6)], (36.0, -4.95, F + 0.015), 0)
    group([soft_box("side", "walnut", (0.45, 0.45, 0.5), (0, 0, 0.25), n=10, cuts=4),
           cylinder("table_lamp_base", "ceramic", 0.09, 0.5, 0.82, (0, 0)),
           cylinder("table_lamp", "lamp_soft", 0.2, 0.82, 1.08, (0, 0), r1=0.15)], (38.05, -2.85, F), 0)
    # A ring of light over the seating, hung from the roof on three fine cables.
    link(ring_mesh("ring", 1.15, 0.035, "bronze"), (36.0, -4.95, 5.2), name="ring", layer="furniture")
    link(ring_mesh("ring_light", 1.13, 0.012, "lamp"), (36.0, -4.95, 5.165), name="ring_light", layer="furniture")
    for k in range(3):
        a = 2 * pi * k / 3 + 0.3
        cylinder("cable", "bronze_dark", 0.004, 5.2, SOFFIT, (36.0 + 1.15 * cos(a), -4.95 + 1.15 * sin(a)), seg=6,
                 layer="furniture")
    # An olive in a terracotta pot in the glass corner: the garden carried inside, its crown kept
    # within the glass.
    me = olive_tree("olive_in", 7, 2.4, 9000, [MATS["bark"], MATS["olive_leaf"]], stems=2, leaf_scale=1.1)
    px, py = fit_inside(me, (39.35, -8.15), x1=EX, y0=GY)
    cylinder("pot", "terracotta", 0.42, F, F + 0.62, (px, py), seg=40, layer="furniture", r1=0.36)
    link(me, (px, py, F + 0.55), name="olive_in", layer="furniture")

    # Dining: a walnut table for eight under a linear light, branches in a vase; a sideboard on the line.
    box("dining_top", 23.4, 26.6, -5.55, -4.45, F + 0.71, F + 0.76, "walnut", "furniture", bev=0.004)
    boxes("dining_legs", [(23.9, 23.98, -5.3, -4.7, F, F + 0.71), (26.02, 26.1, -5.3, -4.7, F, F + 0.71)],
          "walnut", "furniture")
    for x in (23.75, 24.6, 25.4, 26.25):
        for side in (-1, 1):
            y = -5.0 + side * 0.82
            group([soft_box("dchair_seat", "boucle", (0.48, 0.46, 0.08), (0, 0, 0.44), n=5, cuts=4),
                   soft_box("dchair_back", "walnut", (0.46, 0.05, 0.38), (0, 0.2, 0.68), n=6, cuts=4)]
                  + [cylinder("dleg", "walnut", 0.017, 0.0, 0.41, (lx, ly), seg=8, layer="furniture")
                     for lx in (-0.19, 0.19) for ly in (-0.18, 0.18)],
                  (x, y, F), 0 if side > 0 else 180)
    box("dining_light", 23.8, 26.2, -5.03, -4.97, F + 2.05, F + 2.1, "bronze", "furniture")
    box("dining_light_glow", 23.82, 26.18, -5.02, -4.98, F + 2.045, F + 2.05, "lamp", "furniture")
    cylinder("vase", "ceramic", 0.12, F + 0.76, F + 1.14, (25.0, -5.0), seg=24, layer="furniture", r1=0.07)
    link(olive_tree("branches", 11, 0.9, 1400, [MATS["bark"], MATS["olive_leaf"]], stems=1, leaf_scale=0.9),
         (25.0, -5.0, F + 1.05), name="branches", layer="furniture")
    box("sideboard", 24.0, 29.8, -0.8, -WT / 2, F, F + 0.78, "walnut", "furniture", bev=0.004)

    # Kitchen: a travertine island, tall walnut joinery along the line, two pendants.
    box("island", 18.5, 22.1, -5.6, -4.5, F, F + 0.92, "travertine", "furniture", bev=0.006)
    box("joinery", WX, 23.4, -0.95, -WT / 2, F, F + 2.75, "walnut_v", "furniture", bev=0.003)
    for x in (19.4, 21.2):
        cylinder("pendant", "bronze", 0.17, F + 1.95, F + 2.2, (x, -5.05), seg=32, layer="furniture", r1=0.1)
        cylinder("pendant_glow", "lamp", 0.16, F + 1.945, F + 1.955, (x, -5.05), seg=32, layer="furniture")
        cylinder("pendant_cord", "bronze_dark", 0.004, F + 2.2, SLAB1, (x, -5.05), seg=6, layer="furniture")
    for x in (19.0, 20.3, 21.6):
        cylinder("stool", "walnut", 0.18, F, F + 0.68, (x, -6.0), seg=24, layer="furniture", r1=0.16)

    # Upstairs: the bed faces the window; reading lamps; a barrel chair at the window. From the garden
    # the window frames the west half of the room's back wall, so the bed and its wall stand there.
    G = L1
    BX = 23.9
    box("bed_base", BX - 1.1, BX + 1.1, -6.4, -4.0, G, G + 0.26, "walnut", "furniture", bev=0.004)
    group([soft_box("mattress", "linen", (2.1, 2.25, 0.26), (0, 0, 0.13), n=8, cuts=6)], (BX, -5.2, G + 0.26), 0)
    group([soft_box("throw", "rust", (2.16, 0.7, 0.06), (0, 0, 0.03), n=8, cuts=6)], (BX, -5.95, G + 0.5), 0)
    for x in (BX - 0.55, BX + 0.55):
        group([soft_box("pillow", "linen", (0.8, 0.42, 0.16), (0, 0, 0.08), n=4, cuts=6)], (x, -4.35, G + 0.5), 0)
    for x in (BX - 1.45, BX + 1.45):
        box("night", x - 0.22, x + 0.22, -4.45, -4.0, G, G + 0.5, "walnut", "furniture")
        cylinder("night_lamp", "lamp_soft", 0.12, G + 0.5, G + 0.78, (x, -4.25), seg=24, layer="furniture", r1=0.09)
    group(barrel_chair("boucle"), (28.4, -8.2, G), 205)
    box("bed_rug", BX - 1.8, BX + 1.9, -7.6, -3.9, G, G + 0.012, "wool", "furniture")
    # Seen from the garden the bedroom is its upper wall: a large canvas over the bed, a cluster of
    # glass globes hung low before it.
    box("canvas_frame", BX - 1.35, BX + 1.35, -3.88, -3.84, G + 1.33, G + 2.77, "walnut", "furniture")
    box("canvas", BX - 1.3, BX + 1.3, -3.84, -3.82, G + 1.38, G + 2.72, "canvas", "furniture")
    for i, (dx, dz) in enumerate(((-0.35, 0.0), (0.0, 0.22), (0.38, -0.08), (0.12, -0.3))):
        cylinder("globe_cord", "bronze_dark", 0.003, G + 2.05 + dz, SOFFIT, (BX + dx, -4.9 + 0.12 * i), seg=6,
                 layer="furniture")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.13)
        me = bpy.data.meshes.new("globe")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(MATS["lamp_soft"])
        for p in me.polygons:
            p.use_smooth = True
        link(me, (BX + dx, -4.9 + 0.12 * i, G + 1.92 + dz), name="globe", layer="furniture")

    # The loggia: two lounge chairs to the garden, an olive in a pot.
    for x in (18.4, 20.0):
        group([soft_box("lounge_frame", "walnut", (0.74, 0.82, 0.32), (0, 0, 0.16), n=10, cuts=4),
               soft_box("lounge_cushion", "linen", (0.66, 0.74, 0.14), (0, -0.02, 0.37), n=5, cuts=6),
               soft_box("lounge_back", "linen", (0.66, 0.16, 0.42), (0, 0.33, 0.6), n=5, cuts=6)],
              (x, -7.9, G), 0)
    me = olive_tree("olive_loggia", 3, 2.2, 7000, [MATS["bark"], MATS["olive_leaf"]], stems=1, leaf_scale=1.1)
    px, py = fit_inside(me, (WX + 0.6, -5.0), x0=WX, y0=BOX["y0"], y1=-4.2)
    cylinder("loggia_pot", "terracotta", 0.36, G, G + 0.55, (px, py), seg=32, layer="furniture", r1=0.3)
    link(me, (px, py, G + 0.5), name="olive_loggia", layer="furniture")
    box("study_desk", 18.2, 20.6, -2.6, -1.9, G + 0.72, G + 0.76, "walnut", "furniture")
    cylinder("study_lamp", "lamp_soft", 0.13, G + 0.76, G + 1.2, (19.0, -2.25), seg=20, layer="furniture", r1=0.06)

    # The fire: embers on the stone, a few tongues of flame.
    ember = []
    rng = random.Random(4)
    for i in range(7):
        x = 31.3 + rng.uniform(0.0, 0.25)
        y = -7.3 + i * 0.25
        ember.append((x - 0.06, x + 0.06, y - 0.1, y + 0.1, FLOOR + 0.40, FLOOR + 0.40 + rng.uniform(0.05, 0.1)))
    boxes("embers", ember, "ember", "fire")
    for i, (y, h) in enumerate(((-7.0, 0.32), (-6.6, 0.42), (-6.2, 0.36), (-5.95, 0.26))):
        cylinder("flame", "flame", 0.06, FLOOR + 0.48, FLOOR + 0.48 + h, (31.42, y), seg=10, layer="fire", r1=0.002)


# --------------------------------------------------------------------------
# Plants
# --------------------------------------------------------------------------
def olive_tree(name, seed, height, leaves, mats, stems=None, leaf_scale=1.0, spread=1.0, upright=1.0):
    """A broad, open tree from limbs and leafy twigs (after render_finale.py's olive)."""
    rng = random.Random(seed)
    s = height / 4.5
    bv, bf, twigs = [], [], []

    def limb(p, d, length, r0, r1, wob):
        n = max(3, int(length / 0.18))
        pts, rads, q, dd = [p.copy()], [r0], p.copy(), d.copy()
        for i in range(n):
            dd = (dd + Vector((rng.gauss(0, wob), rng.gauss(0, wob), rng.gauss(0, wob * 0.6)))).normalized()
            q = q + dd * (length / n)
            pts.append(q.copy())
            rads.append(r0 + (r1 - r0) * (i + 1) / n)
        tube(bv, bf, pts, rads, 8 if r0 > 0.05 * s else 5)
        return pts, rads, dd

    def outward(p):
        h = Vector((p.x, p.y, 0.0))
        if h.length < 1e-3:
            a = rng.uniform(0, 2 * pi)
            return Vector((cos(a), sin(a), 0.0))
        return h.normalized()

    nst = stems or rng.choice((1, 2, 2, 3))
    for k in range(nst):
        a = 2 * pi * k / nst + rng.uniform(-0.4, 0.4)
        lean = (rng.uniform(0.2, 0.5) if nst > 1 else rng.uniform(0.05, 0.2)) / upright
        d = Vector((cos(a) * lean, sin(a) * lean, 1.0)).normalized()
        r_trunk = 0.17 * s / sqrt(nst)
        tp, tr, _ = limb(Vector((cos(a) * 0.06 * s, sin(a) * 0.06 * s, -0.05)), d,
                         rng.uniform(1.0, 1.5) * s * upright, r_trunk, r_trunk * 0.7, 0.16)
        nsc = rng.choice((3, 3, 4))
        for j in range(nsc):
            b = a + 2 * pi * j / nsc + rng.uniform(-0.5, 0.5)
            sp_ = rng.uniform(0.55, 1.0) * spread / upright
            d1 = Vector((cos(b) * sp_, sin(b) * sp_, 1.0)).normalized()
            sp, sr, sd = limb(tp[-1], d1, rng.uniform(1.5, 2.1) * s, tr[-1] * 0.75, tr[-1] * 0.3, 0.2)
            for i in range(int(len(sp) * 0.25), len(sp)):
                if rng.random() < 0.15:
                    continue
                o = outward(sp[i])
                d2 = (o * rng.uniform(0.7, 1.1) * spread + Vector((0, 0, rng.uniform(0.1, 0.8) * upright)) + sd * 0.3).normalized()
                bp, br, bd = limb(sp[i], d2, rng.uniform(0.7, 1.3) * s, max(sr[i] * 0.55, 0.012 * s), 0.006 * s, 0.32)
                twigs.extend(bp[int(len(bp) * 0.15):])
                for t in range(2):
                    q = bp[rng.randint(len(bp) // 2, len(bp) - 1)]
                    d3 = (bd + Vector((rng.gauss(0, 0.8), rng.gauss(0, 0.8), rng.gauss(0.1, 0.5)))).normalized()
                    tw, _, _ = limb(q, d3, rng.uniform(0.35, 0.6) * s, 0.008 * s, 0.004 * s, 0.4)
                    twigs.extend(tw[1:])
            twigs.extend(sp[len(sp) // 2:])

    lv, lf = [], []
    per = max(6, leaves // max(1, len(twigs)))
    up = Vector((0, 0, 1))
    for p in twigs:
        for _ in range(per):
            off = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 0.7))) * (0.24 * s)
            c = p + off
            ld = (off.normalized() * 0.8 + Vector((rng.gauss(0, 0.6), rng.gauss(0, 0.6), rng.gauss(-0.3, 0.5)))).normalized()
            sd = ld.cross(up)
            sd = sd.normalized() if sd.length > 1e-3 else Vector((1, 0, 0))
            L, W = rng.uniform(0.06, 0.09) * leaf_scale, rng.uniform(0.012, 0.018) * leaf_scale * 2.2
            i = len(bv) + len(lv)
            lv += [c, c + ld * (L * 0.4) + sd * (W / 2), c + ld * L, c + ld * (L * 0.4) - sd * (W / 2)]
            lf.append((i, i + 1, i + 2, i + 3))
    return mesh(name, bv + lv, bf + lf, mats, mat_index=[0] * len(bf) + [1] * len(lf),
                smooth=[True] * len(bf) + [False] * len(lf))


def clipped_shrub(name, seed, radius, mats, squash=0.78, leaf=0.034, width=(0.35, 0.5), height=None):
    """A clipped evergreen: a lumpy dome (or, with `height`, a column) of small leaves on a dark core."""
    rng = random.Random(seed)
    off = Vector((seed * 1.37, seed * 2.11, seed * 0.73))
    hz = (height / 2) if height else radius * squash

    def shape(d):
        k = 1.0 + 0.11 * noise.noise(d * 1.7 + off) + 0.045 * noise.noise(d * 4.3 + off)
        taper = (1.0 - 0.55 * max(0.0, d.z)) if height else 1.0
        return Vector((d.x * radius * k * taper, d.y * radius * k * taper, d.z * hz * k))

    sink = hz * 0.3 if not height else 0.0
    v, f, mi = [], [], []
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    lift = hz if height else sink
    for vert in bm.verts:
        p = shape(vert.co.normalized()) * 0.9
        v.append((p.x, p.y, (p.z + lift) if height else (max(p.z, -sink) + sink)))
    for face in bm.faces:
        f.append(tuple(x.index for x in face.verts))
        mi.append(0)
    bm.free()
    area = (radius / 0.4) ** 2 * (hz / (0.4 * 0.78) if height else 1.0)
    cover = (0.034 * 0.425) / (leaf * (width[0] + width[1]) / 2)
    for _ in range(int(5200 * cover * area)):
        while True:
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
            if d.length > 1e-6:
                d.normalize()
                if d.z >= -0.3 or height:
                    break
        u = rng.random()
        p = shape(d) * (1.0 + 0.11 * rng.random() if u < 0.07 else 1.0 - 0.08 * u ** 2)
        if not height and p.z < -sink + 0.01:
            continue
        n = (d + Vector((rng.gauss(0, 0.4), rng.gauss(0, 0.4), rng.gauss(0, 0.4)))).normalized()
        t0 = n.orthogonal().normalized()
        a = rng.uniform(0, 2 * pi)
        tt = t0 * cos(a) + n.cross(t0) * sin(a)
        bb = n.cross(tt)
        L = leaf * rng.uniform(0.7, 1.25)
        W = L * rng.uniform(*width)
        c = p + Vector((0.0, 0.0, lift))
        i = len(v)
        v += [tuple(c - tt * (L / 2)), tuple(c - bb * (W / 2)), tuple(c + tt * (L / 2)), tuple(c + bb * (W / 2))]
        f.append((i, i + 1, i + 2, i + 3))
        mi.append(1)
    return mesh(name, v, f, mats, mat_index=mi, smooth=[False] * len(f))


def fountain_grass(name, seed, height, mat, blades=420, wind=(0.25, 0.1)):
    """A clump of fine grass fountaining from a tight base, arching over, its heads catching light."""
    rng = random.Random(seed)
    lean = Vector((wind[0], wind[1], 0.0))
    v, f = [], []
    for _ in range(blades):
        a = rng.uniform(0, 2 * pi)
        out, side = Vector((cos(a), sin(a), 0.0)), Vector((-sin(a), cos(a), 0.0))
        p = Vector((rng.gauss(0, 0.03), rng.gauss(0, 0.03), 0.0))
        tilt, bend = rng.uniform(0.05, 0.6), rng.uniform(0.5, 1.4)
        ds = height * rng.uniform(0.75, 1.2) / 7
        for k in range(8):
            s = k / 7
            w = 0.0016 * (1 - s) + 0.0004 + (0.0025 * sin(pi * (s - 0.55) / 0.45) if s > 0.55 else 0.0)
            i = len(v)
            v += [tuple(p - side * w), tuple(p + side * w)]
            if k:
                f.append((i - 2, i - 1, i + 1, i))
            th = tilt + bend * s * s
            p = p + (out * sin(th) + Vector((0.0, 0.0, cos(th))) + lean * s).normalized() * ds
    return mesh(name, v, f, [mat], smooth=[False] * len(f))


def lawn_clump(name, seed, blades=150):
    """A tuft of a mown lawn: fine, short, nearly upright blades."""
    rng = random.Random(seed)
    v, f = [], []
    for _ in range(blades):
        a = rng.uniform(0, 2 * pi)
        r = rng.uniform(0, 0.075)
        p = Vector((r * cos(a), r * sin(a), 0.0))
        b = rng.uniform(0, 2 * pi)
        side = Vector((cos(b), sin(b), 0.0))
        lean = Vector((rng.gauss(0, 0.16), rng.gauss(0, 0.16), 1.0)).normalized()
        h = rng.uniform(0.03, 0.062)
        w = rng.uniform(0.0014, 0.0021)
        for k in range(3):
            s = k / 2
            ww = w * (1 - s * 0.85)
            q = p + lean * h * s + Vector((lean.x, lean.y, 0)) * h * 0.4 * s * s
            i = len(v)
            v += [tuple(q - side * ww), tuple(q + side * ww)]
            if k:
                f.append((i - 2, i - 1, i + 1, i))
    return mesh(name, v, f, [MATS["blade"]], smooth=[False] * len(f))


def load_asset(aid):
    path = next(iter(sorted(glob.glob(os.path.join(ASSETS, aid, "*.gltf")))), None)
    if not path:
        raise FileNotFoundError(f"{aid}: run scripts/line-to-place/fetch_assets.py first")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    tex = os.path.join(ASSETS, aid, "textures")
    for m in {s.material for o in new if o.type == "MESH" for s in o.material_slots if s.material}:
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        cimg = b.inputs["Base Color"].links[0].from_node if b.inputs["Base Color"].is_linked else None
        if not b.inputs["Alpha"].is_linked:
            continue
        part = m.name[len(aid) + 1:] if m.name.startswith(aid + "_") else ""
        hits = sorted(glob.glob(os.path.join(tex, f"{aid}_{part}_alpha_*.jpg"))) if part else []
        hits = hits or sorted(glob.glob(os.path.join(tex, f"{aid}_alpha_*.jpg")))
        if not hits:
            continue
        img = bpy.data.images.load(hits[0], check_existing=True)
        img.colorspace_settings.name = "Non-Color"
        an = m.node_tree.nodes.new("ShaderNodeTexImage")
        an.image = img
        if cimg is not None and cimg.type == "TEX_IMAGE" and cimg.inputs["Vector"].is_linked:
            m.node_tree.links.new(cimg.inputs["Vector"].links[0].from_socket, an.inputs["Vector"])
        m.node_tree.links.new(an.outputs["Color"], b.inputs["Alpha"])
    out = {}
    for o in new:
        if o.type != "MESH":
            continue
        me = o.data.copy()
        me.transform(o.matrix_world)
        z0 = min(v.co.z for v in me.vertices)
        foot = [v.co for v in me.vertices if v.co.z < z0 + 0.03]
        cx, cy = sum(c.x for c in foot) / len(foot), sum(c.y for c in foot) / len(foot)
        me.transform(Matrix.Translation((-cx, -cy, -z0)))
        me.name = o.name
        out[o.name] = me
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    return [out[k] for k in sorted(out)]


def regrade(meshes, hue=0.5, sat=1.0, val=1.0):
    for m in {m for me in meshes for m in me.materials if m}:
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        bc = b.inputs["Base Color"]
        if not bc.is_linked:
            continue
        hsv = nd(nt, "ShaderNodeHueSaturation", {"Color": bc.links[0].from_socket, "Hue": hue,
                                                 "Saturation": sat, "Value": val})
        nt.links.new(hsv.outputs[0], bc)


def scatter_gn(name, emitter_ob, coll, density, seed, scale=(0.75, 1.3)):
    """Instances of a collection's objects over the emitter's faces (the emitter itself not drawn)."""
    ng = bpy.data.node_groups.new(name, "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N, Lk = ng.nodes, ng.links
    gi, go = N.new("NodeGroupInput"), N.new("NodeGroupOutput")
    dist = N.new("GeometryNodeDistributePointsOnFaces")
    dist.distribute_method = "RANDOM"
    dist.inputs["Density"].default_value = density
    dist.inputs["Seed"].default_value = seed
    Lk.new(gi.outputs[0], dist.inputs["Mesh"])
    ci = N.new("GeometryNodeCollectionInfo")
    ci.inputs["Collection"].default_value = coll
    ci.inputs["Separate Children"].default_value = True
    ci.inputs["Reset Children"].default_value = True
    iop = N.new("GeometryNodeInstanceOnPoints")
    Lk.new(dist.outputs["Points"], iop.inputs["Points"])
    Lk.new(ci.outputs[0], iop.inputs["Instance"])
    iop.inputs["Pick Instance"].default_value = True
    ri = N.new("FunctionNodeRandomValue")
    ri.data_type = "INT"
    ri.inputs[4].default_value, ri.inputs[5].default_value = 0, len(coll.objects) - 1
    ri.inputs[8].default_value = seed + 1
    Lk.new(ri.outputs[2], iop.inputs["Instance Index"])
    rr = N.new("FunctionNodeRandomValue")
    rr.data_type = "FLOAT_VECTOR"
    rr.inputs[0].default_value, rr.inputs[1].default_value = (0, 0, 0), (0, 0, 2 * pi)
    rr.inputs[8].default_value = seed + 2
    Lk.new(rr.outputs[0], iop.inputs["Rotation"])
    rs = N.new("FunctionNodeRandomValue")
    rs.data_type = "FLOAT"
    rs.inputs[2].default_value, rs.inputs[3].default_value = scale
    rs.inputs[8].default_value = seed + 3
    Lk.new(rs.outputs[1], iop.inputs["Scale"])
    Lk.new(iop.outputs[0], go.inputs[0])
    mod = emitter_ob.modifiers.new(name, "NODES")
    mod.node_group = ng


def view_dir():
    """The live camera's bearing and tilt as a Blender direction (three (x, y, z) = Blender (x, z, -y))."""
    az, el = radians(AZ), radians(EL)
    f3 = Vector((sin(az) * cos(el), -sin(el), -cos(az) * cos(el)))
    return Vector((f3.x, -f3.z, f3.y))


def in_frame(x, y, near=2.0, far=30.0, wide=1.35):
    f = view_dir()
    f2 = Vector((f.x, f.y)).normalized()
    r2 = Vector((f2.y, -f2.x))
    d = Vector((x - STATION.x, y - STATION.y))
    depth, lat = d.dot(f2), d.dot(r2)
    return near < depth < far and abs(lat) < wide * depth, depth


def lawn_patch(name, keep, cell=0.5, x0=0.0, x1=62.0, y0=-40.0, y1=0.0):
    v, fc = [], []
    nx, ny = int((x1 - x0) / cell), int((y1 - y0) / cell)
    for i in range(nx):
        for j in range(ny):
            ax, ay = x0 + i * cell, y0 + j * cell
            if keep(ax + cell / 2, ay + cell / 2):
                k = len(v)
                v += [(ax, ay, 0.0), (ax + cell, ay, 0.0), (ax + cell, ay + cell, 0.0), (ax, ay + cell, 0.0)]
                fc.append((k, k + 1, k + 2, k + 3))
    return link(mesh(name, v, fc, [MATS["lawn_ground"]]), name=name, layer="garden")


def on_lawn(x, y):
    """The lawn: south of the deck and the bed, east of the steps, inside the fence."""
    if x < 8.3 or y > -0.4:
        return False
    if BED["x0"] - 0.2 < x < BED["x1"] and y > BED["y0"]:
        return False
    if DECK["x0"] - 0.2 < x < DECK["x1"] + 1.0 and y > DECK["y0"] - 1.0:
        return False
    if 43.6 < x < 45.4 and -11.0 < y:   # the bed east of the steps
        return False
    if abs(x - PATH_X) < 0.82 and PATH_Y[-1] - 0.4 < y:   # the stepping stones
        return False
    return True


def build_garden():
    rng = random.Random(7)
    # Ground: lawn everywhere the garden is; soil in the beds, a steel edge.
    v, fc = [], []
    add_box(v, fc, -80, 160, -140, 120, -0.2, 0.0)
    link(mesh("ground", v, fc, [MATS["lawn_ground"]]), name="ground", layer="garden")
    box("bed_soil", BED["x0"], BED["x1"], BED["y0"], DECK["y0"], 0.0, 0.03, "soil", "garden")
    box("bed_edge", BED["x0"], BED["x1"], BED["y0"] - 0.008, BED["y0"], 0.0, 0.05, "steel_edge", "garden")
    box("bed_east_soil", 43.6, 45.4, -11.0, -0.3, 0.0, 0.03, "soil", "garden")

    # Lawn blades, only where the camera sees them: dense near, thinner further off.
    clumps = bpy.data.collections.new("lawn_clumps")
    for k in range(6):
        ob = bpy.data.objects.new(f"clump_{k}", lawn_clump(f"clump_{k}", 100 + k))
        clumps.objects.link(ob)
    near = lawn_patch("lawn_near", lambda x, y: on_lawn(x, y) and in_frame(x, y, 2.0, 11.0)[0])
    mid = lawn_patch("lawn_mid", lambda x, y: on_lawn(x, y) and in_frame(x, y, 11.0, 26.0)[0])
    scatter_gn("lawn_near_gn", near, clumps, 95.0, 1)
    scatter_gn("lawn_mid_gn", mid, clumps, 50.0, 2)

    # The bed before the deck: drifts of fountain grass between clipped box, the copper maple.
    grass = [fountain_grass(f"grass_{k}", 30 + k, rng.uniform(0.75, 0.95), MATS["grass_gold"]) for k in range(4)]
    balls = [clipped_shrub(f"ball_{k}", 50 + k, r, [MATS["core"], MATS["box_leaf"]], squash=0.85)
             for k, r in enumerate((0.38, 0.48, 0.55))]
    x = BED["x0"] + 0.6
    while x < BED["x1"] - 0.4:
        for row, y in enumerate((-15.35, -16.2)):
            xx = x + (0.45 if row else 0.0) + rng.uniform(-0.15, 0.15)
            if abs(xx - MAPLE[0]) < 1.4 and row == 1:
                continue
            if rng.random() < 0.34:
                link(rng.choice(balls), (xx, y + rng.uniform(-0.1, 0.1), 0.0), rng.uniform(0, 6.3), name="ball",
                     layer="garden")
            else:
                link(rng.choice(grass), (xx, y + rng.uniform(-0.12, 0.12), 0.0), rng.uniform(0, 6.3),
                     rng.uniform(0.85, 1.15), name="grass", layer="garden")
        x += 0.9
    # The maple: multi-stemmed, copper in the low sun, standing beside the arrival.
    link(olive_tree("maple", 21, 4.6, 26000, [MATS["bark_maple"], MATS["maple"]], stems=3, leaf_scale=1.5,
                    spread=1.25, upright=1.05), (*MAPLE, 0.0), name="maple", layer="garden")
    # The east bed: grasses at the foot of the garden wall.
    for k in range(10):
        link(rng.choice(grass), (44.5 + rng.uniform(-0.5, 0.5), -10.0 + k * 0.95, 0.0), rng.uniform(0, 6.3),
             rng.uniform(0.9, 1.2), name="grass", layer="garden")
    for y in (-8.2, -4.4):
        link(balls[2], (44.5, y, 0.0), rng.uniform(0, 6.3), name="ball", layer="garden")

    # The west boundary: a cedar fence, the trees beyond it.
    box("fence", 8.0, 8.12, -34.0, -0.3, 0.0, 1.9, "cedar", "garden")
    for k, y in enumerate(range(-33, 0, 3)):
        box(f"fence_post_{k}", 7.95, 8.17, y - 0.05, y + 0.05, 0.0, 1.95, "cedar", "garden")

    # Mature trees: behind the house and beyond the fence, holding the garden.
    tree_meshes = []
    try:
        tree_meshes = load_asset("island_tree_02")
        regrade(tree_meshes, hue=0.53, sat=1.25, val=0.9)
    except Exception as e:  # noqa: BLE001 (the scans are optional)
        print("[garden] no scanned trees:", e)
    def tree(x, y, h, name="tree"):
        if tree_meshes:
            me = tree_meshes[0]
            top = max(v.co.z for v in me.vertices)
            return link(me, (x, y, 0.0), rng.uniform(0, 6.3), h / max(top, 0.1), name=name, layer="garden")
        return link(olive_tree(name, int(x * 7 + y), h, 70000, [MATS["bark"], MATS["leaf_tree"]], stems=1,
                               leaf_scale=2.6, spread=1.15, upright=1.2), (x, y, 0.0), name=name, layer="garden")

    # Behind the house the trees are old and tall (16-20 m), so their crowns stand over the roof.
    for (x, y, h) in ((6.0, 11.0, 17), (51.0, 11.0, 16),
                      (60.0, 5.0, 15)):
        tree(x, y, h)
    # Beyond the fence and the garden wall, lower trees close the garden at its sides.
    for (x, y) in ((2.0, -6.0), (-1.0, -18.0), (-3.0, 2.0), (-6.0, -11.0), (3.0, -29.0), (-9.0, -24.0),
                   (49.0, 4.5), (57.0, -3.0), (64.0, -12.0)):
        tree(x, y, rng.uniform(9.0, 12.0))
    # Three cypresses behind the bedroom wing: the garden's verticals, answering the chimney.
    cyp = clipped_shrub("cypress", 90, 1.0, [MATS["core"], MATS["leaf_cypress"]], leaf=0.07, height=17.0)
    for x, y in ((17.0, 4.2), (20.6, 5.0), (13.2, 3.6)):
        link(cyp, (x, y, 0.0), rng.uniform(0, 6.3), (1.0, 1.0, rng.uniform(0.88, 1.05)), name="cypress", layer="garden")
    # A tree on the lawn behind the viewer's right shoulder: its crown frames the corner of the view.
    tree(47.5, -19.5, 13.0, "frame_tree")
    for (x, y, h) in ((47.0, 3.0, 13.0), (54.0, -6.5, 11.0), (-1.0, -1.0, 12.5)):
        tree(x, y, h)
    # Travertine stepping stones on the door's axis, from the lawn to the stone steps.
    for k, y in enumerate(PATH_Y):
        box(f"path_{k}", PATH_X - 0.75, PATH_X + 0.75, y - 0.28, y + 0.28, -0.05, 0.025, "travertine_floor", "garden",
            bev=0.006)


# --------------------------------------------------------------------------
# Light
# --------------------------------------------------------------------------
def sun_vector():
    az, el = radians(SUN_AZ), radians(SUN_EL)
    return Vector((sin(az) * cos(el), cos(az) * cos(el), sin(el)))


def build_light():
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = float(opt("--sun", "3.4" if not CLAY else "5.5"))
    sun.angle = radians(0.8)
    sun.color = (1.0, 0.85, 0.7) if not CLAY else (1.0, 0.96, 0.9)
    ob = bpy.data.objects.new("sun", sun)
    COLL.objects.link(ob)
    vec = sun_vector() if not CLAY else Vector((sin(radians(205)) * cos(radians(32)), cos(radians(205)) * cos(radians(32)), sin(radians(32))))
    ob.rotation_euler = vec.to_track_quat("Z", "Y").to_euler()

    world = bpy.data.worlds.new("sky")
    SCENE.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nd(nt, "ShaderNodeOutputWorld")
    if CLAY or not GARDEN:
        # On the page the sky is the page (as in the live study): ivory, seen and lighting softly.
        ivory = (*hexlin("#f9f5ef"), 1)
        light = nd(nt, "ShaderNodeBackground", {"Color": ivory, "Strength": 0.42 if CLAY else 0.32})
        seen = nd(nt, "ShaderNodeBackground", {"Color": ivory, "Strength": 1.0})
    else:
        sky = nd(nt, "ShaderNodeTexSky", sky_type="NISHITA", sun_disc=False)
        sky.sun_elevation = radians(max(SUN_EL, 1.0))
        sky.sun_rotation = radians(-SUN_AZ) % (2 * pi)
        sky.air_density = float(opt("--air", "1.2"))
        sky.dust_density = float(opt("--dust", "2.5"))
        sky.ozone_density = 1.0
        light = nd(nt, "ShaderNodeBackground", {"Color": sky.outputs[0], "Strength": float(opt("--sky-light", "0.32"))})
        seen = nd(nt, "ShaderNodeBackground", {"Color": sky.outputs[0], "Strength": float(opt("--sky-seen", "0.55"))})
    lp = nd(nt, "ShaderNodeLightPath")
    eye = nd(nt, "ShaderNodeMath", {0: lp.outputs["Is Camera Ray"], 1: lp.outputs["Is Glossy Ray"]}, operation="MAXIMUM")
    mix = nd(nt, "ShaderNodeMixShader", {0: eye.outputs[0], 1: light.outputs[0], 2: seen.outputs[0]})
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    if CLAY:
        return

    def area(name, loc, size, energy, color=(1.0, 0.8, 0.6)):
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.shape = "RECTANGLE"
        lamp.size, lamp.size_y = size
        lamp.energy = energy
        lamp.color = color
        o = bpy.data.objects.new(name, lamp)
        COLL.objects.link(o)
        o.location = loc
        o.visible_camera = o.visible_glossy = o.visible_transmission = False
        return o

    k = float(opt("--interior", "1.0"))
    area("kitchen", (20.4, -4.6, SLAB1 - 0.05), (5.6, 7.8), 380 * k)
    area("dining", (25.2, -4.6, SLAB1 - 0.05), (4.4, 7.8), 330 * k)
    area("entry", (28.9, -6.6, SLAB1 - 0.05), (3.2, 4.6), 220 * k)
    area("living_hi", (36.0, -4.8, SOFFIT - 0.08), (7.8, 7.8), 520 * k)
    area("bedroom", (26.2, -6.6, SOFFIT - 0.08), (8.4, 5.2), 340 * k)
    area("loggia", (19.5, -2.2, SOFFIT - 0.08), (3.6, 3.4), 90 * k)
    pt = bpy.data.lights.new("fire", "POINT")
    pt.energy, pt.color, pt.shadow_soft_size = 160 * k, (1.0, 0.5, 0.2), 0.25
    o = bpy.data.objects.new("fire", pt)
    COLL.objects.link(o)
    o.location = (31.45, -6.6, FLOOR + 0.62)
    # Downlights in the soffit along the colonnade, washing the deck and the columns.
    for x in [16.8 + 2.4 * i for i in range(11)]:
        cylinder("downlight", "downlight", 0.035, SOFFIT - 0.004, SOFFIT - 0.001, (x, -10.8), seg=16, layer="light")
        sp = bpy.data.lights.new("spot", "SPOT")
        sp.energy, sp.color, sp.spot_size, sp.spot_blend, sp.shadow_soft_size = 70 * k, (1.0, 0.8, 0.58), radians(70), 0.6, 0.03
        o = bpy.data.objects.new("spot", sp)
        COLL.objects.link(o)
        o.location = (x, -10.8, SOFFIT - 0.02)
    # One light in the timber's underside, before the door: the threshold lit.
    cylinder("door_light", "downlight", 0.035, SLAB1 - 0.004, SLAB1 - 0.001, (DOOR_AXIS, GY - 0.47), seg=16, layer="light")
    sp = bpy.data.lights.new("door_spot", "SPOT")
    sp.energy, sp.color, sp.spot_size, sp.spot_blend, sp.shadow_soft_size = 90 * k, (1.0, 0.8, 0.58), radians(60), 0.6, 0.03
    o = bpy.data.objects.new("door_spot", sp)
    COLL.objects.link(o)
    o.location = (DOOR_AXIS, GY - 0.47, SLAB1 - 0.02)


# --------------------------------------------------------------------------
# Cameras
# --------------------------------------------------------------------------
def camera_place(w, h):
    """The live study's place shot (16:10 fit), from the station above. --window x0,x1,y0,y1 frames
    a given part of the image plane instead (tangents of the view): the web's overscan, wider and
    taller than any screen's view from the station (its height set by the image's aspect)."""
    f = view_dir()
    hv = tan(radians(FOV) / 2)
    aspect = w / h
    x0, x1, y0, y1 = -hv * FIT_ASPECT, hv * FIT_ASPECT, (RISE - 1) * hv, (RISE + 1) * hv
    if opt("--window"):
        x0, x1, y0, y1 = (float(v) for v in opt("--window").split(","))
        hv = (x1 - x0) / 2 / aspect
        yc = (y0 + y1) / 2
        y0, y1 = yc - hv, yc + hv
    elif abs(aspect - FIT_ASPECT) > 1e-3:  # another frame: the same height of view
        x0, x1 = -hv * aspect, hv * aspect
    cam = bpy.data.cameras.new("place")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24.0
    cam.lens = 12.0 / hv
    cam.shift_x = (x0 + x1) / 2 / (2 * hv)
    cam.shift_y = (y0 + y1) / 2 / (2 * hv)
    cam.clip_start, cam.clip_end = 0.1, 5000.0
    ob = bpy.data.objects.new("cam_place", cam)
    COLL.objects.link(ob)
    ob.location = STATION
    ob.rotation_euler = f.to_track_quat("-Z", "Y").to_euler()
    if opt("--window"):  # for the page: where the photograph was taken (three.js metres), and its window
        import json
        with open(os.path.join(OUT, NAME + ".json"), "w") as fh:
            json.dump({"station": [round(STATION.x, 4), round(STATION.z, 4), round(-STATION.y, 4)], "az": AZ,
                       "el": EL, "fitAspect": FIT_ASPECT, "window": [round(v, 5) for v in (x0, x1, y0, y1)],
                       "size": [w, h], "depth": {"file": NAME + "-depth.png", "near": DEPTH_NEAR, "far": DEPTH_FAR}},
                      fh, indent=1)
    return ob


DEPTH_NEAR, DEPTH_FAR = 3.0, 1000.0  # metres: the log scale of the depth image


def setup_depth():
    """--depth: the distance of every pixel, on a log scale from DEPTH_NEAR (0) to DEPTH_FAR and the
    sky (1), as an 8-bit image beside the render (it orders the photograph's arrival on the page).
    The render itself passes through untouched."""
    from math import exp, log
    SCENE.use_nodes = True
    SCENE.view_layers[0].use_pass_mist = True
    ms = SCENE.world.mist_settings
    ms.start, ms.depth, ms.falloff = 0.0, DEPTH_FAR, "LINEAR"  # mist = distance / DEPTH_FAR
    nt = SCENE.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(rl.outputs["Image"], comp.inputs["Image"])
    x = rl.outputs["Mist"]
    for op, v in (("MULTIPLY", DEPTH_FAR), ("MAXIMUM", DEPTH_NEAR), ("LOGARITHM", exp(1.0)),
                  ("SUBTRACT", log(DEPTH_NEAR)), ("DIVIDE", log(DEPTH_FAR / DEPTH_NEAR))):
        m = nt.nodes.new("CompositorNodeMath")
        m.operation = op
        m.use_clamp = op == "DIVIDE"
        nt.links.new(x, m.inputs[0])
        m.inputs[1].default_value = v
        x = m.outputs[0]
    fo = nt.nodes.new("CompositorNodeOutputFile")
    fo.base_path = OUT
    fo.format.file_format = "PNG"
    fo.format.color_mode = "BW"
    fo.format.color_depth = "8"
    fo.format.color_management = "OVERRIDE"  # no tone curve: the bytes are the values
    fo.format.view_settings.view_transform = "Standard"
    fo.format.view_settings.look = "None"
    fo.format.view_settings.exposure = 0.0
    fo.format.view_settings.gamma = 1.0
    fo.file_slots[0].path = NAME + "-depth"
    nt.links.new(x, fo.inputs[0])


def camera_orbit(target, bearing, tilt, dist, lens):
    """A view towards `bearing` (compass degrees), tilted down `tilt` degrees."""
    d = Vector((sin(radians(bearing)) * cos(radians(tilt)), cos(radians(bearing)) * cos(radians(tilt)),
                -sin(radians(tilt))))
    cam = bpy.data.cameras.new("stand")
    cam.lens = lens
    cam.sensor_width = 36.0
    cam.clip_start, cam.clip_end = 0.5, 5000.0
    ob = bpy.data.objects.new("cam_stand", cam)
    COLL.objects.link(ob)
    ob.location = Vector(target) - d * dist
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


# --------------------------------------------------------------------------
# Plan (for the storyboard): the same geometry, drawn as lines
# --------------------------------------------------------------------------
def write_plan_svg(path):
    x0, x1, y0, y1 = 2.0, 60.0, -21.5, 3.0
    s = 20.0

    def P(x, y):
        return f"{(x - x0) * s:.1f},{(y1 - y) * s:.1f}"

    def rect(a, b, c, d, cls):
        return f'<polygon class="{cls}" points="{P(a, c)} {P(b, c)} {P(b, d)} {P(a, d)}"/>'

    els = [rect(4.0, 58.0, -WT / 2, WT / 2, "poche"), rect(FIN["x0"], FIN["x1"], FIN["y0"], FIN["y1"], "poche"),
           rect(WX - 0.3, WX, BOX["y0"], -WT / 2, "poche")]
    d = DOOR
    els.append(f'<polyline class="glass" points="{P(WX, GY)} {P(ENTRY_X0, GY)}"/>')
    els.append(rect(ENTRY_X0, d["x0"], GY - 0.1, GY + 0.06, "poche"))
    els.append(rect(d["x1"], FIN["x0"], GY - 0.1, GY + 0.06, "poche"))
    # The door: a pivot near the stone, the leaf drawn open with its swing.
    piv, a = d["x1"] - 0.38, radians(DOOR_OPEN)
    lw = piv - d["x0"]
    ex, ey = piv - lw * cos(a), GY + lw * sin(a)
    els.append(f'<polyline class="glass" points="{P(piv, GY)} {P(ex, ey)}"/>')
    r = lw * s
    els.append(f'<path class="thin" d="M {P(d["x0"], GY)} A {r:.1f} {r:.1f} 0 0 1 {P(ex, ey)}"/>')
    els.append(f'<polyline class="thin" points="{P(ENTRY_X0, GY + 0.25)} {P(ENTRY_X0, -5.6)}"/>')
    # The line of arrival: the runner across the deck and the stones across the lawn.
    els.append(rect(d["x0"], d["x1"], DECK["y0"] - 1.0, GY, "thin"))
    for y in PATH_Y:
        if y - 0.28 > y0:
            els.append(rect(PATH_X - 0.75, PATH_X + 0.75, y - 0.28, y + 0.28, "thin"))
    els.append(f'<polyline class="glass" points="{P(FIN["x1"], GY)} {P(EX, GY)} {P(EX, -WT / 2)}"/>')
    els.append(rect(ROOF["x0"], ROOF["x1"], ROOF["y0"], ROOF["y1"], "roof"))
    els.append(rect(DECK["x0"], DECK["x1"], DECK["y0"], GY, "thin"))
    els.append(f'<polyline class="thin" points="{P(STEP_X, DECK["y0"] - 0.5)} {P(DECK["x1"] + 0.5, DECK["y0"] - 0.5)} {P(DECK["x1"] + 0.5, -4.0)}"/>')
    els.append(f'<polyline class="thin" points="{P(STEP_X, DECK["y0"] - 1.0)} {P(DECK["x1"] + 1.0, DECK["y0"] - 1.0)} {P(DECK["x1"] + 1.0, -4.0)}"/>')
    for k in range(1, 20):
        xc = 37.25 - 0.27 * (k - 1)
        els.append(f'<polyline class="thin" points="{P(xc + 0.15, -1.45)} {P(xc + 0.15, -WT / 2)}"/>')
    for x in COL_X:
        cx, cy = P(x, COL_Y).split(",")
        els.append(f'<circle class="col" cx="{cx}" cy="{cy}" r="{COL_R * s * 1.4:.1f}"/>')
    els.append(rect(BOX["x0"], BOX["x1"], BOX["y0"], BOX["y0"] + 0.16, "thin"))
    w, h = (x1 - x0) * s, (y1 - y0) * s
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}">'
           '<style>.poche{fill:#2a211b}.glass{fill:none;stroke:#2a211b;stroke-width:2}'
           '.roof{fill:none;stroke:#2a211b;stroke-width:1;stroke-dasharray:6 5}'
           '.thin{fill:none;stroke:#2a211b;stroke-width:1}.col{fill:#2a211b}</style>' + "".join(els) + "</svg>")
    with open(path, "w") as fh:
        fh.write(svg)
    print("[plan]", path)


# --------------------------------------------------------------------------
def stage_rise():
    """The house mid-rise: the line and the columns standing, the first floor on its way up."""
    for ob in list(COLL.objects):
        layer = ob.get("layer", "")
        if layer in ("roof", "glass", "frame", "box", "interior", "furniture", "fire", "light", "wall2", "stair"):
            ob.hide_render = True
        if layer == "slab":
            ob.location.z -= 1.9
        if layer == "hearth":
            ob.scale.z = 0.55


def render():
    r = SCENE.render
    r.resolution_x, r.resolution_y = RES
    r.resolution_percentage = 100
    r.filter_size = 1.5
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.filepath = os.path.join(OUT, NAME + ".png")
    c = SCENE.cycles
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.04
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.max_bounces = 8
    c.diffuse_bounces = 3
    c.glossy_bounces = 3
    c.transmission_bounces = 6
    c.transparent_max_bounces = 24
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 6.0
    c.use_light_tree = True
    vs = SCENE.view_settings
    vs.view_transform = "AgX"
    vs.look = opt("--look", "AgX - Medium High Contrast" if not CLAY else "None")
    vs.exposure = float(opt("--exposure", "0.0"))
    if flag("--depth"):
        setup_depth()
    print(f"[render] {NAME}: {RES[0]}x{RES[1]} @ {SAMPLES} spp", flush=True)
    bpy.ops.render.render(write_still=True)
    for path in glob.glob(os.path.join(OUT, NAME + "-depth[0-9]*.png")):  # the file output numbers its frames
        os.replace(path, os.path.join(OUT, NAME + "-depth.png"))


def main():
    make_materials()
    build_house()
    build_furniture()
    if GARDEN:
        build_garden()
    else:
        x0, x1, y0, y1 = -600.0, 600.0, -600.0, 600.0
        box("paper", x0, x1, y0, y1, -0.02, 0.0, "paper", "paper")
    build_light()
    if CLAY:
        SCENE.view_layers[0].material_override = MATS["clay"]
        if STAGE == "rise":
            stage_rise()
        for ob in COLL.objects:  # glass stays clear in the white model
            if ob.get("layer") in ("glass", "fire", "light"):
                ob.hide_render = True
    if VIEW == "place":
        SCENE.camera = camera_place(*RES)
    else:
        target = tuple(float(c) for c in opt("--target", "29.5,-6.0,2.6").split(","))
        SCENE.camera = camera_orbit(target, float(opt("--bearing", "338")), float(opt("--tilt", "27")),
                                    float(opt("--dist", "72")), float(opt("--lens", "50")))
    if flag("--plan-svg"):
        write_plan_svg(os.path.join(OUT, "plan.svg"))
    if opt("--save-blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opt("--save-blend")))
    if not flag("--no-render"):
        render()
    print("[done]")


if __name__ == "__main__":
    main()
