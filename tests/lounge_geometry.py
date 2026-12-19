"""Run inside Blender with the editable tavern loaded."""
import bpy
from mathutils.bvhtree import BVHTree

scene = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
def tree(prefix):
    vertices, polys = [], []
    for obj in bpy.data.collections['05_Lounge'].all_objects:
        if obj.name.startswith(prefix) and obj.type in ('MESH', 'CURVE'):
            ev = obj.evaluated_get(dg)
            data = ev.to_mesh()
            start = len(vertices)
            vertices.extend(ev.matrix_world @ v.co for v in data.vertices)
            polys.extend([start+i for i in face.vertices] for face in data.polygons)
            ev.to_mesh_clear()
    assert vertices, prefix
    return BVHTree.FromPolygons(vertices, polys)

rounds = tree('Solid walnut low drink table')
for name in ['Long Chesterfield', 'Cognac settee']:
    sofa = tree(name)
    for other in ['Solid walnut low drink table', 'Lounge pedestal and foot', 'Window floor lamp',
                  'Walnut tea table top', 'Settee side lamp', 'Coffee · serviced glass']:
        contacts = sofa.overlap(rounds if other.startswith('Solid') else tree(other))
        assert not contacts, (name, other, len(contacts))
    pad = next(o for o in scene.objects if o.name.startswith('Copper velvet lumbar')
               and (o.location.x > 7.5) == name.startswith('Long'))
    contact = [sofa.find_nearest(pad.matrix_world @ v.co) for v in pad.data.vertices]
    depths = [(n.dot(pad.matrix_world @ v.co-hit),hit) for v,(hit,n,_,_) in zip(pad.data.vertices,contact)]
    gap = min(d for d,h in depths if h.z < .50)
    assert -.001 < gap < .001 and min(d for d,h in depths) > -.001, (name,gap)
    print(name, 'pad contact (mm)', round(1000*gap,2))
print('PASS sofa clearance')
