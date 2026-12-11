const {
  app,
  clipboard,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  dialog,
} = require("electron");
const http = require("node:http");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { ThemeHost } = require("./host.cjs");
const { Windhawk, profilePatch } = require("./windhawk.cjs");
let windhawk;
let recoveryBlocked = false;
const root = path.join(__dirname, "..");
let win,
  tray,
  host,
  server,
  settings,
  settingsView,
  started = false,
  quitting = false,
  stopped = false;
const state = {
  active: false,
  shellIntegration: true,
  shellStatus: {},
  shellRecovery: false,
  wallpaper: "original",
  taskbar: "system",
  alignment: "default",
  legacyTaskbar: Number(os.release().split(".")[2]) < 22000,
  materialMode: "auto",
  managedFolderCount: 0,
  folderFailures: 0,
  mode: "clear",
  glass: true,
  paused: false,
  login: false,
  notice: "",
};
const folderStyles = ["download", "work", "photos"];
const managedFolders = new Map();
const taskbarMaterials = ["auto", "blur", "acrylic", "tint"];
let work = Promise.resolve();

function loadSettings() {
  settings = path.join(app.getPath("userData"), "preferences.json");
  try {
    const data = JSON.parse(fs.readFileSync(settings));
    if (["rain", "clear"].includes(data.mode)) state.mode = data.mode;
    if (taskbarMaterials.includes(data.materialMode)) state.materialMode = data.materialMode;
    if (Array.isArray(data.folders)) {
      for (const entry of data.folders) {
        if (typeof entry?.folder !== "string" || !path.isAbsolute(entry.folder) || !folderStyles.includes(entry.style)) continue;
        managedFolders.set(path.resolve(entry.folder).toLowerCase(), entry);
      }
      state.managedFolderCount = managedFolders.size;
    }
    for (const key of ["glass", "paused", "shellIntegration"])
      if (typeof data[key] === "boolean") state[key] = data[key];
  } catch {}
  state.login = app.getLoginItemSettings({
    args: [root, "--sky-login"],
  }).openAtLogin;
}
function saveSettings() {
  fs.writeFileSync(
    settings + ".tmp",
    JSON.stringify({
      mode: state.mode,
      materialMode: state.materialMode,
      shellIntegration: state.shellIntegration,
      glass: state.glass,
      paused: state.paused,
      folders: [...managedFolders.values()],
    }),
  );
  fs.renameSync(settings + ".tmp", settings);
}
async function show() {
  if (quitting) return;
  try {
    settingsView ??= createSettingsView().catch((error) => {
      settingsView = undefined;
      win?.destroy();
      win = undefined;
      server?.close();
      server = undefined;
      throw error;
    });
    await settingsView;
    if (!quitting) { win.show(); win.focus(); }
  } catch (error) {
    dialog.showErrorBox("오늘의 하늘 설정", error.message);
  }
}
function publish() {
  if (win && !win.isDestroyed()) win.webContents.send("sky:updated", { ...state });
  if (!tray) return;
  tray.setToolTip(state.notice ? "오늘의 하늘 · 설정에서 적용 상태 확인" : "오늘의 하늘");
  const act = (action, value) => () =>
    enqueue(action, value).catch((e) =>
      dialog.showErrorBox("오늘의 하늘", e.message),
    );
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "설정 열기", click: show },
      ...["clear", "rain"].map((v, i) => ({
        label: i ? "비 오는 오후" : "맑은 오후",
        type: "radio",
        checked: state.active && state.mode === v,
        click: act("apply", v),
      })),
      {
        label: "움직임 일시정지",
        type: "checkbox",
        checked: state.paused,
        click: act("paused", !state.paused),
      },
      {
        label: "유성 한 번 보기",
        enabled: state.active && !state.paused && state.mode === "clear",
        click: act("meteor"),
      },
      {
        label: "기본 테마 복원",
        enabled: state.active || managedFolders.size > 0 || state.shellRecovery || (state.taskbar === "restore-needed" || state.alignment === "restore-needed"),
        click: act("restore"),
      },
      { type: "separator" },
      { label: "복원하고 종료", click: () => app.quit() },
    ]),
  );
}
async function syncShell(mode) {
  const warning = await windhawk.sync(state.shellIntegration && !recoveryBlocked ? mode : null, state.glass);
  if (recoveryBlocked && !warning) recoveryBlocked = false;
  state.shellStatus = { ...windhawk.status };
  state.shellRecovery = Object.keys(windhawk.journal).length > 0;
  return warning;
}
async function applyTaskbarPolicy() {
  const useNative = state.glass && windhawk.status.taskbar !== "설정 확인됨";
  await host.command("glass:" + (useNative ? "on" : "off"));
}
async function applyFolder(folder, style, mode) {
  const encode = value => Buffer.from(value, "utf8").toString("base64");
  let command = "folder:" + encode(folder);
  if (mode) {
    const dir = path.join(app.getPath("userData"), "folder-icons-v1");
    const asset = mode + "-" + style + ".ico";
    const icon = path.join(dir, asset);
    fs.mkdirSync(dir, {recursive:true});
    if (!fs.existsSync(icon)) fs.copyFileSync(path.join(root, "public", "sky", "icons", asset), icon);
    command += ":" + encode(icon);
  }
  await host.command(command);
}

