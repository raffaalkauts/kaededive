# A keyboard and mouse as the kernel reports them. Runs on the host. Orders come in a file.
import os, sys, time
from evdev import UInput, ecodes as e
keys = {**{c: getattr(e, "KEY_" + c.upper()) for c in "abcdefghijklmnopqrstuvwxyz"}, " ": e.KEY_SPACE, "\n": e.KEY_ENTER, "!": e.KEY_ESC}
board = UInput({e.EV_KEY: [k for k in range(1, 120)]}, name="Test keyboard")
mouse = UInput({e.EV_KEY: [e.BTN_LEFT, e.BTN_RIGHT, e.BTN_MIDDLE], e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL]}, name="Test mouse")
def tap(dev, code, hold=0.02):
    for v in (1, 0): dev.write(e.EV_KEY, code, v); dev.syn(); time.sleep(hold)
path = sys.argv[1]; print("ready", flush=True)
while True:
    try:
        text = open(path).read(); os.remove(path)
    except FileNotFoundError:
        time.sleep(0.005); continue
    for line in text.split("\n"):
        op, _, rest = line.partition(" ")
        if op == "click": tap(mouse, e.BTN_LEFT, 0.04)
        elif op == "nudge": x, y = map(int, rest.split()); mouse.write(e.EV_REL, e.REL_X, x); mouse.write(e.EV_REL, e.REL_Y, y); mouse.syn()
        elif op == "type":
            for c in rest.replace("\\n", "\n"): tap(board, keys[c], 0.03)
