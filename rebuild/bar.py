"""Bar shelves, fixtures and realistic service workflow."""
import math
import random
import bpy

import layout as plan
from furniture import boolean_hole, empty, parent_new
from studio import LIBRARY, ROOT, assign, box, collection, illuminate, lathe, material, mesh, pipe, rect, text, texture


def borrowed_glasses(placements, group):
    with bpy.data.libraries.load(str(ROOT.parent / "tavern_scene.blend"), link=False) as (source, dest):
        dest.objects = [name for name, _ in placements if name in source.objects]
    for obj, (name, position) in zip(dest.objects, placements):
        assign(obj, group)
        obj.name = name + " · serviced glass"
        obj.location = position
        obj.hide_render = False
        obj.hide_viewport = False


def pendant(name, x, y, z, m, group, lights, power=36):
    origin = (x,y,0)
    lathe(name+" spun brass shade", origin, [(.193,z+.004),(.208,z+.019),(.191,z+.035),(.126,z+.058),(.074,z+.109),(.060,z+.129)], m["brass"], group)
    lathe(name+" rounded glass bell", origin, [(.040,z-.182),(.073,z-.165),(.102,z-.115),(.110,z-.041),
                                                 (.108,z+.016),(.101,z+.028),(.094,z+.019),(.101,z-.047),(.091,z-.104),(.061,z-.153),(.037,z-.169)], m["clearglass"], group)
    lathe(name+" filament", origin, [(.010,z-.135),(.020,z-.111),(.020,z-.050),(.012,z-.021)], m["amber"], group, steps=24)
    for i in range(6):
        angle = math.tau*i/6
        pipe(name+" black iron guard", [(x+radius*math.cos(angle),y+radius*math.sin(angle),z+h)
             for radius,h in [(.103,.014),(.122,-.051),(.106,-.121),(.061,-.168),(.012,-.188)]], .003, m["metal"], group)
    pipe(name+" suspended rod", [(x,y,z+.125),(x,y,3.62)], .009,m["metal"],group)
    illuminate(name+" controlled pool", (x,y,z-.103),(x,y,1.07), (1,.70,.39),power,.23,lights)


def package_colors(m):
    m.update({
        "clearglass": material("Bar crystal IOR 1.45", (.77,.86,.86), .095, transmission=.97, alpha=.28),
        "whiskey": material("Honey whisky", (.40,.133,.022), .10, transmission=.72, alpha=.91),
        "vermouth": material("Oxblood vermouth", (.16,.014,.017), .13, transmission=.60, alpha=.91),
        "greenGlass": material("Cypress green bottle", (.125,.31,.17), .10, transmission=.91, alpha=.38),
        "gin": material("Herbal gold spirit", (.32,.29,.084), .11, transmission=.65, alpha=.88),
        "bourbon": material("Burnt caramel spirit", (.27,.066,.013), .112, transmission=.67, alpha=.92),
        "clear": material("Cloudless clear glass", (.88,.94,.93), .062, transmission=.96, alpha=.34),
        "ink": material("Charcoal label ink", (.032,.016,.012), .84),
        "cream": material("Worn rag paper", (.66,.50,.32), .91),
        "blackLabel": material("Dark bottle label stock", (.050,.057,.048), .78),
        "darkRed": material("Oxblood wine foil", (.38,.077,.033), .48, .32),
        "rubber": material("Working bar rubber", (.023,.019,.018), .87),
        "bottleLabel": material("Ink and fibre on paper labels", (.66,.48,.31), .86),
    })
    texture(m["bottleLabel"], LIBRARY / "bar-labels.jpg", "Base Color")


