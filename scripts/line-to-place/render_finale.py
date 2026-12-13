"""
Line House: the finale photograph (render only).

The motion study ends on a live three.js view of the house in its materials.
This script renders that same view as a photograph. build_house.py builds the
model in the same Blender session; this script dresses it as a place (light,
sky, garden, interior styling) and looks through the live scene's last camera,
so the image can later take over from the live frame without a cut.

The sun is the one the live scene was baked with: every shadow on the building
falls where it falls in three.js.

Usage (Blender 4.5 LTS, headless, from the repository root):
  blender -b --factory-startup -P scripts/line-to-place/build_house.py \
      -P scripts/line-to-place/render_finale.py -- \
      --tex public/lab/line-to-place/textures --out <dir> \
      [--res 960x600] [--samples 48] [--name finale-preview] [--exposure -0.35] \
      [--save-blend <file>]

For the web, the photograph is rendered larger than any one viewport (an
overscan): from the station the live camera stands at when the photograph
takes over (the place shot fitted to --fit-aspect, 16:10), through a window of
the image plane (--window x0,x1,y0,y1, in tangents of the view) that holds the
frame of every viewport the live scene frames from there. --depth also writes
the distance of every pixel (log scale) for the transition, --vignette 1 leaves
out the vignette node (the overscan is cut to many frames; at its default size
the node leaves a 16:10 frame untouched anyway), and <name>.json records the
station and the window.

Furniture and objects are procedural and illustrative. The garden mixes CC0
Poly Haven plant scans (fetch_assets.py) with procedural olives, clipped
shrubs and feather grass; the only images are those scans and the CC0 material
textures listed in README.md.
"""

import bpy
import bmesh
import glob
import json
import os
import random
import re
import sys
from math import cos, exp, log, pi, radians, sin, sqrt, tan

from mathutils import Matrix, Vector, noise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT = os.path.abspath(opt("--out", "out"))
RES = tuple(int(v) for v in opt("--res", "960x600").split("x"))
SAMPLES = int(opt("--samples", "48"))
NAME = opt("--name", "finale-preview")
LIVE = os.path.abspath(opt("--live", "src/components/experiences/line-to-place/motion/LineToPlaceMotion.tsx"))
TEX = os.path.abspath(opt("--tex", "public/lab/line-to-place/textures"))
TEX_BLENDER = os.path.abspath(opt("--tex-blender", "scripts/line-to-place/textures"))
ASSETS = os.path.abspath(opt("--assets", "scripts/line-to-place/assets"))  # fetch_assets.py

SCENE = bpy.context.scene
META = json.load(open(os.path.join(OUT, "house-meta.json")))  # written by build_house.py
FLOOR = META["datums"]["floor"]
SOFFIT = META["datums"]["soffit"]
GLASS = META["glass"]

COLL = bpy.data.collections.new("finale")
SCENE.collection.children.link(COLL)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def lin(r, g, b):
    """sRGB (as a designer picks it) -> linear (as Cycles shades it)."""
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b))


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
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


def place(me, loc, rot_z=0.0, scale=1.0, coll=None, name=None):
    """An object using `me`; objects sharing a mesh are instanced by Cycles."""
    ob = bpy.data.objects.new(name or me.name, me)
    (coll or COLL).objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (0.0, 0.0, rot_z)
    ob.scale = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
    return ob


def box_mesh(name, x0, x1, y0, y1, z0, z1, mat):
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    return mesh(name, v, f, [mat])


def soft_box(name, dims, loc, mat, bevel=0.02, rot=(0.0, 0.0, 0.0)):
    sx, sy, sz = dims
    ob = place(box_mesh(name, -sx / 2, sx / 2, -sy / 2, sy / 2, 0.0, sz, mat), loc, name=name)
    ob.rotation_euler = rot
    if bevel:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 4
        mod.use_clamp_overlap = True
        mod.harden_normals = True  # flat faces stay flat, the rounded edges shade smoothly
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def lathe(name, profile, mat, segs=40):
    """Revolve (radius, height) pairs, listed from the bottom centre, around z."""
    v, f = [], []
    for r, z in profile:
        for k in range(segs):
            a = 2 * pi * k / segs
            v.append((r * cos(a), r * sin(a), z))
    for i in range(len(profile) - 1):
        for k in range(segs):
            a0, a1 = i * segs + k, i * segs + (k + 1) % segs
            f.append((a0, a1, a1 + segs, a0 + segs))
    return mesh(name, v, f, [mat], smooth=[True] * len(f))


def tube(verts, faces, pts, rads, sides):
    """A tapered tube along a polyline (parallel-transported frame)."""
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


# ---------------------------------------------------------------------------
# Camera: the live scene's last view
# ---------------------------------------------------------------------------
def live_shot():
    """The landscape 'place' shot of the motion study, read from its source."""
    src = open(LIVE, encoding="utf8").read()
    body = re.search(r"place:\s*\{([^}]*)\}", src[src.index("landscape:"):]).group(1)
    return {k: float(v) for k, v in re.findall(r"(\w+):\s*(-?[\d.]+)", body)}


def build_camera(w, h):
    """Mirrors place() in line-motion-scene.ts: a bearing, a tilt and a vertical
    field of view around a target, the framing fitted to the viewport (of aspect
    --fit-aspect, by default the render's), and the rising front (projection
    elements[9]) as a vertical lens shift. --window instead frames a given part
    of the image plane from the same station (an overscan)."""
    s = live_shot()
    az, el = radians(s["az"]), radians(s["el"])
    f = Vector((sin(az) * cos(el), -sin(el), -cos(az) * cos(el)))
    r = Vector((cos(az), 0.0, sin(az)))
    u = r.cross(f).normalized()
    aspect = float(opt("--fit-aspect", str(w / h)))
    mpp = max(s["fitW"] / aspect, s["fitH"])  # metres per frame height
    fov = max(0.3, s["fov"])
    hv = tan(radians(fov) / 2)
    dist = mpp / 2 / hv
    look = Vector((s["tx"], s["ty"], s["tz"])) - r * (s["sx"] * aspect * mpp) - u * (s["sy"] * mpp)
    pos = look - f * dist
    rise = s.get("rise", 0.0)
    x0, x1, y0, y1 = (-hv * w / h, hv * w / h, (rise - 1) * hv, (rise + 1) * hv)
    if opt("--window"):
        x0, x1, y0, y1 = (float(v) for v in opt("--window").split(","))
        hv = (x1 - x0) / 2 / (w / h)  # the image's own aspect decides the height
        yc = (y0 + y1) / 2
        y0, y1 = yc - hv, yc + hv

    def b(v):  # three.js (x, y, z) -> Blender (x, -z, y)
        return Vector((v.x, -v.z, v.y))

    cam = bpy.data.cameras.new("finale")
    cam.sensor_fit = "VERTICAL"
    cam.sensor_height = 24.0
    cam.lens = 12.0 / hv
    cam.shift_x = (x0 + x1) / 2 / (2 * hv)  # vertical fit: shifts are fractions of the frame height
    cam.shift_y = (y0 + y1) / 2 / (2 * hv)
    cam.clip_start = 0.1
    cam.clip_end = 20000.0
    ob = bpy.data.objects.new("cam_finale", cam)
    COLL.objects.link(ob)
    ob.location = b(pos)
    ob.rotation_euler = (b(look) - b(pos)).to_track_quat("-Z", "Y").to_euler()
    SCENE.camera = ob
    SCENE.render.resolution_x, SCENE.render.resolution_y = w, h  # the frame the camera is fitted to
    print(f"[camera] {s} -> pos {tuple(round(c, 3) for c in b(pos))}, lens {cam.lens:.3f} mm, "
          f"shift {cam.shift_x:.4f} {cam.shift_y:.4f}, window {x0:.4f} {x1:.4f} {y0:.4f} {y1:.4f}")
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, NAME + ".json"), "w") as fh:  # for the page: where the photograph was taken
        json.dump({"station": [round(c, 4) for c in pos], "az": s["az"], "el": s["el"], "fitAspect": aspect,
                   "window": [round(v, 5) for v in (x0, x1, y0, y1)], "size": [w, h],
                   "depth": {"file": NAME + "-depth.png", "near": DEPTH_NEAR, "far": DEPTH_FAR}}, fh, indent=1)
    return b(pos)


DEPTH_NEAR, DEPTH_FAR = 3.0, 1000.0  # metres: the log scale of the depth image


# ---------------------------------------------------------------------------
# Light: the live scene's sun, a hazy summer sky
# ---------------------------------------------------------------------------
def setup_light():
    sun = bpy.data.objects["sun"].data
    sun.energy = float(opt("--sun", "4.5"))
    sun.angle = radians(0.6)
    sun.color = (1.0, 0.91, 0.8)  # an afternoon sun, warm against the blue of the shade
    nodes = SCENE.world.node_tree.nodes
    sky = next(n for n in nodes if n.type == "TEX_SKY")
    sky.air_density = float(opt("--air", "1.0"))
    sky.dust_density = float(opt("--dust", "3.5"))
    sky.ozone_density = 1.0
    # The sky as it is seen (by the eye, in the glass) and as it lights: a clear
    # day, where the sun outweighs the sky several times over and shadows have
    # depth (a stronger sky fill reads as an overcast render, not a photograph).
    nt = SCENE.world.node_tree
    bg = next(n for n in nodes if n.type == "BACKGROUND")
    bg.inputs["Strength"].default_value = float(opt("--sky-light", "0.09"))
    seen = nd(nt, "ShaderNodeBackground", {"Color": sky.outputs[0], "Strength": float(opt("--sky-seen", "0.66"))})
    lp = nd(nt, "ShaderNodeLightPath")
    eye = nd(nt, "ShaderNodeMath", {0: lp.outputs["Is Camera Ray"], 1: lp.outputs["Is Glossy Ray"]},
             operation="MAXIMUM")
    mix = nd(nt, "ShaderNodeMixShader", {0: eye.outputs[0], 1: bg.outputs[0], 2: seen.outputs[0]})
    out = next(n for n in nodes if n.type == "OUTPUT_WORLD")
    nt.links.new(mix.outputs[0], out.inputs["Surface"])


