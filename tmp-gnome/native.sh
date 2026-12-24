#!/bin/bash
# A real GNOME session on a virtual graphics card with a pointer of its own.
echo "Status: Downloaded"
sudo apt-get update -qq; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends gnome-shell pipewire wireplumber gir1.2-gtk-4.0 python3-gi dbus-user-session libgl1-mesa-dri libpam-systemd adwaita-icon-theme >/tmp/apt.log 2>&1 || tail -5 /tmp/apt.log
printf 'SUBSYSTEM=="drm", KERNEL=="card*", DEVPATH!="*vkms*", TAG+="mutter-device-ignore"\n' | if [ "$CARDS" = all ]; then sed "s/^/#/"; else cat; fi | sudo tee /etc/udev/rules.d/61-mutter.rules >/dev/null
if [ "$CARDS" = two ]; then
  sudo modprobe vkms create_default_dev=0 enable_cursor=1 || sudo modprobe vkms
  mountpoint -q /sys/kernel/config || sudo mount -t configfs none /sys/kernel/config
  sudo bash -c 'cd /sys/kernel/config/vkms && mkdir vkmstwo && cd vkmstwo && for i in 1 2; do mkdir planes/p$i planes/c$i crtcs/k$i encoders/e$i connectors/o$i; echo 1 > planes/p$i/type; echo 2 > planes/c$i/type; ln -s crtcs/k$i planes/p$i/possible_crtcs; ln -s crtcs/k$i planes/c$i/possible_crtcs; ln -s crtcs/k$i encoders/e$i/possible_crtcs; ln -s encoders/e$i connectors/o$i/possible_encoders; done; echo 1 > enabled; cat connectors/*/status; ls -R . | head -5; echo enabled $(cat enabled)'
else sudo modprobe vkms enable_cursor=1; fi; sudo udevadm control --reload; sudo udevadm trigger; sudo udevadm settle; sleep 1
u=$(id -u); sudo systemctl start user@$u; sleep 1
export XDG_RUNTIME_DIR=/run/user/$u DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$u/bus
systemctl --user daemon-reload; systemctl --user start pipewire.socket pipewire wireplumber
sudo systemd-run -q --unit=gnome-test --uid=$u -p PAMName=login -p TTYPath=/dev/tty7 -p StandardInput=tty-force -p StandardOutput=file:/tmp/shell.log -p StandardError=file:/tmp/shell.log -p TTYReset=yes -p TTYVHangup=yes \
  -E XDG_SEAT=seat0 -E XDG_VTNR=7 -E XDG_SESSION_TYPE=wayland -E XDG_SESSION_CLASS=user -E XDG_CURRENT_DESKTOP=GNOME -E DBUS_SESSION_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS -E XDG_RUNTIME_DIR=$XDG_RUNTIME_DIR gnome-shell --wayland --display-server
sudo chvt 7
for i in $(seq 40); do gdbus introspect --session --dest org.gnome.Mutter.RemoteDesktop --object-path /org/gnome/Mutter/RemoteDesktop >/dev/null 2>&1 && break; sleep 0.5; done
loginctl list-sessions
timeout 300 python3 -X faulthandler tmp-gnome/stream.py app/gnome-portal.py $PART
echo "exit $?"
