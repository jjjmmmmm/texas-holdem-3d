"""Reception, lounge, private room and the props that make the space feel used."""
import math
import bpy
from mathutils import Matrix

import layout as plan
from bar import borrowed_glasses, pendant, spirit
from furniture import FELT_HEIGHT, empty, place_model
from studio import LIBRARY, OLD_TEXTURES, ROOT, assign, box, collection, illuminate, lathe, material, pipe, rect, text, texture


def rug(name, bounds, m, group):
    x,y,X,Y = bounds
    obj = rect(name, bounds, .008,.016,m["rug"],group,.006)
    for layer in obj.data.uv_layers.active.data:
        u,v = layer.uv
        layer.uv = ((u-x)/(X-x),(v-y)/(Y-y))
    return obj


def picture(name, x, y, z, w, h, m, group, show_from_north=False):
    front = .028 if show_from_north else -.028
    box(name+" timber frame", (x,y,z),(w,.055,h),m["walnut"],group,.015)
    panel = box(name+" recessed print", (x,y+front,z),(w-.044,.018,h-.044),m["poster"],group,.005)
    for layer in panel.data.uv_layers.active.data:
        u,v = layer.uv
        u = (u-x)/(w-.044)+.5
        layer.uv = (1-u if show_from_north else u, (v-z)/(h-.044)+.5)


def lamp(name, x, y, base, size, m, group, lt):
    z = base+size
    lathe(name+" weighted base", (x,y,0), [(.139*size,base),(.154*size,base+.017),(.147*size,base+.045)], m["brass"],group)
    pipe(name+" stem", [(x,y,base+.030),(x,y,z*.994)], .010,m["brass"],group)
    profile = [(.133*size,z),(.136*size,z+.015),(.080*size,z+.23*size),(.077*size,z+.23*size),(.131*size,z+.016)]
    lathe(name+" woven linen shade",(x,y,0),profile,m["linen"],group)
    illuminate(name+" quiet amber light",(x,y,z+.035),(x,y,base+.13),(1,.64,.37),18+size*14,.20,lt)


def coffee_table_round(x,y,group,m):
    lathe("Lounge pedestal and foot", (x,y,0), [(.192,.012),(.207,.027),(.174,.052),(.094,.12),(.068,.42),(.092,.61)],m["metal"],group)
    lathe("Solid walnut low drink table", (x,y,0), [(.274,.60),(.285,.610),(.285,.640),(.265,.655)],m["walnut"],group)


def coaster(x,y,z,group,m):
    lathe("Stamped leather coaster", (x,y,z),[(.049,0),(.051,.003),(.049,.008)],m["darkLeather"],group,steps=32)


