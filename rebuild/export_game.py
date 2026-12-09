"""Bake editable Blender furniture into spatial GLB batches for the existing game."""
from pathlib import Path
import sys
import bpy

ROOT=Path(__file__).resolve().parent
GAME=ROOT.parent
sys.path.insert(0,str(ROOT))
from layout import camera_walk_area

context=bpy.context
scene=context.scene
batch=bpy.data.collections.new("Desktop game export")
scene.collection.children.link(batch)
depot=[]


def combine(name, sources, origin=(0,0,0)):
    depsgraph=context.evaluated_depsgraph_get()
    components=[]
    for source in sources:
        if source.type not in {"MESH","CURVE","FONT"}:
            continue
        evaluated=source.evaluated_get(depsgraph)
        data=bpy.data.meshes.new_from_object(evaluated,preserve_all_data_layers=True,depsgraph=depsgraph)
        if data.polygons:
            components.append((data, source.matrix_world.copy()))
        else:
            bpy.data.meshes.remove(data)
    data=bpy.data.meshes.new(name)
    whole=bpy.data.objects.new(name,data)
    batch.objects.link(whole)
    whole.location=origin
    selected=[]
    for data,matrix in components:
        obj=bpy.data.objects.new("Export component",data)
        batch.objects.link(obj)
        obj.matrix_world=matrix
        selected.append(obj)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [whole,*selected]:
        obj.select_set(True)
    context.view_layer.objects.active=whole
    bpy.ops.object.join()
    assert len(whole.data.polygons), name
    depot.append(whole)
    return whole


def members(name):
    return list(bpy.data.collections[name].all_objects)


context.view_layer.update()
architecture=members("00_Architecture")
leaf=[obj for obj in architecture if "VIP entry" in obj.name and ("door leaf" in obj.name or "handle" in obj.name)]
assert len(leaf)==2
ceiling=members("Ceiling and beams")
exterior=members("Street and steps")
built=combine("Backdrop",[obj for obj in architecture if obj not in leaf and obj not in ceiling and obj not in exterior])

def walk_rect(rect):
    left,bottom,right,top=rect
    return [left,-top,right,-bottom]

walk=camera_walk_area()
built["walk"]={
    "bounds":walk_rect(walk["bounds"]),
    "obstacles":[value for rect in walk["obstacles"] for value in walk_rect(rect)],
    "spawn":[walk["spawn"][0],-walk["spawn"][1]],
}
combine("Ceiling",ceiling)
combine("Street",exterior)
combine("VipDoor",leaf,(2.38,3.18,0))
combine("EntryDecor",members("01_Entrance"))
combine("LoungeDecor",members("05_Lounge"))
combine("PublicDecor",members("06_Decorations"))
combine("ShowroomPoker",members("Showroom staged props"))

front=bpy.data.objects["FrontBar"]
front_parts=set(front.children_recursive)
front.name="Editor FrontBar"
combine("FrontBar",front_parts)
bottles=set(members("Bar bottle display glass"))
combine("BottleDisplay",bottles)
combine("BarDecor",[obj for obj in members("04_Bar") if obj not in front_parts and obj not in bottles])

for title, source_name, region in [
    ("Standard","StandardTable","02_Standard_Poker"),
    ("Vip","VipTable","03_VIP_Poker"),
]:
    source=bpy.data.objects[source_name]
    template=bpy.data.objects[title+"Chair"]
    source.name="Editor "+source_name
    template.name="Editor "+template.name
    table_parts=set(source.children_recursive)
    fixed_seats={child for root in members(region) if root.type=="EMPTY" and root.name.startswith(title+" seat")
                 for child in root.children_recursive}
    assert len(fixed_seats)>0
    table=combine(source_name,table_parts,source.location)
    for key in ["felt_top_z","felt_radius","felt_half_len","rail_width"]:
        table[key]=source[key]
    combine(title+"Seats",fixed_seats)
    for obj in [template,*template.children_recursive]:
        obj.hide_set(False)
    context.view_layer.update()
    combine(title+"Chair",template.children_recursive)
    combine(title+"Decor",[obj for obj in members(region) if obj not in table_parts and obj not in fixed_seats])

props=["Coaster","Whisky","Wine","Ale","Negroni","Gin","Tonic","Coffee","Rabbit","EarNear","EarFar"]
with bpy.data.libraries.load(str(GAME/"tavern_scene.blend"),link=False) as (source,destination):
    assert set(props).issubset(source.objects)
    destination.objects=props[:]
for name,obj in zip(props,destination.objects):
    obj.name=name
    batch.objects.link(obj)
    obj.location=(0,0,0)
    obj.hide_viewport=False
    obj.hide_set(False)
    depot.append(obj)

for source in members("08_Cameras"):
    assert source.type == "CAMERA", source.name
    obj=source.copy()
    obj.name="View_"+("guests" if source.name == "lounge" else source.name)
    batch.objects.link(obj)
    depot.append(obj)
bpy.ops.object.select_all(action="DESELECT")
for obj in depot:
    obj.select_set(True)
for image in bpy.data.images:
    maximum=max(image.size)
    limit=1536 if "factory_brick" in image.name else 1024
    if maximum>limit:
        factor=limit/maximum
        image.scale(round(image.size[0]*factor),round(image.size[1]*factor))
bpy.ops.export_scene.gltf(filepath=str(GAME/"assets/tavern_rebuilt.glb"),export_format="GLB",
                         use_selection=True,export_extras=True,export_cameras=True,export_lights=False,
                         export_animations=False,export_meshopt_compression_enable=True,
                         export_image_format="WEBP",export_image_quality=88)
print(f"Baked {len(depot)} game nodes into tavern_rebuilt.glb",flush=True)