async function syncFolders(mode) {
  state.folderFailures = 0;
  for (const {folder, style} of managedFolders.values()) {
    try { await applyFolder(folder, style, mode); }
    catch (error) {
      state.folderFailures++;
      console.error("[TodaySky] Folder icon:", error.message);
    }
  }
  return state.folderFailures ? `폴더 아이콘 ${state.folderFailures}개 ${mode ? "적용" : "복원"} 실패` : "";
}

function enqueue(action, value) {
  const run = work.then(async () => {
    if (quitting) throw Error("종료 중입니다.");
    let notice = "";
    if (action === "apply" && ["rain", "clear"].includes(value)) {
      notice = await host.command(value);
      const shellNotice = await syncShell(value);
      await applyTaskbarPolicy();
      const folderNotice = await syncFolders(value);
      notice = [notice, shellNotice, folderNotice].filter(Boolean).join(" · ");
    } else if (action === "material" && state.legacyTaskbar && taskbarMaterials.includes(value)) {
      notice = await host.command("material:" + value);
      state.materialMode = value;
      printStatus();
    } else if (action === "restore") {
      const shellNotice = await syncShell(null);
      const folderNotice = await syncFolders(null);
      notice = [await host.command("restore"), shellNotice, folderNotice].filter(Boolean).join(" · ");
    } else if (["glass","shellIntegration"].includes(action) && typeof value === "boolean") {
      state[action] = value;
      notice = await syncShell(state.active ? state.mode : null);
      await applyTaskbarPolicy();
    } else if (
      action === "paused" &&
      typeof value === "boolean"
    ) {
      notice = await host.command(action + ":" + (value ? "on" : "off"));
      state[action] = value;
    } else if (action === "login" && typeof value === "boolean") {
      app.setLoginItemSettings({
        openAtLogin: value,
        path: process.execPath,
        args: [root, "--sky-login"],
      });
      state.login = app.getLoginItemSettings({
        args: [root, "--sky-login"],
      }).openAtLogin;
    } else if (action === "meteor") {
      if (!state.active || state.paused || state.mode !== "clear")
        throw Error("맑은 오후를 먼저 적용해 주세요.");
      win?.hide();
      notice = await host.command("meteor");
    } else throw Error("지원하지 않는 설정입니다.");
    state.notice = notice;
    saveSettings();
    publish();
    return { ...state };
  });
  work = run.catch(() => {});
  return run;
}

function printStatus() {
  console.log(`[TodaySky] Windows=${os.release()} wallpaper=${state.wallpaper} taskbar=${state.taskbar} alignment=${state.alignment} material=${state.materialMode}`);
  if (state.legacyTaskbar) console.log("[TodaySky] Windhawk Explorer styling requires Windows 11.");
}

