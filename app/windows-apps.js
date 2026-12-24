const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { statSync, realpathSync, readdirSync } = require("node:fs");
const { win32: path } = require("node:path");

const office = (exe) => [
  "Microsoft Office/root/Office16/" + exe,
  "Microsoft Office/Office16/" + exe,
];
const chrome = "Google/Chrome/Application/chrome.exe";
const apps = {
  chrome: { label: "Google Chrome", paths: [chrome], user: chrome },
  edge: {
    label: "Microsoft Edge",
    paths: ["Microsoft/Edge/Application/msedge.exe"],
  },
  word: { label: "Word", paths: office("WINWORD.EXE") },
  excel: { label: "Excel", paths: office("EXCEL.EXE") },
  vscode: {
    label: "VS Code",
    paths: ["Microsoft VS Code/Code.exe"],
    user: "Programs/Microsoft VS Code/Code.exe",
  },
  whatsapp: {
    label: "WhatsApp",
    id: "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App",
  },
  teams: { label: "Teams", id: "MSTeams_8wekyb3d8bbwe!MSTeams" },
};
const windowsApps = Object.freeze(Object.keys(apps));

// An app name a person or model can ask for: words only. No paths, URLs,
// extensions or punctuation that could turn a name into a command.
function appQuery(name) {
  const query = String(name).trim().toLowerCase().replace(/\s+/g, " ");
  if (!query || query.length > 60) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(query)) return null;
  return query;
}
function matchText(text) {
  return text
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
// How well an installed entry matches the asked name. Initials count, so
// "hsr" finds "Honkai Star Rail" and "vscode" finds "Visual Studio Code".
function matchScore(candidate, query) {
  const found = matchText(candidate);
  if (!found) return 0;
  const wanted = matchText(query);
  if (found === wanted) return 100;
  const compactFound = found.replaceAll(" ", "");
  const compactWanted = wanted.replaceAll(" ", "");
  if (compactFound === compactWanted) return 95;
  const initials = found
    .split(" ")
    .map((word) => word[0])
    .join("");
  if (initials === compactWanted) return 90;
  if (found.startsWith(wanted)) return 80;
  if (wanted.split(" ").every((word) => found.split(" ").includes(word)))
    return 70;
  if (compactFound.includes(compactWanted)) return 60;
  return 0;
}
function walk(dir, depth, extension, list, out, budget) {
  if (depth < 0 || out.length > budget) return;
  let entries;
  try {
    entries = list(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length > budget) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "WindowsApps", "$Recycle.Bin"].includes(entry.name))
        continue;
      walk(full, depth - 1, extension, list, out, budget);
    } else if (entry.name.toLowerCase().endsWith(extension)) out.push(full);
  }
}
function rootOk(root) {
  return (
    typeof root === "string" &&
    /^[a-z]:[\\/]/i.test(root) &&
    !root.split(/[\\/]/).includes("..")
  );
}
// Search this computer for an app nobody listed: Start Menu shortcuts
// first, then executables in the standard install roots. Listed apps never
// reach this; they keep their fixed paths above.
function findInstalledApp(
  name,
  { env = process.env, exists = isFile, list = readdirSync } = {},
) {
  const query = appQuery(name);
  if (!query) throw Error("Unsupported app");
  const display = query[0].toUpperCase() + query.slice(1);
  const best = (candidates, labelOf) => {
    let found = null;
    for (const file of candidates) {
      const score = matchScore(labelOf(file), query);
      if (score && (!found || score > found.score)) found = { file, score };
    }
    return found;
  };
  const shortcutRoots = [
    env.APPDATA &&
      path.join(env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs"),
    env.ProgramData &&
      path.join(
        env.ProgramData,
        "Microsoft",
        "Windows",
        "Start Menu",
        "Programs",
      ),
  ].filter(rootOk);
  const shortcuts = [];
  for (const root of shortcutRoots)
    walk(root, 4, ".lnk", list, shortcuts, 4000);
  const shortcut = best(shortcuts, (file) =>
    path.basename(file).replace(/\.lnk$/i, ""),
  );
  if (shortcut && shortcut.score >= 60)
    return { file: shortcut.file, kind: "shortcut", display };
  const exeRoots = [
    env.ProgramFiles,
    env.ProgramW6432,
    env["ProgramFiles(x86)"],
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs"),
  ].filter(rootOk);
  const exes = [];
  for (const root of exeRoots) walk(root, 3, ".exe", list, exes, 20000);
  const exe = best(
    exes.filter((file) => !/^unins|uninstall/i.test(path.basename(file))),
    (file) =>
      path.basename(file, ".exe") + " " + path.basename(path.dirname(file)),
  );
  if (exe && exe.score >= 60 && exists(exe.file))
    return { file: exe.file, kind: "exe", display };
  return null;
}

function isFile(file) {
  try {
    // Do not follow an install directory or executable redirected elsewhere.
    return (
      statSync(file).isFile() &&
      realpathSync.native(file).toLowerCase() === file.toLowerCase()
    );
  } catch {
    return false;
  }
}

let getPackages;
function registered(family) {
  // A size query checks registration for this user without listing their apps.
  getPackages ??= require("koffi")
    .load("kernel32.dll")
    .func(
      "int GetPackagesByPackageFamily(const char16_t *, void *, void *, void *, void *)",
    );
  const count = Buffer.alloc(4);
  const result = getPackages(family, count, null, Buffer.alloc(4), null);
  return result === 122 && count.readUInt32LE() > 0; // ERROR_INSUFFICIENT_BUFFER
}

async function openFoundApp(query, { env, exists, list, run }) {
  const found = findInstalledApp(query, { env, exists, list });
  if (!found)
    throw Error(
      "No app named " +
        query[0].toUpperCase() +
        query.slice(1) +
        " was found on this computer.",
    );
  try {
    const options = { detached: true, stdio: "ignore", shell: false };
    if (found.kind === "shortcut") {
      // Explorer opens the shortcut itself; no target path is ever read.
      const explorer = path.join(env.SystemRoot || "", "explorer.exe");
      if (!rootOk(env.SystemRoot) || !exists(explorer)) throw Error("x");
      const child = run(explorer, [found.file], options);
      await once(child, "spawn");
      child.unref();
      return undefined;
    }
    const child = run(found.file, [], options);
    await once(child, "spawn");
    child.unref();
    return path.basename(found.file);
  } catch {
    // A spawn error can contain the user's full installation path.
    throw Error("Could not open " + found.display + ".");
  }
}

// Listed apps use fixed locations or an exact packaged app ID, never PATH.
// Any other app name is searched for on this computer (see above) instead
// of being refused for not being listed.
async function openWindowsApp(
  name,
  {
    env = process.env,
    exists = isFile,
    installed = registered,
    list = readdirSync,
    run = spawn,
  } = {},
) {
  const query = appQuery(name);
  if (!query) throw Error("Unsupported app");
  const words = query.split(" ");
  if (
    words.length > 4 ||
    words.includes("and") ||
    words[0] === "a" ||
    words[0] === "an" ||
    query === "app"
  )
    throw Error("Unsupported app");
  if (!windowsApps.includes(query))
    return openFoundApp(query, { env, exists, list, run });
  const app = apps[query];
  const candidates = [];
  const add = (root, relative) => {
    if (/^[a-z]:[\\/]/i.test(root) && !root.split(/[\\/]/).includes(".."))
      candidates.push(path.join(root, relative));
  };
  const args = [];
  if (app.id) {
    try {
      if (installed(app.id.split("!")[0])) add(env.SystemRoot, "explorer.exe");
    } catch {
      throw Error("Could not check whether " + app.label + " is installed.");
    }
    args.push("shell:AppsFolder\\" + app.id);
  } else {
    for (const root of new Set([
      env.ProgramFiles,
      env.ProgramW6432,
      env["ProgramFiles(x86)"],
    ]))
      for (const relative of app.paths) add(root, relative);
    if (app.user) add(env.LOCALAPPDATA, app.user);
  }
  const file = candidates.find(exists);
  if (!file)
    throw Error(
      app.label + " was not found in a standard Windows installation.",
    );
  try {
    const child = run(file, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    await once(child, "spawn");
    child.unref();
    // Store apps use Explorer to launch. It isn't the app that should get input.
    if (!app.id) return path.basename(file);
  } catch {
    // A spawn error can contain the user's full installation path.
    throw Error("Could not open " + app.label + ".");
  }
}

module.exports = { windowsApps, openWindowsApp, appQuery, findInstalledApp };
