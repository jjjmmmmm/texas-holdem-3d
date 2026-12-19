"""Reception, lounge, private room and the props that make the space feel used."""
import math
import bpy

import layout as plan
from bar import borrowed_glasses, pendant, spirit
from furniture import FELT_HEIGHT, empty, place_model
from studio import LIBRARY, OLD_TEXTURES, box, collection, illuminate, lathe, material, mesh, pipe, rect, text, texture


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


def gathered_velvet(center, mat, group):
    nu, nv = 44, 24
    vertices = []
    for row in range(nv+1):
        v=row/nv
        gather=math.exp(-((v-.30)/.19)**2)
        for col in range(nu+1):
            u=col/nu-.5
            fold=math.cos(u*math.tau*5+.39*math.sin(v*math.pi))
            vertices.append((8.55 + fold*(.031-.013*gather), center + u*(.47-.20*gather),
                             .37 + v*2.57 + .010*fold*(1-v)))
    faces=[(row*(nu+1)+col,row*(nu+1)+col+1,(row+1)*(nu+1)+col+1,(row+1)*(nu+1)+col)
           for row in range(nv) for col in range(nu)]
    cloth=mesh("Tailored heavy velvet curtain",vertices,faces,mat,group)
    uv=cloth.data.uv_layers.new()
    for face in cloth.data.polygons:
        face.use_smooth=True
        for loop in face.loop_indices:
            i=cloth.data.loops[loop].vertex_index
            uv.data[loop].uv=(i%(nu+1)/nu,i//(nu+1)/nv)
    cloth.modifiers.new("Lined curtain thickness","SOLIDIFY").thickness=.006
    pipe("Brass curtain retainer",[(8.55,center-.135,1.141),(8.488,center-.06,1.128),
        (8.479,center+.065,1.127),(8.55,center+.135,1.141)],.010,
        bpy.data.materials["Brushed aged brass"],group)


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
    box("Entrance etched opening-hours plate",(5.06,-3.458,1.52),(.39,.061,.34),m["metal"],g["exterior"],.012)
    for line,z,size in [("POKER / BAR",1.61,.034),("OPEN 18:00",1.535,.034),("LAST POUR 02:00",1.47,.024)]:
        text("Etched opening hours",line,(5.06,-3.494,z),size,m["brass"],g["exterior"],rotation=(math.pi/2,0,0))
    box("Exterior entry lamp", (4.87,-3.447,2.46),(.19,.134,.30),m["amber"],g["exterior"],.020)
    illuminate("Street entrance pool",(4.88,-3.56,2.44),(4.58,-3.66,.35),(1,.69,.41),38,.19,lt)
    lamp("Intake desk lamp",5.52,-2.62,1.022,.43,m,group,lt)
    text("Illuminated exit wayfinding","EXIT", (-3.158,2.31,2.51),.099,m["amber"],group,rotation=(math.pi/2,0,math.pi/2))


def cushion(center, angle, group, m):
    """Two gently gathered velvet faces joined along a piped edge."""
    n = 30
    verts, faces = [], []
    for side in (-1, 1):
        start = len(verts)
        for row in range(n+1):
            v = 2*row/n-1
            for col in range(n+1):
                u = 2*col/n-1
                fullness = max(0,(1-u*u)*(1-v*v))**.48
                pinch = .012*math.cos(17*u+v)*v**6 + .009*math.sin(15*v+u)*u**6
                verts.append((.183*u*(1-.065*v*v),side*(.002+(.093+pinch)*fullness),
                              .152*v*(1-.055*u*u)))
                if row and col:
                    k = start+row*(n+1)+col
                    face = (k-n-2,k-n-1,k,k-1)
                    faces.append(face if side == -1 else face[::-1])
    border = [i for i in range(n)] + [i*(n+1)+n for i in range(n)] + [
        (n+1)**2-1-i for i in range(n)] + [(n-i)*(n+1) for i in range(n)]
    size = (n+1)**2
    for a,b in zip(border,border[1:]+border[:1]):
        faces.append((b,a,a+size,b+size))
    pad = mesh("Copper velvet lumbar cushion",verts,faces,m["curtain"],group)
    uv = pad.data.uv_layers.new()
    for face in pad.data.polygons:
        face.use_smooth = True
        for loop in face.loop_indices:
            x,_,z = verts[pad.data.loops[loop].vertex_index]
            uv.data[loop].uv = (x/.36+.5,z/.31+.5)
    cord = pipe("Cushion welt", [(verts[i][0],0,verts[i][2]) for i in border+[0]],.0032,m["leather"],group)
    for item in (pad,cord):
        item.location = center
        item.rotation_euler = (-.21,0,angle)


def social_room(g,m):
    group,lt=g["lounge"],g["light"]
    rug("Ox-blood patterned lounge wool", (5.14,-.57,8.32,3.18),m,group)
    place_model("mid_century_lounge_chair","Lounge walnut leather chair", (5.48,.86,.016),(.79,.84,.89),math.pi/2-.12,group)
    place_model("mid_century_lounge_chair","Window leather armchair", (6.64,-.18,.016),(.78,.83,.89),math.pi+.19,group)
    coffee_table_round(7.625,2.655,group,m)
    coffee_table_round(5.15,2.77,group,m)
    lamp("Window floor lamp",8.10,3.00,.016,1.34,m,group,lt)
    lamp("Settee side lamp",5.15,2.77,.655,.51,m,group,lt)
    borrowed_glasses([("Negroni",(6.76,1.17,.489)),("Coffee",(7.625,2.645,.663))],group)
    for x,y,z in [(6.76,1.17,.481),(7.625,2.645,.655)]:
        coaster(x,y,z,group,m)
    for i,(at,ang) in enumerate([((6.27,.97,.4915),.09),((6.34,.93,.5125),-.21)]):
        book=box("House book cover", at,(.185,.252,.021),m["poster" if i else "leather"],group,.006)
        book.rotation_euler.z=ang
    x,y=7.06,.85
    lathe("Low snack bowl",(x,y,.480),[(.037,0),(.053,.017),(.072,.036),(.070,.041),(.060,.030),(.030,.009)],m["brass"],group)
    roasted=material("Roasted almond skin",(.35,.15,.051),.71)
    for i,(dx,dy) in enumerate([(-.025,.012),(.015,-.018),(.031,.016),(-.006,-.03),(.003,.022)]):
        nut=lathe("A few roasted almonds",(x+dx,y+dy,.503),
            [(.003,0),(.011,.005),(.013,.011),(.004,.016)],roasted,group,steps=12,scale=(1,.52,1))
        nut.rotation_euler.z=i*.91
    cushion((6.84,2.81,.593),-.12,group,m)
    cushion((7.89,1.78,.6345),-math.pi/2+.09,group,m)
    menu=box("Folded drinks menu in the lounge",(6.46,1.23,.485),(.161,.106,.008),m["cream"],group,.002)
    menu.rotation_euler.z=-.12
    place_model("potted_plant_04","Lounge end plant",(7.98,-1.03,0),(.42,.43,.68),-.22,group)
    # A side street exists beyond the east windows. It uses the same licensed night plate as the front.
    vista = bpy.data.materials["Rain-wet street beyond glass"]
    plate=box("Reflection of the wet side street",(9.82,1.12,1.59),(.038,6.85,3.10),vista,g["exterior"])
    for uv in plate.data.uv_layers.active.data:
        uv.uv[0]=(uv.uv[0]+2.305)/6.85
        uv.uv[1]=(uv.uv[1]-.04)/3.10
    for y in [.24,2.17]:
        gathered_velvet(y,m["curtain"],group)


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
    picture("Private club programme",-2.63,7.717,1.77,.64,.87,m,group)
    box("Framed poker medallion display", (1.82,7.716,1.77),(.64,.067,.80),m["metal"],group,.020)
    for i,(x,z) in enumerate([(1.67,1.86),(1.95,1.86),(1.81,1.63)]):
        medal=lathe("Private club commemorative medallion",(x,7.659,z),
            [(.061,0),(.070,.009),(.071,.018),(.067,.027)],m["brass"],group)
        medal.rotation_euler.x=math.pi/2
        text("Medallion numeral",str(i+1),(x,7.629,z),.045,m["ink"],group,rotation=(math.pi/2,0,0))
    for x,radius,z in [(-.22,.069,2.328),(.47,.063,2.328)]:
        lathe("Private top shelf decanter or award",(x,7.612,z),[(.84*radius,0),(radius,.028),(radius,.113),
              (.61*radius,.163),(.37*radius,.190),(.38*radius,.223),(.51*radius,.232)],m["brass" if x>.0 else "bourbon"],group)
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
    box("VIP banquette piped seat",(-2.01,3.49,.491),(1.48,.39,.138),m["leather"],group,.044)
    box("VIP waiting bench base",(-2.01,3.492,.255),(1.40,.32,.39),m["walnut"],group,.035)
    back=box("VIP private leather banquette back",(-2.01,3.328,.764),(1.47,.115,.448),m["leather"],group,.046)
    back.rotation_euler.x=.06
    for x in [-2.45,-2.16,-1.88,-1.59]:
        lathe("Inset antique banquette button",(x,3.387,.782),
              [(.015,0),(.013,.006),(.008,.009)],m["darkLeather"],group,steps=18).rotation_euler.x=-math.pi/2


def standard_accents(g,m):
    group,lt=g["standard"],g["light"]
    rug("Plain weave ordinary table rug",(-2.19,-1.52,2.22,1.52),m,group)
    for x in [-.79,.79]:
        pendant("Ordinary table brass-shaded light",x,.02,2.43,m,group,lt,26)
    picture("Poker programme",-2.40,3.08,1.83,.63,.89,m,group)
    box("Lettered rules frame",(-1.53,3.082,1.83),(.59,.063,.83),m["metal"],group,.023)
    text("Rules card headline","HOUSE RULES",(-1.53,3.047,2.091),.054,m["cream"],group,rotation=(math.pi/2,0,0))
    for i,line in enumerate(["TEXAS HOLD'EM","TWO HOLE CARDS","FIVE COMMON CARDS","BEST FIVE PLAY"]):
        text("Rules card line",line,(-1.53,3.045,1.953-i*.090),.032,m["cream"],group,rotation=(math.pi/2,0,0))
    box("House blind clock backplate",(-.17,3.065,2.21),(1.02,.062,.45),m["metal"],group,.022)
    text("Board room title","01    HOLD'EM",(-.17,3.026,2.26),.101,m["amber"],group,rotation=(math.pi/2,0,0))
    text("Board table notice","STANDARD PLAY",(-.17,3.026,2.14),.038,m["cream"],group,rotation=(math.pi/2,0,0))
    box("Recessed utility tray on the side station",(-2.73,.66,.735),(.42,.29,.041),m["metal"],g["decor"],.018)
    box("Under-tray side station",(-2.73,.66,.340),(.385,.278,.667),m["walnut"],g["decor"],.026)
    rack=box("Covered cashier's spare chip rack",(-2.73,.66,.779),(.261,.132,.048),m["walnut"],g["decor"],.012)
    rack.rotation_euler.z=.05
    box("House spare deck carton",(-2.74,.735,.784),(.075,.100,.022),m["darkRed"],g["decor"],.002)


def poker_display(g,m):
    group = collection("Showroom staged props",g["props"])
    pale=material("Cream linen face stock",(.76,.74,.64),.54)
    print_stock=material("Printed poker artwork on uncoated card",(.9,.86,.76),.82)
    texture(print_stock,LIBRARY/"showroom-cards.jpg","Base Color")
    chip_green=material("Dense green ceramic chip",(.052,.195,.112),.53)
    chip_colors=[m["darkRed"],chip_green,m["cream"],m["metal"],m["brass"]]
    for axis in [plan.STANDARD,plan.VIP]:
        x,y=axis
        for n in range(5):
            card=box(f"Bound and printed display card {n+1}", (0,0,0),(.0627,.0878,.0031),pale,group,.001)
            card.location=(x+(n-2)*.076,y-.143,FELT_HEIGHT+.00155)
            card.data.materials.append(print_stock)
            for face in card.data.polygons:
                if face.normal.z < .99:
                    continue
                face.material_index=1
                for loop in face.loop_indices:
                    vertex=card.data.vertices[card.data.loops[loop].vertex_index].co
                    card.data.uv_layers.active.data[loop].uv=((n+.012+.976*(vertex.x/.0627+.5))/5,vertex.y/.0878+.5)
        for i,(xx,yy) in enumerate([(.17,.113),(.21,.141),(-.36,-.315),(-.308,-.315),(.53,.28)]):
            count=[6,11,8,5,7][i]
            for stack in range(count):
                shift=.001*math.sin(stack*1.8+i)
                chip=lathe("Thin faced poker display chip",(x+xx+shift,y+yy,FELT_HEIGHT+stack*.0034),
                           [(.0183,0),(.0195,.0005),(.0195,.0029),(.0183,.0034)],
                           chip_colors[i],group,steps=30)
            z=FELT_HEIGHT+count*.0034
            lathe("Inlaid chip centre",(x+xx+shift,y+yy,z),[(.012,0),(.012,.0004)],pale,group,steps=24)
            text("Printed chip denomination",["5","25","100","500","1K"][i],(x+xx+shift,y+yy-.003,z+.00095),.008,m["ink"],group,relief=0)
        for n,(legend,xx,yy) in enumerate([("D",.42,-.24),("SB",-.59,.24),("BB",-.48,.25),("ALL IN",.42,.32)]):
            z=FELT_HEIGHT+.001
            lathe("Engraved table marker "+legend,(x+xx,y+yy,z),[(.022,0),(.025,.002),(.024,.005)],
                  m["darkRed"] if n==3 else m["brass"],group,steps=32,scale=(1.42 if n==3 else 1,1,1))
            text("Marker lettering "+legend,legend,(x+xx,y+yy-.004,z+.00572),.010,pale,group,relief=0)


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
