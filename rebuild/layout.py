"""Measured floor plan. Coordinates are in metres and shared by the Blender build."""
from math import hypot

ROOM = (-3.30, -3.35, 8.70, 7.90)
HEIGHT = 3.70
STANDARD = (0.0, 0.0)
VIP = (-.43, 5.63)
VIP_DIVIDE = (2.61, 3.18)
ENTRY = (3.02, 4.78)
VIP_OPENING = (1.30, 2.44)
VIP_HINGE = (VIP_OPENING[1] - .055, VIP_DIVIDE[1] + .030, 0)
EXIT = (1.52, 3.08)
FRONT_BAR = (3.04, 5.31, 7.69, 6.06)
BACK_BAR = (3.04, 7.31, 7.69, 7.78)
FRONT_CLEAR = (-2.12, -1.49, 2.12, 1.49)
VIP_CLEAR = (-2.67, 4.06, 1.81, 7.20)
RECEPTION = (5.26, -2.95, 6.57, -2.42)
WAITING = (6.80, -2.99, 8.19, -2.47)
LOUNGE = (5.05, -.54, 8.39, 3.30)
PUBLIC_SPINE = ((3.90, -3.26), (3.90, 2.33), (-3.27, 2.33))
BAR_APPROACH = ((3.90, 2.33), (3.90, 3.94))
STAFF_ROUTE = ((8.20, 4.12), (8.20, 6.68), (3.51, 6.68))


def camera_walk_area():
    """Floor-plane obstacles for the desktop walkthrough, in metres."""
    west, south, east, north = ROOM
    x, y = VIP_DIVIDE
    door_left, door_right = VIP_OPENING
    return {
        "bounds": (west + .10, south + .10, east - .10, north - .10),
        "spawn": (3.90, -2.25),
        "obstacles": [
            (west, y - .105, door_left + .055, y + .105),
            (door_right - .07, y - .105, x + .105, y + .105),
            (x - .12, y, x + .10, north),
            (door_right - .12, y + .10, door_right + .01, y + 1.06),
            FRONT_CLEAR, VIP_CLEAR, FRONT_BAR, BACK_BAR, RECEPTION, WAITING,
            (3.08, 4.56, 7.61, 5.15),
            (7.46, -.11, 8.36, 2.31), (5.5, 2.41, 7.30, 3.25),
            (6.06, .66, 7.22, 1.40), (5.00, .41, 5.94, 1.31), (6.16, -.67, 7.10, .31),
            (7.34, 2.37, 7.91, 2.94), (4.86, 2.48, 5.44, 3.06), (7.89, 2.79, 8.31, 3.21),
            (-2.97, .50, -2.50, .82), (-2.77, 3.29, -1.24, 3.72),
            (-1.84, 7.26, 1.05, north), (4.51, 4.15, 4.85, 4.49),
        ],
    }


def validate():
    def clear_route(points, half_width, obstacles):
        for start, end in zip(points, points[1:]):
            for n in range(101):
                t = n / 100
                x = start[0] + (end[0] - start[0]) * t
                y = start[1] + (end[1] - start[1]) * t
                for tag, (left, bottom, right, top) in obstacles:
                    distance = hypot(max(left - x, 0, x - right), max(bottom - y, 0, y - top))
                    assert distance + 1e-5 >= half_width, (tag, (x, y), distance, half_width)

    west, south, east, north = ROOM
    split_x, split_y = VIP_DIVIDE
    assert (east - west) * (north - south) == 135
    assert 3.50 <= HEIGHT <= 4.00
    assert ENTRY[1] - ENTRY[0] - .18 >= 1.50
    assert EXIT[1] - EXIT[0] - .07 >= 1.45
    assert VIP_OPENING[1] - VIP_OPENING[0] - .09 >= 1.00
    assert BACK_BAR[1] - FRONT_BAR[3] >= 1.20
    assert BACK_BAR[1] - FRONT_BAR[3] - .36 >= .85
    assert east - .12 - FRONT_BAR[2] >= .85
    assert north - .12 - VIP_CLEAR[3] >= .55
    assert VIP_CLEAR[0] - (west + .10) >= .50
    assert split_x - .10 - VIP_CLEAR[2] >= .65
    assert hypot(VIP_OPENING[1] - VIP_CLEAR[2], VIP_CLEAR[1] - split_y) > 1.05
    common = [
        ("普通桌拉椅", FRONT_CLEAR), ("VIP 南隔断", (west, split_y - .08, split_x + .08, split_y + .08)),
        ("接待", RECEPTION), ("候位", WAITING), ("休闲", LOUNGE), ("吧台凳", (3.08, 4.56, 7.61, 5.15)),
    ]
    clear_route(PUBLIC_SPINE, .75, common)
    clear_route(BAR_APPROACH, .58, common)
    clear_route(STAFF_ROUTE, .38, [("前柜", FRONT_BAR), ("后柜", BACK_BAR)])
    print(f"Area 135.0 m2 | ceiling {HEIGHT:.2f} m | public route 1.50 m | counter aisle {BACK_BAR[1]-FRONT_BAR[3]:.2f} m", flush=True)


if __name__ == "__main__":
    validate()