# ---------------------------------------------------------------------------
# Materials: the house's, refined for a close photograph; the garden's
# ---------------------------------------------------------------------------
def refine_house_materials():
    # Travertine walls: a slow variation across the stone and the grime of a
    # wall that stands in a garden (darker at its foot).
    m = bpy.data.materials["travertine"]
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    src = bsdf.inputs["Base Color"].links[0].from_socket
    geo = nd(nt, "ShaderNodeNewGeometry")
    macro = nd(nt, "ShaderNodeTexNoise", {"Vector": geo.outputs["Position"], "Scale": 0.35, "Detail": 3.0})
    mr = nd(nt, "ShaderNodeMapRange", {"Value": macro.outputs["Fac"], "From Min": 0.3, "From Max": 0.7,
                                       "To Min": 0.94, "To Max": 1.04})
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": geo.outputs["Position"]})
    foot = nd(nt, "ShaderNodeMapRange", {"Value": sep.outputs["Z"], "From Min": 0.0, "From Max": 0.5,
                                         "To Min": 0.8, "To Max": 1.0}, interpolation_type="SMOOTHSTEP")
    k = nd(nt, "ShaderNodeMath", {0: mr.outputs["Result"], 1: foot.outputs["Result"]}, operation="MULTIPLY")
    sc = nd(nt, "ShaderNodeVectorMath", {0: src, "Scale": k.outputs[0]}, operation="SCALE")
    nt.links.new(sc.outputs[0], bsdf.inputs["Base Color"])

    # Bronze: a hand-finished surface, its sheen uneven.
    m = bpy.data.materials["bronze"]
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    geo = nd(nt, "ShaderNodeNewGeometry")
    nz = nd(nt, "ShaderNodeTexNoise", {"Vector": geo.outputs["Position"], "Scale": 14.0, "Detail": 8.0})
    rough = nd(nt, "ShaderNodeMapRange", {"Value": nz.outputs["Fac"], "From Min": 0.3, "From Max": 0.7,
                                          "To Min": 0.32, "To Max": 0.4})
    nt.links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Base Color"].default_value = (0.26, 0.165, 0.085, 1)  # linear; a shade darker than live: satin, not mirror

    # The roof's edge in a darker bronze, so the plane reads as a fine line.
    edge = m.copy()
    edge.name = "bronze_edge"
    b = next(n for n in edge.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.13, 0.08, 0.042, 1)
    bpy.data.objects["roof"].data.materials[0] = edge

    # Glass: low-iron, the faintest green in its body. The panes are thin boxes
    # and rays are not bent, so seen from inside a pane the Fresnel term would
    # turn into total internal reflection past 41 degrees and mirror the room
    # away: only faces met from outside the pane reflect.
    m = bpy.data.materials["glass"]
    nt = m.node_tree
    tr = next(n for n in nt.nodes if n.type == "BSDF_TRANSPARENT")
    tr.inputs["Color"].default_value = (0.95, 0.975, 0.965, 1)
    fr = next(n for n in nt.nodes if n.type == "FRESNEL")
    fr.inputs["IOR"].default_value = 1.8  # an insulated unit: four faces, read as one
    mix = next(n for n in nt.nodes if n.type == "MIX_SHADER")
    geo = nd(nt, "ShaderNodeNewGeometry")
    outer = nd(nt, "ShaderNodeMath", {0: 1.0, 1: geo.outputs["Backfacing"]}, operation="SUBTRACT")
    k = nd(nt, "ShaderNodeMath", {0: fr.outputs[0], 1: outer.outputs[0]}, operation="MULTIPLY")
    nt.links.new(k.outputs[0], mix.inputs[0])

    # The pendant glows a little more (it is on, though it is day).
    lamp = bpy.data.materials["lamp"]
    b = next(n for n in lamp.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Emission Strength"].default_value = 13.0

    # The walnut ceiling, seen at a grazing angle from below, is oiled and matt:
    # its own colour, not a mirror of the sunlit terrace.
    soffit = bpy.data.materials["walnut"].copy()
    soffit.name = "walnut_soffit"
    b = next(n for n in soffit.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Specular IOR Level"].default_value = 0.18
    for n in soffit.node_tree.nodes:
        if n.type == "MAP_RANGE" and n.outputs["Result"].links and n.outputs["Result"].links[0].to_socket.name == "Roughness":
            n.inputs["To Min"].default_value, n.inputs["To Max"].default_value = 0.62, 0.8
    bpy.data.objects["ceiling"].data.materials[0] = soffit

    # Paving: open joints, as laid outdoors, so the slabs read at a distance;
    # each slab its own shade of the stone; the lowest step dusty from the gravel.
    m = bpy.data.materials["travertine_floor"]
    nt = m.node_tree
    for n in nt.nodes:
        if n.type == "MAP_RANGE" and abs(n.inputs["From Min"].default_value - 0.0015) < 1e-6:
            n.inputs["From Min"].default_value, n.inputs["From Max"].default_value = 0.0025, 0.0055
        if n.type == "MATH" and n.operation == "MULTIPLY_ADD" and abs(n.inputs[1].default_value - 0.09) < 1e-6:
            n.inputs[1].default_value, n.inputs[2].default_value = 0.17, 0.9
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    src = bsdf.inputs["Base Color"].links[0].from_socket
    geo = nd(nt, "ShaderNodeNewGeometry")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": geo.outputs["Position"]})
    dust = nd(nt, "ShaderNodeMapRange", {"Value": sep.outputs["Z"], "From Min": 0.0, "From Max": 0.2,
                                         "To Min": 0.84, "To Max": 1.0}, interpolation_type="SMOOTHSTEP")
    sc = nd(nt, "ShaderNodeVectorMath", {0: src, "Scale": dust.outputs["Result"]}, operation="SCALE")
    nt.links.new(sc.outputs[0], bsdf.inputs["Base Color"])

    # No two panes of a glass wall lie in quite the same plane: each is tilted
    # by a fraction of a degree, so the reflections break from pane to pane.
    m = bpy.data.materials["glass"]
    nt = m.node_tree
    geo = nd(nt, "ShaderNodeNewGeometry")
    wn = nd(nt, "ShaderNodeTexWhiteNoise", {"W": geo.outputs["Random Per Island"]}, noise_dimensions="1D")
    off = nd(nt, "ShaderNodeVectorMath", {0: wn.outputs["Color"], 1: (0.5, 0.5, 0.5)}, operation="SUBTRACT")
    tilt = nd(nt, "ShaderNodeVectorMath", {0: off.outputs[0], "Scale": 0.012}, operation="SCALE")
    nrm = nd(nt, "ShaderNodeVectorMath", {0: geo.outputs["Normal"], 1: tilt.outputs[0]}, operation="ADD")
    unit = nd(nt, "ShaderNodeVectorMath", {0: nrm.outputs[0]}, operation="NORMALIZE")
    for n in list(nt.nodes):
        if n.type in ("BSDF_GLOSSY", "BSDF_ANISOTROPIC", "FRESNEL") and "Normal" in n.inputs:
            nt.links.new(unit.outputs[0], n.inputs["Normal"])


def fill_light():
    """Fill for the room behind the glass, as a photographer would add it: a soft
    warm light under the ceiling, seen only through what it lights."""
    g = GLASS
    lamp = bpy.data.lights.new("fill", "AREA")
    lamp.shape = "RECTANGLE"
    lamp.size, lamp.size_y = g["x1"] - g["x0"] - 1.0, g["y1"] - g["y0"] - 1.0
    lamp.energy = float(opt("--fill", "330"))
    lamp.color = (1.0, 0.86, 0.7)
    ob = bpy.data.objects.new("fill", lamp)
    COLL.objects.link(ob)
    ob.location = ((g["x0"] + g["x1"]) / 2, (g["y0"] + g["y1"]) / 2, SOFFIT - 0.12)
    ob.visible_camera = False
    ob.visible_glossy = False
    ob.visible_transmission = False


def foliage(name, c0, c1, back=None, trans=0.3, rough=0.5, spec=0.3, tip=None, bumpy=0.0):
    """Leaves and blades: a colour per leaf (island), paler backs, translucency;
    `tip` = (height, colour) pales the blades towards their tips."""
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
        mix = nd(nt, "ShaderNodeMix", {0: fz.outputs["Result"], 6: col, 7: (*lin(*tip[1]), 1)}, data_type="RGBA")
        col = mix.outputs[2]
    if back:
        mix = nd(nt, "ShaderNodeMix", {0: geo.outputs["Backfacing"], 6: col, 7: (*lin(*back), 1)}, data_type="RGBA")
        col = mix.outputs[2]
    if bumpy:
        tc = nd(nt, "ShaderNodeTexCoord")
        vor = nd(nt, "ShaderNodeTexVoronoi", {"Vector": tc.outputs["Object"], "Scale": bumpy})
        var = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 3.0, "Detail": 4.0})
        shade = nd(nt, "ShaderNodeMapRange", {"Value": vor.outputs["Distance"], "From Min": 0.0, "From Max": 0.9,
                                              "To Min": 0.55, "To Max": 1.1})
        k = nd(nt, "ShaderNodeMath", {0: shade.outputs["Result"], 1: var.outputs["Fac"]}, operation="MULTIPLY")
        k2 = nd(nt, "ShaderNodeMath", {0: k.outputs[0], 1: 1.6}, operation="MULTIPLY")
        col = nd(nt, "ShaderNodeVectorMath", {0: col, "Scale": k2.outputs[0]}, operation="SCALE").outputs[0]
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": rough, "Specular IOR Level": spec})
    if bumpy:
        bump = nd(nt, "ShaderNodeBump", {"Height": vor.outputs["Distance"], "Strength": 0.7, "Distance": 0.02})
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": col})
    mixs = nd(nt, "ShaderNodeMixShader", {0: trans, 1: bsdf.outputs[0], 2: tr.outputs[0]})
    nt.links.new(mixs.outputs[0], out.inputs["Surface"])
    return m


