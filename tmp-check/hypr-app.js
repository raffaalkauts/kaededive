const env = process.env;
if (env.GITHUB_ACTIONS !== "true" || env.RUNNER_ENVIRONMENT !== "github-hosted") throw Error("Hosted machines only.");
const assert = require("node:assert/strict"), { spawn, execFile } = require("node:child_process"), fs = require("node:fs"), path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { app, BrowserWindow, screen } = require("electron");
const profile = process.argv.at(-1), root = path.join(__dirname, "..");
app.setPath("userData", path.join(profile, "opensky")); fs.mkdirSync(app.getPath("userData"), { recursive: true });
app.getPreferredSystemLanguages = () => ["en-US"];
Object.assign(env, { OPENSKY_CUSTOM_API_KEY: "synthetic", OPENSKY_CUSTOM_BASE_URL: "https://gateway.example.com/v1/", OPENSKY_WHISPER_PORT: "8178" });
fs.writeFileSync(path.join(app.getPath("userData"), "preferences.json"), JSON.stringify({ onboarded: true, provider: "custom", models: { custom: "@org/vision" }, customBaseUrl: "https://gateway.example.com/v1", voice: true, autoListen: false, automaticUpdates: false }));
const started = performance.now(), events = [];
const log = (...p) => events.push([Math.round(performance.now() - started), ...p].join(" "));
const sh = (file, ...args) => new Promise((done) => execFile(file, args, { env }, (e, out) => done(e ? "ERROR " + e.message : out.trim())));
let apps, hand; const stop = (code) => { apps?.kill(); hand?.kill(); app.exit(code); };
setTimeout(() => { console.log("Timed out\n" + events.join("\n")); stop(1); }, 560000).unref();
let steps, fieldClick, asked = 0, aiTime = 700;
globalThis.__log = log;
globalThis.fetch = async (address, options) => {
  const url = String(address);
  if (url.endsWith("/health")) return Response.json({ status: "ok" });
  if (url.endsWith("/inference")) { await wait(200); return Response.json({ text: "Fill in the greeting" }); }
  assert(url.endsWith("/chat/completions"), "Unexpected address " + url);
  asked++; log("the AI is asked"); await wait(aiTime);
  const { messages } = JSON.parse(options.body), { content } = messages.at(-1);
  const said = messages.findLast(({ role }) => role === "tool")?.content ?? "", unsent = said.includes("was not sent");
  if (unsent) log("the AI hears", said);
  const done = !unsent && content.some?.(({ text }) => text?.startsWith("Updated"));
  return Response.json({ choices: [{ message: done ? { role: "assistant", content: "Done." } : { role: "assistant", tool_calls: [{ id: "call-" + asked, type: "function", function: { name: "desktop", arguments: JSON.stringify({ steps: unsent && said.includes("Click the box") && steps[0].action === "type" ? [fieldClick, ...steps] : steps }) } }] } }] });
};
require("../app/main");
async function verify() {
  const until = async (check, what, limit = 15000) => { const end = performance.now() + limit; for (;;) { const v = await check(); if (v) return v; if (performance.now() > end) throw Error("Timed out waiting for " + what); await wait(30); } };
  const find = (name) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith(name));
  const bar = await until(() => find("bar.html"), "the bar");
  const run = (code) => bar.webContents.executeJavaScript(code, true);
  const ended = []; const send = bar.webContents.send.bind(bar.webContents);
  bar.webContents.send = (channel, name, data) => { if (["end", "status", "listening", "review"].includes(name)) log("bar", name, JSON.stringify(data) ?? ""); if (name === "end") ended.push(data); return send(channel, name, data); };
  await until(() => run('typeof prefs === "object" && !!prefs?.configured'), "settings");
  await run(`(() => { const source = new AudioContext(), out = source.createMediaStreamDestination(), tone = source.createOscillator(); globalThis.voiceLevel = source.createGain(); tone.frequency.value = 300; voiceLevel.gain.value = 0; tone.connect(voiceLevel).connect(out); tone.start(); navigator.mediaDevices.getUserMedia = async () => { await source.resume(); return out.stream.clone(); }; })()`);
  const orders = path.join(profile, "orders"); let answer;
  apps = spawn(process.execPath, ["--ozone-platform=wayland", path.join(__dirname, "apps.js"), path.join(profile, "apps"), orders], { stdio: ["ignore", "pipe", "ignore"] });
  apps.stdout.setEncoding("utf8").on("data", (t) => { for (const l of t.split("\n")) if (l.startsWith("APPS ")) answer = JSON.parse(l.slice(5)); });
  const tell = (o) => fs.appendFileSync(orders, o + "\n");
  await until(() => answer?.ready, "the other app", 20000);
  const clients = async () => JSON.parse(await sh("hyprctl", "-j", "clients"));
  const place = await until(async () => (await clients()).find((c) => c.title === "Editor" && c.mapped), "the editor on the screen");
  console.log("windows", JSON.stringify((await clients()).map((c) => [c.title, c.class, c.at, c.size, c.floating, c.xwayland])));
  const hands = (line) => { fs.writeFileSync("/tmp/hand/next", line + "\n"); fs.renameSync("/tmp/hand/next", "/tmp/hand/orders"); };
  const person = async (op, { x, y } = {}) => {
    if (op === "move") hands("nudge " + (Math.round(x) % 2 ? "2 1" : "-2 -1"));
    else { const moved = await sh("hyprctl", "dispatch", `hl.dsp.cursor.move({ x = ${Math.round(x)}, y = ${Math.round(y)} })`); await wait(40); hands("nudge 1 0"); await wait(60); hands("click"); await wait(120); if (moved !== "ok") return { error: moved }; }
    return {};
  };
  // Every change of the active window, as Hyprland reports it.
  const socket = require("node:net").connect(path.join(env.XDG_RUNTIME_DIR, "hypr", env.HYPRLAND_INSTANCE_SIGNATURE, ".socket2.sock"));
  socket.setEncoding("utf8").on("data", (t) => { for (const l of t.split("\n")) if (/^(activewindow>>|openwindow|closewindow|focusedmon)/.test(l)) log("hypr", l.slice(0, 60)); }).on("error", (e) => console.log("socket", e.message));
  globalThis.__log = log; let lastActive;
  setInterval(async () => { const t = await sh("hyprctl", "-j", "activewindow"); const c = await sh("hyprctl", "cursorpos"); let w; try { w = JSON.parse(t); } catch { w = { bad: t.slice(0, 40) }; } const now = JSON.stringify([w.title, w.pid, w.xwayland, w.address, w.bad, c]); if (now !== lastActive) log("active now", (lastActive = now)); }, 60);
  console.log("pids", process.pid, apps.pid);
  for (const name of ["focus", "blur", "show", "hide"]) bar.on(name, () => log("the bar:", name));
  // Electron counts in its own units here. GNOME's pointer uses the logical ones.
  const scaleFactor = 1;
  const real = ({ x, y }) => ({ x: x * scaleFactor, y: y * scaleFactor });
  const click = async (p) => { log("person clicks", JSON.stringify(p)); const r = await person("click", real(p)); if (r.error) log(r.error); };
  console.log("displays", JSON.stringify(screen.getAllDisplays().map(({ bounds, scaleFactor }) => ({ bounds, scaleFactor }))));
  const type = (text) => run(`input.value = ${JSON.stringify(text)}; refresh(); document.getElementById("command").requestSubmit(); 0`);
  const editor = { x: place.at[0] + 200, y: place.at[1] + 150 };
  fieldClick = { action: "click", x: (editor.x * 1000) / screen.getPrimaryDisplay().bounds.width, y: (editor.y * 1000) / screen.getPrimaryDisplay().bounds.height, effect: "none" };
  const thinking = async (then) => { aiTime = 1500; const before = asked; await speak(); await until(() => asked > before, "a question to the AI"); await wait(400); await then(); };
  let failures = 0;
  const scenario = async (name, want, act) => {
    ended.length = events.length = 0; answer = undefined; tell("clear"); let problem, got; const from = performance.now();
    try { await act(); await until(() => ended.length, "an end", 40000); await wait(300); tell("read"); await until(() => answer, "the text"); got = { ends: ended.at(-1).kind, ...answer }; assert.deepEqual(got, want); } catch (e) { problem = e; }
    console.log(problem ? "FAIL" : "ok  ", name, `(${Math.round(performance.now() - from)} ms)`);
    if (problem) { failures++; console.log("     " + problem.message.replaceAll("\n", "\n     ") + "\n     ended: " + JSON.stringify(ended.at(-1)) + "\n     " + events.join("\n     ")); }
    await run('sky.send("stop")'); await wait(600); await run('reset(); closeSheet(); show("idle"); 0'); await wait(500);
  };
  const answerQuestion = async () => {
    const review = await until(() => { const w = find("review.html"); return w?.isVisible() && w; }, "the question", 25000);
    await wait(500); const at = await review.webContents.executeJavaScript(`(() => { const b = document.getElementById("allow"); const r = b.getBoundingClientRect(); return { text: b.textContent, x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const { x, y } = review.getBounds(); log("question at", x, y, JSON.stringify(at)); await wait(700); await click({ x: x + at.x, y: y + at.y });
  };
  const speak = async () => { await click(editor); await wait(500); await run('document.getElementById("go").click(); 0'); await until(() => run('voice && audioReady && mode === "listening"'), "the microphone"); await wait(400); log("speaks"); await run("voiceLevel.gain.value = 0.6; 0"); await wait(700); await run("voiceLevel.gain.value = 0; 0"); };
  await wait(25000);
  await click(editor); await wait(400);
  steps = [{ action: "type", text: "hello", effect: "none" }];
  await scenario("a typed request", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await type("Fill in the greeting"); });
  for (let i = 0; i < 1; i++) {
  await scenario("a request typed in the bar", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await click(editor); await wait(300); app.emit("second-instance", {}, ["opensky"]); console.log("mouse before", await sh("hyprctl", "cursorpos")); await until(() => bar.isFocused(), "the bar to get the keyboard", 4000); await wait(400); hands("type fill in the greeting"); await until(() => run("input.value === 'fill in the greeting'"), "the words in the bar", 4000).catch(async (e) => { log("the bar has", JSON.stringify(await run("input.value"))); throw e; }); await wait(200); hands("type \\n"); await until(() => ended.length, "an end", 15000); console.log("mouse after", await sh("hyprctl", "cursorpos")); });
  }
  await scenario("a spoken request", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await speak(); });
  await scenario("moving the mouse all the time", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { let going = true; await speak(); const hand = (async () => { for (let i = 0; going; i++) { await person("move", real({ x: editor.x + (i % 40) * 3, y: editor.y + (i % 7) * 5 })); await wait(25); } })(); try { await until(() => ended.length, "an end", 15000); } finally { going = false; await hand; } });
  await scenario("the mouse passes over the bar", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await speak(); await until(() => events.some((e) => e.includes("AI is asked")), "the AI"); let going = true; const { x, y, width, height } = bar.getBounds(); log("bar at", x, y, width, height); const hand = (async () => { for (let i = 0; going; i++) { await sh("hyprctl", "dispatch", `hl.dsp.cursor.move({ x = ${Math.round(place.at[0] + 8 + ((i * 9) % (x + width - place.at[0] - 30)))}, y = ${Math.round(y + height / 2)} })`); await person("move", { x: i, y: 0 }); await wait(30); } })(); try { await until(() => ended.length, "an end", 15000); } finally { going = false; await hand; } });
  let shown = 0; const wasShown = () => shown;
  for (let i = 0; i < 1; i++) await scenario("the name of a button is showing", { ends: "done", editor: "hello", other: "", count: 0 }, async () => {
    if (!bar.isVisible()) { app.emit("second-instance", {}, ["opensky"]); await until(() => bar.isFocused(), "the bar", 4000); }
    await click(editor); await wait(300); const c = (await clients()).find((c) => c.title === "Opensky"); const { x, y } = await run(`(() => { const r = document.getElementById("go").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await sh("hyprctl", "dispatch", `hl.dsp.cursor.move({ x = ${Math.round(c.at[0] + x)}, y = ${Math.round(c.at[1] + y)} })`); hands("nudge 1 0"); await wait(1600); shown += events.some((e) => /openwindow>>[0-9a-f]+,[^,]*,,$/.test(e)) ? 1 : 0; aiTime = 200; try { await type("Fill in the greeting"); await until(() => ended.length, "an end", 15000); } finally { aiTime = 700; } });
  console.log("names shown", shown);
  await scenario("the mouse stays", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await speak(); const before = await sh("hyprctl", "cursorpos"); await until(() => ended.length, "an end", 15000); const after = await sh("hyprctl", "cursorpos"); console.log("mouse", before, "->", after); });
  await scenario("a second request right after the first", { ends: "done", editor: "hellohello", other: "", count: 0 }, async () => { await speak(); await until(() => ended.length, "the first end"); ended.length = 0; await run("voiceLevel.gain.value = 0.6; 0"); await wait(700); await run("voiceLevel.gain.value = 0; 0"); });
  // How often does the bar get in the way?
  let good = 0; const times = [], rounds = 8;
  for (let i = 0; i < rounds; i++) {
    const slow = i % 2; aiTime = slow ? 640 + i * 12 : 150 + i * 20;
    ended.length = events.length = 0; answer = undefined; tell("clear"); await wait(300);
    const from = performance.now(); if (i % 4 < 2) { await click(editor); await wait(300); await type("Fill in the greeting"); } else await speak();
    try { await until(() => ended.length, "an end", 20000); await wait(200); tell("read"); await until(() => answer, "the text"); } catch (e) { log(e.message); }
    const fine = ended.at(-1)?.kind === "done" && answer?.editor === "hello"; good += fine; times.push(Math.round(performance.now() - from));
    if (!fine) console.log("     round", i, JSON.stringify(ended.at(-1)?.notice?.text ?? ended.at(-1)), JSON.stringify(answer), "\n       " + events.join("\n       "));
    await run('sky.send("stop")'); await wait(400); await run('reset(); closeSheet(); show("idle"); 0'); await wait(400);
  }
  aiTime = 700; console.log("rounds that worked:", good, "of", rounds, "times", times.join(" "));
  tell("move"); await scenario("typing while something else moves", { ends: "done", editor: "hello", other: "", count: 0 }, async () => { await speak(); }); tell("still"); await wait(300);
  answer = undefined; tell("where"); const at = await until(() => answer, "the button"); const { width, height } = screen.getPrimaryDisplay().bounds;
  steps = [{ action: "click", x: ((place.at[0] + at.x) * 1000) / width, y: ((place.at[1] + at.y) * 1000) / height, text: "Count", effect: "send" }];
  await scenario("a spoken click that needs a question", { ends: "done", editor: "", other: "", count: 1 }, async () => { await speak(); await answerQuestion(); });
  await scenario("a typed click that needs a question", { ends: "done", editor: "", other: "", count: 1 }, async () => { await click(editor); await wait(300); await type("Press Count"); await answerQuestion(); });
  aiTime = 700; steps[0].effect = "none";
  await scenario("a button that changes once", { ends: "done", editor: "", other: "", count: 1 }, () => thinking(() => tell("tint")));
  steps = [fieldClick, { action: "type", text: "hello", effect: "none" }];
  await scenario("a click into the box that has the keyboard", { ends: "done", editor: "hello", other: "", count: 0 }, () => speak());
  steps = [{ action: "type", text: "hello", effect: "none" }];
  await scenario("a text box that changes once", { ends: "notice", editor: "", other: "", count: 0 }, () => thinking(() => tell("tint")));
  { const o = (await clients()).find((c) => c.title === "Other"); await scenario("the person chooses another window", { ends: "notice", editor: "", other: "", count: 0 }, () => thinking(() => click({ x: o.at[0] + 200, y: o.at[1] + 150 }))); }
  const o = (await clients()).find((c) => c.title === "Other"), other = { x: o.at[0] + 200, y: o.at[1] + 150 };
  steps = [fieldClick, { action: "type", text: "hello", effect: "none" }];
  for (const ms of [60, 150, 250, 350, 450]) {
    ended.length = events.length = 0; answer = undefined; tell("clear"); aiTime = 700;
    await speak(); await until(() => events.some((e) => e.includes('status "Clicking"')), "the click"); await wait(ms); await click(other);
    await until(() => ended.length, "an end", 20000); await wait(400); tell("read"); await until(() => answer, "the text");
    const bad = answer.other !== ""; failures += bad; console.log(bad ? "FAIL" : "ok  ", "leaving", ms, "ms after the click starts", JSON.stringify(ended.at(-1).kind), JSON.stringify(answer)); if (bad) console.log("     " + events.join("\n     "));
    await run('sky.send("stop")'); await wait(600); await run('reset(); closeSheet(); show("idle"); 0'); await wait(500);
  }
  console.log(failures ? failures + " failed" : "all passed"); return failures;
}
app.whenReady().then(verify).then((n) => stop(n ? 1 : 0), (e) => { console.log(e.stack + "\n" + events.join("\n")); stop(1); });
