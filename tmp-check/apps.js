// Two Wayland windows without frames, so page and window positions agree.
const fs = require("node:fs"), { app, BrowserWindow } = require("electron");
const [profile, orders] = process.argv.slice(-2); app.setPath("userData", profile);
app.on("window-all-closed", () => {});
const tell = (m) => process.stdout.write("APPS " + JSON.stringify(m) + "\n");
async function open(title) {
  const win = new BrowserWindow({ width: 600, height: 500, title, frame: false, webPreferences: { sandbox: true, contextIsolation: true } });
  win.removeMenu(); win.on("page-title-updated", (e) => e.preventDefault());
  await win.loadURL("data:text/html," + encodeURIComponent(`<!doctype html><textarea autofocus style="width:94%;height:300px"></textarea><br><button>Count</button>`));
  const run = (code) => win.webContents.executeJavaScript(`(() => { const box = document.querySelector("textarea"); ${code} })()`);
  await run(`window.count = 0; document.querySelector("button").onclick = (e) => (e.target.textContent = "Counted " + ++window.count); box.focus();`);
  return { win, run };
}
app.whenReady().then(async () => {
  const other = await open("Other"), editor = await open("Editor");
  const work = {
    move: () => other.run(`clearInterval(window.moving); window.moving = setInterval(() => { document.body.style.background = "hsl(" + ((Date.now() / 9) % 360) + ",80%,60%)"; }, 60);`),
    still: () => other.run(`clearInterval(window.moving); document.body.style.background = "#fff";`),
    tint: () => editor.run(`window.tinted = !window.tinted; for (const el of [box, document.querySelector("button")]) el.style.background = window.tinted ? "#fc6" : "#6cf";`),
    clear: () => Promise.all([other, editor].map((w) => w.run(`box.value = ""; window.count = 0; document.querySelector("button").textContent = "Count";`))),
    read: async () => tell({ editor: await editor.run("return box.value"), other: await other.run("return box.value"), count: await editor.run("return window.count") }),
    where: async () => tell(await editor.run(`const r = document.querySelector("button").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`)),
    quit: () => app.exit(0),
  };
  setInterval(async () => { let lines; try { lines = fs.readFileSync(orders, "utf8"); fs.rmSync(orders); } catch { return; } for (const l of lines.split("\n")) await work[l]?.(); }, 30);
  tell({ ready: true });
});
