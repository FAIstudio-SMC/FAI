"""
Whole design: a photoreal top-down render of the homepage's apartment plan.

The plan is FloorPlan.tsx (src/components/sections/whole-design/), drawn in the reference
image's pixels. This builds the same apartment in metres (1 px = 2.2 cm), furnishes it as drawn,
and renders it from straight above through an orthographic camera framed exactly on the
drawing's view box, so the render lays into the drawing pixel for pixel. Ceilings are cut away
and the walls cut at 2.4 m; a low south-western sun throws the walls' shadows across the rooms
and lays light through the windows. Outside the apartment the film is transparent (the page
shows through).

  blender -b --factory-startup -P scripts/whole-design/render_plan.py -- \
    --out <dir> --res 1248 --samples 64 --name plan-preview

Textures are the CC0 scans already in the repository (scripts/palette-to-room/textures,
public/lab/line-to-place/textures) and the Poly Haven scans fetched by
scripts/line-to-place/fetch_assets.py (plants, pomegranates). The oak, tile and deck are
procedural. An illustrative render of an illustrative plan: not a built project.
"""

import faulthandler
import glob
import os
import random
import sys
from math import atan2, cos, hypot, pi, radians, sin, sqrt

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

faulthandler.enable()
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


ROOT = os.path.abspath(opt("--root", "."))
OUT = os.path.abspath(opt("--out", "out"))
RES = int(opt("--res", "1248"))
SAMPLES = int(opt("--samples", "64"))
NAME = opt("--name", "plan-preview")
STEPS = set(opt("--steps", "").split(",")) - {""}
P2R = os.path.join(ROOT, "scripts", "palette-to-room", "textures")
LTP = os.path.join(ROOT, "public", "lab", "line-to-place", "textures")
LTPB = os.path.join(ROOT, "scripts", "line-to-place", "textures")
ASSETS = os.path.join(ROOT, "scripts", "line-to-place", "assets")
os.makedirs(OUT, exist_ok=True)

# The drawing: px -> metres, about the view box's centre; y runs down the page, north up.
S = 0.022
VIEW = (88.0, -6.0, 624.0, 610.0)
CX = VIEW[0] + VIEW[2] / 2
CY = VIEW[1] + VIEW[3] / 2
H_WALL = float(opt("--cut", "1.4"))  # the section plane (plan convention: about 1.2 m)
CUT = H_WALL - 0.002
RNG = random.Random(11)

SCENE = bpy.context.scene
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
COLL = SCENE.collection


def X(px):
    return (px - CX) * S


def Y(py):
    return (CY - py) * S


def P(px, py, z=0.0):
    return Vector((X(px), Y(py), z))


def srgb(hex_):
    h = hex_.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


# ---------------------------------------------------------------------------
# Meshes
# ---------------------------------------------------------------------------
def mesh(name, verts, faces, mats, mat_index=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in mats:
        me.materials.append(m)
    if mat_index is not None:
        me.polygons.foreach_set("material_index", mat_index)
    me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
    me.update()
    return me


def put(me, loc=(0, 0, 0), rot_z=0.0, name=None, scale=1.0):
    ob = bpy.data.objects.new(name or me.name, me)
    COLL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (0.0, 0.0, rot_z)
    ob.scale = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
    return ob


def bevel(ob, width, segments=3, subsurf=0):
    if width:
        m = ob.modifiers.new("Bevel", "BEVEL")
        m.width = width
        m.segments = segments
        m.use_clamp_overlap = True
        m.harden_normals = subsurf == 0
        for p in ob.data.polygons:
            p.use_smooth = True
    if subsurf:
        s = ob.modifiers.new("Subsurf", "SUBSURF")
        s.levels = s.render_levels = subsurf
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def prism(name, pts, z0, z1, mats, top_mat=None):
    """A vertical prism over a 2D outline (metres, counter-clockwise). Material 0 on the
    sides and bottom, `top_mat` (index 1) on the top when given."""
    n = len(pts)
    v = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    f += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    ms = list(mats) + ([top_mat] if top_mat else [])
    idx = [0, 1 if top_mat else 0] + [0] * n
    return mesh(name, v, f, ms, mat_index=idx)


def rrect(x0, x1, y0, y1, r=0.0, seg=6):
    """A rounded rectangle's outline (metres), counter-clockwise."""
    if r <= 0:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    r = min(r, (x1 - x0) / 2, (y1 - y0) / 2)
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -pi / 2), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, pi / 2), (x0 + r, y0 + r, pi)):
        for k in range(seg + 1):
            a = a0 + (pi / 2) * k / seg
            pts.append((cx + r * cos(a), cy + r * sin(a)))
    return pts


def circle(cx, cy, r, seg=48):
    return [(cx + r * cos(2 * pi * k / seg), cy + r * sin(2 * pi * k / seg)) for k in range(seg)]


def pbox(name, x, y, w, h, z0, z1, mat, top=None, r=0.0, bev=0.0, sub=0):
    """A box over a drawing rect (px), from z0 to z1 (m)."""
    ob = put(prism(name, rrect(X(x), X(x + w), Y(y + h), Y(y), r * S if r else 0), z0, z1, [mat], top), name=name)
    return bevel(ob, bev, subsurf=sub) if (bev or sub) else ob


def lathe(name, profile, mat, seg=48, smooth=True):
    """Revolve (radius, height) pairs, from the bottom centre, about z."""
    v, f = [], []
    for r, z in profile:
        for k in range(seg):
            a = 2 * pi * k / seg
            v.append((r * cos(a), r * sin(a), z))
    for i in range(len(profile) - 1):
        for k in range(seg):
            a0, a1 = i * seg + k, i * seg + (k + 1) % seg
            f.append((a0, a1, a1 + seg, a0 + seg))
    if profile[-1][0] > 0:
        f.append(tuple(range((len(profile) - 1) * seg, len(profile) * seg)))
    return mesh(name, v, f, [mat], smooth=smooth)


def tube_mesh(name, pts, radius, mat, sides=12):
    v, f, nrm = [], [], None
    for i, p in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        t = (b - a).normalized()
        nrm = t.orthogonal().normalized() if nrm is None else (nrm - t * nrm.dot(t)).normalized()
        bn = t.cross(nrm)
        for k in range(sides):
            ang = 2 * pi * k / sides
            v.append(p + (nrm * cos(ang) + bn * sin(ang)) * radius)
    for i in range(len(pts) - 1):
        for k in range(sides):
            a0, a1 = i * sides + k, i * sides + (k + 1) % sides
            f.append((a0, a1, a1 + sides, a0 + sides))
    return mesh(name, v, f, [mat], smooth=True)


def cushion_mesh(name, w, d, h, mat, nu=22, nv=22, seed=0.0, puff=1.0, pinch=0.05, wrinkle=0.004):
    """A closed, stuffed cushion or pillow, centred on the origin, lying on z = 0: two puffed
    faces meeting at a seam, the edges drawn in at the middle as a sewn cushion's are."""
    verts, faces = [], []

    def grid(sign):
        base = len(verts)
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, v = i / nu * 2 - 1, j / nv * 2 - 1
                f = max(0.0, (1 - abs(u) ** 3.2)) ** 0.55 * max(0.0, (1 - abs(v) ** 3.2)) ** 0.55
                x = u * w / 2 * (1 - pinch * (1 - v * v))
                y = v * d / 2 * (1 - pinch * (1 - u * u))
                n = noise.noise(Vector((u * 1.7 + seed, v * 1.7 - seed, sign * 3.1)))
                z = h / 2 + sign * (h / 2) * f ** (0.8 / puff) + sign * wrinkle * n * f
                verts.append((x, y, z))
        for j in range(nv):
            for i in range(nu):
                a = base + j * (nu + 1) + i
                q = (a, a + 1, a + nu + 2, a + nu + 1)
                faces.append(q if sign > 0 else q[::-1])

    grid(1)
    grid(-1)
    me = mesh(name, verts, faces, [mat], smooth=True)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def cloth_mesh(name, x0, x1, y0, y1, top, mat, hang=0.24, edge_r=0.05, loft=0.045, step=0.018, seed=0.0,
               creases=6, crease_dir=0.0, wrinkle=1.0, ends=True, calm=None):
    """Bedding (or a throw) lying over a box's top [x0,x1]x[y0,y1] at `top` and falling over its
    sides: a lofted top that rolls round the edges and hangs `hang` down, with soft folds."""
    o = edge_r * pi / 2 + hang
    oe = o if ends else 0.0  # hang over the x ends too, or only over the y sides
    nx = max(2, int((x1 - x0 + 2 * oe) / step))
    ny = max(2, int((y1 - y0 + 2 * o) / step))
    rr = random.Random(int(seed * 1000) + 3)
    lines = [(Vector((rr.uniform(x0, x1), rr.uniform(y0, y1))),
              Vector((cos(crease_dir + rr.uniform(-0.6, 0.6)), sin(crease_dir + rr.uniform(-0.6, 0.6)))),
              rr.uniform(-0.016, 0.024) * wrinkle, rr.uniform(0.04, 0.11)) for _ in range(creases)]
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            gx = x0 - oe + (x1 - x0 + 2 * oe) * i / nx
            gy = y0 - o + (y1 - y0 + 2 * o) * j / ny
            ox = max(x0 - gx, 0.0, gx - x1)
            oy = max(y0 - gy, 0.0, gy - y1)
            out = hypot(ox, oy)
            cx, cy = min(max(gx, x0), x1), min(max(gy, y0), y1)
            if out:
                din = 0.0
            elif ends:
                din = min(gx - x0, x1 - gx, gy - y0, y1 - gy)
            else:  # (a throw: lofted across the bed, level along it)
                din = min(gy - y0, y1 - gy)
            lift = loft * (1 - (1 - min(1.0, max(0.0, din) / 0.22)) ** 2)
            if out == 0:
                p = Vector((gx, gy, top + lift))
                k = 1.0
            else:
                ux, uy = ox / out * (1 if gx > x1 else -1 if gx < x0 else 0), oy / out * (1 if gy > y1 else -1 if gy < y0 else 0)
                if out < edge_r * pi / 2:
                    th = out / edge_r
                    off, dz = edge_r * sin(th), -edge_r * (1 - cos(th))
                else:
                    off, dz = edge_r, -edge_r - (out - edge_r * pi / 2)
                p = Vector((cx + ux * off, cy + uy * off, top + dz))
                k = 0.6
            # Folds: a few long soft creases across the top, and fine rumpling everywhere.
            c = 0.0
            for (a, d, amp, wid) in lines:
                rel = Vector((gx, gy)) - a
                along = rel.dot(d)
                acr = rel.x * -d.y + rel.y * d.x
                c += amp * np.exp(-(acr / wid) ** 2) * np.exp(-(along / 0.5) ** 2)
            n1 = noise.noise(Vector((gx * 1.6 + seed, gy * 1.6, 0.3))) * 0.012
            n2 = noise.noise(Vector((gx * 6.0, gy * 6.0 + seed, 1.7))) * 0.003
            if calm is not None:  # (under a throw: smooth, so nothing pushes through it)
                dc = max(calm[0] - gx, 0.0, gx - calm[1])
                k *= min(1.0, dc / 0.1)
            p.z += (c + n1 * wrinkle + n2 * wrinkle) * k
            verts.append(p)
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = mesh(name, verts, faces, [mat], smooth=True)
    return me


