"""Render the original Studio tower at 2048 x 2304 with Blender 4.5."""
import bpy
import math
import random
import sys
from mathutils import Vector

random.seed(24)
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, rgb, roughness, grain=0, metal=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metal
    if grain:
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = grain
        tex = nodes.new("ShaderNodeTexCoord")
        links.new(tex.outputs["Object"], noise.inputs[0])
        ramp = nodes.new("ShaderNodeValToRGB")
        for element, factor in zip(ramp.color_ramp.elements, (.64, 1.31)):
            element.color = (*[min(1,c*factor) for c in rgb], 1)
        links.new(noise.outputs["Fac"], ramp.inputs[0])
        links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = .13
        bump.inputs["Distance"].default_value = .035
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs[0], bsdf.inputs["Normal"])
    return mat

stone = material("Board formed limestone concrete", (.47,.46,.44), .82, 16)
basalt = material("Honed basalt", (.126,.125,.121), .64, 26)
frame = material("Patinated bronze", (.20,.15,.085), .42, 0, .65)
metal = material("Graphite mullions", (.052,.052,.048), .36, 0, .6)
glasses = [material("Smoked glazing %s"%i, (.062+i*.011,.074+i*.012,.074+i*.012), .18, 0, .55) for i in range(4)]
# Batch the individually dimensioned panels into a single mesh per finish.
batches = {}
def slab(mat,x,y,z,w,d,h):
    verts, faces = batches.setdefault(mat, ([], []))
    n=len(verts)
    for dz in (-1,1):
        for dy in (-1,1):
            for dx in (-1,1):
                verts.append((x+dx*w/2, y+dy*d/2, z+dz*h/2))
    for face in [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]:
        faces.append(tuple(n+i for i in face))

# The gallery podium, approach terraces, recessed colonnade and the glazed lobby.
for i in range(6):
    slab(stone,0,-.36*i,.12*(6-i),24+i*.67,12+i*.84,.24*(6-i))
for x in range(-9,11,3):
    slab(basalt,x,-2.8,2.8,.54,.76,3.2)
slab(glasses[2],0,.5,2.85,19,5,3.35)
slab(basalt,0,0,4.49,23.4,10.6,.29)
for i in range(18):
    slab(stone,-11.05+i*1.30,0,5.49,1.285,10.8,1.78)

# Three offset bays; each has a different crown elevation and fin depth.
for x,y,width,depth,levels in [(-5.25,.9,4.65,6.4,15),(-.50,.05,4.70,7.2,18),(4.1,.65,4.38,6.4,16)]:
    bottom,pitch=6.38,1.76
    top=bottom+levels*pitch
    for j in range(levels):
        z=bottom+(j+.5)*pitch
        slab(glasses[random.randrange(4)],x,y,z,width,depth,pitch-.06)
        slab(metal,x,y,z+pitch*.5,width+.08,depth+.08,.09)
        for k in range(4):
            slab(frame,x-width*.5+(k+.5)*width/4,y-depth*.5-.035,z,.031,.055,pitch)
    for k in range(6):
        fin_x=x-width/2+k*width/5
        height=top-bottom+.8+.22*k
        slab(basalt,fin_x,y-depth/2-.35,bottom+height/2,.105,.72,height)
        slab(frame,fin_x,y-depth/2-.714,bottom+height/2,.11,.026,height)
    for k in range(6):
        slab(basalt,x+width/2+.18,y-depth/2+k*depth/5,(bottom+top)/2,.38,.105,top-bottom+.6)
    for j in range(levels):
        slab(stone,x-width/2-.12,y-depth/2+.82,bottom+(j+.5)*pitch,.27,2.62,pitch-.025)
    slab(stone,x,y,top+.08,width+.2,depth+.2,.16)
# A flush side landing branches off the stair foot. Its continuous curb
# encloses soil; paving joints stop at the bed, leaving the stair run clear.
soil = material("Planted soil", (.074,.069,.058), .98, 22)
slab(stone,16.7,-5,.17,9.7,8.6,.34)
for j in range(7):
    slab(stone,12.58+j*1.38,-8.45,.40,1.36,1.62,.12)
slab(soil,16.7,-4.91,.40,9.22,5.36,.13)
for y in [-7.69,-2.13]:
    slab(stone,16.7,y,.49,9.65,.19,.33)
