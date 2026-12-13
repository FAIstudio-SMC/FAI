"""
Line to Place, round 7: the two-storey house for the web (the live motion study).

Builds the approved concept house from concept_two_storey.py (the same geometry, without the
garden: the finale photograph brings the garden), joins it into the parts the study raises, bakes
the white model's light and writes:

  house.glb            one node per part, world space, UVMap in metres (TEXCOORD_0) and the
                       lightmap's charts (TEXCOORD_1)
  lightmap-house.png   the white model's light (value / scale, sRGB-encoded, 16 bit)
  lightmap-paper.png   the page's (its extent in house-meta.json)
  house-meta.json      datums, the line, the sun, the lightmap's scale and the lit page's colour

Parts (the study's groups, by node name):
  wall_spine, wall_garden    the stone line: stands up in a wave along its length (0)
  floor                      the stone floor, the deck, the steps (1)
  frame_*                    columns, first floor, roof, hearth, timber, glass, door: rise storey
                             by storey from the floor (2)
  furniture                  everything that arrives with the light (3)

The white model is lit as the approved storyboard's clay frames were (sun az 205, el 32); the
photograph keeps its own golden-hour sun.

  blender -b --factory-startup -P scripts/line-to-place/web_two_storey.py -- \
      --out <dir> [--lm 2048] [--bake-samples 128] [--no-bake]
"""

import json
import math
import os
import sys
from math import cos, pi, radians, sin

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import concept_two_storey as C  # noqa: E402  (its main() runs only as a script)

OUT = C.OUT
LM = int(C.opt("--lm", "2048"))
BAKE_SAMPLES = int(C.opt("--bake-samples", "128"))
SUN_AZ, SUN_EL = 205.0, 32.0
# The page under the house (Blender x0, x1, y0, y1; 2:1 for the bake). The sun's shadows fall
# north-north-east, behind the line.
PAPER = [-10.0, 74.0, -20.0, 22.0]
LINE_X = (4.0, 58.0)
WALL_SEG = 0.6
SCENE = C.SCENE


# --------------------------------------------------------------------------
# The house, as approved
# --------------------------------------------------------------------------
def model_tree(name):
    """An architect's model tree in place of a planted olive: a stem and one soft crown."""
    ob = bpy.data.objects.get(name)
    if ob is None:
        return
    me, loc = ob.data, ob.location.copy()
    top = max(v.co.z for v in me.vertices)
    crown = [v.co for v in me.vertices if v.co.z > 0.35 * top]
    xs, ys, zs = [p.x for p in crown], [p.y for p in crown], [p.z for p in crown]
    cx, cy, cz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2
    size = ((max(xs) - min(xs)) * 0.8, (max(ys) - min(ys)) * 0.8, (max(zs) - min(zs)) * 0.78)
    bpy.data.objects.remove(ob)
    C.cylinder(name + "_stem", "bark", 0.035, loc.z - 0.05, loc.z + cz, (loc.x, loc.y), seg=10,
               layer="furniture", r1=0.025)
    C.soft_box(name + "_crown", "foliage", size, (loc.x + cx, loc.y + cy, loc.z + cz), n=2.3, cuts=8)


def wall(name, x0, x1, z1):
    """A wall on the line, cut every WALL_SEG metres so it can stand up in a wave."""
    n = max(1, round((x1 - x0) / WALL_SEG))
    h = C.WT / 2
    bm = bmesh.new()
    rows = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        rows.append([bm.verts.new((x, -h, 0.0)), bm.verts.new((x, -h, z1)), bm.verts.new((x, h, z1)),
                     bm.verts.new((x, h, 0.0))])
    for a, b in zip(rows, rows[1:]):
        for k in range(4):
            bm.faces.new([a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4]])
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(C.MATS["ledgestone"])
    return C.link(me, name=name, layer="wall")


_soft_box = C.soft_box


def soft_box_web(name, mat, size, loc, rot_z=0.0, n=6.0, cuts=10, layer="furniture"):
    """Upholstery a little coarser than the render's: it is small on the page."""
    return _soft_box(name, mat, size, loc, rot_z, n, min(cuts, 5), layer)


C.soft_box = soft_box_web


def build():
    C.make_materials()
    C.plain("foliage", C.lin(0.45, 0.49, 0.36), rough=0.8)
    C.build_house()
    C.build_furniture()
    for name in ("olive_in", "olive_loggia"):
        model_tree(name)
    for name in ("branches",):
        ob = bpy.data.objects.get(name)
        if ob:
            bpy.data.objects.remove(ob)
    # The line, cut along its length.
    for name in ("spine", "garden_wall"):
        bpy.data.objects.remove(bpy.data.objects[name])
    wall("spine", C.ROOF["x0"], C.ROOF["x1"], C.WALL_TOP)
    wall("garden_wall_w", LINE_X[0], C.ROOF["x0"], C.GARDEN_WALL)
    wall("garden_wall_e", C.ROOF["x1"], LINE_X[1], C.GARDEN_WALL)
    # The web model is unbevelled: crisp solids, one line per edge.
    for ob in C.COLL.all_objects:
        if ob.type != "MESH":
            continue
        bevels = [m for m in ob.modifiers if m.type == "BEVEL"]
        for m in list(ob.modifiers):  # and the chairs' shells unsubdivided (smooth-shaded)
            ob.modifiers.remove(m)
        if bevels:
            for p in ob.data.polygons:
                p.use_smooth = False