def plain(name, color, rough=0.5, spec=0.5, bump=0.0, metallic=0.0):
    m, nt, out = new_mat(name)
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (*lin(*color), 1), "Roughness": rough,
                                                "Specular IOR Level": spec, "Metallic": metallic})
    if bump:
        tc = nd(nt, "ShaderNodeTexCoord")
        nz = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 40.0, "Detail": 6.0})
        bp = nd(nt, "ShaderNodeBump", {"Height": nz.outputs["Fac"], "Strength": bump, "Distance": 0.01})
        nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    return m


def bark():
    m, nt, out = new_mat("f_bark")
    tc = nd(nt, "ShaderNodeTexCoord")
    nz = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 9.0, "Detail": 10.0, "Distortion": 0.8})
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": nz.outputs["Fac"]})
    e = ramp.color_ramp.elements
    e[0].position, e[1].position = 0.35, 0.7
    e[0].color, e[1].color = (*lin(0.24, 0.22, 0.19), 1), (*lin(0.52, 0.49, 0.44), 1)
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": ramp.outputs["Color"], "Roughness": 0.85,
                                                "Specular IOR Level": 0.3})
    bp = nd(nt, "ShaderNodeBump", {"Height": nz.outputs["Fac"], "Strength": 0.8, "Distance": 0.02})
    nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    return m


def ground_material(cam):
    """Limestone gravel around the house, coarse enough to read as stone; west of
    the house and beyond the garden, the dry meadow of the olive grove; towards
    the horizon, the air."""
    m, nt, out = new_mat("f_ground")
    tc = nd(nt, "ShaderNodeTexCoord")
    pos = tc.outputs["Object"]  # identity transform: world metres
    uv = nd(nt, "ShaderNodeVectorMath", {0: pos, 1: (1 / 1.35, 1 / 1.35, 1.0)}, operation="MULTIPLY")
    img = nd(nt, "ShaderNodeTexImage", {"Vector": uv.outputs[0]})
    img.image = image("gravel_color.jpg")
    gam = nd(nt, "ShaderNodeGamma", {"Color": img.outputs["Color"], "Gamma": 0.74})
    hs = nd(nt, "ShaderNodeHueSaturation", {"Color": gam.outputs[0], "Saturation": 0.32})
    grav = nd(nt, "ShaderNodeVectorMath", {0: hs.outputs[0], 1: (1.0, 0.95, 0.86)}, operation="MULTIPLY")

    # Dry meadow: two scales of variation, from scrubby olive-brown to straw.
    n1 = nd(nt, "ShaderNodeTexNoise", {"Vector": pos, "Scale": 0.09, "Detail": 5.0})
    n2 = nd(nt, "ShaderNodeTexNoise", {"Vector": pos, "Scale": 2.5, "Detail": 8.0})
    mixn = nd(nt, "ShaderNodeMix", {0: 0.35, 2: n1.outputs["Fac"], 3: n2.outputs["Fac"]}, data_type="FLOAT")
    ramp = nd(nt, "ShaderNodeValToRGB", {"Fac": mixn.outputs[0]})
    e = ramp.color_ramp.elements
    e[0].position, e[1].position = 0.3, 0.7
    e[0].color, e[1].color = (*lin(0.34, 0.33, 0.21), 1), (*lin(0.74, 0.65, 0.46), 1)
    mid = e.new(0.5)
    mid.color = (*lin(0.55, 0.51, 0.34), 1)

    # The gravel garden: a rounded box around the house, its edge broken by
    # noise; it stops short of the old trees, which stand in the meadow.
    c = nd(nt, "ShaderNodeVectorMath", {0: pos, 1: (41.0, -8.0, 0.0)}, operation="SUBTRACT")
    a = nd(nt, "ShaderNodeVectorMath", {0: c.outputs[0]}, operation="ABSOLUTE")
    q = nd(nt, "ShaderNodeVectorMath", {0: a.outputs[0], 1: (27.0, 16.5, 0.0)}, operation="SUBTRACT")
    qm = nd(nt, "ShaderNodeVectorMath", {0: q.outputs[0], 1: (0.0, 0.0, 0.0)}, operation="MAXIMUM")
    d = nd(nt, "ShaderNodeVectorMath", {0: qm.outputs[0]}, operation="LENGTH")
    sq = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": q.outputs[0]})
    qmax = nd(nt, "ShaderNodeMath", {0: sq.outputs["X"], 1: sq.outputs["Y"]}, operation="MAXIMUM")
    inside = nd(nt, "ShaderNodeMath", {0: qmax.outputs[0], 1: 0.0}, operation="MINIMUM")
    sd = nd(nt, "ShaderNodeMath", {0: d.outputs["Value"], 1: inside.outputs[0]}, operation="ADD")
    edge = nd(nt, "ShaderNodeTexNoise", {"Vector": pos, "Scale": 0.12, "Detail": 3.0})
    jit = nd(nt, "ShaderNodeMath", {0: edge.outputs["Fac"], 1: 10.0, 2: -5.0}, operation="MULTIPLY_ADD")
    dd = nd(nt, "ShaderNodeMath", {0: sd.outputs[0], 1: jit.outputs[0]}, operation="ADD")
    garden = nd(nt, "ShaderNodeMapRange", {"Value": dd.outputs[0], "From Min": 0.0, "From Max": 3.0},
                interpolation_type="SMOOTHSTEP")
    surf = nd(nt, "ShaderNodeMix", {0: garden.outputs["Result"], 6: grav.outputs[0], 7: ramp.outputs["Color"]},
              data_type="RGBA")

    nmap_img = nd(nt, "ShaderNodeTexImage", {"Vector": uv.outputs[0]})
    nmap_img.image = image("gravel_normal.jpg", non_color=True)
    nmap = nd(nt, "ShaderNodeNormalMap", {"Color": nmap_img.outputs["Color"], "Strength": 0.95}, uv_map="UVMap")
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": surf.outputs[2], "Roughness": 0.92,
                                                "Specular IOR Level": 0.3, "Normal": nmap.outputs["Normal"]})

    # Air: the far ground dissolves into the haze of the horizon.
    geo = nd(nt, "ShaderNodeNewGeometry")
    rel = nd(nt, "ShaderNodeVectorMath", {0: geo.outputs["Position"], 1: tuple(cam)}, operation="SUBTRACT")
    ln = nd(nt, "ShaderNodeVectorMath", {0: rel.outputs[0]}, operation="LENGTH")
    far = nd(nt, "ShaderNodeMath", {0: ln.outputs["Value"], 1: -90.0}, operation="ADD")
    far0 = nd(nt, "ShaderNodeMath", {0: far.outputs[0], 1: 0.0}, operation="MAXIMUM")
    ex = nd(nt, "ShaderNodeMath", {0: far0.outputs[0], 1: -1.0 / 900.0}, operation="MULTIPLY")
    ee = nd(nt, "ShaderNodeMath", {0: ex.outputs[0]}, operation="EXPONENT")
    haze = nd(nt, "ShaderNodeMath", {0: 1.0, 1: ee.outputs[0]}, operation="SUBTRACT")
    air = nd(nt, "ShaderNodeEmission", {"Color": (*HAZE, 1), "Strength": float(opt("--haze", "1.0"))})
    mix = nd(nt, "ShaderNodeMixShader", {0: haze.outputs[0], 1: bsdf.outputs[0], 2: air.outputs[0]})
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


HAZE = lin(0.86, 0.87, 0.88)


