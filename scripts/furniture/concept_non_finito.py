"""
Objects to keep (04 Furniture), concept A, "Non finito": a study after FAI's dining armchair
(the walnut horseshoe chair of src/assets/originals/Dining 1-2), released from a block of walnut.

Concept stills for the approval posters, from one scene:
  --shot hero   the chair finished above, its feet still in the rough-sawn block it came from
  --shot kept   the chair free and oiled on the studio floor, one shaving left beside it

  blender -b --factory-startup -P scripts/furniture/concept_non_finito.py -- \
    --shot hero --out <dir> --res 960 --samples 48 --name hero-preview

The block, the legs and the seat frame share one solid procedural walnut (growth rings about a pith
beside the chair, sapwood and bark at one waney corner), so the grain runs on from the timber into
the chair. The rail has its own long grain. The fabric is the CC0 Poly Haven bouclé scan already in
scripts/palette-to-room/textures. A concept study after an FAI piece, not a product render.
"""

import faulthandler
import os
import random
import sys
from math import atan2, copysign, cos, hypot, pi, sin, sqrt, tan

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from mathutils.kdtree import KDTree

faulthandler.enable()
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


ROOT = os.path.abspath(opt("--root", "."))
OUT = os.path.abspath(opt("--out", "out"))
RES = int(opt("--res", "960"))
SAMPLES = int(opt("--samples", "48"))
SHOT = opt("--shot", "hero")
NAME = opt("--name", f"{SHOT}-preview")
VOXEL = float(opt("--voxel", "0.0042"))
P2R = os.path.join(ROOT, "scripts", "palette-to-room", "textures")
os.makedirs(OUT, exist_ok=True)

RNG = random.Random(int(opt("--seed", "7")))
SCENE = bpy.context.scene
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
COLL = SCENE.collection

# The tree: its pith stands beside the chair; heartwood to R_HEART, sapwood to R_WOOD, bark to R_BARK.
# (--waney cuts the block's back-left corner on the bark; at poster scale it read as a glitch, so the
# block is all heartwood by default and its rings carry the tree.)
PITH = Vector((0.12, -0.10, 0.0))
R_HEART, R_WOOD, R_BARK = (0.505, 0.530, 0.543) if "--waney" in argv else (0.9, 0.95, 0.97)
XB, YB = 0.345, 0.27  # the block's half-width and half-depth

# The chair (metres; front to -y, seat centre on the origin).
SEAT_HW, SEAT_FRONT, SEAT_BACK = 0.24, -0.25, 0.196
SHELL_T = 0.038
SHELL_A, SHELL_B = SEAT_HW + 0.003 + SHELL_T / 2, SEAT_BACK + 0.004 + SHELL_T / 2
RAIL_W, RAIL_H, RAIL_Z = 0.044, 0.030, 0.630
RAIL_A, RAIL_B = SHELL_A + SHELL_T / 2 + RAIL_W / 2 - 0.012, SHELL_B + SHELL_T / 2 + RAIL_W / 2 - 0.012
LEG_FRONT_Y = -0.205
SUPER_N = 2.2


def srgb(hex_):
    h = hex_.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def tex(*parts):
    p = os.path.join(P2R, *parts)
    if not os.path.exists(p):
        raise FileNotFoundError(p)
    return p


_LUMA = {}


def mean_luma(path, contrast):
    key = (path, contrast)
    if key not in _LUMA:
        img = bpy.data.images.load(path, check_existing=True)
        px = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(px)
        rgb = px.reshape(-1, 4)[::11, :3]
        lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
        luma = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        _LUMA[key] = float(np.mean(np.power(np.maximum(luma, 1e-5), contrast)))
    return _LUMA[key]


