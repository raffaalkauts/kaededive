import gi, sys
gi.require_version("Gtk", "4.0")
from gi.repository import Gdk, Gtk
app = Gtk.Application()
def go(app):
    css = Gtk.CssProvider(); css.load_from_data(b".a{background:#ff0000} .b{background:#0000ff}" ) if Gtk.get_minor_version() < 9 else css.load_from_string(".a{background:#ff0000} .b{background:#0000ff}")
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, 900)
    w = Gtk.ApplicationWindow(application=app); box = Gtk.Box(); box.add_css_class("a"); box.set_hexpand(True); w.set_child(box)
    g = Gtk.GestureClick(); state = [0]
    def pressed(_g, _n, x, y):
        state[0] ^= 1; box.set_css_classes(["b" if state[0] else "a"]); print("click", round(x), round(y), flush=True)
    g.connect("pressed", pressed); box.add_controller(g); w.fullscreen(); w.present()
app.connect("activate", go); app.run()
