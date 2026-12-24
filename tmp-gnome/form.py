"""An ordinary window: a button that changes colour and a text box."""
import gi, sys
gi.require_version("Gtk", "4.0"); gi.require_version("Gdk", "4.0")
from gi.repository import Gdk, Gtk
app = Gtk.Application()
CSS = "window{background:#ffffff;} .a{background:#ff0000;} .b{background:#00ff00;} entry{background:#ffff00;color:#000;}"
def go(app):
    css = Gtk.CssProvider()
    css.load_from_string(CSS) if hasattr(css, "load_from_string") else css.load_from_data(CSS.encode())
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, 900)
    w = Gtk.ApplicationWindow(application=app, title="Form")
    area = Gtk.Fixed(); box = Gtk.Box(); box.set_size_request(70, 40); box.add_css_class("a")
    places = [(120, 120), (700, 90), (430, 300), (800, 420), (90, 440), (560, 200)]; n = [0]
    area.put(box, *places[0]); entry = Gtk.Entry(); entry.set_size_request(300, 40); area.put(entry, 330, 380)
    g = Gtk.GestureClick()
    def pressed(_g, _n, x, y):
        n[0] += 1; area.move(box, *places[n[0] % len(places)]); print("click", n[0], round(x), round(y), flush=True)
    g.connect("pressed", pressed); box.add_controller(g)
    entry.connect("changed", lambda e: print("text", repr(e.get_text()), flush=True))
    w.set_child(area); w.fullscreen_on_monitor(Gdk.Display.get_default().get_monitors().get_item(int(__import__('os').environ.get('FORM_MONITOR', 0)))); w.present(); print("ready", flush=True)
app.connect("activate", go); app.run()