# ---------------------------------------------------------------------------
# Plants (procedural)
# ---------------------------------------------------------------------------
def olive_tree(name, seed, height, leaves, mats, stems=None, leaf_scale=1.0):
    """An olive: a short, forked, leaning trunk; scaffold limbs spreading from
    it; branches reaching outwards; leafy twigs making a broad, open dome of
    small silver-backed leaves."""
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
        lean = rng.uniform(0.2, 0.5) if nst > 1 else rng.uniform(0.05, 0.2)
        d = Vector((cos(a) * lean, sin(a) * lean, 1.0)).normalized()
        r_trunk = 0.17 * s / sqrt(nst)
        tp, tr, _ = limb(Vector((cos(a) * 0.06 * s, sin(a) * 0.06 * s, -0.05)), d,
                         rng.uniform(1.0, 1.5) * s, r_trunk, r_trunk * 0.7, 0.16)
        nsc = rng.choice((3, 3, 4))
        for j in range(nsc):
            b = a + 2 * pi * j / nsc + rng.uniform(-0.5, 0.5)
            spread = rng.uniform(0.55, 1.0)
            d1 = Vector((cos(b) * spread, sin(b) * spread, 1.0)).normalized()
            sp, sr, sd = limb(tp[-1], d1, rng.uniform(1.5, 2.1) * s, tr[-1] * 0.75, tr[-1] * 0.3, 0.2)
            for i in range(int(len(sp) * 0.25), len(sp)):
                if rng.random() < 0.15:
                    continue
                o = outward(sp[i])
                d2 = (o * rng.uniform(0.7, 1.1) + Vector((0, 0, rng.uniform(0.1, 0.8))) + sd * 0.3).normalized()
                bp, br, bd = limb(sp[i], d2, rng.uniform(0.7, 1.3) * s, max(sr[i] * 0.55, 0.012 * s), 0.006 * s, 0.32)
                twigs.extend(bp[int(len(bp) * 0.15):])
                for t in range(2):  # twigs off the outer half of each branch
                    q = bp[rng.randint(len(bp) // 2, len(bp) - 1)]
                    d3 = (bd + Vector((rng.gauss(0, 0.8), rng.gauss(0, 0.8), rng.gauss(0.1, 0.5)))).normalized()
                    tw, _, _ = limb(q, d3, rng.uniform(0.35, 0.6) * s, 0.008 * s, 0.004 * s, 0.4)
                    twigs.extend(tw[1:])
            twigs.extend(sp[len(sp) // 2:])

    # Leaves in sprays around the twigs.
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
            L, W = rng.uniform(0.06, 0.09) * leaf_scale, rng.uniform(0.012, 0.018) * leaf_scale
            i = len(bv) + len(lv)
            lv += [c, c + ld * (L * 0.4) + sd * (W / 2), c + ld * L, c + ld * (L * 0.4) - sd * (W / 2)]
            lf.append((i, i + 1, i + 2, i + 3))
    me = mesh(name, bv + lv, bf + lf, mats, mat_index=[0] * len(bf) + [1] * len(lf),
              smooth=[True] * len(bf) + [False] * len(lf))
    return me


def load_asset(aid, colour="diff"):
    """A Poly Haven scan (fetch_assets.py) -> its variants as meshes, sorted by
    name, each standing on the origin at the foot of its stem, in metres.
    colour="dry_diff" swaps in the scan's dried colour map."""
    path = next(iter(sorted(glob.glob(os.path.join(ASSETS, aid, "*.gltf")))), None)
    if not path:
        raise FileNotFoundError(f"{aid}: run scripts/line-to-place/fetch_assets.py first")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    tex = os.path.join(ASSETS, aid, "textures")

    def first(pattern):
        hits = sorted(glob.glob(os.path.join(tex, pattern)))
        return bpy.data.images.load(hits[0], check_existing=True) if hits else None

    # The glTF's JPEG colour maps carry no alpha: cut the leaves and blades out
    # with the scan's own alpha map (per part, else one for the whole atlas).
    for m in {s.material for o in new if o.type == "MESH" for s in o.material_slots if s.material}:
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        cimg = b.inputs["Base Color"].links[0].from_node if b.inputs["Base Color"].is_linked else None
        if colour != "diff" and cimg is not None and cimg.type == "TEX_IMAGE":
            cimg.image = first(f"{aid}_{colour}_*.jpg") or cimg.image
        if not b.inputs["Alpha"].is_linked:
            continue
        part = m.name[len(aid) + 1:] if m.name.startswith(aid + "_") else ""
        img = (first(f"{aid}_{part}_alpha_*.jpg") if part else None) or first(f"{aid}_alpha_*.jpg")
        if img is None:
            print(f"[asset] {aid}/{m.name}: no alpha map, left opaque")
            continue
        img.colorspace_settings.name = "Non-Color"
        nt = m.node_tree
        an = nt.nodes.new("ShaderNodeTexImage")
        an.image = img
        if cimg is not None and cimg.type == "TEX_IMAGE" and cimg.inputs["Vector"].is_linked:
            nt.links.new(cimg.inputs["Vector"].links[0].from_socket, an.inputs["Vector"])
        nt.links.new(an.outputs["Color"], b.inputs["Alpha"])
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
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data is not None and data.users == 0 and isinstance(data, bpy.types.Mesh):
            bpy.data.meshes.remove(data)
    print(f"[asset] {aid}: " + ", ".join(f"{k} h{max(v.co.z for v in out[k].vertices):.2f}" for k in sorted(out)))
    return [out[k] for k in sorted(out)]


def regrade(meshes, match="", hue=0.5, sat=1.0, val=1.0, tint=None, translucent=0.0):
    """Grade a scan's colour in place (hue 0.5 leaves it) and let light through
    leaves and blades: translucency, kept inside the cut-out of the alpha."""
    mats = {m for me in meshes for m in me.materials if m and match in m.name}
    for m in mats:
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        bc = b.inputs["Base Color"]
        if not bc.is_linked:
            continue
        hsv = nd(nt, "ShaderNodeHueSaturation", {"Color": bc.links[0].from_socket, "Hue": hue,
                                                 "Saturation": sat, "Value": val})
        col = hsv.outputs[0]
        if tint:
            col = nd(nt, "ShaderNodeMix", {0: 1.0, 6: col, 7: (*tint, 1)}, data_type="RGBA",
                     blend_type="MULTIPLY").outputs[2]
        nt.links.new(col, bc)
        if translucent:
            al = b.inputs["Alpha"]
            cut = al.links[0].from_socket if al.is_linked else None
            if cut:
                nt.links.remove(al.links[0])
                al.default_value = 1.0
            tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": col})
            surf = nd(nt, "ShaderNodeMixShader", {0: translucent, 1: b.outputs[0], 2: tr.outputs[0]}).outputs[0]
            if cut:
                tp = nd(nt, "ShaderNodeBsdfTransparent")
                surf = nd(nt, "ShaderNodeMixShader", {0: cut, 1: tp.outputs[0], 2: surf}).outputs[0]
            nt.links.new(surf, out.inputs["Surface"])


def clipped_shrub(name, seed, radius, mats, squash=0.78, leaf=0.034, width=(0.35, 0.5), spikes=0):
    """A clipped evergreen (santolina, rosemary, myrtle): a lumpy, cloud-pruned
    dome of small leaves over a dark core, sunk a little where it meets the
    ground. `spikes` raises flower stems above it (lavender).
    mats: [core, leaf] or [core, leaf, stem, flower]."""
    rng = random.Random(seed)
    off = Vector((seed * 1.37, seed * 2.11, seed * 0.73))

    def shape(d):
        k = 1.0 + 0.11 * noise.noise(d * 1.7 + off) + 0.045 * noise.noise(d * 4.3 + off)
        return Vector((d.x * radius * k, d.y * radius * k, d.z * radius * squash * k))

    def direction(zmin):
        while True:
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
            if d.length > 1e-6:
                d.normalize()
                if d.z >= zmin:
                    return d

    sink = radius * squash * 0.3
    v, f, mi = [], [], []
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    for vert in bm.verts:
        p = shape(vert.co.normalized()) * 0.9
        v.append((p.x, p.y, max(p.z, -sink) + sink))
    for face in bm.faces:
        f.append(tuple(x.index for x in face.verts))
        mi.append(0)
    bm.free()
    cover = (0.034 * 0.425) / (leaf * (width[0] + width[1]) / 2)  # same leaf cover for any leaf
    for _ in range(int(5200 * cover * (radius / 0.4) ** 2)):
        d = direction(-0.3)
        u = rng.random()  # most leaves at the clipped face, a few sprigs grown past it
        p = shape(d) * (1.0 + 0.11 * rng.random() if u < 0.07 else 1.0 - 0.08 * u ** 2)
        if p.z < -sink + 0.01:
            continue
        n = (d + Vector((rng.gauss(0, 0.4), rng.gauss(0, 0.4), rng.gauss(0, 0.4)))).normalized()
        t0 = n.orthogonal().normalized()
        a = rng.uniform(0, 2 * pi)
        tt = t0 * cos(a) + n.cross(t0) * sin(a)
        bb = n.cross(tt)
        L = leaf * rng.uniform(0.7, 1.25)
        W = L * rng.uniform(*width)
        c = p + Vector((0.0, 0.0, sink))
        i = len(v)
        v += [tuple(c - tt * (L / 2)), tuple(c - bb * (W / 2)), tuple(c + tt * (L / 2)), tuple(c + bb * (W / 2))]
        f.append((i, i + 1, i + 2, i + 3))
        mi.append(1)
    for _ in range(spikes):
        d = direction(0.3)
        p = shape(d) + Vector((0.0, 0.0, sink))
        up = (d * 0.3 + Vector((rng.gauss(0, 0.12), rng.gauss(0, 0.12), 1.0))).normalized()
        h, sp = rng.uniform(0.12, 0.22), rng.uniform(0.05, 0.09)
        q, r = p + up * h, p + up * (h + sp)
        for k, (a0, a1, w, m) in enumerate(((p, q, 0.004, 2), (q, r, 0.013, 3), (q, r, 0.013, 3))):
            ang = rng.uniform(0, pi) + k * pi / 2
            s = Vector((cos(ang), sin(ang), 0.0)) * (w / 2)
            i = len(v)
            v += [tuple(a0 - s), tuple(a0 + s), tuple(a1 + s), tuple(a1 - s)]
            f.append((i, i + 1, i + 2, i + 3))
            mi.append(m)
    me = mesh(name, v, f, mats, mat_index=mi, smooth=[False] * len(f))
    me["radius"] = radius
    return me


def feather_grass(name, seed, height, mat, blades=520, wind=(0.3, 0.12)):
    """A clump of feather grass (Stipa tenuissima-like): hair-fine blades
    fountaining from a tight base, arching over and leaning a little with the
    wind; each widens into a feathery head, blonde (the material's tip)."""
    rng = random.Random(seed)
    lean = Vector((wind[0], wind[1], 0.0))
    v, f = [], []
    for _ in range(blades):
        a = rng.uniform(0, 2 * pi)
        out, side = Vector((cos(a), sin(a), 0.0)), Vector((-sin(a), cos(a), 0.0))
        p = Vector((rng.gauss(0, 0.02), rng.gauss(0, 0.02), 0.0))
        tilt, bend = rng.uniform(0.1, 0.8), rng.uniform(0.6, 1.6)
        ds = height * rng.uniform(0.75, 1.2) / 7
        for k in range(8):
            s = k / 7
            w = 0.0007 + (0.0022 * sin(pi * (s - 0.45) / 0.55) if s > 0.45 else 0.0)  # the head
            i = len(v)
            v += [tuple(p - side * w), tuple(p + side * w)]
            if k:
                f.append((i - 2, i - 1, i + 1, i))
            th = tilt + bend * s * s  # from upright at the base to arching over at the tip
            p = p + (out * sin(th) + Vector((0.0, 0.0, cos(th))) + lean * s).normalized() * ds
    return mesh(name, v, f, [mat], smooth=[False] * len(f))


def stepping_path(x, ys, rng, size=(1.2, 0.6), top=0.03):
    """Slabs of the house's own travertine, on the paving's module, laid in the
    gravel from the foot of the steps out into the garden."""
    m = bpy.data.materials["travertine_floor"]
    sx, sy = size
    for k, y in enumerate(ys):
        me = box_mesh(f"slab_{k}", -sx / 2, sx / 2, -sy / 2, sy / 2, -0.06, top, m)
        uvl = me.uv_layers.new(name="UVMap")
        cu, cv = rng.randint(0, 9) * sx + 0.0005, rng.randint(0, 9) * sy + 0.0005  # each its own piece of stone
        for loop in me.loops:
            co = me.vertices[loop.vertex_index].co
            uvl.data[loop.index].uv = (co.x + sx / 2 + cu, co.y + sy / 2 + cv)
        place(me, (x + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.02, 0.02), 0.0), rng.uniform(-0.02, 0.02),
              name="slab")


def scatter(cx, cy, ax, ay, spacing, rng, keep=lambda x, y: True):
    """Points in an ellipse, no two closer than `spacing` (dart throwing)."""
    pts, tries = [], int(ax * ay * 12 / (spacing * spacing)) + 20
    for _ in range(tries):
        u, v = rng.uniform(-1, 1), rng.uniform(-1, 1)
        if u * u + v * v > 1:
            continue
        x, y = cx + u * ax, cy + v * ay
        if keep(x, y) and all((x - px) ** 2 + (y - py) ** 2 > spacing ** 2 for px, py in pts):
            pts.append((x, y))
    return pts


def garden_sdf(x, y):
    qx, qy = abs(x - 30.0) - 38.0, abs(y + 8.0) - 16.5
    return sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2) + min(max(qx, qy), 0)


def trim_to_unseen(ob, margin=0.03):
    """Remove whatever of an object the camera would see (with a margin): a tree
    held just out of the picture, as a photographer would hold back a branch."""
    from bpy_extras.object_utils import world_to_camera_view
    bpy.context.view_layer.update()
    cam, mw = SCENE.camera, ob.matrix_world
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    seen = []
    for f in bm.faces:
        x, y, z = world_to_camera_view(SCENE, cam, mw @ f.calc_center_median())
        if z > 0 and -margin < x < 1 + margin and -margin < y < 1 + margin:
            seen.append(f)
    bmesh.ops.delete(bm, geom=seen, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    print(f"[trim] {ob.name}: {len(seen)} faces in view removed")


def build_garden(cam):
    rng = random.Random(5)
    leaf = foliage("f_olive_leaf", (0.30, 0.34, 0.25), (0.42, 0.45, 0.34), back=(0.62, 0.64, 0.56),
                   trans=0.2, rough=0.45, spec=0.4)
    bk = bark()

    # Outdoors the leaves are drawn half as large again: the crowns cast real shade.
    olives = [olive_tree(f"olive_{i}", 100 + i, h, n, [bk, leaf], leaf_scale=1.5)
              for i, (h, n) in enumerate(((4.6, 60000), (5.2, 70000), (4.0, 52000)))]

    # The grove: olive trees in rows, east-west with the house, beyond the garden.
    n = 0
    for gx in range(-16, 12):
        for gy in range(-16, 9):
            x = gx * 7.0 + rng.uniform(-0.8, 0.8)
            y = gy * 6.5 - 2.0 + rng.uniform(-0.7, 0.7)
            if garden_sdf(x, y) < 4.0 or rng.random() < 0.12:
                continue
            if x > -8 and y > -24:  # behind the house: never seen
                continue
            place(rng.choice(olives), (x, y, 0.0), rng.uniform(0, 2 * pi), rng.uniform(0.85, 1.2), name="grove")
            n += 1

    # Old trees at the end of the roof, where its line and the steps lead the
    # eye: seen under the roof and through the glass room (a scan, its leaves
    # graded to the grey-green of olive).
    tree = load_asset("island_tree_02")
    regrade(tree, "leaves", hue=0.49, sat=0.5, val=1.1, tint=lin(0.9, 0.95, 0.88), translucent=0.22)
    regrade(tree, "branches", sat=0.75)
    for (x, y, s) in ((8.0, -5.6, 1.75), (2.2, -9.4, 1.55), (4.6, -3.4, 1.3)):
        place(tree[0], (x, y, 0.0), rng.uniform(0, 2 * pi), s, name="old_tree")

    # Two old olives stand behind the photographer, out of the frame: only their
    # shade enters it, dappling the steps; the grass to the west stays in the sun.
    for (x, y, s) in ((32.2, -27.3, 2.2), (36.5, -28.5, 1.9)):
        ob = place(olives[1].copy(), (x, y, 0.0), rng.uniform(0, 2 * pi), s, name="shade_olive")
        trim_to_unseen(ob)

    # The garden, planted as a landscape architect would plant a dry
    # Mediterranean garden: clipped evergreen mounds in a range of greys and
    # greens (santolina, rosemary, myrtle, one lavender) give it its structure;
    # fine grasses dried to straw drift between them; gravel shows between the
    # groups. Stepping stones of the house's travertine, on the axis of the dining
    # table, cross it to the steps. Grasses, flowers, shrubs and stone are scans.
    rng = random.Random(23)
    grass = load_asset("grass_medium_02", "dry_diff")
    tufts = [m for m in load_asset("grass_medium_01", "dry_diff") if "_large_" in m.name or "_tall_" in m.name]
    rooibos = load_asset("wild_rooibos_bush")
    flowers = load_asset("flower_heliophila")
    searsia = load_asset("searsia_lucida")
    othonna = load_asset("othonna_cerarioides")
    stone = load_asset("namaqualand_boulder_05")[0]
    regrade(grass + tufts, sat=0.9, val=1.35, translucent=0.3)  # pale straw, even in the shade
    regrade(rooibos, sat=0.8, val=1.7, translucent=0.15)
    regrade(flowers, translucent=0.25)
    regrade(searsia, "leaves", sat=0.7, val=0.95, translucent=0.18)
    regrade(othonna, "leaves", sat=0.75, translucent=0.12)
    regrade([stone], sat=0.65)

    core = plain("f_shrub_core", (0.08, 0.085, 0.065), rough=0.9, spec=0.2)
    santolina = [plain("f_santolina_core", (0.26, 0.26, 0.21), rough=0.9, spec=0.2), foliage("f_santolina", (0.60, 0.62, 0.53), (0.73, 0.74, 0.63), back=(0.78, 0.79, 0.71),
                               trans=0.15, rough=0.65, spec=0.25)]
    rosemary = [plain("f_rosemary_core", (0.13, 0.13, 0.1), rough=0.9, spec=0.2), foliage("f_rosemary", (0.36, 0.40, 0.31), (0.49, 0.53, 0.42), back=(0.6, 0.63, 0.53),
                              trans=0.15, rough=0.6, spec=0.3)]
    myrtle = [core, foliage("f_myrtle", (0.2, 0.24, 0.14), (0.31, 0.36, 0.22), back=(0.42, 0.46, 0.32),
                            trans=0.12, rough=0.35, spec=0.5)]
    lavender = [core, foliage("f_lavender", (0.44, 0.48, 0.40), (0.54, 0.57, 0.48), back=(0.6, 0.62, 0.55),
                              trans=0.15, rough=0.65, spec=0.25),
                plain("f_lavender_stem", (0.46, 0.49, 0.38), rough=0.7, spec=0.3),
                foliage("f_lavender_flower", (0.42, 0.38, 0.55), (0.52, 0.47, 0.64), trans=0.2, rough=0.7, spec=0.2)]
    mounds = {
        "santolina": [clipped_shrub("santolina_a", 1, 0.3, santolina, leaf=0.013),
                      clipped_shrub("santolina_b", 2, 0.38, santolina, leaf=0.013)],
        "rosemary": [clipped_shrub("rosemary_a", 3, 0.36, rosemary, width=(0.2, 0.3)),
                     clipped_shrub("rosemary_b", 4, 0.46, rosemary, width=(0.2, 0.3))],
        "myrtle": [clipped_shrub("myrtle_a", 5, 0.42, myrtle, leaf=0.03),
                   clipped_shrub("myrtle_b", 6, 0.55, myrtle, leaf=0.03)],
        "lavender": [clipped_shrub("lavender", 7, 0.3, lavender, squash=0.85, width=(0.15, 0.25), spikes=260)],
    }
    taken = []  # (x, y, r) of mounds, stone and trunks: the grasses grow round them

    def plant(me, x, y, s, name):
        place(me, (x, y, 0.0), rng.uniform(0, 2 * pi), s, name=name)

    def mound(kind, i, x, y, s=1.0):
        me = mounds[kind][i]
        plant(me, x, y, s, kind)
        taken.append((x, y, s * me["radius"]))

    def free(x, y):
        return all((x - tx) ** 2 + (y - ty) ** 2 > (r + 0.04) ** 2 for tx, ty, r in taken)

    def drift(cx, cy, ax, ay, spacing, keep=lambda x, y: True, shrubs=0.1, blooms=0.07, low=0.25, big=(1.9, 2.6),
              fine=None):
        for x, y in scatter(cx, cy, ax, ay, spacing, rng, lambda x, y: keep(x, y) and free(x, y)):
            r = rng.random()
            if fine and r >= shrubs + blooms + low:
                plant(rng.choice(fine), x, y, rng.uniform(0.75, 1.2), "feather_grass")
            elif r < shrubs:
                plant(rng.choice(rooibos), x, y, rng.uniform(1.1, 1.6), "rooibos")
            elif r < shrubs + blooms:
                plant(rng.choice(flowers), x, y, rng.uniform(0.9, 1.3), "flowers")
            elif r < shrubs + blooms + low:
                plant(rng.choice(tufts), x, y, rng.uniform(1.6, 2.2), "tuft")
            else:  # mostly the fuller tufts
                plant(grass[min(4, int(len(grass) * rng.random() ** 0.5))], x, y, rng.uniform(*big), "grass")

    # The foreground bed, below the steps. A clean band of gravel along their
    # foot; then the planting, darkest at the edge of the picture and silver
    # towards the path, the stone set by the path, the grasses in between.
    PATH = 36.0
    stepping_path(PATH, (-16.8, -17.6, -18.4, -19.2), rng)
    for kind, i, x, y, s in (("myrtle", 1, 29.3, -17.6, 1.0), ("rosemary", 1, 31.2, -17.45, 0.95),
                             ("lavender", 0, 33.0, -17.5, 1.0), ("santolina", 1, 34.3, -17.4, 0.85),
                             ("rosemary", 0, 34.6, -19.15, 1.0), ("santolina", 0, 37.3, -17.85, 0.95)):
        mound(kind, i, x, y, s)
    place(stone, (34.45, -18.35, -0.2), 0.35, 0.8, name="stone")
    taken.append((34.45, -18.35, 0.36))

    bed = lambda x, y: y < -17.1 and abs(x - PATH) > 0.8
    stipa_m = foliage("f_feather_grass", (0.55, 0.53, 0.37), (0.68, 0.64, 0.46), trans=0.45, rough=0.55, spec=0.3,
                      tip=(0.42, (0.93, 0.86, 0.68)))
    stipa = [feather_grass(f"feather_grass_{k}", 40 + k, h, stipa_m) for k, h in enumerate((0.4, 0.48, 0.55, 0.62))]
    # Drifts of feather grass round the mounds and the stone, gravel between them.
    for cx, cy, ax, ay in ((30.6, -17.75, 0.9, 0.45), (33.0, -18.2, 0.45, 0.35), (34.95, -17.65, 0.25, 0.3),
                           (34.0, -19.2, 0.5, 0.25), (38.3, -17.55, 1.0, 0.35)):
        drift(cx, cy, ax, ay, 0.3, bed, shrubs=0.0, blooms=0.0, low=0.1, big=(1.6, 2.2), fine=stipa)

    # The old trees stand in the garden's planting, which loosens into the
    # meadow of the grove beyond.
    trunks = ((8.0, -5.6), (2.2, -9.4), (4.6, -3.4))
    taken += [(x, y, 0.6) for x, y in trunks]
    for kind, i, x, y, s in (("myrtle", 1, 10.4, -8.6, 1.3), ("rosemary", 1, 9.3, -10.5, 1.2),
                             ("santolina", 1, 6.3, -7.9, 1.2), ("myrtle", 0, 3.4, -6.3, 1.4),
                             ("rosemary", 0, 10.9, -3.6, 1.3), ("santolina", 0, 7.1, -2.3, 1.3)):
        mound(kind, i, x, y, s)
    drift(7.5, -12.5, 5.0, 2.2, 0.4)
    drift(2.0, -7.0, 2.5, 3.0, 0.4)
    drift(8.5, -4.2, 2.6, 1.5, 0.4)
    for (x, y, s, k) in ((11.0, -13.8, 1.1, 0), (8.6, -14.6, 1.0, 1), (5.2, -13.4, 1.2, 2), (0.8, -12.2, 1.0, 0)):
        plant(searsia[k], x, y, s, "searsia")
    for (x, y, s, k) in ((11.3, -1.3, 1.3, 0), (10.5, -2.0, 1.2, 1), (11.7, -2.5, 1.1, 3)):
        plant(othonna[k], x, y, s, "othonna")

    # The meadow under the grove: dry grass in patches, a few low shrubs; bare
    # ground between the patches, never a lawn.
    def meadow(x, y):
        if (x > 11.0 and y > -16.5) or (y > -0.6 and x > -0.6):  # the plinth; the wall and behind it
            return False
        n = noise.noise(Vector((x * 0.16, y * 0.16, 3.1))) + 0.35 * noise.noise(Vector((x * 0.6, y * 0.6, 7.7)))
        return n > 0.05 and free(x, y)

    for x, y in scatter(-8.0, 0.0, 18.0, 13.0, 0.9, rng, meadow):
        r = rng.random()
        if r < 0.07:
            plant(rng.choice(rooibos), x, y, rng.uniform(1.2, 1.8), "rooibos")
        elif r < 0.12:
            plant(searsia[rng.choice((4, 5, 6))], x, y, rng.uniform(0.8, 1.2), "searsia")
        elif r < 0.4:
            plant(rng.choice(tufts), x, y, rng.uniform(2.0, 2.8), "tuft")
        else:
            plant(grass[min(4, int(len(grass) * rng.random() ** 0.5))], x, y, rng.uniform(2.2, 3.2), "grass")
    print(f"[garden] grove {n} trees")


def build_site(cam):
    """One ground to the horizon (open over the pool, whose basin lies below)."""
    for name in ("ground",):
        ob = bpy.data.objects.get(name)
        if ob:
            bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.objects["paper"].hide_render = True
    R = 8000.0
    hx0, hx1, hy0, hy1 = 46.8, 58.2, -10.2, -1.8
    v, f = [], []
    for a, b, c, d in ((-R, R, -R, hy0), (-R, R, hy1, R), (-R, hx0, hy0, hy1), (hx1, R, hy0, hy1)):
        i = len(v)
        v += [(a, c, 0), (b, c, 0), (b, d, 0), (a, d, 0)]
        f.append((i, i + 1, i + 2, i + 3))
    me = mesh("site", v, f, [ground_material(cam)])
    uvl = me.uv_layers.new(name="UVMap")  # u, v = x, y in metres: the tangent frame for the normal map
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        uvl.data[loop.index].uv = (co.x, co.y)
    place(me, (0, 0, 0), name="site")


# ---------------------------------------------------------------------------
# Inhabitation: styling inside and on the terrace (illustrative)
# ---------------------------------------------------------------------------
def build_styling():
    F = FLOOR
    ceramic = plain("f_ceramic", (0.86, 0.84, 0.80), rough=0.42, bump=0.08)
    ceramic_dark = plain("f_ceramic_dark", (0.22, 0.20, 0.18), rough=0.55, bump=0.1)
    stone = plain("f_stone", (0.80, 0.75, 0.67), rough=0.65, bump=0.15)
    soil = plain("f_soil", (0.16, 0.13, 0.10), rough=0.95)
    walnut = bpy.data.materials["walnut"]
    boucle = bpy.data.materials["boucle"]
    travertine = bpy.data.materials["travertine"]
    leaf = bpy.data.materials["f_olive_leaf"]
    bk = bpy.data.materials["f_bark"]

    # Dining: a stoneware vessel of olive branches, two bowls.
    top = F + 0.74
    vessel = lathe("vessel", [(0, 0), (0.07, 0), (0.12, 0.06), (0.14, 0.15), (0.12, 0.26), (0.075, 0.33),
                              (0.07, 0.36), (0.062, 0.36), (0.064, 0.3), (0.0, 0.3)], ceramic_dark)
    place(vessel, (36.0, -5.4, top), name="vessel")
    branches = olive_tree("branches", 900, 0.9, 1800, [bk, leaf], stems=4)
    place(branches, (36.0, -5.4, top + 0.28), 0.6, name="branches")
    bowl = lathe("bowl", [(0, 0), (0.05, 0), (0.12, 0.035), (0.15, 0.075), (0.142, 0.078), (0.11, 0.04),
                          (0.0, 0.028)], ceramic)
    place(bowl, (35.05, -5.3, top), name="bowl")
    place(bowl, (37.0, -5.5, top), 0.0, 0.8, name="bowl")

    # The living room: books and a bowl on the stone table, a reading lamp.
    paper = plain("f_book", (0.80, 0.74, 0.64), rough=0.7)
    linen = plain("f_book_b", (0.55, 0.42, 0.32), rough=0.7)
    z = F + 0.015 + 0.3
    for i, (dx, rot, h, m) in enumerate(((0.0, 0.1, 0.035, paper), (0.01, -0.05, 0.03, linen), (0.0, 0.2, 0.028, paper))):
        soft_box(f"book_{i}", (0.24, 0.31, h), (23.75 + dx, -5.6, z), m, bevel=0.003, rot=(0, 0, rot))
        z += h
    place(bowl, (23.9, -4.95, F + 0.015 + 0.3), 0.0, 1.2, name="bowl")
    shade_m, nt, out = new_mat("f_shade")
    tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": (*lin(0.96, 0.9, 0.8), 1)})
    df = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (*lin(0.92, 0.88, 0.8), 1), "Roughness": 0.9})
    nt.links.new(nd(nt, "ShaderNodeMixShader", {0: 0.55, 1: df.outputs[0], 2: tr.outputs[0]}).outputs[0],
                 out.inputs["Surface"])
    bronze = bpy.data.materials["bronze"]
    lx, ly = 25.55, -3.4
    place(lathe("lamp_base", [(0, 0), (0.15, 0), (0.15, 0.02), (0.0, 0.025)], bronze), (lx, ly, F), name="lamp")
    place(lathe("lamp_stem", [(0.008, 0), (0.008, 1.42)], bronze, segs=12), (lx, ly, F), name="lamp")
    place(lathe("lamp_shade", [(0.2, 0), (0.2, 0.32)], shade_m), (lx, ly, F + 1.3), name="lamp")
    light = bpy.data.lights.new("reading", "POINT")
    light.energy = 40.0
    light.shadow_soft_size = 0.06
    light.color = (1.0, 0.72, 0.46)
    ob = bpy.data.objects.new("reading", light)
    COLL.objects.link(ob)
    ob.location = (lx, ly, F + 1.48)

    # An olive indoors, in a stone pot, by the west glass.
    pot = lathe("pot", [(0, 0), (0.26, 0), (0.31, 0.05), (0.32, 0.56), (0.29, 0.56), (0.29, 0.5), (0.0, 0.5)], stone)
    place(pot, (19.9, -8.2, F), name="pot")
    place(lathe("soil", [(0.0, 0.5), (0.29, 0.5)], soil), (19.9, -8.2, F + 0.001), name="soil")
    place(olive_tree("indoor_olive", 950, 2.3, 9000, [bk, leaf]), (19.9, -8.2, F + 0.5), 1.2, 1.0, name="indoor_olive")

    # Lamps on, as a photographer would have them, though it is day.
    light.energy = 70.0
    bench = F + 0.42
    tx, ty = 24.4, -0.53
    place(lathe("lamp_foot", [(0, 0), (0.08, 0), (0.08, 0.02), (0.03, 0.05), (0.022, 0.38), (0.0, 0.38)], bronze),
          (tx, ty, bench), name="table_lamp")
    place(lathe("lamp_drum", [(0.17, 0), (0.15, 0.22)], shade_m), (tx, ty, bench + 0.36), name="table_lamp")
    tl = bpy.data.lights.new("table_lamp", "POINT")
    tl.energy, tl.shadow_soft_size, tl.color = 36.0, 0.05, (1.0, 0.7, 0.45)
    ob = bpy.data.objects.new("table_lamp", tl)
    COLL.objects.link(ob)
    ob.location = (tx, ty, bench + 0.47)
    pool = bpy.data.lights.new("pendant_pool", "AREA")  # the pendant's light on the table
    pool.shape, pool.size, pool.size_y = "RECTANGLE", 2.2, 0.1
    pool.energy, pool.color = 120.0, (1.0, 0.76, 0.52)
    ob = bpy.data.objects.new("pendant_pool", pool)
    COLL.objects.link(ob)
    ob.location = (36.0, -5.4, F + 2.08)
    ob.visible_camera = ob.visible_glossy = False
    # A wash from the ceiling down the walnut cabinet: the room's centre glows
    # instead of reading as a dark block behind the glass.
    wash = bpy.data.lights.new("cabinet_wash", "AREA")
    wash.shape, wash.size, wash.size_y = "RECTANGLE", 3.4, 0.25
    wash.energy, wash.color = 70.0, (1.0, 0.82, 0.62)
    ob = bpy.data.objects.new("cabinet_wash", wash)
    COLL.objects.link(ob)
    ob.location, ob.rotation_euler = (30.0, -8.3, SOFFIT - 0.12), (radians(20), 0.0, 0.0)
    ob.visible_camera = ob.visible_glossy = False

    # A painting leans on the bench along the wall (an illustrative colour field).
    canvas = painting()
    cv = soft_box("painting", (1.7, 0.04, 1.2), (20.9, -0.45, bench), canvas, bevel=0.004,
                  rot=(radians(-6), 0, 0))  # its top against the wall
    print("[styling] painting", tuple(round(c, 2) for c in cv.location))

    # The table laid: a linen runner, pomegranates in the bowl.
    runner = plain("f_runner", (0.90, 0.87, 0.80), rough=0.85, bump=0.15)
    soft_box("runner", (2.5, 0.42, 0.004), (36.0, -5.4, top), runner, bevel=0.0)
    fruit = load_asset("food_pomegranate_01")[0]
    for dx, dy, rz in ((-0.05, 0.03, 0.2), (0.06, -0.02, 1.4), (0.0, -0.07, 2.6)):
        place(fruit, (35.05 + dx, -5.3 + dy, top + 0.03), rz, 1.0, name="pomegranate")

    open_bay(8)
    billowing_sheer(38.75, 39.48)

    # On the covered terrace, between two columns: two low lounge chairs turned
    # a little towards each other, a stone side table, a clay jar by the column.
    linen = plain("f_throw", (0.58, 0.31, 0.2), rough=0.9, bump=0.25)
    for i, (x, rz) in enumerate(((30.0, radians(16)), (32.25, radians(-16)))):
        lounge_chair(f"lounge_{i}", (x, -11.85, F), rz, walnut, boucle, throw=linen if i else None)
    place(lathe("side_table", [(0, 0), (0.25, 0), (0.25, 0.4), (0.0, 0.4)], stone), (31.12, -12.25, F),
          name="side_table")
    clear = glass_object()
    carafe = lathe("carafe", [(0, 0), (0.06, 0), (0.07, 0.02), (0.072, 0.14), (0.05, 0.2), (0.03, 0.24),
                              (0.032, 0.27), (0.026, 0.27), (0.024, 0.24), (0.0, 0.24)], clear, segs=32)
    place(carafe, (31.05, -12.2, F + 0.4), name="carafe")
    cup = lathe("cup", [(0, 0), (0.033, 0), (0.037, 0.09), (0.033, 0.09), (0.0, 0.01)], clear, segs=24)
    place(cup, (31.22, -12.36, F + 0.4), name="cup")
    place(cup, (31.2, -12.08, F + 0.4), name="cup")
    clay = plain("f_clay", (0.6, 0.48, 0.39), rough=0.9, bump=0.3)  # weathered, unglazed
    jar = lathe("jar", [(0, 0), (0.15, 0), (0.27, 0.12), (0.33, 0.38), (0.3, 0.66), (0.2, 0.84), (0.15, 0.9),
                        (0.17, 0.94), (0.15, 0.95), (0.12, 0.9), (0.0, 0.88)], clay)
    place(jar, (28.25, -12.25, F), 0.0, 1.0, name="jar")


def painting():
    """A warm colour field: a chalk ground, an ochre field rising to an uneven
    edge, a narrow umber band above; brush texture throughout."""
    m, nt, out = new_mat("f_painting")
    tc = nd(nt, "ShaderNodeTexCoord")
    sep = nd(nt, "ShaderNodeSeparateXYZ", {"Vector": tc.outputs["Object"]})
    wob = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 2.2, "Detail": 3.0})
    zz = nd(nt, "ShaderNodeMath", {0: wob.outputs["Fac"], 1: 0.4, 2: sep.outputs["Z"]}, operation="MULTIPLY_ADD")

    def band(lo, hi, soft):
        a = nd(nt, "ShaderNodeMapRange", {"Value": zz.outputs[0], "From Min": lo - soft, "From Max": lo + soft},
               interpolation_type="SMOOTHSTEP")
        b = nd(nt, "ShaderNodeMapRange", {"Value": zz.outputs[0], "From Min": hi - soft, "From Max": hi + soft,
                                          "To Min": 1.0, "To Max": 0.0}, interpolation_type="SMOOTHSTEP")
        return nd(nt, "ShaderNodeMath", {0: a.outputs["Result"], 1: b.outputs["Result"]}, operation="MULTIPLY").outputs[0]

    col = (*lin(0.89, 0.85, 0.77), 1)
    for fac, c in ((band(0.0, 0.75, 0.035), (0.71, 0.47, 0.3)), (band(1.03, 1.11, 0.02), (0.3, 0.22, 0.17))):
        col = nd(nt, "ShaderNodeMix", {0: fac, 6: col, 7: (*lin(*c), 1)}, data_type="RGBA").outputs[2]
    brush = nd(nt, "ShaderNodeTexNoise", {"Vector": tc.outputs["Object"], "Scale": 38.0, "Detail": 6.0})
    k = nd(nt, "ShaderNodeMapRange", {"Value": brush.outputs["Fac"], "To Min": 0.92, "To Max": 1.06})
    col = nd(nt, "ShaderNodeVectorMath", {0: col, "Scale": k.outputs["Result"]}, operation="SCALE").outputs[0]
    bsdf = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": 0.8, "Specular IOR Level": 0.3})
    nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    return m


