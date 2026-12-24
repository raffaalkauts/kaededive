// The real app in a real GNOME session. Only the AI is a stand-in: it looks for
// a red button and a yellow box in the picture it gets.
const env = process.env;
if (env.GITHUB_ACTIONS !== "true" || env.RUNNER_ENVIRONMENT !== "github-hosted") throw Error("Hosted machines only.");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const { app, BrowserWindow, nativeImage, screen } = require("electron");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-app-"));
app.setPath("userData", dir);
app.getPreferredSystemLanguages = () => ["en-US"];
env.OPENSKY_CUSTOM_API_KEY = "synthetic";
env.OPENSKY_CUSTOM_BASE_URL = "https://gateway.example.com/v1/";
fs.writeFileSync(path.join(dir, "preferences.json"), JSON.stringify({ onboarded: true, provider: "custom", models: { custom: "@org/vision" }, customBaseUrl: "https://gateway.example.com/v1", voice: false, autoListen: false, reviewMode: "never", automaticUpdates: false }));
let clicks = 0, text = "", form, asked = 0, left = 0, write = "", missing = 0; const log = [];
const began = performance.now(), at = () => Math.round(performance.now() - began);
const find = (url, test) => {
  const image = nativeImage.createFromDataURL(url), { width, height } = image.getSize(), px = image.toBitmap();
  let n = 0, x = 0, y = 0;
  for (let j = 0; j < height; j += 2) for (let i = 0; i < width; i += 2) { const k = (j * width + i) * 4; if (test(px[k + 2], px[k + 1], px[k])) n++, x += i, y += j; }
  return n > 60 ? { x: (x / n / width) * 1000, y: (y / n / height) * 1000 } : null;
};
globalThis.fetch = async (address, options) => {
  const url = String(address);
  if (!url.endsWith("/chat/completions")) throw Error("Unexpected address " + url);
  asked++; log.push(at() + " asked");
  const { messages } = JSON.parse(options.body), { content } = messages.at(-1);
  const said = messages.findLast(({ role }) => role === "tool")?.content;
  if (said) log.push("   told: " + String(typeof said === "string" ? said : JSON.stringify(said)).slice(0, 160).replaceAll("\n", " "));
  const picture = content.find?.(({ image_url }) => image_url)?.image_url.url;
  let steps;
  if (picture && left > 0) {
    const spot = find(picture, (r, g, b) => r > 200 && g < 60 && b < 60);
    if (spot) { steps = [{ action: "click", ...spot, effect: "none" }]; left--; } else missing++;
  } else if (picture && write) {
    const spot = find(picture, (r, g, b) => r > 200 && g > 200 && b < 80);
    if (spot) { steps = [{ action: "click", ...spot, effect: "none" }, { action: "type", text: write, effect: "none" }]; write = ""; } else missing++;
  }
  const call = { id: "call-" + asked, type: "function", function: { name: "desktop", arguments: JSON.stringify({ steps }) } };
  return Response.json({ choices: [{ message: steps ? { role: "assistant", tool_calls: [call] } : { role: "assistant", content: "Done." } }] });
};
const stop = (code) => { form?.kill(); app.exit(code); };
process.on("unhandledRejection", (e) => { console.log("FAILED", e); console.log(log.join("\n")); stop(1); });
setTimeout(() => { console.log("Timed out"); console.log(log.join("\n")); stop(1); }, 150000).unref();
const { Portal } = require("../app/gnome");
const sending = Portal.prototype.send;
Portal.prototype.send = function (op, values) {
  const from = at(); 
  if (this.child && !this.child.tapped) { this.child.tapped = true; this.child.stderr.on("data", (t) => log.push("   helper: " + String(t).trim().slice(0, 300))); }
  const out = sending.call(this, op, values);
  out.then((r) => log.push(from + " " + op + " took " + (at() - from) + " " + JSON.stringify({ ...r, image: undefined }).slice(0, 150)), (e) => log.push(from + " " + op + " FAILED after " + (at() - from) + ": " + e.message));
  if (!["pointer", "settle"].includes(op)) log.push(from + " " + op + " sent");
  return out;
};
require("../app/main");
const until = async (check, what, limit = 10000) => { const end = performance.now() + limit; for (;;) { const v = await check(); if (v) return v; if (performance.now() > end) throw Error("Timed out waiting for " + what); await wait(15); } };
app.whenReady().then(async () => {
  const bar = await until(() => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("bar.html")), "the bar");
  const run = (code) => bar.webContents.executeJavaScript(code, true);
  const ended = []; const send = bar.webContents.send.bind(bar.webContents);
  bar.webContents.send = (channel, name, data) => { if (["end", "status", "error"].includes(name)) log.push(at() + " bar " + name + " " + JSON.stringify(data)); if (name === "end") ended.push(data); return send(channel, name, data); };
  await until(() => run('typeof prefs === "object" && !!prefs?.configured'), "settings");
  form = spawn("/usr/bin/python3", [path.join(__dirname, "form.py")], { stdio: ["ignore", "pipe", "inherit"], env: { ...env, GDK_BACKEND: "wayland" } });
  let ready = false;
  form.stdout.setEncoding("utf8").on("data", (t) => { for (const line of t.split("\n")) { if (line.startsWith("click")) clicks++, log.push(at() + "   window: " + line); if (line.startsWith("text")) text = line; if (line === "ready") ready = true; } });
  await until(() => ready, "the window"); await wait(1500);
  console.log("displays", JSON.stringify(screen.getAllDisplays().map(({ bounds, scaleFactor }) => [bounds, scaleFactor])));
  let failed = 0;
  const state = () => JSON.stringify(BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().split("/").pop(), w.isVisible(), w.getBounds()]));
  console.log("windows", state());
  const ask = async (name, setup, check, limit = 20000) => {
    ended.length = log.length = 0; clicks = 0; text = ""; missing = 0; setup();
    const from = performance.now(), before = asked;
    await run('sky.send("command", ' + JSON.stringify(name) + ")");
    let problem; try { await until(() => ended.length, "an end", limit); await wait(150); check(); } catch (e) { problem = e.message.split("\n")[0]; }
    console.log(problem ? "FAIL" : "ok  ", name, Math.round(performance.now() - from - 150) + " ms,", asked - before, "questions,", clicks, "clicks", problem ?? "", JSON.stringify(ended.at(-1)));
    if (problem) { failed++; console.log("     " + log.filter((l) => !/ (pointer|settle|leaving) /.test(l)).slice(0, 40).join("\n     ")); console.log("     windows " + state()); await run('sky.send("stop")'); await wait(500); }
  };
  await ask("press the red button", () => (left = 1), () => assert.equal(clicks, 1), 30000);
  for (let i = 0; i < 6; i++) await ask("press the red button again " + i, () => (left = 1), () => assert.equal(clicks, 1));
  await ask("press the red button five times", () => (left = 5), () => assert.equal(clicks, 5));
  await ask("write hello in the yellow box", () => (write = "Hello there"), () => assert.equal(text, "text 'Hello there'"));
  await wait(4000);
  await ask("press the red button after a rest", () => (left = 1), () => assert.equal(clicks, 1));
  await run('sky.send("stop")'); await wait(800);
  await ask("press the red button after Stop", () => (left = 3), () => assert.equal(clicks, 3));
  console.log(failed ? failed + " FAILED" : "everything passed"); stop(failed ? 1 : 0);
});