def part_of(ob):
    base, layer = ob.name.split(".")[0], ob.get("layer", "")
    if base == "spine":
        return "wall_spine"
    if base.startswith("garden_wall"):
        return "wall_garden"
    if layer == "floor":
        return "floor"
    if base == "roof":
        return "frame_roof"
    if base == "skylight":
        return "frame_skylight"
    if base.startswith("door_leaf"):
        return "frame_door"
    if layer == "hearth":
        return "frame_hearth"
    if layer == "column":
        return "frame_columns"
    if layer == "slab":
        return "frame_slab"
    if layer == "glass":
        return "frame_glass"
    if layer == "frame":
        return "frame_metal"
    if layer in ("box", "wall2") or base in ("entry_screen", "headboard_wall", "upper_east"):
        return "frame_walls"
    if layer == "stair":
        return "frame_stair"
    return "furniture"


def planar_uv(bm, uvl):
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            co = loop.vert.co
            loop[uvl].uv = (co.x, co.y) if ax == 2 else ((co.y, co.z) if ax == 0 else (co.x, co.z))


def join(name, obs, coll):
    """One world-space mesh from many objects (modifiers applied, materials merged)."""
    dg = bpy.context.evaluated_depsgraph_get()
    mats, index = [], {}
    bm = bmesh.new()
    for ob in obs:
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        me.transform(ob.matrix_world)
        if ob.matrix_world.determinant() < 0:
            me.flip_normals()
        remap = []
        for m in me.materials:
            if m.name not in index:
                index[m.name] = len(mats)
                mats.append(m)
            remap.append(index[m.name])
        for p in me.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    bm.normal_update()
    planar_uv(bm, bm.loops.layers.uv.new("UVMap"))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    print(f"[part] {name}: {len(obs)} objects, {len(me.polygons)} faces, materials {[m.name for m in mats]}")
    return ob


def web_parts():
    web = bpy.data.collections.new("web")
    SCENE.collection.children.link(web)
    groups = {}
    for ob in C.COLL.all_objects:
        if ob.type == "MESH":
            groups.setdefault(part_of(ob), []).append(ob)
    parts = [join(name, obs, web) for name, obs in sorted(groups.items())]
    SCENE.collection.children.unlink(C.COLL)  # the source objects leave the scene
    # The page: receives the white model's shadows in the bake (not exported).
    x0, x1, y0, y1 = PAPER
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(v) for v in ((x0, y0, 0.0), (x1, y0, 0.0), (x1, y1, 0.0), (x0, y1, 0.0))])
    me = bpy.data.meshes.new("paper")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(C.MATS["paper"])
    paper = bpy.data.objects.new("paper", me)
    web.objects.link(paper)
    return parts, paper


# --------------------------------------------------------------------------
# Light: the white model's sun and sky
# --------------------------------------------------------------------------
def sun_vector():
    az, el = radians(SUN_AZ), radians(SUN_EL)
    return Vector((sin(az) * cos(el), cos(az) * cos(el), sin(el)))


def build_light():
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 4.5
    sun.angle = radians(0.7)
    sun.color = (1.0, 0.95, 0.88)
    ob = bpy.data.objects.new("sun", sun)
    SCENE.collection.objects.link(ob)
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
    sky.sun_rotation = radians(-SUN_AZ) % (2 * pi)
    sky.air_density = 1.2
    sky.dust_density = 2.0
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.0
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs[0], bg.inputs[0])
    nt.links.new(bg.outputs[0], out.inputs[0])
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    SCENE.collection.objects.link(cam)
    SCENE.camera = cam


# --------------------------------------------------------------------------
# Lightmaps (as build_house.py): true-scale charts shelf-packed at one texel density
# --------------------------------------------------------------------------
def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]


def chart_uv(t, uv):
    if t["rot"]:
        a, b = uv.y - t["v0"], t["u1"] - uv.x
    else:
        a, b = uv.x - t["u0"], uv.y - t["v0"]
    return ((t["px"] + a * t["d"]) / t["size"], (t["py"] + b * t["d"]) / t["size"])