def glass_object():
    m, nt, out = new_mat("f_clear_glass")
    b = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (0.97, 0.99, 0.98, 1), "Roughness": 0.02,
                                            "Transmission Weight": 1.0, "IOR": 1.47})
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def lounge_chair(name, loc, rz, walnut, boucle, throw=None):
    """A low lounge chair: walnut cheeks, a deep boucle seat and a reclined back
    (it faces -y, towards the garden, before it is turned)."""
    root = bpy.data.objects.new(name, None)
    COLL.objects.link(root)
    root.location, root.rotation_euler = loc, (0.0, 0.0, rz)

    def part(n, dims, at, mat, bevel, rot=(0.0, 0.0, 0.0)):
        ob = soft_box(f"{name}_{n}", dims, at, mat, bevel=bevel, rot=rot)
        ob.parent = root

    for sx in (-1, 1):
        part("cheek", (0.055, 0.86, 0.52), (sx * 0.425, 0.0, 0.0), walnut, 0.02)
    part("deck", (0.8, 0.82, 0.06), (0.0, 0.0, 0.12), walnut, 0.006)
    part("seat", (0.79, 0.8, 0.17), (0.0, -0.02, 0.18), boucle, 0.055)
    part("backboard", (0.8, 0.04, 0.5), (0.0, 0.41, 0.14), walnut, 0.008, rot=(radians(-12), 0, 0))
    part("back", (0.78, 0.19, 0.46), (0.0, 0.3, 0.3), boucle, 0.06, rot=(radians(-12), 0, 0))
    if throw:  # a linen throw left on the seat, falling over its front edge
        part("throw", (0.5, 0.46, 0.028), (0.06, -0.12, 0.345), throw, 0.012, rot=(0, 0, radians(9)))
        part("throw_fall", (0.48, 0.03, 0.24), (0.07, -0.42, 0.12), throw, 0.012, rot=(radians(8), 0, radians(9)))


