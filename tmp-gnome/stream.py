"""Opensky's own GNOME helper on a real, headless GNOME Shell.

The portal only adds the question to the person. Behind it are the same Mutter
sessions and the same PipeWire stream, so talk to Mutter directly.
"""
import importlib.util, os, socket, subprocess, sys, time
import gi
from gi.repository import Gio, GLib

spec = importlib.util.spec_from_file_location("portal", sys.argv[1])
portal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(portal)
V = GLib.Variant
RD, SC = "org.gnome.Mutter.RemoteDesktop", "org.gnome.Mutter.ScreenCast"
SIZE = (1920, 1080)


STATES = []
_changed = portal.pipewire.Stream.changed
def _spy(self, data, old, state, error):
    STATES.append((state, error)); _changed(self, data, old, state, error)
portal.pipewire.Stream.changed = _spy
_refresh = portal.pipewire.Stream.refresh
portal.pipewire.Stream.count = 0
def _count(self): self.count += 1; _refresh(self)
portal.pipewire.Stream.refresh = _count


class Direct(portal.Desktop):
    frames = sizes = 0
    which = None
    place = None
    log = None

    def mutter(self, name, path, interface, method, args=None):
        return self.bus.call_sync(name, path, interface, method, args, None, 0, 5000, None).unpack()

    def begin(self, done, fail):
        self.session = "/direct"
        (self.rd,) = self.mutter(RD, "/org/gnome/Mutter/RemoteDesktop", RD, "CreateSession")
        (sid,) = self.mutter(RD, self.rd, "org.freedesktop.DBus.Properties", "Get", V("(ss)", (RD + ".Session", "SessionId")))
        (self.sc,) = self.mutter(SC, "/org/gnome/Mutter/ScreenCast", SC, "CreateSession", V("(a{sv})", ({"remote-desktop-session-id": V("s", sid)},)))
        (self.cast,) = self.mutter(SC, self.sc, SC + ".Session", "RecordMonitor", V("(sa{sv})", (self.which or connector(self.bus), {"cursor-mode": V("u", 2)})))

        def added(_b, _s, _p, _i, _n, params):
            (self.node,) = params.unpack()
            self.positioned = True
            self.origin, self.size = self.place or ((0, 0), current_size(self.bus))
            self.play()
            self.first_frame(time.monotonic() + 5, done, fail)
            GLib.timeout_add(40, self.poll)

        self.bus.signal_subscribe(SC, SC + ".Stream", "PipeWireStreamAdded", self.cast, None, 0, added)
        self.mutter(RD, self.rd, RD + ".Session", "Start")

    def call(self, interface, method, args, fds=False):
        if fds:
            s = socket.socket(socket.AF_UNIX); s.connect(os.environ["XDG_RUNTIME_DIR"] + "/pipewire-0")
            fd = s.detach()
            class R:
                def unpack(self): return (0,)
            class F:
                def get(self, _): return fd
            return R(), F()
        raise AssertionError(method)

    def notify(self, method, signature, *args):
        if method == "NotifyPointerMotionAbsolute":
            _node, x, y = args
            self.mutter(RD, self.rd, RD + ".Session", method, V("(sdd)", (self.cast, x, y)))
        elif method == "NotifyPointerMotion":
            self.mutter(RD, self.rd, RD + ".Session", "NotifyPointerMotionRelative", V("(dd)", args))
        elif method == "NotifyPointerButton":
            self.mutter(RD, self.rd, RD + ".Session", method, V("(ib)", (args[0], bool(args[1]))))
        else:
            raise AssertionError(method)
        self.activity.sent = time.monotonic()

    def update(self, picture, size, point, received):
        self.frames += 1; self.sizes += bool(picture)
        result = super().update(picture, size, point, received)
        if self.log is not None and len(self.log) < 400:
            self.log.append((round(received - self.zero, 3), "full" if picture else "cursor", self.cursor))
        return result

    def end(self):
        if self.stream: self.stream.close()
        try: self.mutter(RD, self.rd, RD + ".Session", "Stop")
        except GLib.Error as e: print("  stop:", e.message)