def clip_poly(poly, x0, x1, y0, y1):
    """Sutherland-Hodgman: a convex polygon clipped to an axis-aligned box."""
    def clip(pts, inside, cut):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            ia, ib = inside(a), inside(b)
            if ib:
                if not ia:
                    out.append(cut(a, b))
                out.append(b)
            elif ia:
                out.append(cut(a, b))
        return out

    def cx(v):
        return lambda a, b: (v, a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]))

    def cy(v):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]), v)

    for inside, cut in ((lambda p: p[0] >= x0, cx(x0)), (lambda p: p[0] <= x1, cx(x1)),
                        (lambda p: p[1] >= y0, cy(y0)), (lambda p: p[1] <= y1, cy(y1))):
        poly = clip(poly, inside, cut)
        if not poly:
            return []
    return poly


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def tex(*parts):
    for root in (P2R, LTP, LTPB):
        p = os.path.join(root, *parts)
        if os.path.exists(p):
            return p
    raise FileNotFoundError(os.path.join(*parts))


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
        self.out = self.nt.nodes["Material Output"]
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
        pw = self.node("ShaderNodeMath", {1: contrast}, operation="POWER")
        self.link(bw.outputs["Val"], pw.inputs[0])
        g = self.node("ShaderNodeMath", {1: 1.0 / max(0.02, mean_luma(path, contrast))}, operation="MULTIPLY")
        self.link(pw.outputs[0], g.inputs[0])
        mix = self.node("ShaderNodeMix", {0: 1.0, 7: srgb(hex_)}, data_type="RGBA", blend_type="MULTIPLY")
        cc = self.node("ShaderNodeCombineColor")
        for ch in ("Red", "Green", "Blue"):
            self.link(g.outputs[0], cc.inputs[ch])
        self.link(cc.outputs["Color"], mix.inputs[6])
        self.link(mix.outputs[2], self.b.inputs["Base Color"])
        return mix

    def normal(self, path, strength=1.0):
        im = self.image(path, color=False)
        nm = self.node("ShaderNodeNormalMap", {"Strength": strength})
        self.link(im.outputs["Color"], nm.inputs["Color"])
        self.link(nm.outputs["Normal"], self.b.inputs["Normal"])
        return nm

    def rough_map(self, path, lo, hi):
        im = self.image(path, color=False)
        mr = self.node("ShaderNodeMapRange", {"To Min": lo, "To Max": hi})
        self.link(im.outputs["Color"], mr.inputs["Value"])
        self.link(mr.outputs["Result"], self.b.inputs["Roughness"])


def plain(name, hex_, rough=0.5, spec=0.5, metal=0.0, coat=0.0, sheen=0.0):
    m = Mat(name)
    m.set(Base_Color=srgb(hex_), Roughness=rough, Specular_IOR_Level=spec, Metallic=metal)
    if coat:
        m.set(Coat_Weight=coat, Coat_Roughness=0.08)
    if sheen:
        m.set(Sheen_Weight=sheen, Sheen_Roughness=0.4)
    return m.m


def fabric(name, folder, stem, hex_, scale=3.0, contrast=1.0, nstr=0.6, sheen=0.35, rough=(0.75, 0.95)):
    m = Mat(name)
    m.mapping(scale)
    m.tint(tex(folder, f"{stem}_diff_2k.jpg"), hex_, contrast)
    m.normal(tex(folder, f"{stem}_nor_gl_2k.jpg"), nstr)
    rp = glob.glob(os.path.join(P2R, folder, f"{stem}_rough_2k.jpg"))
    if rp:
        m.rough_map(rp[0], *rough)
    m.set(Sheen_Weight=sheen, Sheen_Roughness=0.45, Specular_IOR_Level=0.25)
    return m.m