def lightmap_pack(objs, size, margin_px, piece=12.0):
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
            # Undersides resting on the ground or a floor are never seen.
            if f.normal.z < -0.5 and f.calc_center_median().z < C.FLOOR + 0.02:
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
    for i, c in enumerate(charts):
        px, py = pos[i]
        t = dict(px=px, py=py, d=d, size=size, rot=c["rot"], u0=c["u0"], v0=c["v0"], u1=c["u1"], v1=c["v1"])
        for f in c["faces"]:
            for l in f.loops:
                l[c["lm"]].uv = chart_uv(t, l[c["uvl"]].uv)
    for o, bm in meshes:
        bm.to_mesh(o.data)
        bm.free()
    print(f"[bake] packed {len(charts)} charts at {d:.1f} texels/m")
    return d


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
    """Denoise (OIDN, via the compositor) and store value / scale, sRGB-encoded."""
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
    import numpy as np
    px = pixels(img)
    lum = px.max(axis=1)
    lit = px[lum >= np.percentile(lum[lum > 1e-4], q)]
    return [float(v) for v in lit.mean(axis=0)]


GLASS_PARTS = ("frame_glass", "frame_skylight")


def bake(parts, paper):
    objs = [o for o in parts if o.name not in GLASS_PARTS]
    density = lightmap_pack(objs, LM, margin_px=4)
    puv = paper.data.uv_layers.new(name="Lightmap")
    x0, x1, y0, y1 = PAPER
    for loop in paper.data.loops:
        co = paper.data.vertices[loop.vertex_index].co
        puv.data[loop.index].uv = ((co.x - x0) / (x1 - x0), (co.y - y0) / (y1 - y0))
    if not C.flag("--no-bake"):
        for o in parts:
            if o.name in GLASS_PARTS:  # glass lets the light through
                o.hide_render = True
        c = SCENE.cycles
        c.samples = BAKE_SAMPLES
        c.use_adaptive_sampling = False
        c.max_bounces = 6
        c.diffuse_bounces = 4
        c.glossy_bounces = 0
        c.caustics_reflective = c.caustics_refractive = False
        SCENE.render.bake.margin = 6
        SCENE.render.bake.margin_type = "EXTEND"
        SCENE.render.bake.use_clear = True
        originals = {o.name: [s.material for s in o.material_slots] for o in objs + [paper]}
        img_h = bpy.data.images.new("lm_house", LM, LM, float_buffer=True, alpha=False)
        img_p = bpy.data.images.new("lm_paper", LM, LM // 2, float_buffer=True, alpha=False)
        mh, mp = bake_material("bake_house", img_h), bake_material("bake_paper", img_p)
        for o in objs:
            for s in o.material_slots:
                s.material = mh
        for s in paper.material_slots:
            s.material = mp
        for target, img, label in ((objs, img_h, "house"), ([paper], img_p, "paper")):
            select(target)
            print(f"[bake] {label}: {img.size[0]}x{img.size[1]} @ {BAKE_SAMPLES} spp", flush=True)
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="Lightmap",
                                margin=6, use_clear=True, target="IMAGE_TEXTURES")
        unlit = percentile(img_p, 99.5)
        scale = max(percentile(img_h, 99.9), unlit) * 1.02
        save_lightmap(img_h, os.path.join(OUT, "lightmap-house.png"), scale)
        save_lightmap(img_p, os.path.join(OUT, "lightmap-paper.png"), scale)
        for name, mats in originals.items():
            for s, m in zip(bpy.data.objects[name].material_slots, mats):
                s.material = m
        for o in parts:
            o.hide_render = False
        lit = [v / scale for v in lit_rgb(img_p, 97.0)]
        return dict(scale=scale, paperLit=lit, paper=PAPER, texelsPerMetre=density)
    return dict(scale=1.0, paperLit=[1.0, 1.0, 1.0], paper=PAPER, texelsPerMetre=density)


def export_glb(path, objs):
    select(objs)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_materials="EXPORT",
        export_image_format="NONE", export_extras=False, export_yup=True,
        export_cameras=False, export_lights=False, export_animations=False,
        export_vertex_color="NONE",
    )


def main():
    build()
    parts, paper = web_parts()
    build_light()
    lightmap = bake(parts, paper)
    export_glb(os.path.join(OUT, "house.glb"), parts)
    meta = dict(
        units="metres; three.js (x, y, z) = blender (x, z, -y)",
        datums=dict(floor=C.FLOOR, slab1=C.SLAB1, l1=C.L1, soffit=C.SOFFIT, roofTop=C.ROOF_TOP, wallTop=C.WALL_TOP,
                    chimTop=C.CHIM_TOP, gardenWall=C.GARDEN_WALL, wallThickness=C.WT),
        line=dict(x0=LINE_X[0], x1=LINE_X[1], spine=[C.ROOF["x0"], C.ROOF["x1"]]),
        sun=dict(azimuth=SUN_AZ, elevation=SUN_EL, vector=list(sun_vector())),
        lightmap=lightmap,
        parts=[o.name for o in parts],
    )
    with open(os.path.join(OUT, "house-meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    print("[done]", OUT)


main()