def open_bay(k):
    """One leaf of the glass slid open behind its neighbour on an inner track:
    the dining room stands open to the terrace. Nothing else moves."""
    g = GLASS
    w = (g["x1"] - g["x0"]) / 9
    x0, x1 = g["x0"] + w * k, g["x0"] + w * (k + 1)
    ob = bpy.data.objects["glazing"]
    assert ob.matrix_world == Matrix.Identity(4), "glazing is expected in world coordinates"
    slide, inner = w - 0.06, 0.085
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    leaf = [v for v in bm.verts if x0 + 0.02 < v.co.x < x1 - 0.02 and abs(v.co.y - g["y0"]) < 0.015]
    for v in leaf:
        v.co.x -= slide
        v.co.y += inner
    bm.to_mesh(ob.data)
    bm.free()
    bronze = bpy.data.materials["bronze"]
    lx0, lx1, y, top = x0 + 0.025 - slide, x1 - 0.025 - slide, g["y0"] + inner, SOFFIT - 0.04
    for xa in (lx0, lx1 - 0.03):
        place(box_mesh("leaf_stile", xa, xa + 0.03, y - 0.022, y + 0.022, FLOOR, top, bronze), (0, 0, 0),
              name="leaf_frame")
    place(box_mesh("leaf_rail", lx0, lx1, y - 0.022, y + 0.022, FLOOR, FLOOR + 0.04, bronze), (0, 0, 0),
          name="leaf_frame")
    print(f"[bay] leaf {k} slid open: {len(leaf)} vertices")