for x in [11.98,21.42]:
    slab(stone,x,-4.91,.49,.19,5.40,.33)
for mat,(verts,faces) in batches.items():
    mesh=bpy.data.meshes.new(mat.name)
    mesh.from_pydata(verts,[],faces)
    obj=bpy.data.objects.new(mat.name,mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)
    bevel=obj.modifiers.new("Machined edges","BEVEL")
    bevel.width=.015
    bevel.segments=2
    obj.modifiers.new("Planar normals","WEIGHTED_NORMAL")

# Two multi-stem courtyard trees. Build branches and leaf clusters as joined meshes
# to retain porous silhouettes, twig shadows and individual leaves in the line plate.
wood = material("Weathered bark", (.10,.085,.064), .94, 18)
foliage = [material("Olive foliage %d" % i, (.065+i*.018,.073+i*.02,.048+i*.013), .88)
           for i in range(4)]
organic = {}
def sprout(start, direction, length, radius, depth):
    end = start + direction * length
    axis = direction.cross(Vector((0,1,0))).normalized()
    side = direction.cross(axis).normalized()
    verts, faces = organic.setdefault(wood, ([], []))
    n = len(verts)
    for center, r in [(start,radius),(end,radius*.67)]:
        for k in range(6):
            angle = math.tau*k/6
            verts.append(center+r*(axis*math.cos(angle)+side*math.sin(angle)))
    for k in range(6):
        faces.append((n+k,n+(k+1)%6,n+6+(k+1)%6,n+6+k))
    if depth:
        phase = random.uniform(0,math.tau)
        for k in range(3):
            angle = phase+k*math.tau/3
            lateral = axis*math.cos(angle)+side*math.sin(angle)
            heading = (direction*.72+lateral*random.uniform(.55,1.05)+Vector((0,0,.15))).normalized()
            sprout(end,heading,length*random.uniform(.60,.77),radius*.54,depth-1)
    if depth <= 1:
        for _ in range(65):
            offset = Vector((random.gauss(0,.26),random.gauss(0,.26),random.gauss(0,.18)))
            p = end+offset
            tangent = Vector((random.uniform(-1,1),random.uniform(-1,1),random.uniform(-.65,.65))).normalized()
            across = tangent.cross(Vector((0,0,1)))*random.uniform(.022,.047)
            tip = tangent*random.uniform(.08,.18)
            verts, faces = organic.setdefault(random.choice(foliage),([],[]))
            n=len(verts)
            verts.extend((p-tip,p+across,p+tip,p-across))
            faces.append((n,n+1,n+2,n+3))

for x,y,size in [(13.7,-4.1,2.75),(19.1,-5.55,2.15)]:
    sprout(Vector((x,y,.46)),Vector((.035,.04,1)).normalized(),size,.17,4)
for mat,(verts,faces) in organic.items():
    mesh=bpy.data.meshes.new(mat.name)
    mesh.from_pydata(verts,[],faces)
    obj=bpy.data.objects.new(mat.name,mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)
scene=bpy.context.scene
world=bpy.data.worlds.new("Soft courtyard sky")
scene.world=world
world.use_nodes=True
world.node_tree.nodes["Background"].inputs[0].default_value=(.82,.80,.74,1)
world.node_tree.nodes["Background"].inputs[1].default_value=.53
bpy.ops.object.light_add(type="AREA",location=(8,-37,52))
light=bpy.context.object
light.data.energy=49000
light.data.shape="DISK"
light.data.size=7
light.rotation_euler=(Vector((0,0,20))-light.location).to_track_quat("-Z","Y").to_euler()
bpy.ops.object.camera_add(location=(-37,-57,3.2))
camera=bpy.context.object
camera.rotation_euler=(Vector((2.0,-.3,18.6))-camera.location).to_track_quat("-Z","Y").to_euler()

camera.data.lens=48
scene.camera=camera
scene.render.engine="CYCLES"
scene.cycles.samples=14
scene.cycles.use_denoising=True
scene.render.resolution_x=2048
scene.render.resolution_y=2304
scene.render.resolution_percentage=100
scene.render.film_transparent=True
scene.render.image_settings.color_mode="RGBA"
scene.render.filepath=sys.argv[-1]
bpy.ops.render.render(write_still=True)


