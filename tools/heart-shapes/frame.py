import math
K = 0.57
TX, TY = 150 - 333 * K, 2 - 30 * K
TILT = -35.3
CRUX_SRC = (330.0, 380.0)
CX, CY = K * CRUX_SRC[0] + TX, K * CRUX_SRC[1] + TY
cT, sT = math.cos(math.radians(TILT)), math.sin(math.radians(TILT))
def screen(p): return (K * p[0] + TX, K * p[1] + TY)
def local(p):
    X, Y = screen(p); dx, dy = X - CX, Y - CY
    return (cT * dx + sT * dy, -sT * dx + cT * dy)
def S(x, y): return (CX + x * cT - y * sT, CY + x * sT + y * cT)