def billowing_sheer(x0, x1):
    """A linen sheer gathered at the east side of the open bay; the air takes
    its lower half out through the opening, into the sun."""
    g = GLASS
    yt, zt, zb = g["y0"] + 0.16, SOFFIT - 0.06, FLOOR + 0.02
    H = zt - zb
    nx, nz = 72, 56
    v, f = [], []
    for j in range(nz + 1):
        t = j / nz  # 0 at the track, 1 at the hem
        for i in range(nx + 1):
            s = i / nx  # 0 at the west edge
            # irregular folds: their depth and spacing wander across the cloth
            depth = (0.026 + 0.03 * t) * (0.65 + 0.35 * sin(5.3 * s + 0.9 + 2.1 * t))
            fold = depth * sin(2 * pi * (s * 4.6 + 0.2 * t + 0.16 * sin(3.1 * s + 1.7 * t)))
            out = 0.72 * t ** 1.6 * (0.55 + 0.45 * (1 - s))
            x = x0 + (x1 - x0) * s - 0.3 * t * t * (0.6 + 0.4 * (1 - s))
            z = zt - t * H + 0.5 * out * out / H * t + 0.12 * t ** 3 * (1 - s)
            v.append((x, yt + fold - out, z))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append((a, a + 1, a + nx + 2, a + nx + 1))
    m, nt, out = new_mat("f_sheer")
    tr = nd(nt, "ShaderNodeBsdfTranslucent", {"Color": (*lin(0.97, 0.94, 0.88), 1)})
    df = nd(nt, "ShaderNodeBsdfPrincipled", {"Base Color": (*lin(0.93, 0.9, 0.84), 1), "Roughness": 0.9,
                                             "Sheen Weight": 0.3})
    tp = nd(nt, "ShaderNodeBsdfTransparent")
    cloth = nd(nt, "ShaderNodeMixShader", {0: 0.5, 1: df.outputs[0], 2: tr.outputs[0]})
    nt.links.new(nd(nt, "ShaderNodeMixShader", {0: 0.5, 1: cloth.outputs[0], 2: tp.outputs[0]}).outputs[0],
                 out.inputs["Surface"])
    place(mesh("sheer", v, f, [m], smooth=[True] * len(f)), (0, 0, 0), name="sheer")


