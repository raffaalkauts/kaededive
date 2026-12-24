"""A pretend person at a hosted test machine: answers GNOME's own dialog.

Uses GNOME's remote input, and saves pictures of the empty test desktop."""
import sys, os, time
sys.argv = [sys.argv[0], sys.argv[1]] + sys.argv[2:]
import importlib.util
spec = importlib.util.spec_from_file_location("streamtest", os.path.join(os.path.dirname(os.path.abspath(__file__)), "stream.py"))
source = open(spec.origin).read().split("# ---- run ----")[0]
ns = {"__file__": spec.origin, "__name__": "streamtest"}
exec(compile(source, spec.origin, "exec"), ns)
import gi
gi.require_version("GdkPixbuf", "2.0"); gi.require_version("Atspi", "2.0")
from gi.repository import GdkPixbuf, GLib, Atspi
os.makedirs("/tmp/shots", exist_ok=True)
Direct, wait, V, RD = ns["Direct"], ns["wait"], ns["V"], ns["RD"]
start = time.monotonic(); last = [None, 0]

def save(d, name):
    s = d.shown
    if not s: return
    px = bytearray(s.pixels[: s.stride * s.height]); px[0::4], px[2::4] = px[2::4], px[0::4]; px[3::4] = b"\xff" * len(px[3::4])
    b = GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(bytes(px)), GdkPixbuf.Colorspace.RGB, True, 8, s.width, s.height, s.stride)
    b.scale_simple(s.width * 3 // 4, s.height * 3 // 4, 2).savev("/tmp/shots/%03d-%s.png" % (int(time.monotonic() - start), name), "png", [], [])

def key(d, sym):
    for down in (True, False):
        d.mutter(RD, d.rd, RD + ".Session", "NotifyKeyboardKeysym", V("(ub)", (sym, down))); wait(0.05)

def walk(node, depth=0):
    if depth > 24 or node is None: return
    yield node, depth
    for i in range(min(node.get_child_count(), 60)):
        try: child = node.get_child_at_index(i)
        except GLib.Error: continue
        yield from walk(child, depth + 1)

def dialogs():
    desk = Atspi.get_desktop(0)
    for i in range(desk.get_child_count()):
        a = desk.get_child_at_index(i)
        if a and "portal" in (a.get_name() or "").lower(): yield a

def act(node, wanted=0):
    a = node.get_action_iface()
    try: return bool(a) and Atspi.Action.do_action(a, wanted)
    except GLib.Error: return False

def on(node):
    s = node.get_state_set()
    return s.contains(Atspi.StateType.CHECKED) or s.contains(Atspi.StateType.PRESSED)

def answer(d):
    for a in dialogs():
        nodes = [n for n, _ in walk(a)]
        share = next((n for n in nodes if n.get_name() == "Share" and "button" in n.get_role_name()), None)
        if not share: continue
        print("dialog after %.1f s" % (time.monotonic() - start), flush=True)
        save(d, "dialog"); last[1] += 1
        for n in nodes:
            if n.get_role_name() in ("switch", "toggle button", "check box", "check menu item"):
                print("  ", n.get_role_name(), repr(n.get_name()), "on" if on(n) else "off", [s.value_nick for s in n.get_state_set().get_states()], flush=True)
                if "Remote" in n.get_name() and not on(n): print("   turned on", act(n), flush=True); wait(0.3)
        displays = [n for n in nodes if n.get_role_name() == "toggle button"]
        if displays and not any(map(on, displays)): k = int(open("/tmp/pick").read()) if os.path.exists("/tmp/pick") else 0; print("   chose", k, "of", len(displays), act(displays[k]), flush=True); wait(0.4)
        wait(0.5); save(d, "ready")
        print("  share enabled", share.get_state_set().contains(Atspi.StateType.SENSITIVE), act(share), flush=True)
        wait(1.5); save(d, "after")

d, problem, took = ns["opened"]()
print("answerer", problem, round(took, 2), flush=True)
key(d, 0xff1b); wait(0.5); save(d, "start")
print("answerer ready", flush=True)
n = 0
while True:
    wait(0.5); n += 1
    try: answer(d)
    except GLib.Error as e: print("  ", e.message, flush=True)
    if n % 6 == 0 and d.shown is not last[0]: save(d, "seen"); last[0] = d.shown