def current_size(bus):
    state = bus.call_sync("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "GetCurrentState", None, None, 0, 5000, None).unpack()
    return next((m[1], m[2]) for m in state[1][0][1] if m[6].get("is-current"))


def layout(bus):
    state = bus.call_sync("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "GetCurrentState", None, None, 0, 5000, None).unpack()
    return state


def scale(bus, factors):
    """Side by side, each with its own scale."""
    state = layout(bus); x = 0; logical = []
    for (spec, modes, _p), wanted in zip(state[1], factors):
        mode = next(m for m in modes if m[6].get("is-current"))
        near = min(mode[5], key=lambda f: abs(f - wanted))
        logical.append((x, 0, near, 0, x == 0, [(spec[0], mode[0], {})])); x += round(mode[1] / near)
    bus.call_sync("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "ApplyMonitorsConfig",
        V("(uua(iiduba(ssa{sv}))a{sv})", (state[0], 1, logical, {})), None, 0, 5000, None)
    return [(l[2], l[0]) for l in logical]


def connector(bus):
    state = bus.call_sync("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "GetCurrentState", None, None, 0, 5000, None).unpack()
    return state[1][0][0][0]


def wait(seconds, until=lambda: False):
    end = time.monotonic() + seconds
    context = GLib.MainContext.default()
    GLib.timeout_add(5, lambda: time.monotonic() < end)
    while time.monotonic() < end and not until():
        context.iteration(True)



def opened():
    d = Direct(None, lambda *a: None); out = []
    d.zero = time.monotonic(); d.log = []
    d.begin(lambda: out.append(None), lambda e: out.append(e))
    wait(6, lambda: out)
    return d, (out or ["nothing"])[0], time.monotonic() - d.zero


def color(d, x, y):
    s = d.shown; at = y * s.stride + x * 4
    return s.pixels[at:at + 3].hex()


def clicks(d, points, idle):
    for x, y in points:
        got = []; d.log = []; d.zero = time.monotonic()
        d.after_move({"x": x, "y": y}, lambda: got.append("ok"), got.append)
        wait(1, lambda: got); ms = 1000 * (time.monotonic() - d.zero)
        line = "   move to %d,%d: %s after %.0f ms" % (x, y, got[0] if got else "nothing", ms)
        if got == ["ok"]:
            old = color(d, x, y); t = time.monotonic()
            try: d.click({"x": x, "y": y, "button": "left", "count": 1})
            except RuntimeError as e: line += " click refused: %s" % e
            wait(2, lambda: color(d, x, y) != old)
            line += ", new picture %s after %.0f ms" % ("ok" if color(d, x, y) != old else "MISSING", 1000 * (time.monotonic() - t))
        else: line += " %s" % d.log[:6]
        print(line + "  (%d updates, %d pictures)" % (len(d.log), sum(l[1] == "full" for l in d.log)), flush=True)
        wait(idle)


def scaled():
    bus = Gio.bus_get_sync(Gio.BusType.SESSION)
    for factors in ((1, 1), (2, 1), (1.5, 1.25), (1, 2)):
        try: got = scale(bus, factors)
        except GLib.Error as e: print("scale", factors, "refused:", e.message, flush=True); continue
        wait(2); state = layout(bus)
        for index, (x, y, factor, _t, _p, monitors, _q) in enumerate(state[2]):
            spec = monitors[0][0]
            mode = next(m for spec2, modes, _r in state[1] if spec2[0] == spec for m in modes if m[6].get("is-current"))
            size = (round(mode[1] / factor), round(mode[2] / factor))
            Direct.which, Direct.place = spec, ((x, y), size)
            d, problem, took = opened()
            print("monitor %d of %d, scale %.2f, at %d,%d size %s: first picture %s after %.2f s, picture %s" % (index + 1, len(state[2]), factor, x, y, size, problem or "ok", took, d.shown and (d.shown.width, d.shown.height)), flush=True)
            if problem: d.end(); continue
            out = []
            for rx, ry in ((0.5, 0.5), (0.9, 0.1), (0.1, 0.9), (0.1, 0.9), (0.33, 0.77)):
                at = (int(x + size[0] * rx), int(y + size[1] * ry)); got = []; t = time.monotonic()
                d.after_move({"x": at[0], "y": at[1]}, lambda: got.append("ok"), got.append)
                wait(1.5, lambda: got); out.append("%s %.0f ms" % (got[0] if got else "nothing", 1000 * (time.monotonic() - t)))
                wait(0.8)
            print("   ", out, "pointer", d.cursor, "asked again", d.stream.count, flush=True); d.stream.count = 0
            d.end(); wait(0.3)


def strategies():
    import random
    bus = Gio.bus_get_sync(Gio.BusType.SESSION); state = layout(bus)
    print('monitors', [(l[0], l[1], l[2], l[5][0][0]) for l in state[2]], flush=True)
    spec = state[2][0][5][0][0]; Direct.which, Direct.place = spec, ((0, 0), current_size(bus))
    portal.REPEATS = 10 ** 9; portal.AGAIN = 10 ** 9
    def none(d): return None
    def fixed(d): d.stream.refresh(); return 100
    def quick(d): d.stream.refresh(); return random.randrange(3, 40)
    def paused(d):
        pw = d.stream.pipewire
        def active(on):
            if not d.stream.loop: return False
            pw.pw_thread_loop_lock(d.stream.loop); pw.pw_stream_set_active(d.stream.stream, on); pw.pw_thread_loop_unlock(d.stream.loop); return False
        if not d.stream.loop: return None
        active(False); GLib.timeout_add(random.randrange(35, 60), active, True); return 130
    for name, way in (("nothing", none), ("every 100 ms", fixed), ("at random, 3 to 40 ms", quick), ("with a pause", paused)):
        times = []
        for i in range(8):
            d = Direct(None, lambda *a: None); out = []; d.zero = time.monotonic()
            d.begin(lambda: out.append(None), out.append); wait(0.12, lambda: out)
            live = [True]
            def go():
                if live[0] and not d.shown:
                    again = way(d)
                    if again: GLib.timeout_add(again, go)
                return False
            go(); wait(5.2, lambda: out); live[0] = False
            times.append(round(time.monotonic() - d.zero, 2) if out == [None] else None); d.end(); wait(0.2)
        print("  first picture, %s: %s" % (name, times), flush=True)


def phases():
    """Restart the second monitor to get another offset between the two."""
    bus = Gio.bus_get_sync(Gio.BusType.SESSION); state = layout(bus)
    if len(state[2]) < 2: return
    ids = [(l[5][0][0], next(m[0] for spec, modes, _p in state[1] if spec[0] == l[5][0][0] for m in modes if m[6].get("is-current"))) for l in state[2]]
    def show(count):
        serial = layout(bus)[0]
        logical = [(1024 * i, 0, 1.0, 0, i == 0, [(ids[i][0], ids[i][1], {})]) for i in range(count)]
        bus.call_sync("org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", "ApplyMonitorsConfig", V("(uua(iiduba(ssa{sv}))a{sv})", (serial, 1, logical, {})), None, 0, 5000, None)
    again, repeats = portal.AGAIN, portal.REPEATS
    for shipped in (False, True):
        portal.AGAIN, portal.REPEATS = (again, repeats) if shipped else (10 ** 9, 10 ** 9)
        rows = []
        for phase in range(8):
            show(1); wait(0.7 + phase * 0.0023); show(2); wait(1); row = []
            for i in range(2):
                Direct.which, Direct.place = ids[i][0], ((1024 * i, 0), (1024, 768))
                d, problem, took = opened(); row.append(None if problem else round(took, 2)); d.end(); wait(0.2)
            rows.append(row)
        print("first pictures on two monitors, %s: %s" % ("as built" if shipped else "without asking again", rows), flush=True)
    Direct.which = Direct.place = None


# ---- run ----
if len(sys.argv) > 2 and sys.argv[2] == "strategies":
    wait(4); strategies(); sys.exit()
if len(sys.argv) > 2 and sys.argv[2] == "scaled":
    wait(4); scaled(); sys.exit()
print("shell", subprocess.run(["gnome-shell", "--version"], capture_output=True, text=True).stdout.strip(), "| pipewire", subprocess.run(["pipewire", "--version"], capture_output=True, text=True).stdout.split("\n")[1].strip())
wait(4)
probe = Direct(None, None); print("monitor", connector(probe.bus), current_size(probe.bus), flush=True)
times = []
for i in range(12):
    del STATES[:]; d, problem, took = opened(); times.append(problem or round(took, 2))
    if problem: print(i, d.frames, STATES, d.stream and d.stream.size, flush=True)
    d.end(); wait(0.3)
print("first pictures on a still desktop:", times, flush=True)
client = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(__file__), "client.py")], stdout=open("/tmp/client.log", "w"), stderr=subprocess.STDOUT, env=dict(os.environ, WAYLAND_DISPLAY="wayland-0", GSK_RENDERER="cairo", GDK_BACKEND="wayland"))
wait(5)
points = [(700, 400), (703, 402), (900, 80), (900, 80), (300, 600), (301, 600), (500, 500)]
d, problem, took = opened(); print("with a window:", problem or "ok", "%.2f s" % took, color(d, 500, 300) if not problem else "")
if not problem: clicks(d, points, 0.4); print(" after a rest"); wait(6); clicks(d, points[:4], 2)
took = []
for i in range(12):
    d.zero = time.monotonic(); seen = d.sizes; d.stream.refresh(); wait(1, lambda: d.sizes > seen); took.append(round(time.monotonic() - d.zero, 3)); wait(0.2 + i / 90)
print("a picture after asking again:", took, "refreshes", d.stream.count, flush=True)
d.end(); wait(0.5); d, problem, _t = opened(); d.stream.count = 0; print("a new session, first click:"); clicks(d, points[:2] * 6, 0.4); print("refreshes", d.stream.count)
other, problem, took = opened(); print("a second recorder:", problem or "ok", "%.2f s" % took)
clicks(d, points[:5], 0.3) if not problem else 0
d.end(); other.end()
client.terminate(); print(open("/tmp/client.log").read()[-600:])
phases()