def reception(g,m):
    group,lt = g["entrance"],g["light"]
    box("Stile-and-rail reception front", (5.92,-2.400,.566),(1.22,.053,.711),m["walnut"],group,.024,grain_along_z=True)
    for x in [5.53,5.91,6.29]:
        box("Reception cabinet raised field", (x,-2.365,.548),(.300,.035,.564),m["walnut"],group,.013,grain_along_z=True)
    box("Reception slim till foot", (6.26,-2.59,1.026),(.152,.17,.022),m["metal"],group,.009)
    tablet = box("Check-in tablet", (6.26,-2.60,1.12),(.238,.035,.172),m["metal"],group,.015)
    tablet.rotation_euler.x=-.30
    face=material("Muted blue check-in display", (.102,.177,.172), .36, emission=.52)
    panel=box("Inset check-in display", (6.26,-2.575,1.124),(.220,.008,.152),face,group,.010)
    panel.rotation_euler.x=-.30
    for x in [6.97,8.04]:
        for y in [-2.89,-2.58]:
            box("Waiting bench shaped leg", (x,y,.207),(.067,.068,.409),m["walnut"],group,.012)
    rect("Waiting bench frame", plan.WAITING,.397,.10,m["walnut"],group,.024)
    rect("Waiting bench leather seat",(6.83,-2.96,8.15,-2.50),.463,.10,m["leather"],group,.034)
    place_model("potted_plant_04","Lobby planted urn",(7.93,-3.03,.513),(.26,.27,.41),.17,group)
    rect("Street mat",(3.13,-3.30,4.68,-2.62),.012,.023,m["rug"],group,.008)
    rect("Exterior mat", (3.13,-3.92,4.68,-3.39), .009,.022,m["rug"],g["exterior"],.007)
    box("Branded entrance sign", (3.88,-3.479,2.91),(1.57,.103,.34),m["metal"],g["exterior"],.029)
    text("House exterior letters","LATE LAMP", (3.88,-3.536,2.925),.118,m["amber"],g["exterior"],rotation=(math.pi/2,0,0))
    text("House hours on the reveal","POKER  /  BAR", (5.08,-3.255,1.55),.105,m["brass"],group,
         rotation=(math.pi/2,0,math.pi))
    box("Exterior entry lamp", (4.87,-3.447,2.46),(.19,.134,.30),m["amber"],g["exterior"],.020)
    illuminate("Street entrance pool",(4.88,-3.56,2.44),(4.58,-3.66,.35),(1,.69,.41),38,.19,lt)
    lamp("Intake desk lamp",5.52,-2.62,1.022,.43,m,group,lt)
    text("Illuminated exit wayfinding","EXIT", (-3.158,2.31,2.51),.099,m["amber"],group,rotation=(math.pi/2,0,math.pi/2))


def social_room(g,m):
    group,lt=g["lounge"],g["light"]
    rug("Ox-blood patterned lounge wool", (5.14,-.57,8.32,3.18),m,group)
    place_model("mid_century_lounge_chair","Lounge walnut leather chair", (5.48,.86,.016),(.79,.84,.89),math.pi/2-.12,group)
    place_model("mid_century_lounge_chair","Window leather armchair", (6.64,-.18,.016),(.78,.83,.89),math.pi+.19,group)
    coffee_table_round(7.56,2.50,group,m)
    coffee_table_round(5.24,2.90,group,m)
    lamp("Window floor lamp",7.96,2.99,0,1.34,m,group,lt)
    lamp("Settee side lamp",5.22,2.94,.658,.51,m,group,lt)
    borrowed_glasses([("Negroni",(6.94,.98,.482)),("Coffee",(7.56,2.49,.658))],group)
    for x,y,z in [(6.94,.98,.481),(7.56,2.49,.655)]:
        coaster(x,y,z,group,m)
    for i,(at,ang) in enumerate([((6.45,.78,.486),.09),((6.52,.74,.505),-.21)]):
        book=box("House book cover", at,(.185,.252,.021),m["poster" if i else "leather"],group,.006)
        book.rotation_euler.z=ang
    x,y=7.24,.66
    lathe("Low snack bowl",(x,y,.480),[(.037,0),(.053,.017),(.072,.036),(.070,.041),(.060,.030),(.030,.009)],m["brass"],group)
    place_model("potted_plant_04","Lounge end plant",(7.98,-1.03,0),(.42,.43,.68),-.22,group)
    # A side street exists beyond the east windows. It uses the same licensed night plate as the front.
    vista = bpy.data.materials["Rain-wet street beyond glass"]
    plate=box("Reflection of the wet side street",(9.82,1.12,1.59),(.038,6.85,3.10),vista,g["exterior"])
    for uv in plate.data.uv_layers.active.data:
        uv.uv[0]=(uv.uv[0]+2.305)/6.85
        uv.uv[1]=(uv.uv[1]-.04)/3.10
    for y in [.04,1.96]:
        for i in range(8):
            yc=y+.055*i
            depth=.035*math.cos(i*math.tau/5)
            box("Heavy folded side drape",(8.555+depth,yc,1.67),(.050,.072,2.53),m["curtain"],group,.020)
        pipe("Curtain retainer",[(8.51,y-.018,1.14),(8.47,y+.20,1.13),(8.51,y+.43,1.14)],.011,m["brass"],group)


