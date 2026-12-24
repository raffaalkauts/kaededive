#!/bin/bash
# The whole app: GNOME's portal, its dialog, the app and a window.
sed -i '/^timeout 300/,$d; s/gir1.2-gtk-4.0/gir1.2-gtk-4.0 xdg-desktop-portal xdg-desktop-portal-gnome xwayland at-spi2-core gir1.2-atspi-2.0 gir1.2-gdkpixbuf-2.0 fonts-dejavu-core gir1.2-gst-plugins-base-1.0 gstreamer1.0-pipewire/' tmp-gnome/native.sh
. tmp-gnome/native.sh
export WAYLAND_DISPLAY=$(cd $XDG_RUNTIME_DIR; ls -d wayland-* | grep -v lock | head -1) DISPLAY=:0 XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland
export XAUTHORITY=$(ls -d $XDG_RUNTIME_DIR/.mutter-Xwaylandauth* | head -1)
echo "$WAYLAND_DISPLAY $DISPLAY $XAUTHORITY"
gsettings set org.gnome.desktop.input-sources sources "[('xkb','us')]"
gsettings set org.gnome.desktop.interface toolkit-accessibility true
dbus-update-activation-environment --systemd WAYLAND_DISPLAY DISPLAY XAUTHORITY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE
/usr/libexec/xdg-desktop-portal-gnome >/tmp/pg.log 2>&1 &
for i in $(seq 40); do gdbus introspect --session --dest org.freedesktop.impl.portal.desktop.gnome --object-path /org/freedesktop/portal/desktop 2>/dev/null | grep -q RemoteDesktop && break; sleep 0.25; done; sleep 1
/usr/libexec/xdg-desktop-portal --replace >/tmp/p.log 2>&1 & sleep 1
for i in $(seq 40); do gdbus introspect --session --dest org.freedesktop.portal.Desktop --object-path /org/freedesktop/portal/desktop 2>/dev/null | grep -q portal.RemoteDesktop && break; sleep 0.25; done
echo "portal ready after $i"; systemctl --user stop xdg-desktop-portal 2>/dev/null; python3 test/gnome-pointer.py 2>&1 | tail -2
PICKS=/tmp/pick python3 tmp-gnome/answer.py app/gnome-portal.py >/tmp/answer.log 2>&1 &
for i in $(seq 40); do grep -q "answerer ready" /tmp/answer.log && break; sleep 0.5; done
sudo chown root node_modules/electron/dist/chrome-sandbox; sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
if [ "$VERSION" = released ]; then git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD -- app; echo "the released helper"; fi
echo "--- the app"
timeout 260 node scripts/start.js tmp-gnome/app.js 2>&1 | grep -v "ERROR:\|WARNING:\|libEGL\|MESA" | cut -c1-240
echo "--- sharing ends when it should"
timeout 150 node scripts/start.js scripts/check-gnome.js 2>&1 | grep -v "ERROR:\|WARNING:\|libEGL\|MESA" | cut -c1-240
[ "$CARDS" = two ] && { echo "--- the second monitor"; echo 1 > /tmp/pick; FORM_MONITOR=1 timeout 200 node scripts/start.js tmp-gnome/app.js 2>&1 | grep -v "ERROR:\|WARNING:\|libEGL\|MESA" | cut -c1-240; }
echo "--- without the package"; pkill -f xdg-desktop-portal; sleep 1; (printf '{"id":1,"op":"start"}\n'; sleep 3) | XDG_CURRENT_DESKTOP=none timeout 8 /usr/bin/python3 -I -B app/gnome-portal.py; echo
echo "--- answers"; cat /tmp/answer.log | cut -c1-200 | head -120
grep -v "libEGL\|RealtimeKit\|deprecated\|portals.conf\|MESA\|Settings\|skeleton\|associate\|^$" /tmp/pg.log /tmp/p.log | cut -c1-240 | head -12