class Mat:
    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        self.b = self.nt.nodes["Principled BSDF"]
        self.coord = None

    def node(self, kind, inputs=None, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, n.inputs[k])
            else:
                n.inputs[k].default_value = v
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def set(self, **inputs):
        for k, v in inputs.items():
            self.b.inputs[k.replace("_", " ")].default_value = v
        return self

    def math(self, op, a, b=None):
        n = self.node("ShaderNodeMath", operation=op)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.link(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[0]

    def vmath(self, op, a, b=None):
        n = self.node("ShaderNodeVectorMath", operation=op)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.link(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n

    def maprange(self, v, f0, f1, t0=0.0, t1=1.0, smooth=False):
        n = self.node("ShaderNodeMapRange", {"From Min": f0, "From Max": f1, "To Min": t0, "To Max": t1})
        if smooth:
            n.interpolation_type = "SMOOTHSTEP"
        self.link(v, n.inputs["Value"])
        return n.outputs["Result"]

    def mix(self, fac, a, b, blend="MIX"):
        n = self.node("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        for i, v in ((0, fac), (6, a), (7, b)):
            if isinstance(v, bpy.types.NodeSocket):
                self.link(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[2]

    def grey(self, v):
        cc = self.node("ShaderNodeCombineColor")
        for ch in ("Red", "Green", "Blue"):
            self.link(v, cc.inputs[ch])
        return cc.outputs[0]

    def mapping(self, scale, coord="Object", rot=(0, 0, 0)):
        tc = self.node("ShaderNodeTexCoord")
        mp = self.node("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
        mp.inputs["Rotation"].default_value = rot
        self.link(tc.outputs[coord], mp.inputs["Vector"])
        self.coord = mp.outputs["Vector"]
        return self.coord

    def image(self, path, color=True, blend=0.3):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = "sRGB" if color else "Non-Color"
        n = self.node("ShaderNodeTexImage")
        n.image = img
        n.projection = "BOX"
        n.projection_blend = blend
        if self.coord is not None:
            self.link(self.coord, n.inputs["Vector"])
        return n

    def tint(self, path, hex_, contrast=1.0):
        """The scan's light and shade in our colour, its mean held at the colour."""
        im = self.image(path)
        bw = self.node("ShaderNodeRGBToBW")
        self.link(im.outputs["Color"], bw.inputs["Color"])
        pw = self.math("POWER", bw.outputs["Val"], contrast)
        g = self.math("MULTIPLY", pw, 1.0 / max(0.02, mean_luma(path, contrast)))
        out = self.mix(1.0, self.grey(g), srgb(hex_), blend="MULTIPLY")
        self.link(out, self.b.inputs["Base Color"])
        return out


def plain(name, hex_, rough=0.5, spec=0.5):
    m = Mat(name)
    m.set(Base_Color=srgb(hex_), Roughness=rough, Specular_IOR_Level=spec)
    return m.m


# Walnut, in three states of the same wood.
FINISH = {
    "oiled": dict(early="#5a3a2b", mid="#4a2f22", late="#331f16", dark="#261610", sap="#b38d66",
                  bark="#3a302a", rough=0.34, coat=0.14, spec=0.5, contrast=0.85),
    "carved": dict(early="#6e5442", mid="#604938", late="#4f3c2f", dark="#443328", sap="#c2a582",
                   bark="#433831", rough=0.6, coat=0.0, spec=0.42, contrast=0.55),
    "sawn": dict(early="#6f5d50", mid="#635245", late="#54453a", dark="#4b3d33", sap="#c4ad8d",
                 bark="#3c332d", rough=0.82, coat=0.0, spec=0.32, contrast=0.42),
    "shaving": dict(early="#b0917a", mid="#a3846b", late="#8f725b", dark="#86694f", sap="#d9c4a2",
                    bark="#433831", rough=0.55, coat=0.0, spec=0.4, contrast=0.25),
}


def walnut(name, finish, source="world", ring_mm=9.0, surface="carved"):
    """Solid walnut: growth rings about the pith's vertical axis, fibre and figure, sapwood and bark.

    source "world": the shared timber (block, legs, frame), so the grain runs on between them;
    source "rail": the rail's UV (u along it, v around it, metres) as a board of long grain.
    surface: "carved" (tool chatter), "sawn" (band-saw marks and fuzz) or "smooth".
    """
    f = FINISH[finish]
    m = Mat(name)
    if source == "world":
        vec = m.node("ShaderNodeNewGeometry").outputs["Position"]
    else:
        tc = m.node("ShaderNodeTexCoord")
        sep = m.node("ShaderNodeSeparateXYZ")
        m.link(tc.outputs["UV"], sep.inputs[0])
        comb = m.node("ShaderNodeCombineXYZ", {"Y": 0.13})
        m.link(m.math("ADD", sep.outputs["Y"], 0.31), comb.inputs["X"])
        m.link(sep.outputs["X"], comb.inputs["Z"])
        vec = comb.outputs[0]
    jn = m.node("ShaderNodeTexNoise", {"Scale": 16.0, "Detail": 2.0, "Roughness": 0.5})
    m.link(vec, jn.inputs["Vector"])
    jc = m.vmath("SUBTRACT", jn.outputs["Color"], (0.5, 0.5, 0.5))
    js = m.node("ShaderNodeVectorMath", operation="SCALE")
    m.link(jc.outputs[0], js.inputs[0])
    js.inputs["Scale"].default_value = 0.006
    va = m.vmath("ADD", vec, js.outputs[0])
    # The pith leans a little and the trunk tapers (its rings are cones), so a face sawn along the
    # tree shows cathedrals rather than ruled stripes.
    sz = m.node("ShaderNodeSeparateXYZ")
    m.link(va.outputs[0], sz.inputs[0])
    zz = m.node("ShaderNodeCombineXYZ")
    for ch in ("X", "Y", "Z"):
        m.link(sz.outputs["Z"], zz.inputs[ch])
    lean = m.vmath("MULTIPLY", zz.outputs[0], (0.07, -0.05, 0.0))
    vp = m.vmath("SUBTRACT", m.vmath("SUBTRACT", va.outputs[0], (PITH.x, PITH.y, 0.0)).outputs[0],
                 lean.outputs[0]).outputs[0]
    rxy0 = m.vmath("MULTIPLY", vp, (1.0, 1.0, 0.0))
    rl0 = m.node("ShaderNodeVectorMath", operation="LENGTH")
    m.link(rxy0.outputs[0], rl0.inputs[0])
    rr = m.math("ADD", rl0.outputs["Value"], m.math("MULTIPLY", sz.outputs["Z"], 0.09))
    dn = m.node("ShaderNodeTexNoise", {"Scale": 3.2, "Detail": 3.0, "Roughness": 0.55})
    m.link(vec, dn.inputs["Vector"])
    phase = m.math("ADD", m.math("MULTIPLY", rr, 1000.0 / ring_mm), m.maprange(dn.outputs["Fac"], 0.25, 0.75, -0.9, 0.9))
    ring = m.math("FRACT", phase)
    ramp = m.node("ShaderNodeValToRGB")
    el = ramp.color_ramp.elements

    def toward(a, b, k):
        """The figure's contrast: early and late wood drawn toward the mid tone (raw wood shows less)."""
        return tuple(x + (y - x) * k for x, y in zip(srgb(f[a]), srgb(f[b])))
    k_ = f["contrast"]
    el[0].position, el[0].color = 0.0, toward("mid", "early", k_)
    el[1].position, el[1].color = 1.0, toward("mid", "dark", k_)
    e = el.new(0.6)
    e.color = srgb(f["mid"])
    e = el.new(0.92)
    e.color = toward("mid", "late", k_)
    m.link(ring, ramp.inputs["Fac"])
    # fibre (long streaks up the grain) and figure (broad shifts of tone)
    mp = m.node("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (70.0, 70.0, 2.5)
    m.link(vp, mp.inputs["Vector"])
    fn = m.node("ShaderNodeTexNoise", {"Scale": 1.0, "Detail": 8.0, "Roughness": 0.68})
    m.link(mp.outputs[0], fn.inputs["Vector"])
    fib = m.maprange(fn.outputs["Fac"], 0.3, 0.7, 0.93, 1.06)
    ln = m.node("ShaderNodeTexNoise", {"Scale": 2.4, "Detail": 2.0})
    m.link(vec, ln.inputs["Vector"])
    fig = m.maprange(ln.outputs["Fac"], 0.35, 0.65, 0.88, 1.08)
    col = m.mix(1.0, ramp.outputs["Color"], m.grey(m.math("MULTIPLY", fib, fig)), blend="MULTIPLY")
    rough = f["rough"]
    height = None
    if source == "world":
        # sapwood and bark about the plumb pith, as the block's waney corner is cut
        rxy = m.vmath("MULTIPLY", m.vmath("SUBTRACT", vec, (PITH.x, PITH.y, 0.0)).outputs[0], (1.0, 1.0, 0.0))
        rl = m.node("ShaderNodeVectorMath", operation="LENGTH")
        m.link(rxy.outputs[0], rl.inputs[0])
        rn = m.node("ShaderNodeTexNoise", {"Scale": 9.0, "Detail": 3.0})
        m.link(vec, rn.inputs["Vector"])
        r = m.math("ADD", rl.outputs["Value"], m.maprange(rn.outputs["Fac"], 0.3, 0.7, -0.008, 0.008))
        sapf = m.maprange(r, R_HEART - 0.006, R_HEART + 0.006, smooth=True)
        barkf = m.maprange(rl.outputs["Value"], R_WOOD - 0.0015, R_WOOD + 0.0015, smooth=True)
        bmp = m.node("ShaderNodeMapping")
        bmp.inputs["Scale"].default_value = (70.0, 70.0, 4.0)
        m.link(vp, bmp.inputs["Vector"])
        bn = m.node("ShaderNodeTexNoise", {"Scale": 1.0, "Detail": 4.0, "Roughness": 0.6})
        m.link(bmp.outputs[0], bn.inputs["Vector"])
        ridge = m.math("ABSOLUTE", m.math("SUBTRACT", bn.outputs["Fac"], 0.5))
        bark_col = m.mix(m.maprange(ridge, 0.0, 0.25), srgb("#2c2420"), srgb(f["bark"]))
        col = m.mix(sapf, col, srgb(f["sap"]))
        col = m.mix(barkf, col, bark_col)
        rough_s = m.math("ADD", rough, m.math("MULTIPLY", barkf, 0.92 - rough))
        height = m.math("MULTIPLY", m.maprange(ridge, 0.0, 0.3, 1.0, 0.0), m.math("MULTIPLY", barkf, 3.0))
    else:
        rough_s = rough
    if surface == "sawn":
        sm = m.node("ShaderNodeMapping")
        sm.inputs["Rotation"].default_value = (0.05, 0.035, 0.0)
        m.link(vec, sm.inputs["Vector"])
        saw = m.node("ShaderNodeTexWave", {"Scale": 2 * pi / (20 * 0.0055), "Distortion": 5.0, "Detail": 3.0,
                                           "Detail Scale": 0.02, "Detail Roughness": 0.5},
                     wave_type="BANDS", bands_direction="Z", wave_profile="SIN")
        m.link(sm.outputs[0], saw.inputs["Vector"])
        fz = m.node("ShaderNodeTexNoise", {"Scale": 420.0, "Detail": 2.0})
        m.link(vec, fz.inputs["Vector"])
        h2 = m.math("ADD", m.math("MULTIPLY", saw.outputs["Fac"], 0.7), m.math("MULTIPLY", fz.outputs["Fac"], 0.5))
        strength = 0.12
    elif surface == "carved":
        cn = m.node("ShaderNodeTexNoise", {"Scale": 240.0, "Detail": 3.0})
        m.link(vec, cn.inputs["Vector"])
        h2 = cn.outputs["Fac"]
        strength = 0.12
    else:
        cn = m.node("ShaderNodeTexNoise", {"Scale": 900.0, "Detail": 1.0})
        m.link(vec, cn.inputs["Vector"])
        h2 = cn.outputs["Fac"]
        strength = 0.025
    height = h2 if height is None else m.math("ADD", h2, height)
    bump = m.node("ShaderNodeBump", {"Strength": strength, "Distance": 0.0012})
    m.link(height, bump.inputs["Height"])
    m.link(bump.outputs["Normal"], m.b.inputs["Normal"])
    m.link(col, m.b.inputs["Base Color"])
    if isinstance(rough_s, bpy.types.NodeSocket):
        m.link(rough_s, m.b.inputs["Roughness"])
    else:
        m.set(Roughness=rough_s)
    m.set(Specular_IOR_Level=f["spec"], Coat_Weight=f["coat"], Coat_Roughness=0.28)
    if finish == "shaving":
        # a shaving is thin enough for the light to come through it
        m.set(Subsurface_Weight=0.65, Subsurface_Radius=(0.004, 0.0024, 0.0014), Subsurface_Scale=1.0)
    return m.m


def boucle(name, hex_="#d2c5b2"):
    """Bouclé: oatmeal, gently mottled, its loops a fine nubbly relief over a linen weave; a soft sheen.
    (The repository's "wool_boucle" scan is a glen check, so the loops are procedural.)"""
    m = Mat(name)
    co = m.mapping(1.0)
    nub = float(opt("--nub", "330"))
    big = m.node("ShaderNodeTexNoise", {"Scale": 9.0, "Detail": 3.0, "Roughness": 0.5})
    m.link(co, big.inputs["Vector"])
    mott = m.maprange(big.outputs["Fac"], 0.3, 0.7, 0.95, 1.04)
    vor = m.node("ShaderNodeTexVoronoi", {"Scale": nub, "Randomness": 1.0}, feature="SMOOTH_F1")
    m.link(co, vor.inputs["Vector"])
    fine = m.node("ShaderNodeTexNoise", {"Scale": nub * 0.45, "Detail": 6.0, "Roughness": 0.7})
    m.link(co, fine.inputs["Vector"])
    shade = m.maprange(vor.outputs["Distance"], 0.0, 0.7, 1.06, 0.84)
    col = m.mix(1.0, m.grey(m.math("MULTIPLY", mott, shade)), srgb(hex_), blend="MULTIPLY")
    m.link(col, m.b.inputs["Base Color"])
    h = m.math("ADD", m.math("MULTIPLY", vor.outputs["Distance"], -1.0), m.math("MULTIPLY", fine.outputs["Fac"], 0.6))
    bp = m.node("ShaderNodeBump", {"Strength": 0.55, "Distance": 0.0016})
    m.link(h, bp.inputs["Height"])
    m.mapping(float(opt("--weave", "9.0")))
    lin = m.image(tex("rough_linen", "rough_linen_nor_gl_2k.jpg"), color=False)
    nm = m.node("ShaderNodeNormalMap", {"Strength": 0.6})
    m.link(lin.outputs["Color"], nm.inputs["Color"])
    m.link(nm.outputs["Normal"], bp.inputs["Normal"])
    m.link(bp.outputs["Normal"], m.b.inputs["Normal"])
    m.set(Roughness=0.93, Sheen_Weight=0.6, Sheen_Roughness=0.4, Specular_IOR_Level=0.2)
    return m.m


def studio_mat():
    m = Mat("studio")
    n = m.node("ShaderNodeTexNoise", {"Scale": 1.1, "Detail": 2.0})
    m.link(m.node("ShaderNodeTexCoord").outputs["Object"], n.inputs["Vector"])
    v = m.maprange(n.outputs["Fac"], 0.3, 0.7, 0.975, 1.02)
    m.link(m.mix(1.0, m.grey(v), srgb(opt("--paper", "#e9dfcf")), blend="MULTIPLY"), m.b.inputs["Base Color"])
    m.set(Roughness=0.92, Specular_IOR_Level=0.28)
    # a studio backdrop is lit on its own: a little glow lifts it to ivory without flattening the piece
    m.set(Emission_Color=srgb(opt("--paper", "#e9dfcf")), Emission_Strength=float(opt("--glow", "0.3")))
    return m.m


def sawdust_mat():
    m = Mat("sawdust")
    tc = m.node("ShaderNodeTexCoord")
    sep = m.node("ShaderNodeSeparateXYZ")
    m.link(tc.outputs["Object"], sep.inputs[0])
    ax = m.math("SUBTRACT", m.math("ABSOLUTE", sep.outputs["X"]), XB)
    ay = m.math("SUBTRACT", m.math("ABSOLUTE", sep.outputs["Y"]), YB)
    d = m.math("MAXIMUM", m.math("MAXIMUM", ax, ay), 0.0)
    near = m.maprange(d, 0.0, 0.15, 1.0, 0.0, smooth=True)
    n = m.node("ShaderNodeTexNoise", {"Scale": 70.0, "Detail": 6.0, "Roughness": 0.7})
    m.link(tc.outputs["Object"], n.inputs["Vector"])
    grain = m.maprange(n.outputs["Fac"], 0.47, 0.62)
    n2 = m.node("ShaderNodeTexNoise", {"Scale": 6.0, "Detail": 2.0})
    m.link(tc.outputs["Object"], n2.inputs["Vector"])
    patch = m.maprange(n2.outputs["Fac"], 0.38, 0.6)
    a = m.math("MULTIPLY", m.math("MULTIPLY", near, grain), m.math("ADD", m.math("MULTIPLY", patch, 0.7), 0.3))
    m.link(m.math("MULTIPLY", a, 0.3), m.b.inputs["Alpha"])
    m.set(Base_Color=srgb("#8d7259"), Roughness=0.95, Specular_IOR_Level=0.2)
    return m.m


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------
def obj(name, verts, faces, mats=(), smooth=True, uvs=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(f) for f in faces])
    me.validate(clean_customdata=False)
    if uvs is not None:
        uvl = me.uv_layers.new(name="UVMap")
        vi = np.empty(len(me.loops), dtype=np.int32)
        me.loops.foreach_get("vertex_index", vi)
        uvl.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[vi].ravel())
    for m in mats:
        me.materials.append(m)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    COLL.objects.link(ob)
    return ob


def subsurf(ob, levels=2):
    md = ob.modifiers.new("Subsurf", "SUBSURF")
    md.levels = md.render_levels = levels
    return ob


def u_path(a, b, y_end, step=0.003, n=SUPER_N):
    """The horseshoe in plan: from the front-left end, back round a superellipse, to the front right."""
    pts = [(-a, y_end * (1 - k / 60)) for k in range(60)]
    for k in range(601):
        th = -pi / 2 + pi * k / 600
        s, c = sin(th), cos(th)
        pts.append((a * copysign(abs(s) ** (2 / n), s), b * abs(c) ** (2 / n)))
    pts += [(a, y_end * k / 60) for k in range(1, 61)]
    arr = np.array(pts)
    seg = np.linalg.norm(np.diff(arr, axis=0), axis=1)
    arr = arr[np.concatenate([[True], seg > 1e-9])]
    seg = np.linalg.norm(np.diff(arr, axis=0), axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    s = np.linspace(0.0, cum[-1], int(cum[-1] / step) + 1)
    P = np.stack([np.interp(s, cum, arr[:, 0]), np.interp(s, cum, arr[:, 1])], 1)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = np.stack([-T[:, 1], T[:, 0]], 1)
    return P, N, s


def sweep(name, P, N, S, prof_fn, mats):
    """Loft a closed section (o along the outward normal, z) along a plan path; UV = (along, around)."""
    verts, faces, uvs, rings = [], [], [], []
    for i in range(len(P)):
        ring, per, prev = [], 0.0, None
        for o, z in prof_fn(i):
            if prev is not None:
                per += hypot(o - prev[0], z - prev[1])
            prev = (o, z)
            verts.append((P[i, 0] + N[i, 0] * o, P[i, 1] + N[i, 1] * o, z))
            uvs.append((S[i], per))
            ring.append(len(verts) - 1)
        rings.append(ring)
    M = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for j in range(M):
            faces.append((a[j], a[(j + 1) % M], b[(j + 1) % M], b[j]))
    for ring in (rings[0], rings[-1]):
        verts.append(tuple(np.mean([verts[k] for k in ring], axis=0)))
        uvs.append(uvs[ring[0]])
        for j in range(M):
            faces.append((ring[j], ring[(j + 1) % M], len(verts) - 1))
    return obj(name, verts, faces, mats, uvs=uvs)


def nose(S, i, length):
    """1 along the path, closing to a rounded end over `length` at each end."""
    d = min(S[i], S[-1] - S[i])
    if d >= length:
        return 1.0
    return max(0.14, sqrt(max(0.0, 1 - ((length - d) / length) ** 2)))


def squircle(w, h, zc, p=4.0, n=28):
    out = []
    for k in range(n):
        phi = -pi / 2 + 2 * pi * k / n
        c, s = cos(phi), sin(phi)
        out.append((w / 2 * copysign(abs(c) ** (2 / p), c), zc + h / 2 * copysign(abs(s) ** (2 / p), s)))
    return out


def slab_profile(t, z0, z1, rb=0.008, n_side=7, n_top=11):
    """A vertical slab, its top rounded full (the upholstered shell's section)."""
    rt = t / 2
    pts = [(0.0, z0)]
    for k in range(1, 4):
        a = -pi / 2 - (pi / 2) * k / 3
        pts.append((-t / 2 + rb + rb * cos(a), z0 + rb + rb * sin(a)))
    for z in np.linspace(z0 + rb, z1 - rt, n_side + 1)[1:]:
        pts.append((-t / 2, z))
    for k in range(1, n_top):
        a = pi - pi * k / n_top
        pts.append((rt * cos(a), z1 - rt + rt * sin(a)))
    for z in np.linspace(z1 - rt, z0 + rb, n_side + 1):
        pts.append((t / 2, z))
    for k in range(1, 3):
        a = -(pi / 2) * k / 3
        pts.append((t / 2 - rb + rb * cos(a), z0 + rb + rb * sin(a)))
    return pts


def dedupe(pts, eps=1e-6):
    out = []
    for p in pts:
        if not out or hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > eps:
            out.append(p)
    if hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= eps:
        out.pop()
    return out


def seat_poly(hw=SEAT_HW, y_front=SEAT_FRONT, b=SEAT_BACK, rc=0.032, n=SUPER_N):
    pts = []
    for k in range(7):
        a = pi + (pi / 2) * k / 6
        pts.append((-hw + rc + rc * cos(a), y_front + rc + rc * sin(a)))
    pts += [(-hw + rc + (2 * hw - 2 * rc) * k / 20, y_front) for k in range(1, 20)]
    for k in range(7):
        a = 1.5 * pi + (pi / 2) * k / 6
        pts.append((hw - rc + rc * cos(a), y_front + rc + rc * sin(a)))
    pts += [(hw, (y_front + rc) * (1 - k / 12)) for k in range(1, 12)]
    for k in range(61):
        th = pi / 2 - pi * k / 60
        s, c = sin(th), cos(th)
        pts.append((hw * copysign(abs(s) ** (2 / n), s), b * abs(c) ** (2 / n)))
    pts += [(-hw, (y_front + rc) * k / 12) for k in range(1, 12)]
    return dedupe(pts)


def outward(P):
    d = np.roll(P, -1, axis=0) - np.roll(P, 1, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    return np.stack([d[:, 1], -d[:, 0]], 1)


def pillow(name, poly, z0, z1, r, crown, mats, inner=6, arc=6):
    """A rounded slab on a (convex, CCW) footprint: radius r all round its edges, its top crowned."""
    P = np.array(poly)
    Nn = outward(P)
    B = P - Nn * r
    cen = B.mean(axis=0)
    seq = []
    for s in np.linspace(0.14, 0.9, inner):
        seq.append([(*(cen + (b - cen) * s), z0) for b in B])
    for a in np.linspace(-pi / 2, 0, arc + 1):
        seq.append([(*(b + nn * r * cos(a)), z0 + r + r * sin(a)) for b, nn in zip(B, Nn)])
    if z1 - z0 > 2 * r + 1e-4:
        seq.append([(*p, z1 - r) for p in P])
    for a in np.linspace(0, pi / 2, arc + 1)[1:]:
        seq.append([(*(b + nn * r * cos(a)), z1 - r + r * sin(a)) for b, nn in zip(B, Nn)])
    for s in np.linspace(0.9, 0.14, inner):
        seq.append([(*(cen + (b - cen) * s), z1 + crown * (1 - s * s)) for b in B])
    verts = [(*cen, z0)]
    faces = []
    M = len(P)
    idx = []
    for ring in seq:
        idx.append(list(range(len(verts), len(verts) + M)))
        verts += ring
    verts.append((*cen, z1 + crown))
    for j in range(M):
        faces.append((0, idx[0][(j + 1) % M], idx[0][j]))
    for a, b in zip(idx, idx[1:]):
        for j in range(M):
            faces.append((a[j], a[(j + 1) % M], b[(j + 1) % M], b[j]))
    top = len(verts) - 1
    for j in range(M):
        faces.append((idx[-1][j], idx[-1][(j + 1) % M], top))
    return obj(name, verts, faces, mats)


def frame_of(axis):
    axis = axis.normalized()
    u = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))).normalized()
    return axis, u, axis.cross(u).normalized()


def tube(p0, p1, rfun, seg=36, rings=28, ends=((0.0, 0.86), (0.0025, 0.97), (0.006, 1.0))):
    """A turned rod from p0 to p1, radius rfun(t); its ends eased round. Returns (verts, faces)."""
    p0, p1 = Vector(p0), Vector(p1)
    L = (p1 - p0).length
    axis, u, v = frame_of(p1 - p0)
    ts = []
    for d, k in ends:
        ts.append((d / L, k))
    ts += [(t, 1.0) for t in np.linspace(ends[-1][0] / L, 1 - ends[-1][0] / L, rings)[1:-1]]
    ts += [(1 - d / L, k) for d, k in reversed(ends)]
    verts, faces, idx = [], [], []
    for t, k in ts:
        c = p0 + (p1 - p0) * t
        r = rfun(t) * k
        ring = []
        for j in range(seg):
            a = 2 * pi * j / seg
            verts.append(tuple(c + (u * cos(a) + v * sin(a)) * r))
            ring.append(len(verts) - 1)
        idx.append(ring)
    for a, b in zip(idx, idx[1:]):
        for j in range(seg):
            faces.append((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
    for ring, c in ((idx[0], p0), (idx[-1], p1)):
        verts.append(tuple(c))
        for j in range(seg):
            faces.append((ring[j], ring[(j + 1) % seg], len(verts) - 1))
    return verts, faces


def merge(parts):
    verts, faces = [], []
    for v, f in parts:
        o = len(verts)
        verts += list(v)
        faces += [tuple(i + o for i in face) for face in f]
    return verts, faces


# ---------------------------------------------------------------------------
# The chair (a study after FAI's dining armchair)
# ---------------------------------------------------------------------------
LEGS = {
    # name: (foot, top, r_foot, r_top)
    "front_l": (Vector((-RAIL_A, LEG_FRONT_Y, -0.002)), Vector((-RAIL_A, LEG_FRONT_Y, RAIL_Z - 0.012)), 0.0125, 0.0165),
    "front_r": (Vector((RAIL_A, LEG_FRONT_Y, -0.002)), Vector((RAIL_A, LEG_FRONT_Y, RAIL_Z - 0.012)), 0.0125, 0.0165),
    "back_l": (Vector((-0.172, 0.19, -0.002)), Vector((-0.152, 0.122, 0.386)), 0.012, 0.016),
    "back_r": (Vector((0.172, 0.19, -0.002)), Vector((0.152, 0.122, 0.386)), 0.012, 0.016),
}


def leg_at(name, z):
    p0, p1, r0, r1 = LEGS[name]
    t = (z - p0.z) / (p1.z - p0.z)
    return p0 + (p1 - p0) * t, r0 + (r1 - r0) * t


MOUNDS = {n: tuple(leg_at(n, 0.24)[0].xy) for n in LEGS}


def build_chair(m_wood, m_rail, m_fabric):
    # legs and the seat frame: the shared timber
    parts = []
    for name, (p0, p1, r0, r1) in LEGS.items():
        parts.append(tube(p0, p1, lambda t, r0=r0, r1=r1: r0 + (r1 - r0) * t))
    for sx in (-1, 1):
        parts.append(tube((sx * (SEAT_HW - 0.02), LEG_FRONT_Y, 0.387), (sx * (RAIL_A - 0.01), LEG_FRONT_Y, 0.387),
                          lambda t: 0.0085, seg=24, rings=6))
    v, f = merge(parts)
    obj("chair_legs", v, f, [m_wood])
    poly = np.array(seat_poly())
    frame = poly - outward(poly) * 0.007
    pillow("chair_seat_frame", [tuple(p) for p in frame], 0.372, 0.401, 0.008, 0.0, [m_wood], inner=4, arc=4)
    subsurf(pillow("chair_seat", seat_poly(), 0.398, 0.476, 0.03, 0.007, [m_fabric]), 2)
    # the horseshoe rail, its ends rounded over the front legs
    P, N, S = u_path(RAIL_A, RAIL_B, LEG_FRONT_Y - 0.024)
    sweep("chair_rail", P, N, S,
          lambda i: [(o * nose(S, i, 0.022), RAIL_Z + (z - RAIL_Z) * nose(S, i, 0.022))
                     for o, z in squircle(RAIL_W, RAIL_H, RAIL_Z)], [m_rail])
    subsurf(bpy.data.objects["chair_rail"], 1)
    # the shell: highest at the back, falling to its rounded front ends just above the rail
    P, N, S = u_path(SHELL_A, SHELL_B, -0.02)
    L = S[-1]

    def shell_prof(i):
        c = abs(S[i] - L / 2) / (L / 2)
        top = 0.80 - 0.07 * c * c - 0.06 * smoothstep(0.65, 1.0, c)
        k = nose(S, i, SHELL_T / 2 + 0.004)
        return [(o * k, z) for o, z in slab_profile(SHELL_T, 0.372, top)]
    subsurf(sweep("chair_shell", P, N, S, shell_prof, [m_fabric]), 2)


# ---------------------------------------------------------------------------
# The block it came from
# ---------------------------------------------------------------------------
def h_top(x, y):
    """The carved top of the remaining block: lower at the front, where the work has gone further."""
    base = 0.205 + 0.04 * (y + YB) / (2 * YB)
    base += 0.011 * noise.noise(Vector((x * 3.1 + 1.7, y * 3.1 - 0.4, 0.3)))
    base += 0.004 * noise.noise(Vector((x * 9.0, y * 9.0, 1.1)))
    for name in LEGS:
        fx, fy = MOUNDS[name]
        base += 0.014 * np.exp(-((x - fx) ** 2 + (y - fy) ** 2) / 0.05 ** 2)
    return base


def polygon_r(theta, n, apothem):
    seg = 2 * pi / n
    return apothem / cos((theta + seg / 2) % seg - seg / 2)


def post(p0, p1, r_round, seg=64, rings=46):
    """A leg roughed out of the block: square (faces on the block's), octagon, then round."""
    p0, p1 = Vector(p0), Vector(p1)
    axis, u, v = frame_of(p1 - p0)
    L = (p1 - p0).length
    verts, faces, idx = [], [], []
    for t in np.linspace(0.0, 1.0, rings):
        c = p0 + (p1 - p0) * t
        z_up = t * L
        ring = []
        for j in range(seg):
            th = 2 * pi * j / seg
            sq = polygon_r(th, 4, 0.0265 - 0.003 * t)
            oc = polygon_r(th, 8, 0.0215 - 0.0015 * t)
            w1 = smoothstep(0.44, 0.56, t)
            w2 = smoothstep(0.76, 0.9, t)
            r = sq + (oc - sq) * w1
            r = r + (r_round - r) * w2
            if t > 0.985:
                r *= 0.9
            verts.append(tuple(c + (u * cos(th) + v * sin(th)) * r))
            ring.append(len(verts) - 1)
        idx.append(ring)
    for a, b in zip(idx, idx[1:]):
        for j in range(seg):
            faces.append((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
    for ring, c in ((idx[0], p0), (idx[-1], p1)):
        verts.append(tuple(c))
        for j in range(seg):
            faces.append((ring[j], ring[(j + 1) % seg], len(verts) - 1))
    return verts, faces


SHEATH_TOP = {"front_l": 0.545, "front_r": 0.535, "back_l": 0.362, "back_r": 0.358}


def footprint(step=0.004):
    corners = [(-XB, -YB), (XB, -YB), (XB, YB), (-XB, YB)]
    pts = []
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        n = int(hypot(b[0] - a[0], b[1] - a[1]) / step)
        pts += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    out = []
    for x, y in pts:
        dx, dy = x - PITH.x, y - PITH.y
        r = hypot(dx, dy)
        if r > R_BARK:
            x, y = PITH.x + dx * R_BARK / r, PITH.y + dy * R_BARK / r
        out.append((x, y))
    return dedupe(out, 0.0015)


def build_block(m_carved, m_sawn):
    poly = footprint()
    n = len(poly)
    g = 0.006
    grid = []
    for x in np.arange(-XB + g, XB - g * 0.5, g):
        for y in np.arange(-YB + g, YB - g * 0.5, g):
            if hypot(x - PITH.x, y - PITH.y) < R_BARK - g:
                grid.append((x, y))
    coords = [Vector(p) for p in poly] + [Vector(p) for p in grid]
    vco, _e, vfa, orig_v, _oe, _of = delaunay_2d_cdt(coords, [(i, (i + 1) % n) for i in range(n)],
                                                       [list(range(n))], 1, 1e-7)
    inv = {}
    for k, origs in enumerate(orig_v):
        for o in origs:
            inv[o] = k
    loop = [inv[i] for i in range(n)]
    V = len(vco)
    verts = [(p.x, p.y, h_top(p.x, p.y)) for p in vco] + [(p.x, p.y, -0.004) for p in vco]
    faces = [tuple(f) for f in vfa] + [tuple(i + V for i in reversed(f)) for f in vfa]
    for i in range(n):
        a, b = loop[i], loop[(i + 1) % n]
        faces.append((a + V, b + V, b, a))
    parts = [(verts, faces)]
    # the legs as a cabinetmaker brings them out: a sawn square post, chamfered to an octagon,
    # then turned round where it becomes the finished leg
    for name, top in SHEATH_TOP.items():
        p0, p1, r0, r1 = LEGS[name]
        zb = h_top(p0.x, p0.y) - 0.016
        a, _ = leg_at(name, zb)
        b, rt = leg_at(name, top)
        parts.append(post(a, b, rt + 0.0032))
    v, f = merge(parts)
    raw = obj("block_raw", v, f, [], smooth=False)
    md = raw.modifiers.new("Remesh", "REMESH")
    md.mode = "VOXEL"
    md.voxel_size = VOXEL
    md.adaptivity = 0.0
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(raw.evaluated_get(dg))
    bpy.data.objects.remove(raw, do_unlink=True)
    me.name = "block"
    nv = len(me.vertices)
    co = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    # keep the sawn faces true: nothing (a root's flare) stands proud of them
    co[:, 0] = np.clip(co[:, 0], -XB, XB)
    co[:, 1] = np.clip(co[:, 1], -YB, YB)
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.update()
    no = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get("normal", no)
    no = no.reshape(-1, 3).astype(np.float64)
    hz = np.array([h_top(x, y) for x, y in co[:, :2]])
    r = np.hypot(co[:, 0] - PITH.x, co[:, 1] - PITH.y)
    bark = r > R_WOOD - 0.004
    side = (np.abs(co[:, 0]) > XB - 0.0045) | (np.abs(co[:, 1]) > YB - 0.0045)
    bottom = co[:, 2] < 0.003
    edge = co[:, 2] > hz - 0.012
    carved = ~bottom & ~bark & (~side | edge)
    sheath = carved & (co[:, 2] > hz + 0.01)
    disp = np.zeros(nv)
    # the gouge's strokes: mostly across the block, wandering
    ang = np.array([0.35 + 0.7 * noise.noise(Vector((x * 2.4, y * 2.4, 4.0))) for x, y in co[:, :2]])
    stroke = np.stack([np.cos(ang), np.sin(ang)], 1)
    # gouge scallops: shallow bowls meeting at ridges, smaller and longer on the roughed-out legs
    for mask, spacing, depth, kz in ((carved & ~sheath, 0.022, 0.0019, 1.0), (sheath, 0.012, 0.0006, 0.45)):
        ids = np.nonzero(mask)[0]
        if not len(ids):
            continue
        order = ids[np.array(RNG.sample(range(len(ids)), len(ids)))]
        cells, seeds = {}, []
        for i in order:
            p = co[i]
            key = tuple((p // spacing).astype(int))
            ok = True
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        for q in cells.get((key[0] + dx, key[1] + dy, key[2] + dz), ()):
                            if np.sum((co[q] - p) ** 2) < spacing * spacing:
                                ok = False
                                break
                        if not ok:
                            break
                    if not ok:
                        break
                if not ok:
                    break
            if ok:
                cells.setdefault(key, []).append(i)
                seeds.append(i)
        kd = KDTree(len(seeds))
        for k, i in enumerate(seeds):
            kd.insert(Vector(co[i]), k)
        kd.balance()
        sd = [RNG.uniform(0.5, 1.2) for _ in seeds]
        sz = [RNG.uniform(0.7, 1.5) ** 2 for _ in seeds]
        jit = [RNG.uniform(-0.7, 0.7) for _ in seeds]
        rc = spacing * 0.66
        for i in ids:
            best = 1e9
            bk = 0
            for (_c, k, _d) in kd.find_n(Vector(co[i]), 7):
                dv = co[i] - co[seeds[k]]
                if kz < 1.0:
                    dd = dv[0] ** 2 + dv[1] ** 2 + (dv[2] * kz) ** 2
                else:
                    sx, sy = stroke[seeds[k]]
                    c_, s_ = cos(jit[k]), sin(jit[k])
                    sx, sy = sx * c_ - sy * s_, sx * s_ + sy * c_
                    a_ = dv[0] * sx + dv[1] * sy
                    b_ = -dv[0] * sy + dv[1] * sx
                    dd = 0.32 * a_ * a_ + b_ * b_ + dv[2] ** 2
                dd /= sz[k]
                if dd < best:
                    best, bk = dd, k
            disp[i] -= depth * sd[bk] * max(0.0, 1 - best / (rc * rc))
    # bark: furrows up the trunk
    for i in np.nonzero(bark)[0]:
        x, y, z = co[i]
        f = noise.noise(Vector((x * 52, y * 52, z * 4.5)))
        disp[i] -= 0.0055 * (0.5 + 0.5 * f)
    co += no * disp[:, None]
    me.vertices.foreach_set("co", co.astype(np.float32).ravel())
    me.update()
    # sawn faces and bottom: the sawn surface; all else: the carved
    nf = len(me.polygons)
    pc = np.empty(nf * 3, np.float32)
    me.polygons.foreach_get("center", pc)
    pc = pc.reshape(-1, 3)
    ph = np.array([h_top(x, y) for x, y in pc[:, :2]])
    sawn = (((np.abs(pc[:, 0]) > XB - 0.004) | (np.abs(pc[:, 1]) > YB - 0.004)) & (pc[:, 2] < ph - 0.012)) | (pc[:, 2] < 0.002)
    me.materials.append(m_carved)
    me.materials.append(m_sawn)
    me.polygons.foreach_set("material_index", sawn.astype(np.int32))
    me.shade_smooth()
    ob = bpy.data.objects.new("block", me)
    COLL.objects.link(ob)
    return ob


# ---------------------------------------------------------------------------
# Shavings and chips
# ---------------------------------------------------------------------------
def curl(width, r0, turns, pitch, tight, twist, N=72):
    verts, faces = [], []
    for i in range(N + 1):
        s = i / N
        a = turns * 2 * pi * s
        r = r0 * (1 - tight * s)
        c = Vector((r * cos(a), r * sin(a), pitch * s))
        rad = Vector((cos(a), sin(a), 0.0))
        tw = twist * sin(pi * s)
        wdir = (Vector((0, 0, 1)) * cos(tw) + rad * sin(tw)).normalized()
        w = width * (0.3 + 0.7 * sin(pi * min(1.0, 0.07 + s * 1.05)))
        verts += [tuple(c - wdir * w / 2), tuple(c + wdir * w / 2)]
    for i in range(N):
        faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    return verts, faces


def chip(rng):
    k = rng.randint(5, 7)
    rr = rng.uniform(0.005, 0.013)
    el = rng.uniform(1.2, 2.2)
    pts = []
    for j in range(k):
        a = 2 * pi * j / k + rng.uniform(-0.25, 0.25)
        rad = rr * rng.uniform(0.6, 1.0)
        x, y = rad * cos(a) * el, rad * sin(a)
        pts.append((x, y, 0.35 * x * x / rr))
    verts = [(0.0, 0.0, 0.0)] + pts
    faces = [(0, 1 + j, 1 + (j + 1) % k) for j in range(k)]
    return verts, faces


def place(parts, v, f, m):
    parts.append(([tuple(m @ Vector(p)) for p in v], f))


def lying_curl(rng, loc_xy, z, scale=1.0):
    width = rng.uniform(0.007, 0.016) * scale
    r0 = rng.uniform(0.007, 0.014) * scale
    turns = rng.uniform(1.2, 2.6)
    v, f = curl(width, r0, turns, rng.uniform(0.004, 0.02) * scale, rng.uniform(0.25, 0.55), rng.uniform(-0.5, 0.5))
    m = Matrix.Translation((loc_xy[0], loc_xy[1], z + r0 * 0.92)) @ Euler(
        (pi / 2 + rng.uniform(-0.3, 0.3), rng.uniform(-0.4, 0.4), rng.uniform(0, 2 * pi))).to_matrix().to_4x4()
    return v, f, m


def build_shavings(block, m_shav):
    rng = random.Random(23)
    bvh = None
    if block is not None:
        me = block.data
        bvh = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [list(p.vertices) for p in me.polygons])
    curls, chips = [], []

    def outside(x, y):
        return max(abs(x) - XB, abs(y) - YB, 0.0)

    # on the floor: thick by the block, thinning out
    tries = 0
    while len(curls) < 16 and tries < 20000:
        tries += 1
        x, y = rng.uniform(-1.0, 1.0), rng.uniform(-0.8, 0.9)
        d = outside(x, y)
        pile = np.exp(-((x + 0.32) ** 2 + (y + 0.33) ** 2) / 0.12 ** 2)
        if d < 0.01 or d > 0.2 or rng.random() > max(np.exp(-d / 0.05) * 0.5, pile):
            continue
        v, f, m = lying_curl(rng, (x, y), 0.0, rng.uniform(1.1, 1.7))
        place(curls, v, f, m)
    tries = 0
    while len(chips) < 24 and tries < 40000:
        tries += 1
        x, y = rng.uniform(-1.0, 1.0), rng.uniform(-0.8, 0.9)
        d = outside(x, y)
        if d < 0.006 or d > 0.2 or rng.random() > np.exp(-d / 0.06):
            continue
        v, f = chip(rng)
        m = Matrix.Translation((x, y, 0.0012)) @ Euler((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15),
                                                        rng.uniform(0, 2 * pi))).to_matrix().to_4x4()
        place(chips, v, f, m)
    # on the block: where the gouge has just been
    if bvh is not None:
        legs = [(LEGS[n][0].x, LEGS[n][0].y) for n in LEGS]
        n_c = n_k = 0
        tries = 0
        while (n_c < 8 or n_k < 12) and tries < 20000:
            tries += 1
            x, y = rng.uniform(-XB + 0.03, XB - 0.03), rng.uniform(-YB + 0.03, YB - 0.03)
            if min(hypot(x - a, y - b) for a, b in legs) < 0.075:
                continue
            if hypot(x - PITH.x, y - PITH.y) > R_WOOD - 0.03:
                continue
            hit = bvh.ray_cast(Vector((x, y, 0.8)), Vector((0, 0, -1)))
            if hit[0] is None:
                continue
            z = hit[0].z
            if n_c < 8:
                v, f, m = lying_curl(rng, (x, y), z, rng.uniform(1.0, 1.5))
                place(curls, v, f, m)
                n_c += 1
            elif n_k < 12:
                v, f = chip(rng)
                m = Matrix.Translation((x, y, z + 0.0015)) @ Euler((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3),
                                                                    rng.uniform(0, 2 * pi))).to_matrix().to_4x4()
                place(chips, v, f, m)
                n_k += 1
    # three plane shavings, long ribbons sprung into loose coils: the poster's accents
    for (x, y, z, yaw, sc) in ():
        if z is None:
            if bvh is None:
                continue
            hit = bvh.ray_cast(Vector((x, y, 0.8)), Vector((0, 0, -1)))
            z = hit[0].z if hit[0] is not None else 0.25
        w = 0.034 * sc
        r0 = 0.03 * sc
        v, f = curl(w, r0, 2.4, 0.05 * sc, 0.5, 0.25, N=140)
        m = Matrix.Translation((x, y, z + r0 * 0.96)) @ Euler((pi / 2 + 0.08, 0.15, yaw)).to_matrix().to_4x4()
        place(curls, v, f, m)
    for name, parts, th in (("shavings", curls, 0.0003), ("chips", chips, 0.0017)):
        if not parts:
            continue
        v, f = merge(parts)
        ob = obj(name, v, f, [m_shav])
        sd = ob.modifiers.new("Solidify", "SOLIDIFY")
        sd.thickness = th
        sd.offset = 0.0


def one_shaving(m_shav):
    rng = random.Random(5)
    parts = []
    v, f = curl(0.013, 0.012, 2.3, 0.012, 0.45, 0.35)
    m = Matrix.Translation((-0.16, -0.40, 0.011)) @ Euler((pi / 2 + 0.12, 0.2, 2.3)).to_matrix().to_4x4()
    place(parts, v, f, m)
    v, f = merge(parts)
    ob = obj("shaving", v, f, [m_shav])
    sd = ob.modifiers.new("Solidify", "SOLIDIFY")
    sd.thickness = 0.00045
    sd.offset = 0.0


# ---------------------------------------------------------------------------
# Studio, light, camera
# ---------------------------------------------------------------------------
def look_at(ob, target):
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def cyclorama(mat, yaw, back=2.2, R=1.5):
    prof = [(-10.0 + (back + 10.0) * k / 30, 0.0) for k in range(30)]
    prof += [(back + R * cos(a), R + R * sin(a)) for a in np.linspace(-pi / 2, 0, 28)]
    prof += [(back + R, z) for z in np.linspace(R, 8.0, 10)[1:]]
    verts, faces = [], []
    for x in (-14.0, 14.0):
        verts += [(x, y, z) for y, z in prof]
    n = len(prof)
    faces = [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)]
    ob = obj("cyclorama", verts, faces, [mat])
    ob.rotation_euler = (0, 0, yaw)
    return ob


def area(name, loc, target, size, size_y, energy, color):
    L = bpy.data.lights.new(name, "AREA")
    L.shape = "RECTANGLE"
    L.size, L.size_y = size, size_y
    L.energy = energy
    L.color = color
    ob = bpy.data.objects.new(name, L)
    ob.location = loc
    COLL.objects.link(ob)
    look_at(ob, target)
    return ob


def camera(loc, target, lens, shift, fstop, focus):
    cam = bpy.data.cameras.new("cam")
    cam.lens = lens
    cam.sensor_width = 36
    cam.sensor_fit = "HORIZONTAL"
    cam.shift_x, cam.shift_y = shift
    cam.dof.use_dof = True
    cam.dof.aperture_fstop = fstop
    ob = bpy.data.objects.new("cam", cam)
    ob.location = loc
    COLL.objects.link(ob)
    look_at(ob, target)
    cam.dof.focus_distance = (Vector(focus) - Vector(loc)).length
    SCENE.camera = ob
    return ob


SHOTS = {
    # camera station, target, lens, shift (x, y), f-stop, focus point
    "hero": dict(loc=(-2.62, -3.36, 1.92), target=(0.0, 0.0, 0.36), lens=70, shift=(-0.14, 0.005), fstop=7.1,
                 focus=(-0.12, -0.18, 0.38)),
    "kept": dict(loc=(-2.02, -3.07, 1.16), target=(0.0, 0.0, 0.40), lens=70, shift=(0.17, 0.02), fstop=6.3,
                 focus=(-0.12, -0.16, 0.45)),
}


def main():
    shot = SHOTS[SHOT]
    m_oiled = walnut("walnut_oiled", "oiled", surface="smooth")
    m_rail = walnut("walnut_rail", "oiled", source="rail", ring_mm=6.5, surface="smooth")
    m_fabric = boucle("boucle")
    m_shav = walnut("walnut_shaving", "shaving", surface="smooth")
    build_chair(m_oiled, m_rail, m_fabric)
    block = None
    if SHOT == "hero":
        block = build_block(walnut("walnut_carved", "carved", surface="carved"),
                            walnut("walnut_sawn", "sawn", surface="sawn"))
        build_shavings(block, m_shav)
        dust = obj("sawdust", [(-1.2, -1.2, 0.0005), (1.2, -1.2, 0.0005), (1.2, 1.2, 0.0005), (-1.2, 1.2, 0.0005)],
                   [(0, 1, 2, 3)], [sawdust_mat()])
    else:
        one_shaving(m_shav)
    loc = Vector(shot["loc"])
    to_cam = Vector((loc.x, loc.y, 0)).normalized()
    if "--cyc" in argv:
        cyclorama(studio_mat(), atan2(to_cam.y, to_cam.x) + pi / 2)
    else:
        # the page itself is the ground: a shadow catcher on a transparent film, laid onto the ivory
        fl = obj("floor", [(-12, -12, 0), (12, -12, 0), (12, 12, 0), (-12, 12, 0)], [(0, 1, 2, 3)],
                 [plain("floor", "#e9dfcf", 0.9, 0.3)])
        fl.is_shadow_catcher = True
    k = float(opt("--light", "1.0"))
    area("key", (-2.2, -1.25, 3.3), (0.05, 0.0, 0.36), 2.0, 2.4, 760 * k, (1.0, 0.87, 0.74))
    area("fill", (0.5, -3.7, 1.55), (0.0, 0.0, 0.4), 3.0, 2.0, float(opt("--fill", "100")) * k, (0.94, 0.96, 1.0))
    area("rim", (1.5, 2.5, 2.0), (0.0, 0.0, 0.5), 1.0, 1.6, 300 * k, (1.0, 0.9, 0.8))
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = srgb("#d9cfc2")
    bg.inputs[1].default_value = float(opt("--ambient", "0.3")) * k
    SCENE.world = world
    camera(shot["loc"], shot["target"], shot["lens"], shot["shift"], shot["fstop"], shot["focus"])

    r = SCENE.render
    r.engine = "CYCLES"
    r.resolution_x = RES
    r.resolution_y = round(RES / 1.6)
    r.resolution_percentage = 100
    r.film_transparent = "--cyc" not in argv
    c = SCENE.cycles
    c.device = "CPU"
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.02
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.max_bounces = 8
    c.diffuse_bounces = 4
    c.glossy_bounces = 4
    c.transparent_max_bounces = 8
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    SCENE.view_settings.view_transform = "AgX"
    SCENE.view_settings.look = opt("--look", "AgX - Punchy")
    SCENE.view_settings.exposure = float(opt("--exposure", "-0.45"))
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB" if "--cyc" in argv else "RGBA"
    r.filepath = os.path.join(OUT, NAME + ".png")
    if opt("--border"):
        x0, x1, y0, y1 = map(float, opt("--border").split(","))
        r.use_border = True
        r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0, x1, y0, y1
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, NAME + ".blend"))
    bpy.ops.render.render(write_still=True)
    print("wrote", r.filepath)


main()