def private_room(g,m):
    group,lt=g["vip"],g["light"]
    rug("Deep pile private table rug",(-2.68,4.03,1.83,7.16),m,group)
    for x in [-2.90, -1.94, -.97, 0.04, 1.03, 2.04]:
        box("Walnut wainscot VIP framed panel",(x,7.760,.485),(.86,.048,.82),m["walnut"],group,.017,grain_along_z=True)
    for x in [-2.70,-1.73,-.74,.25,1.24,2.23]:
        box("Rear wall panel seam and bronze reveal",(x,7.784,1.76),(.028,.022,3.33),m["metal"],group,.003)
    for y in [3.80,4.83,5.86,6.89]:
        box("VIP room acoustically wrapped west panel",(-3.170,y,1.96),(.065,.93,2.02),m["acoustic"],group,.020)
        box("VIP room acoustically wrapped east panel",(2.497,y,1.97),(.083,.93,2.02),m["walnut"],group,.018,grain_along_z=True)
    case=( -1.76,7.39,.96,7.79)
    rect("Private showcase lower cabinet",case,.438,.86,m["walnut"],group,.017,grain_along_z=True)
    rect("Private showcase base course",(-1.82,7.36,1.02,7.82),.875,.065,m["walnut"],group,.012)
    box("Glass cabinet warm back lining",(-.40,7.765,1.844),(2.75,.033,1.80),m["walnut"],group,.008,grain_along_z=True)
    for x in [-1.77,-.81,.13,.98]:
        box("Display bay upright",(x,7.567,1.84),(.055,.355,1.78),m["walnut"],group,.014)
    for row,z in enumerate([1.24,1.77,2.30,2.72]):
        box("Display bay tray",(-.40,7.597,z),(2.77,.389,.055),m["walnut"],group,.010)
        box("Cabinet concealed light rail",(-.40,7.548,z-.037),(2.71,.011,.013),m["amber"],group,.003)
        if row < 3:
            light = illuminate("Private display cove",(-.40,7.66,z+.38),(-.40,7.55,z+.06),(1,.61,.32),16,2.64,lt,shape="RECTANGLE")
            light.data.size_y=.12
    for i,x in enumerate([-1.59,-1.38,-1.02,-.57,-.34,-.08,.38,.65,.80]):
        spirit(("MALT","PORT","OAK")[i%3],i%5,(x,7.588,1.805),.046+(i%3)*.004,.221+(i%4)*.022,
               ("bourbon","gin","whiskey")[i%3],m,group,i)
    borrowed_glasses([("Whisky",(-1.24,7.56,1.269)),("Wine",(.46,7.60,1.269))],group)
    box("Small private liquor fridge",(.64,7.366,.465),(.55,.092,.687),m["metal"],group,.017)
    box("Private fridge glass insert",(.64,7.314,.465),(.47,.021,.574),m["frosted"],group,.017)
    pipe("Private fridge pull",[(.81,7.297,.443),(.81,7.279,.577)],.012,m["brass"],group)
    for x in [-2.63,1.82]:
        picture("Private club wall print",x,7.717,1.76,.64,.87,m,group)
    for y in [3.47,7.56]:
        box("VIP indirect luminous cove",(-.346,y,3.318),(5.31,.028,.014),m["amber"],group,.004)
    for x in [-2.94,2.24]:
        box("VIP indirect side cove",(x,5.55,3.319),(.029,4.07,.014),m["amber"],group,.004)
    for x,y,z in [(-1.06,5.52,2.38),(.26,5.50,2.44)]:
        pendant("VIP glass and brass lantern",x,y,z,m,group,lt,21)
    box("Private scoreboard frame",(2.48,6.72,2.30),(.074,.64,.35),m["metal"],group,.014)
    screen=material("Quiet amber scoreboard",(.08,.09,.073),.39,emission=.39)
    box("Private scoreboard face", (2.437,6.72,2.30),(.019,.59,.30),screen,group,.011)
    text("Private room placard","PRIVATE ROOM", (1.86,3.068,2.45),.103,m["brass"],group,rotation=(math.pi/2,0,0))
    box("VIP waiting bench bolster",(-2.01,3.409,.491),(1.48,.371,.117),m["leather"],group,.033)
    box("VIP waiting bench base",(-2.01,3.409,.255),(1.40,.32,.39),m["walnut"],group,.035)


