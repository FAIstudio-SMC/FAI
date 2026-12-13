"""
Palette to Room, still life I: builds the composition in Blender and renders it with Cycles (CPU).

    blender -b --factory-startup -P scripts/palette-to-room/build_still_life.py -- \
        --tex scripts/palette-to-room/textures --out <dir> [--res 960x600] [--samples 32] [--name preview]
        [--variant rest|dark|light] [--region x0,x1,y0,y1] [--passes 1] [--save <file.blend>] [--load <file.blend>]
        [--exposure 0] [--trace] [--norender]

The composition: a pill-shaped travertine plinth (after FAI's oval table) carrying an olive velvet pillow,
pressed by a bronze sphere, and a cream bouclé sphere resting on a cognac leather runner that falls to the
floor; a turned walnut side table (after FAI's) behind; warm lime plaster in a photographer's cove.
The soft pieces are simulated (cloth with pressure for the pillow, a supple sheet for the leather), so the
build takes about a minute; --save keeps the settled scene and --load renders from it without simulating
again (the table, bouclé sphere, materials, light and camera are rebuilt on load, so they can be refined).
Textures are CC0 scans (Poly Haven, ambientCG) in --tex; see README.md.
--variant re-renders the velvet with its pile brushed (dark: against the pile; light: with it), for the touch
study; --region crops the render (fractions of the frame, from its bottom left) to the part that changes.
--passes 1 also writes the masks the page needs: the wall (where the type is painted) and the velvet.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


TEX = os.path.abspath(opt("--tex", "scripts/palette-to-room/textures"))
OUT = os.path.abspath(opt("--out", "."))
RES = tuple(int(v) for v in opt("--res", "960x600").split("x"))
SAMPLES = int(opt("--samples", "32"))
NAME = opt("--name", "preview")
VARIANT = opt("--variant", "rest")
REGION = opt("--region")
PASSES = opt("--passes", "0") == "1"
SAVE = opt("--save")
LOAD = opt("--load")
TRACE = "--trace" in argv
NORENDER = "--norender" in argv
os.makedirs(OUT, exist_ok=True)

# Indices for the masks: the set (where the type may be painted), the velvet, everything else.
IDX_WALL, IDX_VELVET, IDX_OBJECT = 1, 2, 3


def srgb(hex_):
    h = hex_.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def tex_path(*parts):
    return os.path.join(TEX, *parts)


class Mat:
    """A node material built from a Principled BSDF, with helpers for scanned maps."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        self.n = self.nt.nodes
        self.l = self.nt.links
        self.bsdf = self.n["Principled BSDF"]
        self.out = self.n["Material Output"]
        self.coord = None

    def link(self, a, b):
        self.l.new(a, b)

    def node(self, kind, **props):
        nd = self.n.new(kind)
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def mapping(self, scale, coord="Object", rot=(0, 0, 0)):
        tc = self.node("ShaderNodeTexCoord")
        mp = self.node("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
        mp.inputs["Rotation"].default_value = rot
        self.link(tc.outputs[coord], mp.inputs["Vector"])
        self.coord = mp.outputs["Vector"]
        return self.coord

    def image(self, path, color=True, box=True, blend=0.25):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = "sRGB" if color else "Non-Color"
        nd = self.node("ShaderNodeTexImage")
        nd.image = img
        if box:
            nd.projection = "BOX"
            nd.projection_blend = blend
        if self.coord is not None:
            self.link(self.coord, nd.inputs["Vector"])
        return nd

    def normal(self, path, strength=1.0, box=True):
        im = self.image(path, color=False, box=box)
        nm = self.node("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = strength
        self.link(im.outputs["Color"], nm.inputs["Color"])
        return nm

    def tinted(self, path, hex_, contrast=1.0, box=True):
        """The scan's light and shade, in the colour we choose (scans in other colours keep their surface)."""
        im = self.image(path, color=True, box=box)
        bw = self.node("ShaderNodeRGBToBW")
        self.link(im.outputs["Color"], bw.inputs["Color"])
        # The chosen colour, scaled by the scan's light and shade (normalised by tint_to).
        mix = self.node("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[6].default_value = srgb(hex_)
        gain = self.node("ShaderNodeMath", operation="POWER")
        self.link(bw.outputs["Val"], gain.inputs[0])
        gain.inputs[1].default_value = contrast
        # Value -> grey colour for the multiply.
        comb = self.node("ShaderNodeCombineColor")
        scale = self.node("ShaderNodeMath", operation="MULTIPLY")
        self.link(gain.outputs[0], scale.inputs[0])
        scale.inputs[1].default_value = 1.0
        for ch in ("Red", "Green", "Blue"):
            self.link(scale.outputs[0], comb.inputs[ch])
        self.link(comb.outputs["Color"], mix.inputs[7])
        self.gain = scale
        return mix

    def set(self, **inputs):
        for k, v in inputs.items():
            self.bsdf.inputs[k].default_value = v


def mean_luma(path, contrast):
    """Mean of the scan's linear luminance raised to `contrast` (what the shader multiplies by)."""
    img = bpy.data.images.load(path, check_existing=True)
    px = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(px)
    rgb = px.reshape(-1, 4)[::7, :3]
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    luma = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return float(np.mean(np.power(np.maximum(luma, 1e-5), contrast)))


def tint_to(m, path, hex_, contrast=1.0):
    """Tinted scan whose mean comes out at the chosen colour."""
    mix = m.tinted(path, hex_, contrast)
    m.gain.inputs[1].default_value = 1.0 / max(0.02, mean_luma(path, contrast))
    return mix


def plaster():
    """Lime plaster, calm (the type is painted on it): one colour breathing a little, a fine trowelled tooth."""
    m = Mat("Plaster")
    m.mapping(1 / 0.9)
    cloud = m.node("ShaderNodeTexNoise")
    cloud.inputs["Scale"].default_value = 0.7
    cloud.inputs["Detail"].default_value = 3.0
    tc = m.node("ShaderNodeTexCoord")
    m.link(tc.outputs["Object"], cloud.inputs["Vector"])
    col = m.node("ShaderNodeMix", data_type="RGBA")
    col.inputs[6].default_value = srgb("#c2b298")
    col.inputs[7].default_value = srgb("#cec0a8")
    m.link(cloud.outputs["Fac"], col.inputs["Factor"])
    m.link(col.outputs[2], m.bsdf.inputs["Base Color"])
    nm = m.normal(tex_path("clay_plaster", "clay_plaster_nor_gl_2k.jpg"), 0.1)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(Roughness=0.92, **{"Specular IOR Level": 0.3})
    return m.m


def travertine():
    m = Mat("Travertine")
    m.mapping(1 / 0.9)
    col = m.image(tex_path("travertine009", "Travertine009_2K-JPG_Color.jpg"))
    hue = m.node("ShaderNodeHueSaturation")
    hue.inputs["Saturation"].default_value = 0.85
    hue.inputs["Value"].default_value = 1.02
    m.link(col.outputs["Color"], hue.inputs["Color"])
    m.link(hue.outputs["Color"], m.bsdf.inputs["Base Color"])
    rough = m.image(tex_path("travertine009", "Travertine009_2K-JPG_Roughness.jpg"), color=False)
    rr = m.node("ShaderNodeMapRange")
    rr.inputs["To Min"].default_value = 0.34
    rr.inputs["To Max"].default_value = 0.62
    m.link(rough.outputs["Color"], rr.inputs["Value"])
    m.link(rr.outputs["Result"], m.bsdf.inputs["Roughness"])
    nm = m.normal(tex_path("travertine009", "Travertine009_2K-JPG_NormalGL.jpg"), 0.55)
    disp = m.image(tex_path("travertine009", "Travertine009_2K-JPG_Displacement.jpg"), color=False)
    bump = m.node("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.002
    m.link(disp.outputs["Color"], bump.inputs["Height"])
    m.link(nm.outputs["Normal"], bump.inputs["Normal"])
    m.link(bump.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(**{"Specular IOR Level": 0.45})
    return m.m


def velvet(variant="rest"):
    """Olive velvet (FAI's lounge chair): a deep body, the pile's sheen at grazing angles."""
    m = Mat("Velvet")
    m.mapping(1 / 0.32)
    body = {"rest": "#585c27", "dark": "#43471a", "light": "#73773c"}[variant]
    base = tint_to(m, tex_path("velour_velvet", "velour_velvet_diff_2k.jpg"), body, 1.2)
    m.link(base.outputs[2], m.bsdf.inputs["Base Color"])
    nm = m.normal(tex_path("velour_velvet", "velour_velvet_nor_gl_2k.jpg"), 0.45)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    sheen = {"rest": 1.0, "dark": 0.55, "light": 1.0}[variant]
    sheen_rough = {"rest": 0.38, "dark": 0.5, "light": 0.2}[variant]
    tint = {"rest": "#d9d29c", "dark": "#a39f70", "light": "#f4f0cf"}[variant]
    m.set(
        Roughness=0.85,
        **{
            "Specular IOR Level": 0.2,
            "Sheen Weight": sheen,
            "Sheen Roughness": sheen_rough,
            "Sheen Tint": srgb(tint),
        },
    )
    return m.m


def bronze():
    m = Mat("Bronze")
    m.mapping(6.0)
    noise = m.node("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 6.0
    m.link(m.coord, noise.inputs["Vector"])
    rr = m.node("ShaderNodeMapRange")
    rr.inputs["To Min"].default_value = 0.2
    rr.inputs["To Max"].default_value = 0.34
    m.link(noise.outputs["Fac"], rr.inputs["Value"])
    m.link(rr.outputs["Result"], m.bsdf.inputs["Roughness"])
    m.set(Metallic=1.0, **{"Base Color": srgb("#a5764a")})
    return m.m


def walnut():
    """Oiled walnut, warm and reddish like FAI's turned tables; the veneer scan's grain, deepened."""
    m = Mat("Walnut")
    tc = m.node("ShaderNodeTexCoord")
    mp = m.node("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / 0.5, 1 / 0.5, 1)
    m.link(tc.outputs["UV"], mp.inputs["Vector"])
    m.coord = mp.outputs["Vector"]
    path = tex_path("black_walnut_veneer_02", "black_walnut_veneer_02_diff_2k.jpg")
    mix = m.tinted(path, "#5c2c14", 2.2, box=False)
    m.gain.inputs[1].default_value = 1.0 / max(0.02, mean_luma(path, 2.2))
    m.link(mix.outputs[2], m.bsdf.inputs["Base Color"])
    rough = m.image(tex_path("black_walnut_veneer_02", "black_walnut_veneer_02_rough_2k.jpg"), color=False, box=False)
    rr = m.node("ShaderNodeMapRange")
    rr.inputs["To Min"].default_value = 0.32
    rr.inputs["To Max"].default_value = 0.5
    m.link(rough.outputs["Color"], rr.inputs["Value"])
    m.link(rr.outputs["Result"], m.bsdf.inputs["Roughness"])
    nm = m.normal(tex_path("black_walnut_veneer_02", "black_walnut_veneer_02_nor_gl_2k.jpg"), 0.5, box=False)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(**{"Coat Weight": 0.35, "Coat Roughness": 0.22})
    return m.m


def leather():
    """Cognac leather (FAI's sofa)."""
    m = Mat("Leather")
    m.mapping(1 / 0.35)
    base = tint_to(m, tex_path("brown_leather", "brown_leather_albedo_2k.jpg"), "#6b3510", 1.1)
    m.link(base.outputs[2], m.bsdf.inputs["Base Color"])
    rough = m.image(tex_path("brown_leather", "brown_leather_rough_2k.jpg"), color=False)
    rr = m.node("ShaderNodeMapRange")
    rr.inputs["To Min"].default_value = 0.46
    rr.inputs["To Max"].default_value = 0.72
    m.link(rough.outputs["Color"], rr.inputs["Value"])
    m.link(rr.outputs["Result"], m.bsdf.inputs["Roughness"])
    nm = m.normal(tex_path("brown_leather", "brown_leather_nor_gl_2k.jpg"), 0.7)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(**{"Coat Weight": 0.08, "Coat Roughness": 0.4})
    return m.m


def thread():
    m = Mat("Thread")
    m.set(Roughness=0.6, **{"Base Color": srgb("#e6d9bf"), "Sheen Weight": 0.4})
    return m.m


def boucle():
    """Cream bouclé (FAI's dining chairs): looped yarn as real relief (displaced, so the silhouette is nubbly
    too), two sizes of loop over a fine fibre texture; darker where the loops crowd."""
    m = Mat("Boucle")
    tc = m.node("ShaderNodeTexCoord")
    warp = m.node("ShaderNodeTexNoise")
    warp.inputs["Scale"].default_value = 70.0
    warp.inputs["Detail"].default_value = 2.0
    m.link(tc.outputs["Object"], warp.inputs["Vector"])
    off = m.node("ShaderNodeVectorMath", operation="MULTIPLY_ADD")
    m.link(warp.outputs["Color"], off.inputs[0])
    off.inputs[1].default_value = (0.004, 0.004, 0.004)
    m.link(tc.outputs["Object"], off.inputs[2])
    loops = []
    for scale in (1 / 0.0068, 1 / 0.0042):
        vor = m.node("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = scale
        m.link(off.outputs["Vector"], vor.inputs["Vector"])
        nub = m.node("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        nub.inputs["From Min"].default_value = 0.0
        nub.inputs["From Max"].default_value = 0.62
        nub.inputs["To Min"].default_value = 1.0
        nub.inputs["To Max"].default_value = 0.0
        m.link(vor.outputs["Distance"], nub.inputs["Value"])
        loops.append(nub)
    h = m.node("ShaderNodeMix", data_type="FLOAT")
    h.inputs["Factor"].default_value = 0.35
    m.link(loops[0].outputs["Result"], h.inputs[2])
    m.link(loops[1].outputs["Result"], h.inputs[3])
    disp = m.node("ShaderNodeDisplacement")
    disp.inputs["Midlevel"].default_value = 0.5
    disp.inputs["Scale"].default_value = 0.0032
    m.link(h.outputs[0], disp.inputs["Height"])
    m.link(disp.outputs["Displacement"], m.out.inputs["Displacement"])
    try:
        m.m.displacement_method = "BOTH"
    except AttributeError:
        m.m.cycles.displacement_method = "BOTH"
    col = m.node("ShaderNodeMix", data_type="RGBA")
    col.inputs[6].default_value = srgb("#a8957a")
    col.inputs[7].default_value = srgb("#efe4cf")
    shade = m.node("ShaderNodeMath", operation="POWER")
    m.link(h.outputs[0], shade.inputs[0])
    shade.inputs[1].default_value = 0.6
    m.link(shade.outputs[0], col.inputs["Factor"])
    m.link(col.outputs[2], m.bsdf.inputs["Base Color"])
    m.mapping(1 / 0.05)
    nm = m.normal(tex_path("wool_boucle", "wool_boucle_nor_gl_2k.jpg"), 0.5)
    m.link(nm.outputs["Normal"], m.bsdf.inputs["Normal"])
    m.set(Roughness=1.0, **{"Specular IOR Level": 0.2, "Sheen Weight": 0.8, "Sheen Roughness": 0.6,
                            "Sheen Tint": srgb("#f4ead8")})
    return m.m


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------
def link_obj(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def cove(mat):
    """The set: a floor sweeping up into the wall (a photographer's cove)."""
    wall_y, r, h, half = 2.0, 0.75, 4.5, 7.0
    prof = [(-7.0 + (wall_y - r + 7.0) * i / 16, 0.0) for i in range(17)]
    prof += [(wall_y - r + r * math.sin(math.pi / 2 * i / 24), r - r * math.cos(math.pi / 2 * i / 24)) for i in range(1, 25)]
    prof += [(wall_y, r + (h - r) * i / 16) for i in range(1, 17)]
    xs = [-half + 2 * half * i / 40 for i in range(41)]
    bm = bmesh.new()
    rows = [[bm.verts.new((x, y, z)) for x in xs] for (y, z) in prof]
    for j in range(len(rows) - 1):
        for i in range(len(xs) - 1):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    me = bpy.data.meshes.new("Cove")
    bm.to_mesh(me)
    obj = link_obj("Cove", me)
    smooth(obj)
    obj.data.materials.append(mat)
    obj.pass_index = IDX_WALL
    return obj


def block(mat, size, loc, rot_z, seg=40):
    """The plinth: honed travertine in plan a long pill, after FAI's oval travertine table."""
    length, depth, height = size
    r = depth / 2
    half = length / 2 - r
    outline = []
    for side, cx, t0 in ((0, half, -math.pi / 2), (1, -half, math.pi / 2)):
        for i in range(seg + 1):
            t = t0 + math.pi * i / seg
            outline.append((cx + r * math.cos(t), r * math.sin(t)))
    bm = bmesh.new()
    bottom = [bm.verts.new((x, y, -height / 2)) for x, y in outline]
    top = [bm.verts.new((x, y, height / 2)) for x, y in outline]
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    bm.faces.new(top)
    bm.faces.new(bottom[::-1])
    bm.normal_update()
    me = bpy.data.meshes.new("Travertine")
    bm.to_mesh(me)
    for p in me.polygons:
        p.use_smooth = abs(p.normal.z) < 0.5
    obj = link_obj("Travertine", me)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    bev = obj.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.005
    bev.segments = 3
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(50)
    obj.data.materials.append(mat)
    obj.pass_index = IDX_OBJECT
    return obj


def lathe(name, profile, segments=96):
    """A turned form from (radius, z) points; UV u along the profile (the grain runs up it), v around."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    length = [0.0]
    for a, b in zip(profile, profile[1:]):
        length.append(length[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    rings = []
    for (r, z) in profile:
        ring = []
        for k in range(segments):
            t = 2 * math.pi * k / segments
            ring.append(bm.verts.new((r * math.cos(t), r * math.sin(t), z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        for k in range(segments):
            k2 = (k + 1) % segments
            f = bm.faces.new((rings[j][k], rings[j][k2], rings[j + 1][k2], rings[j + 1][k]))
            for loop, (jj, kk) in zip(f.loops, ((j, k), (j, k + 1), (j + 1, k + 1), (j + 1, k))):
                loop[uv_layer].uv = (length[jj], kk / segments * 2 * math.pi * 0.16)
    # Flat faces (the top) get the board's long grain across them.
    bm.normal_update()
    for f in bm.faces:
        if abs(f.normal.z) > 0.92:
            for loop in f.loops:
                loop[uv_layer].uv = (loop.vert.co.x + 0.5, loop.vert.co.y + 0.5)
    # The rings of radius 0 (centre of the base and top) collapse to fans.
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = link_obj(name, me)
    smooth(obj)
    return obj


def side_table(mat, loc):
    """A turned walnut side table after FAI's: a flared drum, a sphere, a collar and a thick round top."""

    def line(a, b, n):
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]

    def arc(cx, cz, rx, rz, t0, t1, n):
        return [(cx + rx * math.cos(t0 + (t1 - t0) * i / n), cz + rz * math.sin(t0 + (t1 - t0) * i / n)) for i in range(n)]

    r_waist, bulb_r, bulb_z = 0.062, 0.125, 0.335
    tb = math.acos(r_waist / bulb_r)
    prof = []
    prof += line((0.0, 0.0), (0.148, 0.0), 6)
    prof += arc(0.148, 0.008, 0.008, 0.008, -math.pi / 2, 0, 5)
    prof += line((0.156, 0.008), (0.138, 0.17), 12)
    prof += arc(0.07, 0.17, 0.068, 0.045, 0, math.pi / 2, 10)
    prof += line((0.07, 0.215), (r_waist, bulb_z - bulb_r * math.sin(tb)), 2)
    prof += arc(0.0, bulb_z, bulb_r, bulb_r, -tb, tb, 28)
    prof += line((r_waist, bulb_z + bulb_r * math.sin(tb)), (0.058, 0.452), 2)
    prof += arc(0.058 + 0.037, 0.452, 0.037, 0.028, math.pi, math.pi / 2, 8)
    prof += line((0.095, 0.48), (0.232, 0.483), 6)
    prof += arc(0.232, 0.508, 0.025, 0.025, -math.pi / 2, math.pi / 2, 14)
    prof += line((0.232, 0.533), (0.0, 0.533), 8)
    prof.append((0.0, 0.533))
    obj = lathe("Walnut table", prof)
    obj.location = loc
    obj.data.materials.append(mat)
    obj.pass_index = IDX_OBJECT
    return obj


def collider(obj, thickness=0.004, friction=8.0):
    obj.modifiers.new("Collision", "COLLISION")
    obj.collision.thickness_outer = thickness
    obj.collision.cloth_friction = friction
    obj.collision.damping = 0.6


def cushion(mat, loc, rot_z, size=0.56, n=40, puff=0.012):
    """A velvet pillow: two square panels sewn at a piped seam, filled by cloth pressure.
    Returns the object and its seam (the shared edge ring, in order) for the piping."""
    bm = bmesh.new()
    grid = {}
    ring = []
    for side, z in ((0, puff), (1, -puff)):
        for i in range(n + 1):
            for j in range(n + 1):
                edge = i in (0, n) or j in (0, n)
                key = (i, j) if edge else (i, j, side)
                if key not in grid:
                    x = -size / 2 + size * i / n
                    y = -size / 2 + size * j / n
                    grid[key] = bm.verts.new((x, y, 0.0 if edge else z))
    def vert(i, j, side):
        return grid[(i, j)] if (i in (0, n) or j in (0, n)) else grid[(i, j, side)]
    for side in (0, 1):
        for i in range(n):
            for j in range(n):
                q = [vert(i, j, side), vert(i + 1, j, side), vert(i + 1, j + 1, side), vert(i, j + 1, side)]
                bm.faces.new(q if side == 0 else q[::-1])
    me = bpy.data.meshes.new("Velvet cushion")
    bm.to_mesh(me)
    obj = link_obj("Velvet cushion", me)
    obj.location = loc
    obj.rotation_euler = (0, 0, math.radians(rot_z))
    eps = 1e-6
    seam = [v.index for v in me.vertices if abs(abs(v.co.x) - size / 2) < eps or abs(abs(v.co.y) - size / 2) < eps]
    seam.sort(key=lambda i: math.atan2(me.vertices[i].co.y, me.vertices[i].co.x))
    cl = obj.modifiers.new("Cloth", "CLOTH")
    s = cl.settings
    s.quality = 10
    s.mass = 0.02
    s.air_damping = 3.0
    s.tension_stiffness = 30
    s.compression_stiffness = 30
    s.shear_stiffness = 12
    s.bending_stiffness = 0.6
    s.use_pressure = True
    s.uniform_pressure_force = PILLOW_PRESSURE
    s.pressure_factor = 1.0
    cl.collision_settings.distance_min = 0.004
    cl.collision_settings.collision_quality = 4
    cl.point_cache.frame_start = 1
    cl.point_cache.frame_end = FRAMES
    obj.data.materials.append(mat)
    obj.pass_index = IDX_VELVET
    return obj, [seam]


def runner(mat, origin, ax, ay, top, end_x, width=0.30, y0=0.03, step=0.012, across=20):
    """A cognac leather runner: laid along the plinth, over its round end, down to the floor, where it curls
    toward the viewer. Built in its draped shape (the cloth then lets it settle and buckle where it must);
    rows run along its length (vertex index = row * (across + 1) + column), for the stitching."""
    path = []  # (x, y, z, lateral x, lateral y), in the plinth's frame

    def add(x, y, z, lx=0.0, ly=1.0):
        path.append((x, y, z, lx, ly))

    lift = 0.008
    for i in range(48):
        add(-0.02 + (end_x + 0.02) * i / 48, y0, top + lift)
    rho = 0.025
    cz = top + lift - rho
    for i in range(6):
        a = math.pi / 2 * i / 6
        add(end_x - rho * math.sin(a), y0, cz + rho * math.cos(a))
    xb = end_x - rho
    rho2 = 0.03
    floor_z = 0.006
    for i in range(32):
        add(xb, y0, cz + (floor_z + rho2 - cz) * i / 32)
    for i in range(6):
        a = math.pi / 2 * i / 6
        add(xb - rho2 + rho2 * math.cos(a), y0, floor_z + rho2 - rho2 * math.sin(a))
    x0 = xb - rho2
    R, turn = 0.22, math.radians(38)
    n = 16
    for i in range(n + 1):
        t = turn * i / n
        add(x0 - R * math.sin(t), y0 - R * (1 - math.cos(t)), floor_z, -math.sin(t), math.cos(t))
    # Even spacing along the path.
    pts = [Vector(p[:3]) for p in path]
    lats = [Vector((p[3], p[4], 0.0)) for p in path]
    acc = [0.0]
    for a, b in zip(pts, pts[1:]):
        acc.append(acc[-1] + (b - a).length)
    total = acc[-1]
    segments = int(total / step)
    bm = bmesh.new()
    rows = []
    k = 0
    for i in range(segments + 1):
        s = total * i / segments
        while k < len(acc) - 2 and acc[k + 1] < s:
            k += 1
        t = (s - acc[k]) / max(1e-9, acc[k + 1] - acc[k])
        p = pts[k].lerp(pts[k + 1], t)
        lat = lats[k].lerp(lats[k + 1], t).normalized()
        row = []
        for j in range(across + 1):
            q = p + lat * (-width / 2 + width * j / across)
            w = origin + ax * q.x + ay * q.y + Vector((0, 0, q.z))
            row.append(bm.verts.new(w))
        rows.append(row)
    for i in range(segments):
        for j in range(across):
            bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
    bm.normal_update()
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("Leather")
    bm.to_mesh(me)
    obj = link_obj("Leather", me)
    cl = obj.modifiers.new("Cloth", "CLOTH")
    s = cl.settings
    s.quality = 10
    s.mass = 0.06
    s.tension_stiffness = 50
    s.compression_stiffness = 50
    s.shear_stiffness = 30
    s.bending_stiffness = 1.6
    s.air_damping = 2.0
    cl.collision_settings.distance_min = 0.003
    cl.collision_settings.collision_quality = 4
    cl.point_cache.frame_start = 1
    cl.point_cache.frame_end = FRAMES
    obj.data.materials.append(mat)
    obj.pass_index = IDX_OBJECT
    return obj, segments + 1, across


def freeze(obj):
    """Replaces the object's mesh with its evaluated (simulated) shape and drops the simulation."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    bpy.data.meshes.remove(old)
    return obj


def soften(obj, seams, crease=0.75):
    """Subdivides the settled cushion, keeping its seams firmer than the rest (as piping holds them)."""
    me = obj.data
    pairs = set()
    for ring in seams:
        for a, b in zip(ring, ring[1:] + ring[:1]):
            pairs.add(frozenset((a, b)))
    attr = me.attributes.get("crease_edge") or me.attributes.new("crease_edge", "FLOAT", "EDGE")
    for e in me.edges:
        attr.data[e.index].value = crease if frozenset(e.vertices) in pairs else 0.0
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 2
    sub.render_levels = 2
    smooth(obj)


def piping(obj, seams, mat, radius=0.0055):
    """The piped seams of the cushion, along its settled, subdivided edges (pushed out a little, as cord is)."""
    me = obj.data
    mw = obj.matrix_world
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    sm = ev.to_mesh()
    tree = KDTree(len(sm.vertices))
    for v in sm.vertices:
        tree.insert(v.co, v.index)
    tree.balance()
    curve = bpy.data.curves.new("Piping", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 4
    curve.use_fill_caps = False
    nmat = mw.to_3x3()
    for ring in seams:
        sp = curve.splines.new("NURBS")
        sp.points.add(len(ring) - 1)
        for p, i in zip(sp.points, ring):
            _, j, _ = tree.find(me.vertices[i].co)
            v = sm.vertices[j]
            co = mw @ v.co + (nmat @ v.normal).normalized() * radius * 0.55
            p.co = (co.x, co.y, co.z, 1.0)
        sp.use_cyclic_u = True
        sp.order_u = 3
    ev.to_mesh_clear()
    pip = bpy.data.objects.new("Piping", curve)
    bpy.context.scene.collection.objects.link(pip)
    pip.data.materials.append(mat)
    pip.pass_index = IDX_VELVET
    return pip


def thicken(obj, t):
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = t
    mod.offset = 1.0
    mod.use_even_offset = True
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 2


def stitches(leather_obj, n_rows, across, mat, thickness, inset=0.0065, pitch=0.0068):
    """Saddle stitches along both edges of the leather: short raised dashes on its outer face, one mesh."""
    me = leather_obj.data
    mw = leather_obj.matrix_world
    nmat = mw.to_3x3().inverted().transposed()
    verts = me.vertices
    bm = bmesh.new()
    idx = lambda i, j: i * (across + 1) + j
    P = lambda i, j: mw @ verts[idx(i, j)].co
    N = lambda i, j: (nmat @ verts[idx(i, j)].normal).normalized()
    width = (P(0, across) - P(0, 0)).length
    f0 = inset / width
    for f in (f0, 1 - f0):
        # The stitch line, densely sampled, with the surface normal along it.
        line = []
        for i in range(n_rows - 1):
            for t in (0.0, 0.25, 0.5, 0.75):
                a = P(i, 0).lerp(P(i, across), f)
                b = P(i + 1, 0).lerp(P(i + 1, across), f)
                na = N(i, 0).lerp(N(i, across), f)
                nb = N(i + 1, 0).lerp(N(i + 1, across), f)
                line.append((a.lerp(b, t), na.lerp(nb, t).normalized()))
        acc = 0.0
        for (p0, _), (p1, n1) in zip(line, line[1:]):
            acc += (p1 - p0).length
            if acc < pitch:
                continue
            acc = 0.0
            x = (p1 - p0).normalized()
            z = (n1 - x * n1.dot(x)).normalized()
            y = z.cross(x)
            frame = Matrix((x, y, z)).transposed()
            c = p1 + z * (thickness + 0.0002)
            geom = bmesh.ops.create_cube(bm, size=1.0)
            for v in geom["verts"]:
                v.co = frame @ Vector((v.co.x * pitch * 0.6, v.co.y * 0.0015, v.co.z * 0.0012)) + c
    sme = bpy.data.meshes.new("Stitches")
    bm.to_mesh(sme)
    obj = link_obj("Stitches", sme)
    obj.data.materials.append(mat)
    obj.pass_index = IDX_OBJECT
    return obj


def sphere(name, mat, radius, loc, subdiv=4):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj = link_obj(name, me)
    obj.location = loc
    smooth(obj)
    obj.data.materials.append(mat)
    obj.pass_index = IDX_OBJECT
    return obj


# ---------------------------------------------------------------------------
# Light, camera, render
# ---------------------------------------------------------------------------
def area(name, size, loc, target, energy, color, shape="RECTANGLE"):
    lt = bpy.data.lights.new(name, "AREA")
    lt.shape = shape
    lt.size, lt.size_y = size
    lt.energy = energy
    lt.color = color
    obj = bpy.data.objects.new(name, lt)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    d = Vector(target) - Vector(loc)
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return obj


def camera(loc, target, lens, focus):
    cam = bpy.data.cameras.new("Camera")
    cam.lens = lens
    cam.sensor_width = 36
    cam.dof.use_dof = True
    cam.dof.focus_distance = focus
    cam.dof.aperture_fstop = 4.5
    obj = bpy.data.objects.new("Camera", cam)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    d = Vector(target) - Vector(loc)
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = obj
    return obj


FRAMES = 90

# The composition (metres; the camera looks along +y at the wall).
BLOCK_SIZE = (1.2, 0.5, 0.42)
BLOCK_LOC = (0.05, 0.25, 0.20)
BLOCK_ROT = -7.0
TABLE_LOC = (0.80, 1.0, 0.0)
BALL_R = 0.1
PILLOW_PRESSURE = 6.0
BOUCLE_AT, BOUCLE_R = (-0.33, 0.02), 0.17
KEY = {"size": (1.2, 1.8), "loc": (-3.1, 0.7, 1.75), "target": (0.2, 0.2, 0.4), "power": 320}
RIM_POWER, FILL_POWER, KICK_POWER = 70, 11, 120
WORLD = (0.014, 0.012, 0.010, 1)
CAM = {"loc": (0.15, -3.75, 1.05), "target": (0.15, 0.35, 0.42), "lens": 60, "focus": 4.0}


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, FRAMES

    mats = {
        "plaster": plaster(),
        "travertine": travertine(),
        "velvet": velvet("rest"),
        "bronze": bronze(),
        "walnut": walnut(),
        "leather": leather(),
        "thread": thread(),
        "boucle": boucle(),
    }
    floor = cove(mats["plaster"])
    collider(floor, 0.003, 30.0)
    stone = block(mats["travertine"], BLOCK_SIZE, BLOCK_LOC, BLOCK_ROT)
    collider(stone, 0.003, 40.0)

    # Along the block (its local x), in world space.
    ax = Vector((math.cos(math.radians(BLOCK_ROT)), math.sin(math.radians(BLOCK_ROT)), 0))
    ay = Vector((-ax.y, ax.x, 0))
    c = Vector((BLOCK_LOC[0], BLOCK_LOC[1], 0.0))
    top = BLOCK_SIZE[2]

    # The cushion hangs over the block's right end; the sphere then presses into it.
    cush_loc = c + ax * (BLOCK_SIZE[0] / 2 - 0.25) + Vector((0, 0, top + 0.018))
    cush, seams = cushion(mats["velvet"], cush_loc, BLOCK_ROT + 24)
    ball_xy = c + ax * (BLOCK_SIZE[0] / 2 - 0.27) + ay * (-0.02)
    ball = sphere("Bronze sphere", mats["bronze"], BALL_R, (ball_xy.x, ball_xy.y, top + 0.45), 5)
    collider(ball, 0.003, 4.0)
    ball.keyframe_insert("location", frame=1)
    ball.keyframe_insert("location", frame=30)
    ball.location.z = top + BALL_R + 0.06
    ball.keyframe_insert("location", frame=70)

    # The leather runner over the plinth's left end, down to the floor, curling toward the viewer.
    r_end = BLOCK_SIZE[1] / 2
    end_x = -(BLOCK_SIZE[0] / 2 - r_end) - math.sqrt(r_end ** 2 - 0.03 ** 2)
    lea, n_rows, across = runner(mats["leather"], c, ax, ay, top, end_x)

    for f in range(1, FRAMES + 1):
        scene.frame_set(f)
        if TRACE and f % 10 == 0:
            for o in (cush, lea):
                ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
                zs = [(o.matrix_world @ v.co).z for v in ev.vertices]
                xs = [(o.matrix_world @ v.co).x for v in ev.vertices]
                print("TRACE", f, o.name, round(min(zs), 3), round(max(zs), 3), round(min(xs), 3), round(max(xs), 3))
    freeze(cush)
    freeze(lea)
    for o in (floor, stone, ball):
        o.modifiers.remove(o.modifiers["Collision"])
    soften(cush, seams)
    piping(cush, seams, mats["velvet"])
    stitches(lea, n_rows, across, mats["thread"], 0.0035, inset=0.009, pitch=0.0075)
    thicken(lea, 0.0035)



def dress():
    """What does not take part in the simulation: the turned table, the bouclé sphere, light, camera.
    Rebuilt on --load, so they can be refined without settling the soft pieces again."""
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        if o.type in ("LIGHT", "CAMERA") or o.name in ("Walnut table", "Boucle sphere"):
            bpy.data.objects.remove(o)
    # Fresh materials (so they can be refined on --load too), swapped in by name.
    builders = {"Plaster": plaster, "Travertine": travertine, "Velvet": velvet, "Bronze": bronze,
                "Walnut": walnut, "Leather": leather, "Thread": thread, "Boucle": boucle}
    old = {m.name: m for m in bpy.data.materials}
    for m in old.values():
        m.name = m.name + ".old"
    mats = {name: build_mat() for name, build_mat in builders.items()}
    for o in bpy.data.objects:
        if o.type in ("MESH", "CURVE"):
            for i, m in enumerate(o.data.materials):
                if m and m.name.endswith(".old"):
                    o.data.materials[i] = mats[m.name[:-4].split(".")[0]]
    for m in old.values():
        bpy.data.materials.remove(m)
    side_table(mats["Walnut"], TABLE_LOC)
    # The bouclé sphere rests on the leather, on the plinth's left half (its own soft weight against the bronze).
    ax = Vector((math.cos(math.radians(BLOCK_ROT)), math.sin(math.radians(BLOCK_ROT)), 0))
    ay = Vector((-ax.y, ax.x, 0))
    at = Vector((BLOCK_LOC[0], BLOCK_LOC[1], 0)) + ax * BOUCLE_AT[0] + ay * BOUCLE_AT[1]
    sphere("Boucle sphere", mats["Boucle"], BOUCLE_R, (at.x, at.y, BLOCK_SIZE[2] + 0.0065 + BOUCLE_R - 0.003), 7)

    # Light: a broad soft key raking from the left (it models the forms and falls away across the wall),
    # a strip behind on the right for the pile's edge and the metal's rim, a faint fill from the camera side.
    k = KEY
    area("Key", k["size"], k["loc"], k["target"], k["power"], (1.0, 0.9, 0.8))
    area("Rim", (0.3, 1.6), (2.2, 2.4, 1.3), (0.5, 0.2, 0.5), RIM_POWER, (1.0, 0.95, 0.9))
    area("Fill", (3.0, 2.0), (2.8, -3.2, 0.9), (0.2, 0.3, 0.4), FILL_POWER, (0.92, 0.95, 1.0))
    # A narrow kicker behind the pillow, on the right: it grazes the velvet so the pile shows its sheen
    # (a spot, so it touches nothing else).
    kick = bpy.data.lights.new("Kicker", "SPOT")
    kick.energy = KICK_POWER
    kick.spot_size = math.radians(18)
    kick.spot_blend = 0.6
    kick.shadow_soft_size = 0.08
    kick.color = (1.0, 0.93, 0.84)
    ko = bpy.data.objects.new("Kicker", kick)
    scene.collection.objects.link(ko)
    ko.location = (1.05, 1.45, 0.78)
    d = Vector((0.42, 0.18, 0.5)) - ko.location
    ko.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = WORLD
    scene.world = world
    camera(CAM["loc"], CAM["target"], CAM["lens"], CAM["focus"])


def set_variant(variant):
    if variant == "rest":
        return
    mat = velvet(variant)
    for o in bpy.data.objects:
        if o.pass_index == IDX_VELVET:
            o.data.materials.clear()
            o.data.materials.append(mat)


def render():
    scene = bpy.context.scene
    r = scene.render
    r.engine = "CYCLES"
    r.resolution_x, r.resolution_y = RES
    r.resolution_percentage = 100
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_depth = "16"
    c = scene.cycles
    c.device = "CPU"
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.03
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.max_bounces = 8
    c.diffuse_bounces = 4
    c.glossy_bounces = 4
    c.transmission_bounces = 6
    c.sample_clamp_indirect = 6.0
    c.seed = 7
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.view_settings.exposure = float(opt("--exposure", "0"))
    if REGION:
        x0, x1, y0, y1 = (float(v) for v in REGION.split(","))
        r.use_border = True
        r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0, x1, y0, y1
    if PASSES:
        scene.view_layers[0].use_pass_object_index = True
        scene.use_nodes = True
        tree = scene.node_tree
        for nd in list(tree.nodes):
            tree.nodes.remove(nd)
        rl = tree.nodes.new("CompositorNodeRLayers")
        comp = tree.nodes.new("CompositorNodeComposite")
        tree.links.new(rl.outputs["Image"], comp.inputs["Image"])
        fo = tree.nodes.new("CompositorNodeOutputFile")
        fo.base_path = OUT
        fo.format.file_format = "PNG"
        fo.format.color_mode = "BW"
        fo.format.color_depth = "8"
        fo.file_slots.clear()
        for label, index in (("wall", IDX_WALL), ("velvet", IDX_VELVET)):
            idm = tree.nodes.new("CompositorNodeIDMask")
            idm.index = index
            idm.use_antialiasing = True
            tree.links.new(rl.outputs["IndexOB"], idm.inputs["ID value"])
            fo.file_slots.new(f"{NAME}-{label}-mask")
            tree.links.new(idm.outputs["Alpha"], fo.inputs[f"{NAME}-{label}-mask"])
    scene.frame_set(FRAMES)
    r.filepath = os.path.join(OUT, NAME + ".png")
    bpy.ops.render.render(write_still=True)


# Run as Blender's script (-P); importable by other scripts (the concept previews reuse its materials).
if __name__ == "__main__":
    if LOAD:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(LOAD))
    else:
        build()
        if SAVE:
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(SAVE))
    dress()
    set_variant(VARIANT)
    if not NORENDER:
        render()
