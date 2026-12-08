"""Draw and check the measured desktop tavern plan in metres."""
from pathlib import Path
from math import hypot
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
WALLS = (-5.05, -4.25, 5.47, 3.96)
DOOR = (.51, 1.69)
FRONT = (2.665, -1.075, 3.375, 1.415)
BACK = (4.60, -1.02, 5.11, 1.36)
POKER_CLEARANCE = (-2.125, -1.675, 2.125, 1.675)
COUNTER_STOOLS = [(2.25, y - .2, 2.65, y + .2) for y in [-1.0, 1.1]]
BISTRO = [(-4.12, y - .455, -3.20, y + .455) for y in [-2.06, 1.54]]
GUEST_CHAIRS = [(x - .25, y - .28, x + .25, y + .28) for x, y in [(-3.67, .81), (-3.65, -2.8), (-3.66, -1.35)]]
BOOTH = (-4.04, 2.08, -3.26, 2.605)
WAITING = (-1.72, -4.065, -.24, -3.54)
SINK = (4.645, -2.01, 5.215, -1.25)
STOCK = (4.585, 2.205, 5.27, 3.215)
GUEST_PATH = [(1.10, -4.1), (1.10, -2.66), (-2.66, -2.66), (-2.66, 2.92)]
BAR_PATH = [(1.10, -2.66), (2.72, -2.66), (2.72, -1.71)]
STAFF_PATH = [(3.96, -2.55), (3.96, -.67), (3.96, 1.62), (4.01, 2.77)]


def validate_route(points, clearance, objects):
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        for step in range(101):
            x = x0 + (x1 - x0) * step / 100
            y = y0 + (y1 - y0) * step / 100
            for left, bottom, right, top in objects:
                distance = hypot(max(left - x, x - right, 0), max(bottom - y, y - top, 0))
                assert distance >= clearance, (points, x, y, distance, (left, bottom, right, top))


obstacles = [POKER_CLEARANCE, FRONT, BACK, WAITING, BOOTH, SINK, STOCK, *COUNTER_STOOLS, *BISTRO, *GUEST_CHAIRS]
validate_route(GUEST_PATH, .50, obstacles)
validate_route(BAR_PATH, .50, obstacles)
validate_route(STAFF_PATH, .30, [FRONT, BACK, SINK, STOCK])
assert DOOR[1] - DOOR[0] - .103 >= 1.0
assert BACK[0] - FRONT[2] - .35 >= .60

image = Image.new("RGB", (1500, 1020), "#171510")
draw = ImageDraw.Draw(image)
font_path = Path("C:/Windows/Fonts/msyh.ttc")


def font(size):
    return ImageFont.truetype(str(font_path), size)


def point(x, y):
    return (565 + 94 * x, 489 - 94 * y)


def rect(bounds, fill, outline=None, width=1):
    x0, y0, x1, y1 = bounds
    draw.rectangle([point(x0, y1), point(x1, y0)], fill=fill, outline=outline, width=width)


def label(x, y, text, size=20, color="#F3E6CD"):
    draw.text(point(x, y), text, fill=color, font=font(size), anchor="mm")


def circle(x, y, radius, fill, outline=None):
    draw.ellipse([point(x - radius, y + radius), point(x + radius, y - radius)], fill, outline, width=2)


def path(points, color):
    draw.line([point(*p) for p in points], fill=color, width=6, joint="curve")
    for x, y in (points[0], points[-1]):
        circle(x, y, .060, color)


def caption(y, text, size=19, color="#D6C5AA"):
    draw.text((1140, y), text, font=font(size), fill=color)


rect(WALLS, "#30271D", "#D2B793", 6)
rect((-4.80, -4.0, -2.18, 3.72), "#3C3025")
rect((2.22, -2.30, 5.24, 3.36), "#422E25")
rect(POKER_CLEARANCE, "#262B22", "#7E9770", 2)
draw.rounded_rectangle([point(-1.30, .85), point(1.30, -.85)], radius=68, fill="#28493E", outline="#A7BB95", width=4)
label(0, .02, "中央牌桌", 27)
label(0, -1.41, "椅子后拉的外缘包络", 18, "#B6C9AC")
for bounds in BISTRO:
    x0, y0, x1, y1 = bounds
    circle((x0 + x1) / 2, (y0 + y1) / 2, .455, "#825444", "#C09675")
label(-3.72, -.25, "窗边客座", 23)
for bounds in [BOOTH, WAITING, FRONT, BACK, STOCK, SINK]:
    rect(bounds, "#6F4536", "#C29875", 2)
for bounds in GUEST_CHAIRS:
    rect(bounds, "#8C5247")
for bounds in COUNTER_STOOLS:
    x0, y0, x1, y1 = bounds
    circle((x0 + x1) / 2, (y0 + y1) / 2, .18, "#964E48")
rect((DOOR[0], -4.29, DOOR[1], -4.20), "#73B9AC")
label(1.10, -4.64, "入口", 21, "#73B9AC")
label(-.99, -3.79, "候位", 19)
label(2.98, .20, "吧台", 20)
label(4.86, 2.73, "储物", 18)
label(4.93, -1.68, "清洗", 18)
path(GUEST_PATH, "#7CC5B8")
path(BAR_PATH, "#7CC5B8")
path(STAFF_PATH, "#F2BB72")
circle(3.99, .41, .30, None, "#FFF0B6")
draw.line([point(3.375, -.12), point(4.60, -.12)], fill="#FFD191", width=3)
rect((3.45, -.52, 4.53, -.25), "#422E25")
label(3.985, -.36, "1.225 m", 18, "#FFD191")
draw.text((80, 28), "留灯酒馆　家具与动线平面", font=font(29), fill="#F3E6CD")
draw.text((785, 32), "轴线间 10.52 × 8.21 m · 北向 ↑", font=font(20), fill="#D6C5AA")
caption(166, "动线与净空", 25, "#F3E6CD")
caption(223, "顾客主线", 21, "#7CC5B8")
caption(258, "入口经牌桌南侧分流")
caption(292, "主线按 1.00 m 圆柱扫掠")
caption(372, "吧台工作线", 21, "#F2BB72")
caption(407, "南端从清洗区侧进入")
caption(441, "0.60 m 圆为人员占位")
caption(475, "抽屉开启后余 0.875 m")
caption(562, "牌桌区域", 21, "#B6C9AC")
caption(597, "浅绿边含 0.28 m 拉椅距离")
caption(631, "凳、桌和通道分开校核")
draw.line((1146, 735, 1240, 735), fill="#D2B793", width=3)
caption(752, "1 m")
image.save(ROOT / "shots" / "supplement-room-plan.png")
print("顾客主线 1.00 m、吧员占位 0.60 m、门洞和台面净距通过")