def spirit(name, shape, at, radius, height, tone, m, group, index):
    x,y,z = at
    shoulder, neck, sides = [
        (.61,.44,48),(.75,.32,48),(.57,.50,16),(.78,.29,48),(.61,.38,20),(.72,.38,48),
    ][shape]
    profile = [(.86,0),(1,.03),(1,shoulder),(.96,shoulder+.065),(neck+.15,shoulder+.155),
               (neck,.94),(neck*1.18,.965),(neck*1.18,.998)]
    outer = [(radius*a,height*b) for a,b in profile]
    tint = "greenGlass" if tone == "gin" else "clear"
    inner = [(a-.0026,b) for a,b in reversed(outer[1:])]
    lathe(name+" glass walls", at, outer + inner + [(radius*.80,.005)], m[tint],group,steps=sides)
    fill = min(shoulder-.016, (.43,.56,.67,.51,.61)[index%5]) * height
    liquid_radius = radius - .0034
    lathe(name+" fill and curved meniscus", at, [
        (liquid_radius*.9,.006),(liquid_radius,.011),(liquid_radius,fill),(liquid_radius*.97,fill-.001),(.002,fill-.001),
    ],m[tone],group,steps=sides)
    cap = ("brass","darkRed","metal")[index%3]
    lathe(name+" foil and cap", at, [(radius*neck*1.1,height*.982),(radius*neck*1.15,height*1.022),
                                    (radius*neck*1.03,height*1.038)], m[cap], group,steps=36)
    h = height * (.20 + .038*(index%3))
    base = z + h * (.60 if shape == 4 else .88)
    angles = [(-.74+1.48*i/20) for i in range(21)]
    vertices = [(x+(radius+.0016)*math.sin(a),y-(radius+.0016)*math.cos(a),base+d) for d in [0,h] for a in angles]
    paper = mesh(name+" curved paper label",vertices,[(i,i+1,i+22,i+21) for i in range(20)],m["bottleLabel"],group)
    uv = paper.data.uv_layers.new()
    slot = (index+shape)%8
    for loop in paper.data.loops:
        col,row = loop.vertex_index%21,loop.vertex_index//21
        uv.data[loop.index].uv = ((slot%4 + .04 + .92*col/20)/4,(1-slot//4 + .04 + .92*row)/2)


def stool_template(group,m):
    parts = set(group.objects)
    root = empty("Walnut bar stool template",group)
    for x in [-.149,.149]:
        for y in [-.142,.142]:
            pipe("Bar stool sculpted legs", [(x*1.26,y*1.18,.009),(x*1.05,y*1.05,.312),(x,y,.741)], .026,m["walnut"],group)
    ring = [(math.cos(i*math.tau/48)*.208,math.sin(i*math.tau/48)*.202,.316) for i in range(49)]
    pipe("Brass stool foot ring", ring, .010,m["brass"],group)
    lathe("Turned timber stool seat", (0,0,0), [(1,.695),(1,.722),(.97,.750)], m["walnut"],group,scale=(.223,.211,1))
    lathe("Saddle cushion in chestnut", (0,0,0), [(.955,.744),(1,.757),(.983,.779),(.87,.796),(.02,.799)], m["leather"],group,scale=(.225,.215,1))
    for x in [-.160,.160]:
        pipe("Backrest post", [(x,.130,.714),(x,.157,.909),(x,.172,1.000)], .023,m["walnut"],group)
    box("Low upholstered back", (0,.171,.969),(.366,.078,.168),m["leather"],group,.038)
    parent_new(group, parts, root)
    return root


def bar_seats(g,m):
    group, source = g["bar"], collection_for_stools(g)
    model = stool_template(source,m)
    for i in range(7):
        stool = empty(f"Guest bar stool {i+1:02}",group,(3.35+i*.64, 4.89 + (.045 if i==2 else 0),0))
        stool.rotation_euler.z = (-.07,.025,0,.10,-.03,.04,-.04)[i]
        for item in model.children:
            duplicate = item.copy()
            group.objects.link(duplicate)
            duplicate.name = stool.name+" · "+item.name
            duplicate.parent = stool
    for item in [model,*model.children]:
        item.hide_render = True
        item.hide_set(True)


def collection_for_stools(g):
    from studio import collection
    return collection("Bar stool source",g["props"])


def water_station(group,m):
    x,y,z = 3.70,7.55,.991
    cutter = box("Sink recess tool", (x,y,z),(.535,.323,.31),None,group,.036)
    recess = cutter.modifiers.get("Milled edges")
    if recess:
        bpy.context.view_layer.objects.active = cutter
        bpy.ops.object.modifier_apply(modifier=recess.name)
    boolean_hole(bpy.data.objects["Recessed rear worktop"], cutter)
    cutter = box("Cabinet sink pocket", (x,y,.943),(.518,.306,.24),None,group)
    boolean_hole(bpy.data.objects["Rear modular base"], cutter)
    rect("Sink pressed steel bottom", (x-.254,y-.150,x+.254,y+.150), .856,.028,m["steel"],group,.015)
    for nx in [-.258,.258]:
        box("Basin vertical steel wall", (x+nx,y,.926),(.022,.322,.144),m["steel"],group,.006)
    for ny in [-.155,.155]:
        box("Basin long steel wall", (x,y+ny,.926),(.504,.021,.144),m["steel"],group,.006)
        box("Folded sink edge", (x,y+ny*1.08,1.001),(.586,.043,.010),m["steel"],group,.008)
    lathe("Drain and strainer", (x-.12,y+.057,0), [(.030,.865),(.029,.873),(.026,.876)], m["rubber"],group)
    pipe("Curved brass sink faucet",[(x+.13,y+.173,1.003),(x+.13,y+.173,1.244),
        (x+.13,y+.156,1.283),(x+.13,y+.124,1.304),(x+.13,y+.072,1.300),(x+.13,y+.038,1.268),(x+.13,y+.029,1.227)], .018,m["brass"],group)


def espresso(group,m):
    x,y = 4.61,7.51
    box("Espresso machine satin shell", (x,y,1.199),(.666,.403,.383),m["steel"],group,.042)
    box("Enameled front fascia", (x,y-.202,1.265),(.588,.033,.139),m["metal"],group,.019)
    box("Ribbed cup tray", (x,y-.246,1.032),(.584,.165,.041),m["steel"],group,.014)
    for i in range(13):
        box("Drip grid bar", (x-.267+i*.042,y-.259,1.056),(.010,.127,.010),m["metal"],group,.003)
    for q in [-.156,.156]:
        lathe("Espresso group portafilter", (x+q,y-.178,0),[(.069,1.161),(.075,1.171),(.074,1.207)],m["brass"],group)
        pipe("Black portafilter grip",[(x+q,y-.184,1.180),(x+q,y-.317,1.165)],.012,m["rubber"],group)
        lathe("Stackable demitasse", (x+q,y-.008,0),[(.036,1.391),(.046,1.401),(.052,1.472),(.047,1.471),(.039,1.407)],m["cream"],group)
    pipe("Steam wand", [(x+.299,y-.17,1.188),(x+.324,y-.216,1.143),(x+.333,y-.321,1.101)], .007,m["steel"],group)
    text("Espresso enclosure maker badge", "LATE LAMP", (x,y-.224,1.286),.035,m["cream"],group,rotation=(math.pi/2,0,0))


def taps(group,m):
    x,y = 6.31, 7.56
    plate = (x-.33,y-.245,x+.36,y-.088)
    rect("Black beer drip tray", plate, 1.008,.034,m["rubber"],group,.014)
    for i in range(4):
        stem=x-.229+i*.148
        lathe("Beer tower rosette", (stem,y,0),[(.046,1.001),(.047,1.019),(.034,1.041)],m["brass"],group)
        pipe("Swan neck tap",[(stem,y,1.025),(stem,y,1.288),(stem,y-.027,1.341),(stem,y-.090,1.361),
            (stem,y-.147,1.339),(stem,y-.160,1.267)], .019,m["brass"],group)
        pipe("Tap lever",[(stem,y-.125,1.319),(stem,y-.143,1.453)], .013,m["rubber"],group)
        dial=lathe("Tap brass brand medallion", (stem,y-.164,1.388),[(.036,0),(.039,.006),(.034,.011)],
                   m[("cream","gin","darkRed","ink")[i]],group,steps=26)
        dial.rotation_euler.x=math.pi/2


def cold_storage(group,m):
    for name,x,w in [("Underbar ice maker", 5.47,.51),("Glass-front beverage fridge",7.23,.62)]:
        box(name+" flush enclosure", (x,7.335,.385),(w,.130,.695),m["metal"],group,.029)
        if x>7:
            box(name+" tinted glass door", (x,7.263,.448),(w-.069,.033,.536),m["clearglass"],group,.014)
            dark = material("Shadow behind cold display", (.009,.016,.017), .78)
            box("Fridge interior panel", (x,7.282,.448),(w-.080,.006,.520),dark,group,.01)
            for level in range(2):
                for i in range(6):
                    lathe("Coloured cold can", (x-.21+i*.079,7.255,0), [(.028,.229+level*.22),(.029,.240+level*.22),
                          (.029,.351+level*.22),(.026,.358+level*.22)],m[("gin","amber","darkRed")[i%3]],group,steps=24)
        else:
            box(name+" raised stainless door", (x,7.25,.408),(w-.069,.041,.574),m["steel"],group,.015)
        box(name+" grab handle", (x+.17,7.212,.611),(.097,.030,.023),m["steel"],group,.007)


def finish_bar(g,m):
    package_colors(m)
    group, light = g["bar"],g["light"]
    bottles = collection("Bar bottle display glass", group)
    mirror = material("Smoked bronze mirror", (.56,.43,.33), .088, .94)
    for x in [4.22, 5.45, 6.68]:
        box("Inset bronze mirror panel", (x, 7.766, 1.966), (1.18, .025, 1.34), mirror, group, .003)
    randomizer = random.Random(1776)
    names = ["MALT","RYE","IRIS","NO. 7","CITRUS","ASH","VERMUT","DRY","OAK","BLUE","AMARO","PORT"]
    tones = ["whiskey","bourbon","gin","clear","whiskey","vermouth","gin","clear"]
    for level,z in enumerate([1.407,1.827,2.257]):
        for i in range(26):
            if (i+level*2)%13==10 or (level==2 and i>=23):
                continue
            x = 3.24 + i*.159 + randomizer.uniform(-.014,.014)
            y = 7.627+randomizer.uniform(-.023,.024)
            shape = (i+level*3)%6
            r = randomizer.uniform(.041,.058)
            h = randomizer.uniform(.204,.334)
            spirit(names[(i+2*level)%len(names)],shape,(x,y,z),r,h,tones[(i+level)%len(tones)],m,bottles,i)
        source = illuminate("Continuous gold shelf bounce", (5.37,7.72,z+.32),(5.4,7.55,z+.13), (1,.61,.26), 28,4.23,light,shape="RECTANGLE")
        source.data.size_y=.145
        source.visible_glossy=False
    for i,(x,z) in enumerate([(3.84,2.62),(5.45,2.74),(7.00,2.62)]):
        pendant("Bar caged pendant "+str(i+1),x,5.72,z,m,group,light)
    water_station(group,m)
    espresso(group,m)
    taps(group,m)
    cold_storage(group,m)
    for y in [7.445, 7.558]:
        box("Stemware rack routed walnut rail", (7.16,y,2.590),(.65,.022,.038),m["walnut"],group,.006)
    for x in [6.98, 7.12, 7.26, 7.40]:
        lathe("Stemware hung by its foot", (x,7.50,0),[
            (.048,2.363),(.057,2.394),(.052,2.438),(.012,2.475),(.005,2.483),
            (.005,2.587),(.039,2.592),(.039,2.602),(.008,2.605)],m["clearglass"],group,steps=40)
    lathe("Cold brass ice bucket", (6.32,7.55,0),[
        (.065,.994),(.071,1.006),(.092,1.145),(.097,1.153),(.094,1.161),
        (.087,1.154),(.065,1.016)],m["steel"],group)
    for x in [6.29,6.33,6.36]:
        piece=box("Wet clear ice in service bucket",(x,7.55,1.125),(.035,.034,.041),m["clearglass"],group,.007)
        piece.rotation_euler.z=(x-6.22)*8
    bar_seats(g,m)
    front = bpy.data.objects["FrontBar"]
    old = set(group.objects)
    rect("Counter service mat", (5.19,5.44,5.92,5.77),1.126,.013,m["rubber"],group,.012)
    lathe("Brushed cocktail shaker", (5.65,5.60,0),[(.041,1.137),(.049,1.148),(.034,1.287),(.027,1.315),(.020,1.327)],m["steel"],group)
    lathe("Double measure jigger", (5.41,5.60,0),[(.036,1.134),(.016,1.188),(.010,1.199),(.032,1.240),(.028,1.243),(.015,1.206)],m["brass"],group)
    menu = box("Counter drinks list stand", (6.79,5.62,1.256),(.35,.038,.255),m["walnut"],group,.010)
    menu.rotation_euler.x=.16
    text("Counter menu title", "BAR LIST", (6.79,5.595,1.284),.032,m["cream"],group,rotation=(math.pi/2,0,0))
    text("Counter menu index", "DRINKS   /   COFFEE", (6.79,5.595,1.249),.011,m["cream"],group,rotation=(math.pi/2,0,0))
    borrowed_glasses([("Whisky",(4.46,5.59,1.126)),("Wine",(7.15,5.51,1.126))],group)
    box("Walnut napkin case",(6.23,5.60,1.166),(.164,.155,.080),m["walnut"],group,.012)
    for i in range(4):
        napkin=box("Neatly folded cocktail napkin",(6.23,5.56,1.207+i*.0016),(.103,.079,.002),m["cream"],group,.001)
        napkin.rotation_euler.z=.015*i
    for x,y in [(4.46,5.59),(7.15,5.51)]:
        lathe("Softened leather coaster", (x,y,0), [(.056,1.124),(.054,1.133)],m["darkLeather"],group,steps=36)
    parent_new(group,old,front)
    assert len([obj for obj in group.objects if obj.name.startswith("Guest bar stool") and obj.type=="EMPTY"]) == 7