async function createSettingsView() {
  const output = path.join(root, "out");
  if (!fs.existsSync(path.join(output, "index.html")))
    throw Error("npm run build로 화면을 먼저 빌드해 주세요.");
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
  };
  server = http.createServer((req, res) => {
    try {
      const name = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      const file = path.resolve(
        output,
        "." + (name === "/" ? "/index.html" : name),
      );
      if (!file.startsWith(output + path.sep) || !fs.statSync(file).isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader(
        "Content-Type",
        mime[path.extname(file)] || "application/octet-stream",
      );
      fs.createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const page = "http://127.0.0.1:" + server.address().port + "/";
  const webPreferences = {
    preload: path.join(__dirname, "preload.cjs"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  };
  win = new BrowserWindow({
    width: 980,
    height: 670,
    minWidth: 430,
    minHeight: 550,
    show: false,
    autoHideMenuBar: true,
    title: "오늘의 하늘",
    webPreferences,
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (url !== page) event.preventDefault();
  });
  win.on("close", (event) => {
    if (!quitting) { event.preventDefault(); win.hide(); }
  });
  const local = event =>
    event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame &&
    event.senderFrame.url === page;
  for (const channel of ["sky:copy-windhawk", "sky:folder-icon", "sky:state", "sky:command"])
    ipcMain.removeHandler(channel);
  ipcMain.handle("sky:copy-windhawk", (event, target) => {
    if (!local(event) || event.sender !== win.webContents)
      throw Error("허용되지 않은 창");
    if (!["taskbar", "explorer"].includes(target)) throw Error("지원하지 않는 Windhawk 설정입니다.");
    clipboard.writeText(JSON.stringify(profilePatch(target, state.mode), null, 2));
  });
  ipcMain.handle("sky:folder-icon", async (event, style) => {
    if (!local(event) || event.sender !== win.webContents)
      throw Error("허용되지 않은 창");
    if (style !== "restore" && !folderStyles.includes(style))
      throw Error("지원하지 않는 폴더 아이콘입니다.");
    const restore = style === "restore";
    const {canceled, filePaths} = await dialog.showOpenDialog(win, {
      title: restore ? "원래 아이콘으로 복원할 폴더" : "유리 아이콘을 적용할 폴더",
      properties: ["openDirectory"],
    });
    if (canceled || !filePaths.length) return "";
    const run = work.then(async () => {
      if (quitting || !host || host.closed) throw Error("Windows 앱을 다시 실행해 주세요.");
      const folder = path.resolve(filePaths[0]);
      const key = folder.toLowerCase();
      if (restore) {
        await applyFolder(folder, style, null);
        managedFolders.delete(key);
      } else {
        managedFolders.set(key, {folder, style});
        saveSettings();
        await applyFolder(folder, style, state.mode);
      }
      state.managedFolderCount = managedFolders.size;
      saveSettings();
      publish();
      return path.basename(folder) + (restore ? " 폴더 아이콘을 복원했습니다." : " 폴더에 유리 아이콘을 적용했습니다.");
    });
    work = run.catch(() => {});
    return run;
  });
  ipcMain.handle("sky:state", (event) => {
    if (!local(event)) throw Error("허용되지 않은 창");
    return { ...state };
  });
  ipcMain.handle("sky:command", (event, a, v) => {
    if (!local(event)) throw Error("허용되지 않은 창");
    return enqueue(a, v);
  });
  await win.loadURL(page);
}

async function init() {
  if (process.platform !== "win32")
    throw Error(
      "Windows에서 실행해 주세요. 웹 미리보기는 npm run dev:web으로 열 수 있습니다.",
    );
  loadSettings();
  windhawk = new Windhawk(app.getPath("userData"));
  state.shellRecovery = Object.keys(windhawk.journal).length > 0;
  tray = new Tray(nativeImage.createFromPath(path.join(root, "public", "sky", "tray.png")));
  tray.on("click", show);
  publish();
  host = new ThemeHost(
    root,
    app.getPath("userData"),
    (err) => {
      if (!quitting) {
        state.wallpaper = "unknown";
        state.taskbar = "unknown";
        state.notice = err.message;
        publish();
      }
    },
    (status) => {
      if (status.active) state.mode = status.mode;
      state.active = status.active;
      state.wallpaper = status.wallpaper;
      state.taskbar = status.taskbar;
      state.alignment = status.alignment;
      publish();
    },
  );
  await host.ready;
  let recoveryWarning = "";
  if (state.shellRecovery) {
    recoveryWarning = await syncShell(null);
    if (recoveryWarning) {
      recoveryBlocked = true;
      publish();
    }
  }
  await host.command("glass:" + (state.glass && state.legacyTaskbar ? "on" : "off"));
  await host.command("material:" + state.materialMode);
  await host.command("paused:" + (state.paused ? "on" : "off"));
  try {
    const result = await enqueue("apply", state.mode);
    if (!result.active) throw Error("Windows에서 배경화면 적용을 확인하지 못했습니다.");
    printStatus();
    if (recoveryWarning) { state.notice = recoveryWarning; publish(); }
  } catch (error) {
    state.notice = error.message;
    console.error("[TodaySky] Startup apply failed:", error.message);
    publish();
  } finally { started = true; }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!started || !host || quitting) return;
    enqueue("apply", state.mode).catch((error) => {
      state.notice = error.message;
      publish();
    });
  });
  app.on("before-quit", (event) => {
    if (stopped || !host) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    work.then(async () => {
      if (
        state.shellRecovery || managedFolders.size > 0 || (!host.closed &&
        (state.active || (state.taskbar === "restore-needed" || state.alignment === "restore-needed")))
      ) {
        try {
          const shellWarning = await syncShell(null);
          const folderWarning = await syncFolders(null);
          if (!host.closed) await host.command("restore");
          const warning = [shellWarning, folderWarning].filter(Boolean).join(" · ");
          if (warning) throw Error(warning);
          if ((state.taskbar === "restore-needed" || state.alignment === "restore-needed"))
            throw Error("작업표시줄 복원을 완료하지 못했습니다.");
        } catch (error) {
          const { response } = await dialog.showMessageBox({
            type: "warning",
            message: error.message,
            buttons: ["앱으로 돌아가기", "종료"],
            defaultId: 0,
            cancelId: 0,
          });
          if (response === 0) {
            quitting = false;
            state.notice = error.message;
            publish();
            show();
            return;
          }
        }
      }
      try {
        await host.stop();
      } finally {
        stopped = true;
        server?.close();
        app.quit();
      }
    });
  });
  app
    .whenReady()
    .then(init)
    .catch((err) => {
      console.error("오늘의 하늘 시작 실패:", err.message);
      app.exit(1);
    });
}
