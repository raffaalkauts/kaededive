pacman -Syu --noconfirm --needed hyprland grim wtype wl-clipboard xorg-xwayland xorg-xrdb mesa dbus nodejs npm ttf-dejavu jq base-devel git meson ninja wayland-protocols libxkbcommon scdoc seatd gtk3 nss alsa-lib libxss libxtst at-spi2-core libcups libnotify adwaita-icon-theme > /tmp/pacman.log 2>&1 || tail -20 /tmp/pacman.log
echo ">>> setup"
(cd /tmp && git clone -q --depth 1 https://git.sr.ht/~brocellous/wlrctl && cd wlrctl && meson setup build --prefix=/usr > /tmp/wl.log 2>&1 && ninja -C build install >> /tmp/wl.log 2>&1 || tail -15 /tmp/wl.log); command -v wlrctl wtype grim hyprctl | tr '\n' ' '; echo
useradd -m tester; for g in video render; do groupadd -f $g; usermod -aG $g tester; done; chmod 666 /dev/dri/*; chown -R tester /work
mkdir -p /run; SEATD_VTBOUND=0 seatd -u tester -l error > /tmp/seatd.log 2>&1 & sleep 1
export CARD=$(for c in /sys/class/drm/card?; do ls -d $c-*/ 2>/dev/null | grep -q Virtual && readlink -f $c-*/device/driver 2>/dev/null | grep -q vkms; ls -d $c-Writeback* >/dev/null 2>&1 && basename $c; done | head -1); echo "card $CARD"
su tester -c "cd /work && npm ci --ignore-scripts > /tmp/npm.log 2>&1 && node node_modules/electron/install.js; CARD=$CARD dbus-run-session -- bash tmp-check/hypr-app.sh"