def wool_mat(name, hex_, nub=180.0, bump=0.35, mottle=0.06, sheen=0.5, rough=0.92):
    """Wool (boucle, a knotted rug): its colour, gently mottled, a fine nubbly relief, a soft sheen."""
    m = Mat(name)
    co = m.mapping(1.0)
    big = m.node("ShaderNodeTexNoise", {"Scale": 3.0, "Detail": 3.0, "Roughness": 0.5})
    m.link(co, big.inputs["Vector"])
    mr = m.node("ShaderNodeMapRange", {"To Min": 1 - mottle, "To Max": 1 + mottle})
    m.link(big.outputs["Fac"], mr.inputs["Value"])
    nubs = m.node("ShaderNodeTexVoronoi", {"Scale": nub, "Randomness": 1.0}, feature="SMOOTH_F1")
    m.link(co, nubs.inputs["Vector"])
    fine = m.node("ShaderNodeTexNoise", {"Scale": nub * 0.35, "Detail": 6.0, "Roughness": 0.7})
    m.link(co, fine.inputs["Vector"])
    shade = m.node("ShaderNodeMapRange", {"To Min": 0.86, "To Max": 1.04})
    m.link(nubs.outputs["Distance"], shade.inputs["Value"])
    a = m.node("ShaderNodeMath", operation="MULTIPLY")
    m.link(mr.outputs["Result"], a.inputs[0])
    m.link(shade.outputs["Result"], a.inputs[1])
    cc = m.node("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        m.link(a.outputs[0], cc.inputs[ch])
    mix = m.node("ShaderNodeMix", {0: 1.0, 7: srgb(hex_)}, data_type="RGBA", blend_type="MULTIPLY")
    m.link(cc.outputs["Color"], mix.inputs[6])
    m.link(mix.outputs[2], m.b.inputs["Base Color"])
    h = m.node("ShaderNodeMath", operation="ADD")
    m.link(nubs.outputs["Distance"], h.inputs[0])
    m.link(fine.outputs["Fac"], h.inputs[1])
    bp = m.node("ShaderNodeBump", {"Strength": bump, "Distance": 0.002})
    m.link(h.outputs[0], bp.inputs["Height"])
    m.link(bp.outputs["Normal"], m.b.inputs["Normal"])
    m.set(Roughness=rough, Sheen_Weight=sheen, Sheen_Roughness=0.5, Specular_IOR_Level=0.2)
    return m.m


def walnut_mat(name="walnut", hex_="#5a3c28", scale=0.9, rough=0.42, coat=0.25):
    m = Mat(name)
    m.mapping(scale)
    m.tint(tex("black_walnut_veneer_02", "black_walnut_veneer_02_diff_2k.jpg"), hex_, 1.15)
    m.normal(tex("black_walnut_veneer_02", "black_walnut_veneer_02_nor_gl_2k.jpg"), 0.25)
    m.set(Roughness=rough, Coat_Weight=coat, Coat_Roughness=0.22, Specular_IOR_Level=0.45)
    return m.m


def stone_mat(name, hex_, scale=0.55, rough=0.32, contrast=1.25, nstr=0.25):
    m = Mat(name)
    m.mapping(scale)
    m.tint(tex("travertine009", "Travertine009_2K-JPG_Color.jpg"), hex_, contrast)
    m.normal(tex("travertine009", "Travertine009_2K-JPG_NormalGL.jpg"), nstr)
    m.set(Roughness=rough, Specular_IOR_Level=0.5)
    return m.m


def leather_mat(name, hex_):
    m = Mat(name)
    m.mapping(2.2)
    m.tint(tex("brown_leather", "brown_leather_albedo_2k.jpg"), hex_, 1.1)
    m.normal(tex("brown_leather", "brown_leather_nor_gl_2k.jpg"), 0.5)
    m.set(Roughness=0.42, Specular_IOR_Level=0.45, Coat_Weight=0.1, Coat_Roughness=0.3)
    return m.m


def oak_mat(L, W):
    """Oiled oak strips: the veneer scan's figure running along each strip (its UV, in metres from
    the strip's corner), each strip on a patch of its own and a shade of its own (attribute `rand`),
    its edges eased (a micro-bevel), the joints dark."""
    m = Mat("oak")
    uv = m.node("ShaderNodeUVMap", uv_map="UVMap")
    at = m.node("ShaderNodeAttribute", attribute_name="rand", attribute_type="GEOMETRY")
    r = at.outputs["Fac"]
    off = m.node("ShaderNodeCombineXYZ")
    for k, (ax, f) in enumerate((("X", 7.31), ("Y", 3.17))):
        mm = m.node("ShaderNodeMath", {1: f}, operation="MULTIPLY")
        m.link(r, mm.inputs[0])
        m.link(mm.outputs[0], off.inputs[ax])
    sc = m.node("ShaderNodeVectorMath", {1: (1.25, 1.25, 1.0)}, operation="MULTIPLY")
    m.link(uv.outputs["UV"], sc.inputs[0])
    ad = m.node("ShaderNodeVectorMath", operation="ADD")
    m.link(sc.outputs[0], ad.inputs[0])
    m.link(off.outputs["Vector"], ad.inputs[1])
    m.coord = ad.outputs[0]
    diff = tex("black_walnut_veneer_02", "black_walnut_veneer_02_diff_2k.jpg")
    im = m.image(diff)
    im.projection = "FLAT"
    bw = m.node("ShaderNodeRGBToBW")
    m.link(im.outputs["Color"], bw.inputs["Color"])
    pw = m.node("ShaderNodeMath", {1: 1.35}, operation="POWER")
    m.link(bw.outputs["Val"], pw.inputs[0])
    g = m.node("ShaderNodeMath", {1: 1.0 / max(0.02, mean_luma(diff, 1.35))}, operation="MULTIPLY")
    m.link(pw.outputs[0], g.inputs[0])
    # The strip's own shade, between two oaks.
    ramp = m.node("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].color = srgb("#b48e66")
    cr.elements[1].color = srgb("#cfb08c")
    cr.elements.new(0.5).color = srgb("#c39f77")
    m.link(r, ramp.inputs["Fac"])
    cc = m.node("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        m.link(g.outputs[0], cc.inputs[ch])
    mul = m.node("ShaderNodeMix", {0: 1.0}, data_type="RGBA", blend_type="MULTIPLY")
    m.link(ramp.outputs["Color"], mul.inputs[6])
    m.link(cc.outputs["Color"], mul.inputs[7])
    # The eased edges: darker within a few millimetres of the strip's sides and ends.
    sep = m.node("ShaderNodeSeparateXYZ")
    m.link(uv.outputs["UV"], sep.inputs["Vector"])
    def edge(val, length):
        lo = m.node("ShaderNodeMath", {1: length}, operation="SUBTRACT")
        m.link(val, lo.inputs[0])
        ab = m.node("ShaderNodeMath", operation="ABSOLUTE")
        m.link(lo.outputs[0], ab.inputs[0])
        mn = m.node("ShaderNodeMath", operation="MINIMUM")
        m.link(val, mn.inputs[0])
        m.link(ab.outputs[0], mn.inputs[1])
        return mn.outputs[0]
    eu = edge(sep.outputs["X"], L)
    ev = edge(sep.outputs["Y"], W)
    e = m.node("ShaderNodeMath", operation="MINIMUM")
    m.link(eu, e.inputs[0])
    m.link(ev, e.inputs[1])
    bev = m.node("ShaderNodeMapRange", {"From Min": 0.0, "From Max": 0.004, "To Min": 0.72, "To Max": 1.0})
    m.link(e.outputs[0], bev.inputs["Value"])
    bc = m.node("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        m.link(bev.outputs["Result"], bc.inputs[ch])
    fin = m.node("ShaderNodeMix", {0: 1.0}, data_type="RGBA", blend_type="MULTIPLY")
    m.link(mul.outputs[2], fin.inputs[6])
    m.link(bc.outputs["Color"], fin.inputs[7])
    m.link(fin.outputs[2], m.b.inputs["Base Color"])
    nim = m.image(tex("black_walnut_veneer_02", "black_walnut_veneer_02_nor_gl_2k.jpg"), color=False)
    nim.projection = "FLAT"
    nm = m.node("ShaderNodeNormalMap", {"Strength": 0.35})
    m.link(nim.outputs["Color"], nm.inputs["Color"])
    m.link(nm.outputs["Normal"], m.b.inputs["Normal"])
    rim = m.image(tex("black_walnut_veneer_02", "black_walnut_veneer_02_rough_2k.jpg"), color=False)
    rim.projection = "FLAT"
    rr = m.node("ShaderNodeMapRange", {"To Min": 0.34, "To Max": 0.56})
    m.link(rim.outputs["Color"], rr.inputs["Value"])
    m.link(rr.outputs["Result"], m.b.inputs["Roughness"])
    m.set(Specular_IOR_Level=0.45, Coat_Weight=0.15, Coat_Roughness=0.28)
    return m.m


def tiles_mat(name, hex_, size=0.6, grout="#cdc3b4", rough=0.42):
    """Honed travertine in square tiles (stack bond), a slight shade per tile, fine grout."""
    m = Mat(name)
    co = m.mapping(1.0, coord="Object")
    base = m.tint(tex("travertine009", "Travertine009_2K-JPG_Color.jpg"), hex_, 1.15)
    m.normal(tex("travertine009", "Travertine009_2K-JPG_NormalGL.jpg"), 0.2)
    br = m.node("ShaderNodeTexBrick", {"Color1": (1, 1, 1, 1), "Color2": (1, 1, 1, 1), "Mortar": (0, 0, 0, 1),
                                       "Scale": 1.0, "Mortar Size": 0.0025, "Mortar Smooth": 0.2,
                                       "Brick Width": size, "Row Height": size}, offset=0.0, offset_frequency=1)
    m.link(co, br.inputs["Vector"])
    shade = m.node("ShaderNodeTexBrick", {"Color1": (0.92, 0.92, 0.92, 1), "Color2": (1.06, 1.05, 1.03, 1),
                                          "Mortar": (1, 1, 1, 1), "Scale": 1.0, "Mortar Size": 0.0,
                                          "Brick Width": size, "Row Height": size, "Bias": 0.0}, offset=0.0,
                   offset_frequency=1)
    m.link(co, shade.inputs["Vector"])
    a = m.node("ShaderNodeMix", {0: 1.0}, data_type="RGBA", blend_type="MULTIPLY")
    m.link(base.outputs[2], a.inputs[6])
    m.link(shade.outputs["Color"], a.inputs[7])
    g = m.node("ShaderNodeMix", {7: srgb(grout)}, data_type="RGBA", blend_type="MIX")
    inv = m.node("ShaderNodeInvert")
    m.link(br.outputs["Color"], inv.inputs["Color"])
    bw = m.node("ShaderNodeRGBToBW")
    m.link(inv.outputs["Color"], bw.inputs["Color"])
    m.link(bw.outputs["Val"], g.inputs[0])
    m.link(a.outputs[2], g.inputs[6])
    m.link(g.outputs[2], m.b.inputs["Base Color"])
    m.set(Roughness=rough, Specular_IOR_Level=0.45)
    return m.m


def deck_mat():
    """Teak boards, staggered, oiled and a little weathered."""
    m = Mat("deck")
    co = m.mapping(1.0, coord="Object")
    br = m.node("ShaderNodeTexBrick", {"Color1": (0.86, 0.86, 0.86, 1), "Color2": (1.08, 1.06, 1.04, 1),
                                       "Mortar": (0.1, 0.1, 0.1, 1), "Scale": 1.0, "Mortar Size": 0.005,
                                       "Mortar Smooth": 0.3, "Brick Width": 1.9, "Row Height": 0.145, "Bias": 0.0},
                offset=0.5, offset_frequency=2)
    m.link(co, br.inputs["Vector"])
    sc = m.node("ShaderNodeMapping", {"Scale": (1.2, 30.0, 1.0)})
    m.link(co, sc.inputs["Vector"])
    gn = m.node("ShaderNodeTexNoise", {"Scale": 3.0, "Detail": 8.0, "Roughness": 0.6, "Distortion": 0.4})
    m.link(sc.outputs["Vector"], gn.inputs["Vector"])
    ramp = m.node("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = srgb("#7d5d42")
    ramp.color_ramp.elements[1].color = srgb("#a98361")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.72
    m.link(gn.outputs["Fac"], ramp.inputs["Fac"])
    mul = m.node("ShaderNodeMix", {0: 1.0}, data_type="RGBA", blend_type="MULTIPLY")
    m.link(ramp.outputs["Color"], mul.inputs[6])
    m.link(br.outputs["Color"], mul.inputs[7])
    m.link(mul.outputs[2], m.b.inputs["Base Color"])
    bump = m.node("ShaderNodeBump", {"Strength": 0.25, "Distance": 0.002})
    m.link(br.outputs["Fac"], bump.inputs["Height"])
    m.link(bump.outputs["Normal"], m.b.inputs["Normal"])
    m.set(Roughness=0.62, Specular_IOR_Level=0.35)
    return m.m


def glass_mat():
    m = Mat("glass")
    m.set(Base_Color=(0.96, 0.98, 0.98, 1), Transmission_Weight=1.0, Roughness=0.02, IOR=1.45)
    return m.m


def emit_mat(name, hex_, strength):
    m = Mat(name)
    m.set(Base_Color=srgb(hex_), Emission_Color=srgb(hex_), Emission_Strength=strength, Roughness=0.6)
    return m.m


MAT = {}


def materials():
    MAT["ink"] = plain("ink", "#25221f", rough=0.92, spec=0.2)
    MAT["plaster"] = plain("plaster", "#efe9e0", rough=0.9, spec=0.25)
    MAT["gap"] = plain("gap", "#3b2e23", rough=0.9, spec=0.1)
    MAT["oak"] = oak_mat(OAK_L - 2 * OAK_GAP, OAK_W - 2 * OAK_GAP)
    MAT["tiles"] = tiles_mat("tiles", "#dccfbc")
    MAT["deck"] = deck_mat()
    MAT["walnut"] = walnut_mat()
    MAT["walnut_dark"] = walnut_mat("walnut_dark", "#3e2a1d")
    MAT["oak_joinery"] = walnut_mat("oak_joinery", "#b8996f", scale=1.1, rough=0.5, coat=0.1)
    MAT["trav"] = stone_mat("trav", "#e3d7c4")
    MAT["trav_warm"] = stone_mat("trav_warm", "#d9c6ab", scale=0.7)
    MAT["marble"] = stone_mat("marble", "#ece6dc", scale=0.45, rough=0.18, contrast=1.6)
    MAT["linen"] = fabric("linen", "rough_linen", "rough_linen", "#efe9de", scale=2.4, nstr=0.5)
    MAT["linen_oat"] = fabric("linen_oat", "rough_linen", "rough_linen", "#d9cbb5", scale=2.4, nstr=0.5)
    MAT["linen_sand"] = fabric("linen_sand", "rough_linen", "rough_linen", "#c7b296", scale=2.4, nstr=0.6)
    MAT["linen_rust"] = fabric("linen_rust", "rough_linen", "rough_linen", "#9b5636", scale=2.4, nstr=0.6)
    MAT["linen_olive"] = fabric("linen_olive", "rough_linen", "rough_linen", "#7a7550", scale=2.4, nstr=0.6)
    MAT["linen_grey"] = fabric("linen_grey", "rough_linen", "rough_linen", "#cbc3b5", scale=2.4, nstr=0.6)
    MAT["boucle"] = wool_mat("boucle", "#ece5d9", nub=160.0, bump=0.5)
    MAT["boucle_sand"] = wool_mat("boucle_sand", "#d3c2a6", nub=160.0, bump=0.5)
    MAT["wool_rug"] = wool_mat("wool_rug", "#ddd1bd", nub=95.0, bump=0.45, mottle=0.07, sheen=0.35)
    MAT["wool_rug_edge"] = wool_mat("wool_rug_edge", "#b19c7d", nub=95.0, bump=0.45, mottle=0.06, sheen=0.35)
    MAT["wool_rug_dark"] = wool_mat("wool_rug_dark", "#8c7a62", nub=95.0, bump=0.45, mottle=0.07, sheen=0.35)
    MAT["velvet_olive"] = fabric("velvet_olive", "velour_velvet", "velour_velvet", "#5d5b39", scale=3.0, nstr=0.4, sheen=0.9)
    MAT["velvet_rust"] = fabric("velvet_rust", "velour_velvet", "velour_velvet", "#94502f", scale=3.0, nstr=0.4, sheen=0.9)
    MAT["leather"] = leather_mat("leather", "#8a5734")
    MAT["leather_dark"] = leather_mat("leather_dark", "#4a3324")
    MAT["bronze"] = plain("bronze", "#8a6a43", rough=0.32, metal=1.0)
    MAT["brass"] = plain("brass", "#b08d57", rough=0.26, metal=1.0)
    MAT["steel"] = plain("steel", "#b9b6b0", rough=0.28, metal=1.0)
    MAT["blackglass"] = plain("blackglass", "#141312", rough=0.06, spec=0.6, coat=0.6)
    MAT["ceramic"] = plain("ceramic", "#f2eee8", rough=0.12, spec=0.55, coat=0.4)
    MAT["ceramic_matte"] = plain("ceramic_matte", "#e6ded1", rough=0.55, spec=0.4)
    MAT["ceramic_dark"] = plain("ceramic_dark", "#3f3a34", rough=0.45, spec=0.45)
    MAT["ceramic_sage"] = plain("ceramic_sage", "#a7a68a", rough=0.5, spec=0.4)
    MAT["terracotta"] = plain("terracotta", "#a96a48", rough=0.8, spec=0.3)
    MAT["white"] = plain("white", "#f1eee9", rough=0.35, spec=0.5)
    MAT["paper"] = plain("paper", "#f4f0e8", rough=0.85, spec=0.2)
    MAT["soil"] = plain("soil", "#3a2d22", rough=1.0, spec=0.1)
    MAT["rattan"] = fabric("rattan", "rough_linen", "rough_linen", "#9d8261", scale=6.0, nstr=1.2, sheen=0.1)
    MAT["coir"] = fabric("coir", "rough_linen", "rough_linen", "#9c7b52", scale=7.0, nstr=1.4, sheen=0.05)
    MAT["glass"] = glass_mat()
    for k, hx in {"book_ivory": "#e9e1d2", "book_rust": "#9a5a3c", "book_olive": "#6f6c4c",
                  "book_sand": "#c8b08c", "book_ink": "#2f2b27", "book_sage": "#9a9b84"}.items():
        MAT[k] = plain(k, hx, rough=0.7, spec=0.3)


# ---------------------------------------------------------------------------
# The plan (FloorPlan.tsx, px)
# ---------------------------------------------------------------------------
WALLS = [
    (136, 2, 69, 11), (248, 2, 169, 11), (468, 2, 44, 11), (563, 2, 141, 11),
    (136, 2, 11, 266), (136, 310, 11, 202),
    (693, 2, 11, 510),
    (136, 501, 53, 11), (230, 501, 83, 11), (354, 501, 27, 11), (466, 501, 55, 11), (562, 501, 60, 11), (664, 501, 40, 11),
    (301, 2, 4, 17), (301, 104, 4, 150), (301, 305, 4, 207),
    (331, 2, 5, 111), (400, 2, 4, 63), (400, 101, 4, 12), (301, 108, 103, 5),
    (136, 158, 128, 4), (296, 157, 6, 5), (255, 158, 4, 8),
    (136, 245, 123, 5), (255, 200, 4, 50),
    (136, 319, 15, 4), (255, 319, 4, 37),
    (136, 352, 127, 4), (296, 352, 10, 4),
    (271, 411, 35, 5), (271, 499, 4, 13),
    (611, 2, 5, 127),
    (490, 171, 214, 4), (490, 171, 5, 67), (490, 270, 5, 168), (490, 475, 5, 37),
    (490, 281, 214, 5), (563, 281, 5, 69),
    (490, 345, 39, 5), (556, 345, 18, 5), (602, 345, 102, 5),
]
WINDOWS = [
    (205, 248, 2, 13), (417, 468, 2, 13), (512, 563, 2, 13),
    (189, 230, 501, 512), (313, 354, 501, 512), (521, 562, 501, 512), (622, 664, 501, 512),
]
DOORS = [
    ((137, 268), (97, 268)), ((297, 158), (297, 127)), ((255, 166), (222, 166)), ((296, 356), (296, 389)),
    ((400, 101), (366, 101)), ((494, 270), (512, 244)), ((494, 475), (515, 445)), ((614, 171), (635, 135)),
]
OAK_L, OAK_W, OAK_GAP = 0.56, 0.093, 0.0012  # herringbone strips (m)
INTERIOR = (147, 693, 13, 501)  # px: x0, x1, y0, y1 inside the exterior walls
TILE_ZONES = [(147, 257, 162, 245), (566, 693, 284, 347), (614, 693, 13, 173)]


def build_walls():
    ink, plaster = MAT["ink"], MAT["plaster"]
    for i, (x, y, w, h) in enumerate(WALLS):
        me = prism(f"wall{i}", rrect(X(x), X(x + w), Y(y + h), Y(y)), 0.0, H_WALL, [plaster], ink)
        put(me)


def build_floors():
    # The slab under the oak (its gaps), the oak in herringbone, the tiled rooms, the balcony.
    x0, x1, y0, y1 = X(INTERIOR[0]) - 0.02, X(INTERIOR[1]) + 0.02, Y(INTERIOR[3]) - 0.02, Y(INTERIOR[2]) + 0.02
    put(prism("subfloor", rrect(x0, x1, y0, y1), -0.03, 0.0, [MAT["gap"]]))
    L, W, gap = OAK_L, OAK_W, OAK_GAP
    ang = radians(45)
    rot = Matrix.Rotation(ang, 2)
    verts, faces, uvs, rnd = [], [], [], []
    span = 22
    tiles = [(X(a), X(b), Y(d), Y(c)) for a, b, c, d in TILE_ZONES]
    for i in range(-int(span / W), int(span / W)):
        for j in range(-int(span / L) - 2, int(span / L) + 2):
            ox, oy = i * W + j * L, i * W - j * L
            for (ax, bx, ay, by, along_x) in ((ox, ox + L, oy, oy + W, True), (ox + L, ox + L + W, oy + W - L, oy + W, False)):
                q = [(ax + gap, ay + gap), (bx - gap, ay + gap), (bx - gap, by - gap), (ax + gap, by - gap)]
                q = [tuple(rot @ Vector(p)) for p in q]
                cxm = sum(p[0] for p in q) / 4
                cym = sum(p[1] for p in q) / 4
                if not (x0 - 0.4 < cxm < x1 + 0.4 and y0 - 0.4 < cym < y1 + 0.4):
                    continue
                if any(tx0 + 0.05 < cxm < tx1 - 0.05 and ty0 + 0.05 < cym < ty1 - 0.05 for tx0, tx1, ty0, ty1 in tiles):
                    continue
                poly = clip_poly(q, x0, x1, y0, y1)
                if len(poly) < 3:
                    continue
                # UV: metres along the strip and across it.
                # Along the strip and across it, both pointing away from its first (lowest) corner.
                ua = rot @ Vector((1.0, 0.0)) if along_x else rot @ Vector((0.0, 1.0))
                va = rot @ Vector((0.0, 1.0)) if along_x else rot @ Vector((1.0, 0.0))
                base = len(verts)
                r = RNG.random()
                corner = Vector(q[0])  # the strip's own corner (before clipping): UV from there
                for p in poly:
                    verts.append((p[0], p[1], 0.001))
                    d = Vector(p) - corner
                    uvs.append((d.dot(ua), d.dot(va)))
                    rnd.append(r)
                faces.append(tuple(range(base, base + len(poly))))
    me = mesh("oak", verts, faces, [MAT["oak"]])
    # Make both corner layers first, then fetch them: adding a layer reallocates the corner data,
    # and a handle taken before it writes into freed memory.
    me.uv_layers.new(name="UVMap")
    me.attributes.new("rand", "FLOAT", "CORNER")
    lv = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", lv)
    me.uv_layers["UVMap"].data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[lv].ravel())
    me.attributes["rand"].data.foreach_set("value", np.asarray(rnd, dtype=np.float32)[lv])
    put(me)
    print(f"[floor] {len(faces)} oak strips")
    for k, (tx0, tx1, ty0, ty1) in enumerate(tiles):
        put(prism(f"tiles{k}", rrect(tx0, tx1, ty0, ty1), -0.01, 0.004, [MAT["tiles"]]))
    # The balcony: teak, a step down.
    put(prism("deck", rrect(X(301), X(700), Y(597), Y(512)), -0.12, -0.03, [MAT["deck"]]))


def build_openings():
    glass, bronze, trav, ink = MAT["glass"], MAT["bronze"], MAT["trav"], MAT["ink"]
    for k, (x0, x1, y0, y1) in enumerate(WINDOWS):
        # Sill (travertine), a slim bronze frame and the glass; no head: the plan is cut below it.
        put(prism(f"sill{k}", rrect(X(x0), X(x1), Y(y1), Y(y0)), 0.0, 0.86, [MAT["plaster"]], trav))
        ym = (Y(y0) + Y(y1)) / 2
        g = put(prism(f"glass{k}", rrect(X(x0), X(x1), ym - 0.008, ym + 0.008), 0.86, CUT, [glass]))
        g.visible_shadow = False
        for xx in (X(x0), X(x1) - 0.045):
            put(prism(f"jamb{k}", rrect(xx, xx + 0.045, ym - 0.03, ym + 0.03), 0.86, CUT, [bronze]))
    # The balcony slider: a stone threshold, two glazed leaves in bronze.
    put(prism("threshold", rrect(X(381), X(466), Y(512), Y(501)), 0.0, 0.006, [trav]))
    for (x, y, w, h) in ((381, 503.2, 45, 2.4), (421, 505.8, 45, 2.4)):
        g = put(prism("slider", rrect(X(x), X(x + w), Y(y + h), Y(y)), 0.0, CUT, [glass]))
        g.visible_shadow = False
        for sx in (X(x), X(x + w) - 0.05):
            put(prism("sliderstile", rrect(sx, sx + 0.05, Y(y + h) - 0.004, Y(y) + 0.004), 0.0, CUT, [bronze]))
    # Door leaves, standing open as drawn (oiled oak; the front door in dark walnut).
    for k, ((hx, hy), (tx, ty)) in enumerate(DOORS):
        a, b = P(hx, hy), P(tx, ty)
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * (0.022 if k else 0.03)
        pts = [(a - n).xy, (b - n).xy, (b + n).xy, (a + n).xy]
        mat = MAT["walnut_dark"] if k == 0 else MAT["oak_joinery"]
        ob = put(prism(f"door{k}", [tuple(p) for p in pts], 0.0, min(2.1, CUT), [mat]))
        bevel(ob, 0.004)
        # A slim bronze pull at the leaf's free end.
        put(lathe(f"pull{k}", [(0.0, 0.0), (0.012, 0.0), (0.012, 0.03), (0.0, 0.03)], MAT["bronze"], seg=16),
            loc=(b - d * 0.07 + n * 1.6) + Vector((0, 0, min(1.0, CUT - 0.05))))
    # Sliding fronts (wardrobe, closets) and folding pairs (primary closet and bath).
    for (x, y, w, h) in ((151, 318.6, 55, 2.4), (201, 321, 54, 2.4), (301.6, 19, 2.2, 45), (303.4, 59, 2.2, 45),
                         (271.4, 416, 2.2, 44), (273.2, 455, 2.2, 45)):
        pbox("slide", x, y, w, h, 0.0, CUT, MAT["oak_joinery"])
    for seg in (((530, 347), (536, 335)), ((536, 335), (542.5, 343)), ((555, 347), (549, 335)), ((549, 335), (542.5, 343)),
                ((575, 347), (581, 335)), ((581, 335), (588, 343)), ((601, 347), (595, 335)), ((595, 335), (588, 343))):
        a, b = P(*seg[0]), P(*seg[1])
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * 0.016
        put(prism("fold", [tuple(p) for p in ((a - n).xy, (b - n).xy, (b + n).xy, (a + n).xy)], 0.0, CUT, [MAT["oak_joinery"]]))
    # The balcony railing: bronze top rail over glass.
    for (pts, nm) in ((((301, 512), (301, 597), (700, 597), (700, 512)), "railing"),):
        for (p, q) in zip(pts, pts[1:]):
            a, b = P(*p), P(*q)
            d = (b - a).normalized()
            n = Vector((-d.y, d.x, 0))
            off = n * -0.033
            g = put(prism("balglass", [tuple(v) for v in ((a + off - n * 0.008).xy, (b + off - n * 0.008).xy,
                                                          (b + off + n * 0.008).xy, (a + off + n * 0.008).xy)], -0.03, 1.02, [glass]))
            g.visible_shadow = False
            put(prism("balrail", [tuple(v) for v in ((a + off - n * 0.03).xy, (b + off - n * 0.03).xy,
                                                     (b + off + n * 0.03).xy, (a + off + n * 0.03).xy)], 1.02, 1.06, [MAT["bronze"]]))


# ---------------------------------------------------------------------------
# Furnishing
# ---------------------------------------------------------------------------
def at(ob, pivot_px, deg):
    """Rotate an object (built in place) about a drawing point by the drawing's angle (clockwise on the page)."""
    pv = P(*pivot_px)
    R = Matrix.Translation(pv) @ Matrix.Rotation(-radians(deg), 4, "Z") @ Matrix.Translation(-pv)
    ob.matrix_basis = R @ ob.matrix_basis  # (matrix_world is stale until the depsgraph updates)
    return ob


def cushion(name, x, y, w, h, z, height, mat, rot=0.0, seed=0.0, puff=1.0, wrinkle=0.004, pinch=0.05):
    """A cushion over a drawing rect (px), its centre at the rect's, rotated by `rot` (rad, ccw)."""
    me = cushion_mesh(name, w * S, h * S, height, mat, seed=seed, puff=puff, wrinkle=wrinkle, pinch=pinch)
    ob = put(me, loc=P(x + w / 2, y + h / 2, z), rot_z=rot)
    bevel(ob, 0, subsurf=1)
    return ob


def pillow(name, cx, cy, w, d, z, height, mat, rot=0.0, seed=0.0):
    me = cushion_mesh(name, w, d, height, mat, seed=seed, puff=1.3, pinch=0.09, wrinkle=0.006)
    ob = put(me, loc=(cx, cy, z), rot_z=rot)
    bevel(ob, 0, subsurf=1)
    return ob


def books(x, y, z, n=3, rot=0.0, w=0.22, d=0.16):
    keys = ["book_ivory", "book_rust", "book_olive", "book_sand", "book_ink", "book_sage"]
    zz = z
    for i in range(n):
        ww, dd, hh = w * RNG.uniform(0.85, 1.05), d * RNG.uniform(0.85, 1.05), RNG.uniform(0.018, 0.035)
        ob = put(prism("book", rrect(-ww / 2, ww / 2, -dd / 2, dd / 2), 0, hh, [MAT[RNG.choice(keys)]]),
                 loc=(x, y, zz), rot_z=rot + RNG.uniform(-0.12, 0.12))
        bevel(ob, 0.002)
        zz += hh


def vase(x, y, z, h=0.24, r=0.07, mat=None):
    prof = [(0.0, 0.0), (r * 0.7, 0.0), (r, h * 0.25), (r * 0.95, h * 0.6), (r * 0.45, h * 0.88), (r * 0.5, h), (r * 0.42, h), (r * 0.38, h * 0.9)]
    put(lathe("vase", prof, mat or MAT["ceramic_matte"]), loc=(x, y, z))


def bowl(x, y, z, r=0.14, h=0.07, mat=None, fruit=0):
    prof = [(0.0, 0.0), (r * 0.45, 0.0), (r * 0.85, h * 0.5), (r, h), (r * 0.94, h), (r * 0.8, h * 0.55), (r * 0.4, h * 0.12), (0.0, h * 0.12)]
    put(lathe("bowl", prof, mat or MAT["ceramic_matte"]), loc=(x, y, z))
    for i in range(fruit):
        a = 2 * pi * i / max(1, fruit) + RNG.uniform(-0.3, 0.3)
        rr = r * 0.42 if fruit > 1 else 0.0
        place_scan("pomegranate", (x + rr * cos(a), y + rr * sin(a), z + h * 0.15), RNG.uniform(0, 2 * pi), 1.0)


SCANS = {}


def load_scan(aid):
    """A Poly Haven scan (fetched by scripts/line-to-place/fetch_assets.py) -> meshes, standing on the origin."""
    if aid in SCANS:
        return SCANS[aid]
    path = next(iter(sorted(glob.glob(os.path.join(ASSETS, aid, "*.gltf")))), None)
    if not path:
        print(f"[scan] {aid}: missing")
        SCANS[aid] = []
        return []
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    texdir = os.path.join(ASSETS, aid, "textures")
    for m in {s.material for o in new if o.type == "MESH" for s in o.material_slots if s.material}:
        b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if b is None or b.inputs["Alpha"].is_linked:
            continue
        part = m.name[len(aid) + 1:] if m.name.startswith(aid + "_") else ""
        hits = sorted(glob.glob(os.path.join(texdir, f"{aid}_{part}_alpha_*.jpg"))) if part else []
        hits = hits or sorted(glob.glob(os.path.join(texdir, f"{aid}_alpha_*.jpg")))
        if not hits:
            continue
        img = bpy.data.images.load(hits[0], check_existing=True)
        img.colorspace_settings.name = "Non-Color"
        an = m.node_tree.nodes.new("ShaderNodeTexImage")
        an.image = img
        ci = b.inputs["Base Color"].links[0].from_node if b.inputs["Base Color"].is_linked else None
        if ci is not None and ci.type == "TEX_IMAGE" and ci.inputs["Vector"].is_linked:
            m.node_tree.links.new(ci.inputs["Vector"].links[0].from_socket, an.inputs["Vector"])
        m.node_tree.links.new(an.outputs["Color"], b.inputs["Alpha"])
    out = []
    for o in new:
        if o.type != "MESH":
            continue
        me = o.data.copy()
        me.transform(o.matrix_world)
        z0 = min(v.co.z for v in me.vertices)
        foot = [v.co for v in me.vertices if v.co.z < z0 + 0.03] or [v.co for v in me.vertices]
        cx, cy = sum(c.x for c in foot) / len(foot), sum(c.y for c in foot) / len(foot)
        me.transform(Matrix.Translation((-cx, -cy, -z0)))
        out.append(me)
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    out.sort(key=lambda m: m.name)
    SCANS[aid] = out
    return out


def place_scan(kind, loc, rot, scale, variant=0, height=None):
    aid = {"pomegranate": "food_pomegranate_01", "tree": "island_tree_02", "shrub": "searsia_lucida",
           "column": "othonna_cerarioides", "bush": "wild_rooibos_bush"}[kind]
    mes = load_scan(aid)
    if not mes:
        return None
    me = mes[variant % len(mes)]
    if height:
        scale = height / max(1e-3, max(v.co.z for v in me.vertices))
    return put(me, loc=loc, rot_z=rot, scale=scale)


def potted(cx, cy, r, kind="shrub", height=1.3, pot="terracotta", variant=0):
    """A plant in a pot at a drawing point (px), its canopy about `r` px across."""
    c = P(cx, cy)
    pr = r * S * 0.62
    ph = 0.42
    prof = [(0.0, 0.0), (pr * 0.78, 0.0), (pr * 0.95, ph * 0.5), (pr, ph), (pr * 0.92, ph), (pr * 0.88, ph * 0.9), (0.0, ph * 0.9)]
    put(lathe("pot", prof, MAT[pot], seg=40), loc=(c.x, c.y, 0.0))
    put(lathe("soil", [(0.0, 0.0), (pr * 0.88, 0.0)], MAT["soil"], seg=40), loc=(c.x, c.y, ph * 0.88))
    ob = place_scan(kind, (c.x, c.y, ph * 0.85), RNG.uniform(0, 2 * pi), 1.0, variant=variant, height=height)
    if ob is not None:
        # Fit the canopy to the drawn size.
        bb = [ob.matrix_basis @ Vector(v) for v in ob.bound_box]
        span = max(max(v.x for v in bb) - min(v.x for v in bb), max(v.y for v in bb) - min(v.y for v in bb))
        k = (2 * r * S * 1.15) / max(span, 1e-3)
        ob.scale = tuple(s * min(1.4, max(0.5, k)) for s in ob.scale)


def bed(name, x, y, w, h, head, mats, duvet_from, pillows, throw=None, frame="walnut", height=0.5):
    """A bed over a drawing rect: `head` is the side against the wall ('w' or 'e'); the duvet runs
    from `duvet_from` (px, along x) to the foot; pillows as (x, y, w, h) px rects; a throw across the foot."""
    x0, x1, y0, y1 = X(x), X(x + w), Y(y + h), Y(y)
    fr = MAT[frame] if isinstance(frame, str) else frame
    # Base and headboard.
    put(prism(f"{name}_base", rrect(x0 + 0.02, x1 - 0.02, y0 + 0.02, y1 - 0.02, 0.02), 0.0, 0.26, [fr]))
    hb = 0.09
    hx0, hx1 = (x0, x0 + hb) if head == "w" else (x1 - hb, x1)
    ob = put(prism(f"{name}_head", rrect(hx0, hx1, y0, y1, 0.03), 0.0, 1.05, [mats.get("head", MAT["boucle_sand"])]))
    bevel(ob, 0.025, segments=4)
    mx0, mx1 = (x0 + hb, x1 - 0.01) if head == "w" else (x0 + 0.01, x1 - hb)
    mt = height - 0.05
    ob = put(prism(f"{name}_mattress", rrect(mx0, mx1, y0 + 0.02, y1 - 0.02, 0.04), 0.22, mt, [MAT["linen"]]))
    bevel(ob, 0.03, segments=4)
    # The fitted sheet's rumple over the head end.
    # The duvet: from the turn-down to the foot, falling over the sides and the foot.
    dx0, dx1 = (X(duvet_from), mx1) if head == "w" else (mx0, X(duvet_from))
    calm = None
    if throw is not None:
        fx1 = (x1 - 0.12) if head == "w" else (x0 + 0.12)
        tx0, tx1 = (fx1 - 0.5, fx1) if head == "w" else (fx1, fx1 + 0.5)
        calm = (tx0 - 0.04, tx1 + 0.04)
    dm = cloth_mesh(f"{name}_duvet", dx0, dx1, y0 + 0.02, y1 - 0.02, mt + 0.012, mats["duvet"], hang=0.26, edge_r=0.06,
                    loft=0.06, step=0.012, seed=RNG.random() * 9, creases=11, crease_dir=pi / 2 + RNG.uniform(-0.4, 0.4),
                    calm=calm)
    put(dm)
    # The turned-down band: the duvet folded back on itself at the head end.
    tx = dx0 if head == "w" else dx1
    band = 0.26
    bx0, bx1 = (tx, tx + band) if head == "w" else (tx - band, tx)
    fold = cushion_mesh(f"{name}_fold", bx1 - bx0, (y1 - y0) + 0.02, 0.05, mats["duvet"], nu=18, nv=26,
                        seed=RNG.random() * 5, puff=0.7, pinch=0.0, wrinkle=0.008)
    fo = put(fold, loc=((bx0 + bx1) / 2, (y0 + y1) / 2, mt + 0.045))
    bevel(fo, 0, subsurf=1)
    # Pillows: big ones against the headboard, a smaller one before them.
    for i, (px, py, pw, ph) in enumerate(pillows):
        c = P(px + pw / 2, py + ph / 2)
        pillow(f"{name}_pillow{i}", c.x, c.y, pw * S * 1.15, ph * S * 1.05, mt + 0.005, 0.15,
               mats.get("pillow", MAT["linen"]), rot=RNG.uniform(-0.05, 0.05), seed=RNG.random() * 9)
    if mats.get("accent"):
        cy = (y0 + y1) / 2
        ax = (x0 + hb + 0.42) if head == "w" else (x1 - hb - 0.42)
        pillow(f"{name}_accent", ax, cy, 0.42, 0.32, mt + 0.05, 0.13, mats["accent"], rot=RNG.uniform(-0.1, 0.1), seed=3.3)
    if throw is not None:
        # Across the foot, over the duvet, hanging over both sides.
        tm = cloth_mesh(f"{name}_throw", tx0, tx1, y0 + 0.01, y1 - 0.01, mt + 0.024, throw, hang=0.3, edge_r=0.07,
                        loft=0.062, step=0.016, seed=RNG.random() * 9, creases=4, crease_dir=0.0, wrinkle=0.5, ends=False)
        put(tm)


def rug(name, x, y, w, h, field="wool_rug", border="wool_rug_edge", band=3.0):
    """A wool rug over a drawing rect: a border band (px) round its field, a touch raised."""
    pbox(f"{name}_border", x, y, w, h, 0.0, 0.013, MAT[border], r=1.5, bev=0.004)
    pbox(f"{name}_field", x + band, y + band, w - 2 * band, h - 2 * band, 0.0, 0.0145, MAT[field], r=1, bev=0.003)


def bedside(x, y, w, h, lamp=True, deco=True):
    c = P(x + w / 2, y + h / 2)
    ob = put(prism("bedside", rrect(X(x) + 0.01, X(x + w) - 0.01, Y(y + h) + 0.01, Y(y) - 0.01, 0.015), 0.0, 0.52, [MAT["walnut"]]))
    bevel(ob, 0.006)
    if lamp:
        put(lathe("lampbase", [(0.0, 0.0), (0.06, 0.0), (0.07, 0.12), (0.03, 0.26), (0.012, 0.3), (0.0, 0.3)], MAT["ceramic_matte"]),
            loc=(c.x, c.y, 0.52))
        shade = lathe("shade", [(0.17, 0.0), (0.165, 0.004), (0.13, 0.22), (0.126, 0.22), (0.16, 0.004)], MAT["linen"], seg=56)
        put(shade, loc=(c.x, c.y, 0.76))
        put(lathe("bulb", [(0.0, 0.0), (0.03, 0.02), (0.03, 0.06), (0.0, 0.08)], MAT["white"], seg=16), loc=(c.x, c.y, 0.8))
    if deco:
        books(c.x + 0.07, c.y - 0.1 if y < 300 else c.y + 0.1, 0.52, n=2, rot=0.3)


def sofa():
    # The corner sofa (FloorPlan: the L outline, six seats).
    fr = MAT["boucle"]
    plinth = [(305, 325, 99, 33), (305, 358, 34, 97)]
    for (x, y, w, h) in plinth:
        pbox("sofa_plinth", x + 1.5, y + 1.5, w - 3, h - 3, 0.0, 0.12, MAT["walnut_dark"])
    # Seat platform and the back and arms, upholstered.
    for (x, y, w, h, z1) in ((305, 325, 99, 33, 0.3), (305, 332, 34, 123, 0.3),  # platforms
                             (305, 325, 99, 7.5, 0.72), (305, 325, 8, 130, 0.72),  # backs: north, west
                             (397, 325, 7, 33, 0.56), (305, 447, 34, 8, 0.56)):  # arms: east, south
        ob = pbox("sofa_body", x, y, w, h, 0.1, z1, fr, r=2)
        bevel(ob, 0.035, segments=4)
    seats = [(313, 332, 29, 29), (342, 332, 27, 29), (369, 332, 28, 29), (313, 361, 29, 29), (313, 390, 29, 28), (313, 418, 29, 29)]
    for i, (x, y, w, h) in enumerate(seats):
        cushion(f"seat{i}", x + 0.4, y + 0.4, w - 0.8, h - 0.8, 0.29, 0.15, fr, seed=i * 1.7, puff=0.8, wrinkle=0.005, pinch=0.03)
    # Back cushions leaning on the backs.
    # (centre px, length px, turn): the north row stands on the frame's inner face y = 332, the west
    # column on x = 313; each leans back 15 degrees, its thickness toward the seat.
    backs = [((327.5, 332.5), 29, 0.0), ((355.5, 332.5), 27, 0.0), ((383, 332.5), 28, 0.0),
             ((313.5, 375.5), 29, pi / 2), ((313.5, 404), 28, pi / 2), ((313.5, 432.5), 29, pi / 2)]
    for i, ((cx, cy), ln, r) in enumerate(backs):
        me = cushion_mesh(f"back{i}", ln * S - 0.02, 0.46, 0.17, fr, nu=18, nv=16, seed=i * 2.3, puff=0.9, pinch=0.05, wrinkle=0.006)
        me.transform(Matrix.Translation((0.0, 0.23, 0.0)))  # its lower edge on the pivot
        ob = put(me, loc=P(cx, cy, 0.38))
        ob.rotation_euler = (radians(75), 0.0, r)
        bevel(ob, 0, subsurf=1)
    # Scatter cushions and a throw.
    for (cx, cy, w, mat, rot) in ((322, 344, 0.46, MAT["velvet_rust"], 0.35), (352, 343, 0.44, MAT["linen_oat"], -0.15),
                                  (323, 437, 0.46, MAT["velvet_olive"], 0.5), (326, 372, 0.42, MAT["linen_sand"], 1.2)):
        c = P(cx, cy)
        pillow("scatter", c.x, c.y, w, w * 0.92, 0.47, 0.13, mat, rot=rot, seed=cx * 0.1)
    tm = cloth_mesh("sofa_throw", X(372), X(398), Y(359), Y(333), 0.445, MAT["linen_grey"], hang=0.18, edge_r=0.05,
                    loft=0.01, step=0.015, seed=4.4, creases=5, crease_dir=0.3, wrinkle=1.4)
    put(tm)


def living():
    sofa()
    # The living rug (wool, a darker border).
    rug("rug", 327, 342, 128, 125, band=4.0)
    # The round travertine table, a stack of books, a bowl.
    c = P(371, 397)
    put(lathe("table_base", [(0.0, 0.0), (0.3, 0.0), (0.3, 0.3), (0.0, 0.3)], MAT["trav_warm"], seg=64), loc=(c.x, c.y, 0.0))
    top = put(lathe("table_top", [(0.0, 0.0), (0.5, 0.0), (0.505, 0.02), (0.5, 0.045), (0.0, 0.045)], MAT["trav"], seg=96),
              loc=(c.x, c.y, 0.3))
    books(c.x - 0.18, c.y + 0.12, 0.345, n=3, rot=0.4, w=0.28, d=0.21)
    bowl(c.x + 0.16, c.y - 0.1, 0.345, r=0.15, h=0.07, mat=MAT["ceramic_dark"])
    vase(c.x + 0.2, c.y + 0.22, 0.345, h=0.2, r=0.05, mat=MAT["ceramic_matte"])
    # The arc lamp: a marble block, a bronze arc, the dome over the table.
    b = P(343, 461)
    blk = put(prism("lamp_block", rrect(-0.065, 0.065, -0.13, 0.13, 0.01), 0.0, 0.22, [MAT["marble"]]), loc=(b.x, b.y, 0))
    blk.rotation_euler = (0, 0, -radians(26))
    s = P(369, 408)
    pts = []
    for k in range(25):
        t = k / 24
        p = b.lerp(s, t)
        p.z = 0.22 + 1.95 * sin(pi * min(1.0, t * 1.1) * 0.62) - 0.35 * t ** 3
        pts.append(Vector((p.x, p.y, p.z)))
    put(tube_mesh("lamp_arc", pts, 0.011, MAT["bronze"]))
    put(lathe("lamp_dome", [(0.0, 0.2), (0.06, 0.195), (0.13, 0.16), (0.17, 0.08), (0.18, 0.0), (0.172, 0.0), (0.16, 0.075),
                            (0.12, 0.15), (0.05, 0.185), (0.0, 0.19)], MAT["brass"], seg=64), loc=(s.x, s.y, pts[-1].z - 0.2))
    # The armchair: walnut frame, cognac leather.
    ch = []
    ch.append(pbox("arm_frame", 359, 438, 36, 36, 0.0, 0.34, MAT["walnut"], r=3, bev=0.01))
    ch.append(cushion("arm_seat", 363, 445, 28, 25, 0.33, 0.12, MAT["leather"], seed=2.2, puff=0.8))
    ch.append(cushion("arm_back", 361, 439, 32, 7, 0.36, 0.34, MAT["leather"], seed=1.1, puff=0.9))
    for k, (x, y, w, h) in enumerate(((359, 440, 4, 34), (391, 440, 4, 34))):
        ch.append(pbox(f"arm_arm{k}", x, y, w, h, 0.0, 0.5, MAT["walnut"], r=2, bev=0.01))
    ch.append(cushion("arm_cush", 368, 450, 18, 14, 0.45, 0.1, MAT["boucle"], seed=7.7, puff=1.1))
    for o in ch:
        at(o, (377, 456), 22)
    # Low cabinets along the east wall, styled.
    pbox("sideboard", 474, 285, 15.5, 65, 0.0, 0.62, MAT["walnut"], r=1, bev=0.006)
    pbox("sideboard_top", 474, 285, 15.5, 65, 0.6, 0.64, MAT["trav"], r=1, bev=0.004)
    c1 = P(481.5, 300)
    vase(c1.x, c1.y, 0.64, h=0.38, r=0.08, mat=MAT["ceramic_dark"])
    books(c1.x, P(481, 322).y, 0.64, n=4, rot=pi / 2, w=0.26, d=0.19)
    bowl(c1.x, P(481, 340).y, 0.64, r=0.1, h=0.05, mat=MAT["ceramic_sage"])
    pbox("console", 478.5, 370, 11, 62, 0.0, 0.82, MAT["oak_joinery"], r=1, bev=0.006)
    c2 = P(484, 382)
    put(lathe("table_lamp", [(0.0, 0.0), (0.07, 0.0), (0.07, 0.04), (0.02, 0.05), (0.02, 0.36), (0.0, 0.36)], MAT["bronze"]), loc=(c2.x, c2.y, 0.82))
    put(lathe("tl_shade", [(0.15, 0.0), (0.145, 0.004), (0.1, 0.2), (0.096, 0.2), (0.14, 0.004)], MAT["linen"], seg=56),
        loc=(c2.x, c2.y, 1.02))
    books(c2.x, P(484, 405).y, 0.82, n=2, rot=pi / 2 + 0.1, w=0.24, d=0.17)
    vase(c2.x, P(484, 422).y, 0.82, h=0.26, r=0.06, mat=MAT["terracotta"])


def dining():
    t = pbox("dtable", 345, 153, 41, 83, 0.71, 0.75, MAT["walnut"], r=2, bev=0.008)
    pbox("dtable_leg", 352, 160, 27, 69, 0.0, 0.71, MAT["walnut_dark"], r=4)
    for y in (159, 185, 211):
        for (x, back_x, side) in ((331, 331, -1), (386, 396, 1)):
            pbox("chair_seat", x + 0.8, y + 0.6, 13.4, 17.8, 0.0, 0.42, MAT["walnut"], r=2, bev=0.006)
            cushion("chair_pad", x + 1.6, y + 1.6, 11.6, 15.8, 0.42, 0.045, MAT["leather"], seed=x * 0.07 + y, puff=0.6, pinch=0.02)
            bx = back_x if side < 0 else back_x
            pbox("chair_back", bx, y + 0.3, 4, 18.4, 0.42, 0.8, MAT["walnut"], r=1.5, bev=0.008)
    # A linen runner, a bowl of pomegranates, two small vases.
    c = P(365.5, 194.5)
    put(cloth_mesh("runner", c.x - 0.15, c.x + 0.15, Y(230), Y(159), 0.75, MAT["linen_oat"], hang=0.0, edge_r=0.002,
                   loft=0.002, step=0.02, seed=2.0, creases=2, wrinkle=0.4, ends=False))
    bowl(c.x, c.y, 0.752, r=0.17, h=0.08, mat=MAT["ceramic_matte"], fruit=4)
    vase(c.x + 0.03, P(0, 172).y, 0.752, h=0.22, r=0.055, mat=MAT["ceramic_dark"])
    vase(c.x - 0.04, P(0, 218).y, 0.752, h=0.16, r=0.045, mat=MAT["terracotta"])


def kitchen():
    wal, top = MAT["walnut"], MAT["marble"]
    # The peninsula: walnut, a marble top with a rounded end.
    pts = [(X(467), Y(13)), (X(467), Y(80))]
    for k in range(1, 9):
        a = pi + (pi / 2) * k / 8
        pts.append((X(479) + 12 * S * cos(a), Y(80) + 12 * S * sin(a)))
    pts += [(X(493), Y(92)), (X(493), Y(13))]
    pts = pts[::-1] if sum((pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]) for i in range(len(pts))) < 0 else pts
    put(prism("pen_base", [(x, y) for x, y in pts], 0.0, 0.88, [wal]))
    ob = put(prism("pen_top", [(x, y) for x, y in pts], 0.88, 0.92, [top]))
    bevel(ob, 0.004)
    for (cx, cy) in ((456, 33), (456, 62), (470, 99)):
        c = P(cx, cy)
        put(lathe("stool_ring", [(0.17, 0.0), (0.175, 0.0), (0.175, 0.012), (0.17, 0.012)], MAT["bronze"], seg=48), loc=(c.x, c.y, 0.62))
        put(lathe("stool_seat", [(0.0, 0.0), (0.17, 0.0), (0.185, 0.02), (0.18, 0.05), (0.12, 0.065), (0.0, 0.068)], MAT["leather"], seg=56),
            loc=(c.x, c.y, 0.64))
    # The run along the north wall and down the east, its marble top; a tall column at the end.
    run = [(X(493), Y(13)), (X(611), Y(13)), (X(611), Y(103)), (X(585), Y(103)), (X(585), Y(40)), (X(493), Y(40))]
    run = run[::-1]
    put(prism("run_base", run, 0.0, 0.88, [wal]))
    ob = put(prism("run_top", run, 0.88, 0.92, [top]))
    bevel(ob, 0.003)
    pbox("tall", 585, 103, 26, 25, 0.0, CUT, MAT["walnut"], r=0.5, bev=0.004)
    # Sinks: steel basins under the marble, a bronze tap behind each.
    for (x, y, w, h) in ((519, 19, 13, 16), (535, 19, 10, 16)):
        pbox("sink", x, y, w, h, 0.905, 0.924, MAT["steel"], r=2.5, bev=0.004)
        pbox("sink_in", x + 0.8, y + 0.8, w - 1.6, h - 1.6, 0.89, 0.926, MAT["ceramic_dark"], r=2)
        c = P(x + w / 2, y + h / 2)
        put(lathe("drain", [(0.0, 0.0), (0.02, 0.0), (0.02, 0.003), (0.0, 0.003)], MAT["steel"], seg=24), loc=(c.x, c.y, 0.926))
        tp = P(x + w / 2, 15.5)
        put(lathe("tap", [(0.0, 0.0), (0.022, 0.0), (0.022, 0.06), (0.0, 0.06)], MAT["bronze"], seg=24), loc=(tp.x, tp.y, 0.92))
        put(tube_mesh("spout", [Vector((tp.x, tp.y, 0.98)), Vector((tp.x, tp.y, 1.18)), Vector((tp.x, tp.y - 0.08, 1.2)),
                                 Vector((tp.x, tp.y - 0.13, 1.12))], 0.011, MAT["bronze"]))
    # The hob: black glass, four rings.
    pbox("hob", 587, 52, 22, 25, 0.92, 0.926, MAT["blackglass"], r=1.5)
    for (cx, cy) in ((593, 58.5), (603, 58.5), (593, 70), (603, 70)):
        c = P(cx, cy)
        put(lathe("ring", [(0.06, 0.0), (0.068, 0.0), (0.068, 0.0015), (0.06, 0.0015)], MAT["steel"], seg=48), loc=(c.x, c.y, 0.926))
    # Styling: a board, oil and salt, a bowl of fruit, a herb pot.
    b = P(555, 26)
    ob = put(prism("board", rrect(-0.2, 0.2, -0.13, 0.13, 0.03), 0.0, 0.022, [MAT["oak_joinery"]]), loc=(b.x, b.y, 0.92), rot_z=0.08)
    bevel(ob, 0.004)
    for k, (cx, cy, h) in enumerate(((572, 22, 0.24), (577, 26, 0.16), (581, 21, 0.12))):
        c = P(cx, cy)
        vase(c.x, c.y, 0.92, h=h, r=0.04, mat=[MAT["ceramic_matte"], MAT["ceramic_dark"], MAT["terracotta"]][k])
    c = P(480, 55)
    bowl(c.x, c.y, 0.92, r=0.15, h=0.07, mat=MAT["ceramic_matte"], fruit=3)
    c = P(503, 22)
    put(lathe("herbpot", [(0.0, 0.0), (0.06, 0.0), (0.07, 0.11), (0.0, 0.11)], MAT["terracotta"], seg=32), loc=(c.x, c.y, 0.92))
    place_scan("bush", (c.x, c.y, 1.02), 0.4, 1.0, height=0.2)
    # The bench by the office wall: walnut, a linen cushion, a basket beneath its end.
    pbox("kbench", 514, 146, 38, 24, 0.0, 0.42, MAT["walnut"], r=1.5, bev=0.006)
    cushion("kbench_pad", 516, 148, 34, 20, 0.42, 0.06, MAT["linen_oat"], seed=9.1, puff=0.7)


def laundry():
    for (x, y) in ((619, 17), (641, 17)):
        pbox("appliance", x, y, 19, 20, 0.0, 0.86, MAT["white"], r=1, bev=0.006)
        pbox("appliance_top", x + 2.5, y + 2.5, 14, 15, 0.86, 0.865, MAT["ceramic"], r=1)
    c = P(680, 30)
    put(lathe("heater", [(0.0, 0.0), (0.28, 0.0), (0.285, 1.2), (0.24, 1.26), (0.0, 1.27)], MAT["white"], seg=64), loc=(c.x, c.y, 0))
    pbox("cupboards", 668, 50, 24, 75, 0.0, 0.88, MAT["oak_joinery"], r=0.5, bev=0.004)
    pbox("cupboard_top", 668, 50, 24, 75, 0.88, 0.91, MAT["trav"], r=0.5, bev=0.003)
    for (x, y) in ((670, 58), (670, 82)):
        # Folded towels.
        for k in range(3):
            cushion("towel", x + 3, y + 2, 16, 12, 0.91 + k * 0.035, 0.035, MAT["linen"] if k % 2 else MAT["linen_oat"], seed=k + x, puff=0.5, pinch=0.0)
    pbox("utility", 670, 125, 21, 23, 0.0, 0.9, MAT["ceramic"], r=2, bev=0.008)
    pbox("utility_in", 672, 127, 17, 19, 0.75, 0.905, MAT["ceramic_matte"], r=2)
    c = P(680.5, 136.5)
    put(lathe("ld_drain", [(0.0, 0.0), (0.02, 0.0), (0.02, 0.003), (0.0, 0.003)], MAT["steel"], seg=24), loc=(c.x, c.y, 0.906))
    c = P(640, 140)
    put(lathe("basket", [(0.0, 0.0), (0.2, 0.0), (0.23, 0.4), (0.225, 0.4), (0.19, 0.02), (0.0, 0.02)], MAT["rattan"], seg=48), loc=(c.x, c.y, 0))


def store():
    pbox("shelf_a", 336, 13, 61, 17, 0.0, 1.2, MAT["oak_joinery"], r=0.5, bev=0.004)
    pbox("shelf_b", 336, 30, 16, 78, 0.0, 1.2, MAT["oak_joinery"], r=0.5, bev=0.004)
    for (cx, cy, w, d, h, m) in ((350, 21, 0.38, 0.3, 0.22, "rattan"), (373, 21, 0.36, 0.3, 0.26, "linen_oat"),
                                 (344, 45, 0.3, 0.32, 0.24, "rattan"), (344, 88, 0.3, 0.34, 0.2, "linen_sand")):
        c = P(cx, cy)
        ob = put(prism("box", rrect(-w / 2, w / 2, -d / 2, d / 2, 0.02), 0, h, [MAT[m]]), loc=(c.x, c.y, 1.2), rot_z=RNG.uniform(-0.05, 0.05))
        bevel(ob, 0.008)


def bathrooms():
    cer, van = MAT["ceramic"], MAT["walnut"]
    # West bathroom: the WC against the west wall, the shower in the corner, a basket, the vanity.
    pbox("cistern", 147, 172, 4, 24, 0.0, 0.82, cer, r=1, bev=0.006)
    c = P(160, 184)
    wc = put(lathe("wc", [(0.0, 0.0), (0.17, 0.0), (0.2, 0.3), (0.195, 0.4), (0.0, 0.4)], cer, seg=56), loc=(c.x, c.y, 0))
    wc.scale = (1.0, 0.78, 1.0)
    put(lathe("wc_lid", [(0.0, 0.0), (0.19, 0.0), (0.19, 0.012), (0.17, 0.03), (0.0, 0.032)], cer, seg=56), loc=(c.x, c.y, 0.4)).scale = (1.0, 0.76, 1.0)
    pts = [P(147, 207), P(172, 207)]
    for k in range(1, 13):
        t = k / 12
        q0, q1, q2 = P(172, 207), P(184, 210), P(185, 244)
        pts.append(q0 * (1 - t) ** 2 + q1 * 2 * t * (1 - t) + q2 * t * t)
    for a, b in zip(pts, pts[1:]):
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * 0.006
        g = put(prism("screen", [tuple(v) for v in ((a - n).xy, (b - n).xy, (b + n).xy, (a + n).xy)], 0.0, 2.0, [MAT["glass"]]))
        g.visible_shadow = False
    put(tube_mesh("screen_rail", [Vector((p.x, p.y, 2.0)) for p in pts], 0.008, MAT["bronze"], sides=8))
    pbox("drain_w", 166, 234, 12, 3, 0.004, 0.007, MAT["bronze"])
    c = P(197.5, 241)
    put(lathe("w_basket", [(0.0, 0.0), (0.13, 0.0), (0.15, 0.36), (0.145, 0.36), (0.12, 0.02), (0.0, 0.02)], MAT["rattan"], seg=40), loc=(c.x, c.y, 0))
    pbox("vanity", 213, 228, 41, 17, 0.0, 0.84, van, r=1, bev=0.005)
    pbox("vanity_top", 213, 228, 41, 17, 0.84, 0.87, MAT["marble"], r=1, bev=0.003)
    pbox("basin", 216, 231, 35, 12, 0.86, 0.875, cer, r=5, bev=0.004)
    pbox("basin_in", 217.5, 232.5, 32, 9, 0.8, 0.877, MAT["ceramic_matte"], r=4)
    c = P(235.5, 244)
    put(lathe("w_tap", [(0.0, 0.0), (0.02, 0.0), (0.02, 0.18), (0.0, 0.18)], MAT["bronze"], seg=20), loc=(c.x, c.y, 0.87))
    c = P(204, 225)
    ob = put(prism("w_mat", rrect(-0.32, 0.32, -0.2, 0.2, 0.03), 0, 0.012, [MAT["linen_oat"]]), loc=(c.x, c.y, 0.004))
    bevel(ob, 0.004)
    # The primary bathroom: vanity, WC, the curved shower, a mat, a towel ladder.
    pbox("p_vanity", 569, 288, 29, 27, 0.0, 0.84, van, r=1, bev=0.005)
    pbox("p_vtop", 569, 288, 29, 27, 0.84, 0.87, MAT["marble"], r=1, bev=0.003)
    c = P(583.5, 301.5)
    put(lathe("p_basin", [(0.0, 0.0), (0.16, 0.0), (0.2, 0.12), (0.19, 0.13), (0.15, 0.02), (0.0, 0.02)], cer, seg=56), loc=(c.x, c.y, 0.87)).scale = (1.0, 0.78, 1.0)
    c = P(583.5, 290)
    put(lathe("p_tap", [(0.0, 0.0), (0.018, 0.0), (0.018, 0.2), (0.0, 0.2)], MAT["bronze"], seg=20), loc=(c.x, c.y, 0.87))
    pbox("p_cistern", 624, 286, 16, 5, 0.0, 0.85, cer, r=1, bev=0.006)
    c = P(632, 300)
    wc = put(lathe("p_wc", [(0.0, 0.0), (0.15, 0.0), (0.18, 0.3), (0.176, 0.4), (0.0, 0.4)], cer, seg=56), loc=(c.x, c.y, 0))
    wc.scale = (0.8, 1.0, 1.0)
    put(lathe("p_wc_lid", [(0.0, 0.0), (0.175, 0.0), (0.175, 0.012), (0.16, 0.03), (0.0, 0.032)], cer, seg=56), loc=(c.x, c.y, 0.4)).scale = (0.8, 1.0, 1.0)
    pts = []
    q = [P(657, 286), P(657, 306), P(668, 322), P(692, 324)]
    for k in range(17):
        t = k / 16
        pts.append(q[0] * (1 - t) ** 3 + q[1] * 3 * t * (1 - t) ** 2 + q[2] * 3 * t * t * (1 - t) + q[3] * t ** 3)
    for a, b in zip(pts, pts[1:]):
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * 0.006
        g = put(prism("p_screen", [tuple(v) for v in ((a - n).xy, (b - n).xy, (b + n).xy, (a + n).xy)], 0.0, 2.0, [MAT["glass"]]))
        g.visible_shadow = False
    put(tube_mesh("p_screen_rail", [Vector((p.x, p.y, 2.0)) for p in pts], 0.008, MAT["bronze"], sides=8))
    pbox("p_drain", 670, 296, 3, 22, 0.004, 0.007, MAT["bronze"])
    mat_pts = [P(646, 345), P(681, 345), P(681, 336), P(646, 336)]
    ob = put(prism("p_mat", [tuple(p.xy) for p in mat_pts][::-1], 0.004, 0.016, [MAT["linen"]]))
    bevel(ob, 0.004)
    c = P(606, 294)
    pot = P(604, 334)
    put(lathe("p_pot", [(0.0, 0.0), (0.1, 0.0), (0.12, 0.3), (0.0, 0.3)], MAT["ceramic_matte"], seg=32), loc=(pot.x, pot.y, 0))
    place_scan("column", (pot.x, pot.y, 0.28), 0.0, 1.0, height=0.55)


def bedrooms():
    # Bedroom 2: the bed against the west wall, a bench at its foot, two bedside tables.
    bed("b2", 148, 50, 92, 68, "w", {"duvet": MAT["linen_oat"], "pillow": MAT["linen"], "accent": MAT["velvet_olive"]},
        duvet_from=170, pillows=[(152, 54, 14, 27), (152, 86, 14, 26)], throw=MAT["linen_olive"])
    pbox("b2_bench", 241, 54, 20, 56, 0.0, 0.42, MAT["walnut"], r=1.5, bev=0.006)
    cushion("b2_bench_pad", 242.5, 55.5, 17, 53, 0.42, 0.06, MAT["boucle_sand"], seed=5.0, puff=0.6)
    bedside(148, 23, 19, 27)
    bedside(148, 118, 19, 27, deco=False)
    rug("b2_rug", 178, 36, 100, 96)
    # Bedroom 3: a single bed, its table, the desk and chair.
    bed("b3", 149, 353, 89, 42, "w", {"duvet": MAT["linen"], "pillow": MAT["linen"], "head": MAT["oak_joinery"]},
        duvet_from=169, pillows=[(152, 361, 14, 30)], throw=MAT["linen_rust"], frame="oak_joinery", height=0.48)
    bedside(148, 395, 18, 22, lamp=False)
    c = P(157, 406)
    vase(c.x, c.y, 0.52, h=0.18, r=0.05, mat=MAT["ceramic_sage"])
    pbox("b3_desk", 148, 453, 24, 47, 0.72, 0.75, MAT["oak_joinery"], r=1, bev=0.004)
    pbox("b3_desk_leg", 150, 455, 20, 43, 0.0, 0.72, MAT["oak_joinery"])
    c = P(160, 466)
    put(lathe("b3_lamp", [(0.0, 0.0), (0.06, 0.0), (0.06, 0.02), (0.012, 0.03), (0.012, 0.34), (0.0, 0.34)], MAT["bronze"]), loc=(c.x, c.y, 0.75))
    put(lathe("b3_lshade", [(0.0, 0.0), (0.09, -0.02), (0.11, -0.08), (0.105, -0.08), (0.085, -0.025), (0.0, -0.005)], MAT["bronze"], seg=40), loc=(c.x, c.y, 1.1))
    books(P(160, 488).x, P(160, 488).y, 0.75, n=3, rot=0.2, w=0.24, d=0.17)
    pbox("b3_chair", 172.5, 468.5, 13, 16, 0.0, 0.44, MAT["walnut"], r=2, bev=0.006)
    pbox("b3_chair_back", 182, 468, 4, 17, 0.44, 0.8, MAT["walnut"], r=1.5, bev=0.006)
    cushion("b3_chair_pad", 173.5, 469.5, 10, 14, 0.44, 0.04, MAT["boucle_sand"], seed=8.0, puff=0.6)
    rug("b3_rug", 172, 398, 82, 50, band=2.5)
    # The primary bedroom: the bed against the east wall, bedside tables, a rug, a lounge chair.
    bed("b1", 603, 383, 88, 91, "e", {"duvet": MAT["linen"], "pillow": MAT["linen"], "accent": MAT["velvet_rust"],
                                       "head": MAT["boucle_sand"]},
        duvet_from=670, pillows=[(673, 389, 15, 36), (673, 432, 15, 35)], throw=MAT["linen_rust"])
    bedside(670, 363, 22, 20)
    bedside(670, 474, 22, 21, deco=False)
    rug("b1_rug", 568, 370, 108, 117, band=4.0)
    potted(518, 476, 14, kind="column", height=1.0, pot="ceramic_matte")


def office():
    desk = [(X(495), Y(175)), (X(549), Y(175)), (X(549), Y(199)), (X(519), Y(199)), (X(519), Y(230)), (X(495), Y(230))]
    desk = desk[::-1]
    ob = put(prism("desk_top", desk, 0.72, 0.755, [MAT["walnut"]]))
    bevel(ob, 0.006)
    pbox("desk_leg", 497, 205, 20, 22, 0.0, 0.72, MAT["walnut_dark"])
    pbox("drawers", 549.5, 175.5, 20, 22, 0.0, 0.62, MAT["walnut"], r=1, bev=0.005)
    # On the desk: a drawing set out, a sample board of the house's materials, a lamp, books.
    c = P(507, 186)
    ob = put(prism("drawing", rrect(-0.24, 0.24, -0.17, 0.17), 0, 0.002, [MAT["paper"]]), loc=(c.x, c.y, 0.755), rot_z=0.1)
    c = P(530, 186)
    put(prism("sampleboard", rrect(-0.15, 0.15, -0.1, 0.1, 0.008), 0, 0.006, [MAT["paper"]]), loc=(c.x, c.y, 0.755), rot_z=-0.15)
    for k, (dx, dy, m) in enumerate(((-0.09, 0.04, "trav"), (-0.02, 0.05, "walnut"), (0.06, 0.04, "boucle_sand"),
                                     (-0.07, -0.04, "linen_rust"), (0.02, -0.045, "brass"), (0.09, -0.03, "oak_joinery"))):
        q = Matrix.Rotation(-0.15, 2) @ Vector((dx, dy))
        sw = put(prism("swatch", rrect(-0.032, 0.032, -0.032, 0.032, 0.004), 0, 0.01, [MAT[m]]), loc=(c.x + q.x, c.y + q.y, 0.761),
                 rot_z=-0.15 + RNG.uniform(-0.1, 0.1))
        bevel(sw, 0.002)
    c = P(500, 222)
    put(lathe("o_lamp", [(0.0, 0.0), (0.07, 0.0), (0.07, 0.02), (0.012, 0.03), (0.012, 0.4), (0.0, 0.4)], MAT["brass"]), loc=(c.x, c.y, 0.755))
    put(lathe("o_lshade", [(0.0, 0.0), (0.1, -0.02), (0.12, -0.09), (0.115, -0.09), (0.095, -0.025), (0.0, -0.005)], MAT["brass"], seg=40), loc=(c.x, c.y, 1.17))
    books(P(507, 207).x, P(507, 207).y, 0.755, n=3, rot=pi / 2 + 0.1, w=0.26, d=0.19)
    ch = [pbox("o_chair", 519.5, 203.5, 19, 19, 0.0, 0.46, MAT["walnut"], r=3, bev=0.006),
          cushion("o_chair_pad", 521, 207.5, 16, 14, 0.46, 0.05, MAT["leather"], seed=6.6, puff=0.6),
          pbox("o_chair_back", 519.5, 203, 19, 4.5, 0.46, 0.84, MAT["leather"], r=1.5, bev=0.008)]
    for o in ch:
        at(o, (529, 213), 35)
    # The daybed by the north wall, bolsters and a throw.
    pbox("daybed", 608, 179, 82, 34, 0.0, 0.3, MAT["walnut"], r=2, bev=0.006)
    cushion("daybed_mat", 609.5, 185, 79, 27, 0.3, 0.13, MAT["boucle"], seed=4.0, puff=0.7, pinch=0.02)
    pbox("daybed_back", 608, 179, 82, 6, 0.3, 0.7, MAT["boucle"], r=2, bev=0.02)
    for (cx, m) in ((622, "linen_sand"), (676, "velvet_olive")):
        c = P(cx, 191)
        pillow("o_cush", c.x, c.y, 0.48, 0.34, 0.42, 0.13, MAT[m], rot=RNG.uniform(-0.2, 0.2), seed=cx)
    # Over the mat's crown (0.43 m), its folds gentle, so the mat never shows through it.
    put(cloth_mesh("daybed_throw", X(640), X(660), Y(212), Y(186), 0.446, MAT["linen_rust"], hang=0.17, edge_r=0.04, loft=0.0,
                   step=0.015, seed=1.9, creases=4, wrinkle=0.5, ends=False))
    pbox("credenza", 624, 266, 66, 15, 0.0, 0.62, MAT["walnut"], r=1, bev=0.006)
    c = P(640, 273.5)
    books(c.x, c.y, 0.62, n=4, rot=0.05, w=0.27, d=0.2)
    c = P(674, 273.5)
    vase(c.x, c.y, 0.62, h=0.34, r=0.08, mat=MAT["ceramic_matte"])
    rug("o_rug", 600, 222, 86, 40, field="wool_rug_dark", border="wool_rug_edge", band=2.0)
    # The primary closet: shelf over the rail, an ottoman.
    pbox("closet_shelf", 497, 287, 61, 15, 0.0, 0.9, MAT["oak_joinery"], r=0.5, bev=0.004)
    for k, x in enumerate((502, 517, 532, 547)):
        cushion("folded", x, 290, 10, 9, 0.9, 0.07 + 0.02 * (k % 2), [MAT["linen_oat"], MAT["linen"], MAT["linen_sand"], MAT["boucle"]][k],
                seed=k * 2.1, puff=0.5, pinch=0.0)
    c = P(529, 325)
    put(lathe("ottoman", [(0.0, 0.0), (0.24, 0.0), (0.26, 0.2), (0.25, 0.4), (0.21, 0.43), (0.0, 0.44)], MAT["boucle_sand"], seg=64), loc=(c.x, c.y, 0))


def entry_and_closets():
    # The entry: a coir mat; a bench and a round mirror's console by the bathroom wall.
    pbox("mat", 161, 251, 40, 14, 0.0, 0.014, MAT["coir"], r=1, bev=0.003)
    # Wardrobe and closet bodies, seen from above: oak tops.
    for (x, y, w, h) in ((151, 323, 104, 29), (305.5, 13, 25.5, 91), (275.5, 416, 25.5, 83)):
        pbox("wardrobe", x, y, w, h, 0.0, CUT - 0.004, MAT["oak_joinery"], r=0.5)
    potted(418, 33, 15, kind="tree", height=1.9, pot="terracotta")
    potted(319, 128, 15, kind="shrub", height=1.2, pot="ceramic_matte", variant=1)


def balcony():
    c = P(350, 547)
    put(lathe("bistro", [(0.0, 0.0), (0.06, 0.0), (0.06, 0.7), (0.25, 0.7), (0.255, 0.72), (0.25, 0.74), (0.0, 0.74)], MAT["trav"], seg=56),
        loc=(c.x, c.y, -0.03))
    bowl(c.x + 0.05, c.y, 0.71, r=0.08, h=0.05, mat=MAT["ceramic_dark"])
    for (pv, deg, x, y) in (((329, 540), -28, 318, 530), ((373, 540), 28, 362, 530)):
        parts = [pbox("b_chair", x + 1, y + 1, 20, 20, -0.03, 0.42, MAT["bronze"], r=3, bev=0.006),
                 cushion("b_chair_pad", x + 2, y + 4, 18, 16, 0.42, 0.05, MAT["linen_grey"], seed=x, puff=0.6),
                 pbox("b_chair_back", x + 1, y + 0.5, 20, 4, 0.42, 0.78, MAT["bronze"], r=1.5, bev=0.006)]
        for o in parts:
            at(o, pv, deg)
    potted(493, 531, 15, kind="shrub", height=1.1, pot="terracotta", variant=0)
    # The corner lounge: teak frame, grey linen cushions, a round table.
    frame = [(X(568), Y(512)), (X(698), Y(512)), (X(698), Y(580)), (X(660), Y(580)), (X(660), Y(550)), (X(568), Y(550))]
    put(prism("lounge", frame[::-1], -0.03, 0.3, [MAT["deck"]]))
    for (x, y, w, h) in ((568, 512, 130, 8), (690, 512, 8, 68)):
        pbox("lounge_back", x, y, w, h, 0.3, 0.66, MAT["linen_grey"], r=2, bev=0.03)
    for (x0, x1) in ((568, 600), (600, 630), (630, 660), (660, 690)):
        cushion("lounge_seat", x0 + 0.5, 520.5, x1 - x0 - 1, 29, 0.3, 0.12, MAT["linen_grey"], seed=x0 * 0.1, puff=0.7)
    cushion("lounge_seat", 660.5, 550.5, 29, 29, 0.3, 0.12, MAT["linen_grey"], seed=4.4, puff=0.7)
    for (cx, cy, m, r) in ((585, 525, "linen_rust", 0.3), (612, 524, "linen_sand", -0.2), (684, 531, "linen_olive", 0.7)):
        c = P(cx, cy)
        pillow("l_cush", c.x, c.y, 0.44, 0.32, 0.42, 0.12, MAT[m], rot=r, seed=cx)
    c = P(625, 567)
    put(lathe("l_table", [(0.0, 0.0), (0.3, 0.0), (0.33, 0.38), (0.0, 0.38)], MAT["trav_warm"], seg=64), loc=(c.x, c.y, -0.03))
    put(lathe("lantern", [(0.0, 0.0), (0.08, 0.0), (0.08, 0.2), (0.05, 0.24), (0.0, 0.24)], MAT["bronze"], seg=24), loc=(c.x - 0.1, c.y + 0.06, 0.35))


# ---------------------------------------------------------------------------
# Light, camera, render
# ---------------------------------------------------------------------------
def light_and_camera():
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = float(opt("--sun", "4.0"))
    sun.angle = radians(float(opt("--soft", "3.5")))
    sun.color = (1.0, 0.9, 0.78)
    so = bpy.data.objects.new("sun", sun)
    COLL.objects.link(so)
    el = radians(float(opt("--el", "60")))
    az = radians(float(opt("--az", "305")))  # from north (up the page), clockwise: 305 = upper left
    d = Vector((sin(az) * cos(el), cos(az) * cos(el), sin(el)))
    so.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    w = bpy.data.worlds.new("world")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.5, 0.6, 0.74, 1)
    bg.inputs["Strength"].default_value = float(opt("--sky", "1.1"))
    SCENE.world = w
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.ortho_scale = VIEW[2] * S
    cam.sensor_fit = "HORIZONTAL"
    cam.clip_start, cam.clip_end = 0.1, 30.0
    co = bpy.data.objects.new("cam", cam)
    COLL.objects.link(co)
    co.location = (0.0, 0.0, 12.0)
    SCENE.camera = co
    r = SCENE.render
    r.resolution_x = RES
    r.resolution_y = round(RES * VIEW[3] / VIEW[2])
    r.resolution_percentage = 100
    r.film_transparent = True
    r.engine = "CYCLES"
    c = SCENE.cycles
    c.device = "CPU"
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.015
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces = 8, 4, 3, 6
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 6.0
    SCENE.view_settings.view_transform = "AgX"
    try:
        SCENE.view_settings.look = opt("--look", "AgX - Medium High Contrast")
    except TypeError:
        pass
    SCENE.view_settings.exposure = float(opt("--exposure", "0.0"))
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.image_settings.color_depth = "16"
    r.filepath = os.path.join(OUT, NAME + ".png")
    if opt("--crop"):
        x0, y0, x1, y1 = map(float, opt("--crop").split(","))
        r.use_border = True
        r.use_crop_to_border = True
        r.border_min_x, r.border_max_x = (x0 - VIEW[0]) / VIEW[2], (x1 - VIEW[0]) / VIEW[2]
        r.border_min_y, r.border_max_y = 1 - (y1 - VIEW[1]) / VIEW[3], 1 - (y0 - VIEW[1]) / VIEW[3]


def main():
    import time
    t0 = time.time()
    for step in (materials, build_walls, build_floors, build_openings, living, dining, kitchen, laundry, store,
                 bathrooms, bedrooms, office, entry_and_closets, balcony, light_and_camera):
        if STEPS and step.__name__ not in STEPS:
            continue
        step()
        print(f"[build] {step.__name__}: {time.time() - t0:.1f}s", flush=True)
    if "--blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, NAME + ".blend"))
    if "--norender" not in argv:
        bpy.ops.render.render(write_still=True)
        print(f"[render] {SCENE.render.filepath}")


main()