def standard_accents(g,m):
    group,lt=g["standard"],g["light"]
    rug("Plain weave ordinary table rug",(-2.19,-1.52,2.22,1.52),m,group)
    for x in [-.79,.79]:
        pendant("Ordinary table brass-shaded light",x,.02,2.43,m,group,lt,26)
    for i,x in enumerate([-2.42,-1.51]):
        picture("Poker rules and programme "+str(i+1),x,3.08,1.83,.63,.89,m,group)
    box("House blind clock backplate",(-.17,3.065,2.21),(1.02,.062,.45),m["metal"],group,.022)
    text("Board room title","01    HOLD'EM",(-.17,3.026,2.26),.101,m["amber"],group,rotation=(math.pi/2,0,0))
    text("Board table notice","STANDARD PLAY",(-.17,3.026,2.14),.038,m["cream"],group,rotation=(math.pi/2,0,0))
    box("Recessed utility tray on the side station",(-2.73,.66,.735),(.42,.29,.041),m["metal"],g["decor"],.018)
    box("Under-tray side station",(-2.73,.66,.340),(.385,.278,.667),m["walnut"],g["decor"],.026)


def poker_display(g,m):
    group = collection("Showroom staged props",g["props"])
    for axis in [plan.STANDARD,plan.VIP]:
        x,y=axis
        for n in range(5):
            card = empty(f"Table demo card {n+1}",group,(x+(n-2)*.076,y-.082,FELT_HEIGHT+.002))
            pale=material(f"Display ivory card {n}",(.72,.70,.61),.57)
            block=box("Real card thickness", (0,0,.002),(.0627,.0878,.0031),pale,group,.0016)
            block.parent=card
            suit = ["A","K","Q","J","10"][n]
            stamp = text("Printed demo rank",suit,(-.011,.026,.0041),.013,m["darkRed" if n in [1,2] else "ink"],group)
            stamp.parent=card
        for i,(xx,yy) in enumerate([(.17,.113),(.21,.141),(-.36,-.315),(-.308,-.315),(.53,.28)]):
            for stack in range([6,11,8,5,7][i]):
                chip=lathe("Thin faced poker display chip",(x+xx,y+yy,FELT_HEIGHT+stack*.0034),
                           [(.0183,0),(.0195,.0005),(.0195,.0029),(.0183,.0034)],
                           m[("darkRed","gin","cream","metal","bourbon")[i]],group,steps=30)
                chip.rotation_euler.z=stack*.142


def finish_rooms(g,m):
    m["poster"]=material("House programme ink on rag stock",(.33,.23,.12),.89)
    texture(m["poster"],LIBRARY/"house-poster.jpg","Base Color")
    m["rug"]=material("Woven heritage rug",(.18,.066,.044),.92)
    texture(m["rug"],LIBRARY/"woven-house-rug.jpg","Base Color")
    texture(m["rug"],OLD_TEXTURES/"poly_wool_herringbone_nor_gl.jpg","Normal",strength=.31)
    m["curtain"]=material("Velvet in burnished wine",(.108,.019,.026),.8)
    texture(m["curtain"],OLD_TEXTURES/"velour_velvet_nor_gl.jpg","Normal",strength=.57)
    m["acoustic"]=material("Acoustic tuft board in walnut brown",(.105,.058,.035),.88)
    texture(m["acoustic"],OLD_TEXTURES/"poly_wool_herringbone_nor_gl.jpg","Normal",strength=.38)
    reception(g,m)
    social_room(g,m)
    private_room(g,m)
    standard_accents(g,m)
    poker_display(g,m)
