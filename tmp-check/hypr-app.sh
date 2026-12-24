export XDG_RUNTIME_DIR=$(mktemp -d); chmod 700 $XDG_RUNTIME_DIR
export LIBGL_ALWAYS_SOFTWARE=1 LIBSEAT_BACKEND=seatd SEATD_VTBOUND=0 AQ_DRM_DEVICES=/dev/dri/$CARD XDG_CURRENT_DESKTOP=Hyprland XDG_SESSION_TYPE=wayland
mkdir -p ~/.config/hypr ~/.cache
cp /usr/share/hypr/hyprland.lua ~/.config/hypr/hyprland.lua; grep -n "hl.monitor" -A6 ~/.config/hypr/hyprland.lua | head -10
sed -i -E 's/mode *= *"[^"]*"/mode = "1920x1080@60"/; s/scale *= *"?auto"?/scale = '"$SCALE"'/' ~/.config/hypr/hyprland.lua
[ "$RULES" = none ] || grep -v '^o.bind' packaging/omarchy/opensky.lua >> ~/.config/hypr/hyprland.lua
Hyprland > ~/hypr.log 2>&1 & sleep 6
export HYPRLAND_INSTANCE_SIGNATURE=$(ls $XDG_RUNTIME_DIR/hypr | head -1) WAYLAND_DISPLAY=$(ls $XDG_RUNTIME_DIR | grep -m1 -E '^wayland-[0-9]+$') DISPLAY=:$(ls /tmp/.X11-unix 2>/dev/null | sed s/X// | sort -n | head -1)
echo "display $DISPLAY $WAYLAND_DISPLAY"; hyprctl configerrors | head -5; hyprctl -j monitors | jq -c '.[]|[.name,.width,.height,.scale,.x,.y]'
hyprctl -j devices | jq -c "[.keyboards[].name, .mice[].name]"; grim ~/a.png && ls -la ~/a.png
timeout 400 node scripts/start.js tmp-check/hypr-app.js "$(mktemp -d)" 2>&1 | grep -v -E "ERROR:|WARNING|deprecated|libva|dri"
echo "--- log"; grep -E "ERR|CRIT" ~/hypr.log | grep -v aquamarine | tail -5 | cut -c1-200
