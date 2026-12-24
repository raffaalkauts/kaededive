#!/bin/bash
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq --no-install-recommends gnome-shell pipewire wireplumber gir1.2-gtk-4.0 python3-gi dbus dbus-x11 dbus-user-session libgl1-mesa-dri adwaita-icon-theme python3-dbusmock gjs gir1.2-gnomedesktop-4.0 gsettings-desktop-schemas procps >/tmp/apt.log 2>&1 || { tail -5 /tmp/apt.log; exit 1; }
export XDG_RUNTIME_DIR=/tmp/run HOME=/tmp/home XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME LIBGL_ALWAYS_SOFTWARE=1 GSK_RENDERER=cairo
export GSETTINGS_BACKEND=keyfile; mkdir -p $XDG_RUNTIME_DIR $HOME; chmod 700 $XDG_RUNTIME_DIR
export DBUS_SYSTEM_BUS_ADDRESS=$(dbus-daemon --session --fork --print-address)
python3 -m dbusmock --system --template logind >/tmp/logind.log 2>&1 &
sleep 1; : gdbus introspect --address "$DBUS_SYSTEM_BUS_ADDRESS" --dest org.freedesktop.login1 --object-path /org/freedesktop/login1 2>&1 | head -3
dbus-run-session -- bash -c '
  gsettings set org.gnome.mutter experimental-features "[\"scale-monitor-framebuffer\"]"
  pipewire > /tmp/pw.log 2>&1 & sleep 1; wireplumber > /tmp/wp.log 2>&1 & sleep 1
  gnome-shell --headless --wayland --no-x11 --virtual-monitor 1920x1080 --virtual-monitor 2560x1440 > /tmp/shell.log 2>&1 &
  for i in $(seq 40); do gdbus introspect --session --dest org.gnome.Mutter.RemoteDesktop --object-path /org/gnome/Mutter/RemoteDesktop >/dev/null 2>&1 && break; sleep 0.5; done
  timeout 200 python3 -X faulthandler tmp-gnome/stream.py app/gnome-portal.py scaled; echo "exit $?"
  true'