# ---------------------------------------------------------------------------
# Render
# ---------------------------------------------------------------------------
def set_in(node, name, value):
    if name in node.inputs:
        node.inputs[name].default_value = value
    else:
        setattr(node, name.lower(), value)


def setup_compositor():
    SCENE.use_nodes = True
    SCENE.view_layers[0].use_pass_mist = True
    ms = SCENE.world.mist_settings
    ms.start, ms.depth, ms.falloff = 0.0, DEPTH_FAR, "LINEAR"  # mist = distance / DEPTH_FAR
    nt = SCENE.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    comp = nt.nodes.new("CompositorNodeComposite")
    # Air: beyond the garden things take on the haze of the day (the sky excluded),
    # rising from 25 m to its full weight at 285 m.
    hz = nt.nodes.new("CompositorNodeMapRange")
    hz.use_clamp = True
    nt.links.new(rl.outputs["Mist"], hz.inputs["Value"])
    hz.inputs["From Min"].default_value = 25.0 / DEPTH_FAR
    hz.inputs["From Max"].default_value = 285.0 / DEPTH_FAR
    ground = nt.nodes.new("CompositorNodeMath")
    ground.operation = "LESS_THAN"
    nt.links.new(hz.outputs["Value"], ground.inputs[0])
    ground.inputs[1].default_value = 0.9999
    k = nt.nodes.new("CompositorNodeMath")
    k.operation = "MULTIPLY"
    nt.links.new(hz.outputs["Value"], k.inputs[0])
    nt.links.new(ground.outputs[0], k.inputs[1])
    amt = nt.nodes.new("CompositorNodeMath")
    amt.operation = "MULTIPLY"
    nt.links.new(k.outputs[0], amt.inputs[0])
    amt.inputs[1].default_value = float(opt("--air-depth", "0.24"))
    air = nt.nodes.new("CompositorNodeMixRGB")
    nt.links.new(amt.outputs[0], air.inputs["Fac"])
    nt.links.new(rl.outputs["Image"], air.inputs[1])
    air.inputs[2].default_value = (*HAZE, 1.0)
    glare = nt.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    set_in(glare, "Threshold", 1.2)
    set_in(glare, "Strength", 0.18)
    print("[comp] glare size socket:", glare.inputs["Size"].type, glare.inputs["Size"].default_value)
    nt.links.new(air.outputs["Image"], glare.inputs["Image"])
    # A soft vignette, as a lens would leave it.
    ell = nt.nodes.new("CompositorNodeEllipseMask")
    set_in(ell, "Size", (1.25, 1.25))
    blur = nt.nodes.new("CompositorNodeBlur")
    blur.filter_type = "GAUSS"
    if "Size" in blur.inputs:
        blur.inputs["Size"].default_value = (RES[0] * 0.25, RES[0] * 0.25)
    else:
        blur.use_relative = True
        blur.factor_x = blur.factor_y = 25
    nt.links.new(ell.outputs["Mask"], blur.inputs["Image"])
    mr = nt.nodes.new("CompositorNodeMapRange")
    mr.inputs["To Min"].default_value = 0.86
    nt.links.new(blur.outputs["Image"], mr.inputs["Value"])
    mul = nt.nodes.new("CompositorNodeMixRGB")
    mul.blend_type = "MULTIPLY"
    mul.inputs["Fac"].default_value = 1.0
    nt.links.new(glare.outputs["Image"], mul.inputs[1])
    nt.links.new(mr.outputs["Value"], mul.inputs[2])
    if float(opt("--vignette", "0.86")) < 1.0:
        mr.inputs["To Min"].default_value = float(opt("--vignette", "0.86"))
        nt.links.new(mul.outputs["Image"], comp.inputs["Image"])
    else:  # the page draws it, around whatever part of the photograph it shows
        nt.links.new(glare.outputs["Image"], comp.inputs["Image"])
    if opt("--depth"):
        # Distance, on a log scale from DEPTH_NEAR (0) to DEPTH_FAR and the sky (1).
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
        # No tone curve: the bytes come out as the values themselves (checked against the
        # geometry: the terrace's 8 m reads 8 m), and the page reads them as data.
        fo.format.color_management = "OVERRIDE"
        fo.format.view_settings.view_transform = "Standard"
        fo.format.view_settings.look = "None"
        fo.format.view_settings.exposure = 0.0
        fo.format.view_settings.gamma = 1.0
        fo.file_slots[0].path = NAME + "-depth"
        nt.links.new(x, fo.inputs[0])
    print("[comp] glare", {i.name: getattr(i, "default_value", None) for i in glare.inputs if i.name in ("Threshold", "Strength", "Size")})


def render():
    r = SCENE.render
    r.resolution_x, r.resolution_y = RES
    r.resolution_percentage = 100
    r.film_transparent = False
    r.filter_size = 1.5
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.color_depth = "8"
    r.filepath = os.path.join(OUT, NAME + ".png")
    c = SCENE.cycles
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.04
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.denoising_prefilter = "ACCURATE"
    c.max_bounces = 8
    c.diffuse_bounces = 3
    c.glossy_bounces = 3
    c.transmission_bounces = 6
    c.transparent_max_bounces = 24
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 6.0
    c.use_light_tree = True
    vs = SCENE.view_settings
    vs.view_transform = "AgX"
    vs.look = opt("--look", "AgX - Medium High Contrast")
    vs.exposure = float(opt("--exposure", "-0.35"))
    setup_compositor()
    print(f"[render] {NAME}: {RES[0]}x{RES[1]} @ {SAMPLES} spp")
    bpy.ops.render.render(write_still=True)


def main():
    cam = build_camera(*RES)
    setup_light()
    refine_house_materials()
    build_site(cam)
    build_garden(cam)
    build_styling()
    fill_light()
    if opt("--save-blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opt("--save-blend")))
    render()
    for path in glob.glob(os.path.join(OUT, NAME + "-depth[0-9]*.png")):  # the file output numbers its frames
        os.replace(path, os.path.join(OUT, NAME + "-depth.png"))
    print("[done]", os.path.join(OUT, NAME + ".png"))


main()
