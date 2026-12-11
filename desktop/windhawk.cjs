const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const explorer = require("../reference/windhawk-liquid-glass/file-explorer-styler.json");
const taskbar = require("../reference/windhawk-liquid-glass/taskbar-styler.json");

const mods = { explorer: explorer.mod, taskbar: taskbar.mod };
const names = { explorer: "파일 탐색기", taskbar: "작업표시줄" };
function cliPath() {
  const dirs = [
    ...[process.env.ProgramW6432, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
      .filter(Boolean).map(dir => path.join(dir, "Windhawk")),
    ...(process.env.PATH || "").split(path.delimiter).map(dir => dir.replace(/^"|"$/g, "")),
  ];
  return dirs.filter(dir => path.isAbsolute(dir))
    .map(dir => path.join(dir, "windhawk-cli.exe")).find(file => fs.existsSync(file));
}

function run(cli, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(cli, ["--json", ...args], {
      windowsHide: true, timeout: 18000, maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      let reply;
      try { reply = JSON.parse(stdout); } catch {}
      if (err || reply?.success !== true) {
        const failure = new Error(reply?.error?.message || stderr.trim() || err?.message || "Windhawk 응답을 확인하지 못했습니다.");
        failure.code = err?.code;
        reject(failure);
      } else resolve(reply.data);
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

function profileRows(kind, mode) {
  const rainy = mode === "rain";
  const tint = rainy ? "#AD19354F" : "#76D7F2FF";
  const rim = rainy ? "#A5B8DEF6" : "#E4F5FCFF";
  const blur = `<WindhawkBlur BlurAmount="${rainy ? 24 : 14}" TintColor="${tint}"/>`;
  if (kind === "explorer") {
    return [
      ["Microsoft.UI.Xaml.Controls.Grid#FileExplorerAddressBarGrid",
        [`Background:=${blur}`, `BorderBrush=${rim}`, "BorderThickness=0,0,0,1"]],
    ];
  }
  const bar = "Taskbar.TaskbarBackground#BackgroundControl > Windows.UI.Xaml.Controls.Grid > Windows.UI.Xaml.Shapes.Rectangle#Background";
  return [
    [bar + "Fill", ["Visibility=Visible", `Fill:=${blur}`]],
    [bar + "Stroke", ["Visibility=Visible", `Fill=${rim}`]],
    ["Grid#IconPanel@RunningIndicatorStates > Border#BackgroundElement, Taskbar.TaskListLabeledButtonPanel@RunningIndicatorStates > Border#BackgroundElement",
      [`Background@ActiveRunningIndicator:=${blur}`, `BorderBrush@ActiveRunningIndicator=${rim}`, "BorderThickness@ActiveRunningIndicator=1", "CornerRadius=7"]],
  ];
}

function profilePatch(kind, mode, index = 0) {
  const base = kind === "explorer"
    ? { theme: explorer.settings.theme, backgroundTranslucentEffect: explorer.settings.backgroundTranslucentEffect }
    : { clickThroughTaskbar: taskbar.settings.clickThroughTaskbar };
  for (const [offset, [target, styles]] of profileRows(kind, mode).entries()) {
    const key = `controlStyles[${index + offset}]`;
    base[key + ".target"] = target;
    styles.forEach((style, i) => { base[`${key}.styles[${i}]`] = style; });
  }
  return base;
}

const sameSetting = (left, right) => left === right ||
  (typeof left === "string" && typeof right === "number" && left === String(right));

class Windhawk {
  constructor(directory) {
    this.file = path.join(directory, "windhawk-recovery.json");
    this.journal = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file,"utf8")) : {};
    this.status = {};
  }
  persist() {
    fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.journal), {flush:true});
    fs.renameSync(this.file + ".tmp", this.file);
  }
  async update(kind, mode) {
    const saved = this.journal[kind];
    if (!mode && !saved) { this.status[kind] = "기본 설정"; return; }
    const cli = cliPath();
    const supportedWindows = Number(os.release().split(".")[2]) >= 22000;
    if (!cli || !supportedWindows) {
      if (saved) throw Error("복원하려면 Windows 11에서 Windhawk CLI를 연결해 주세요.");
      this.status[kind] = supportedWindows ? "Windhawk CLI 없음 · 2.0 계열 필요" : "Windows 11 전용";
      return;
    }
    const id = mods[kind];
    if (mode) {
      const {config} = await run(cli, ["mod","config","get",id]);
      if (config.disabled) { this.status[kind] = "모드 꺼짐"; return; }
    }
    const read = async () => {
      const {settings} = await run(cli, ["mod","settings","get",id]);
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw Error("모드 설정 형식을 확인해 주세요.");
      return settings;
    };
    const current = await read();
    const next = {...current};
    const entry = saved ? structuredClone(saved) : {keys:{}, index:0};
    if (mode) {
      if (!saved) {
        while (current[`controlStyles[${entry.index}].target`]) entry.index++;
        const hasNonEmptyTail = Object.entries(current).some(([key, value]) => {
          const match = /^controlStyles\[(\d+)\]/.exec(key);
          return match && Number(match[1]) >= entry.index && value !== "";
        });
        if (hasNonEmptyTail)
          throw Error("기존 Windhawk 설정의 빈 스타일 행 뒤에 값이 있습니다.");
      }
      const patch = profilePatch(kind, mode, entry.index);
      for (const [key,value] of Object.entries(patch)) {
        const record = entry.keys[key] ||= {original:current[key], owned:[]};
        if (record.owned.length && !sameSetting(current[key], record.original) && !record.owned.some(applied => sameSetting(current[key], applied))) {
          throw Error("외부에서 설정을 수정했습니다. 기본 테마 복원 후 다시 적용해 주세요.");
        }
        if (!record.owned.includes(value)) record.owned.push(value);
        next[key] = value;
      }
    } else {
      for (const [key,record] of Object.entries(entry.keys)) {
        if (!record.owned.some(applied => sameSetting(current[key], applied))) continue;
        if (record.original === undefined) delete next[key];
        else next[key] = record.original;
      }
    }
    if (JSON.stringify(current) !== JSON.stringify(next)) {
      if (mode) {
        // Validate against the installed mod before recording the recovery data.
        await run(cli, ["mod","settings","write",id,"-","--dry-run"],JSON.stringify(next));
        this.journal[kind] = entry;
        this.persist();
      }
      await run(cli, ["mod","settings","write",id,"-"], JSON.stringify(next));
      const actual = await read();
      for (const key of Object.keys(entry.keys)) {
        if (!sameSetting(actual[key], next[key])) throw Error("설정 쓰기 결과를 확인하지 못했습니다.");
      }
    }
    if (!mode) { delete this.journal[kind]; this.persist(); }
    this.status[kind] = mode ? "설정 확인됨" : "복원됨";
  }
  async sync(mode, glass) {
    const failures = [];
    for (const kind of Object.keys(mods)) {
      try { await this.update(kind, kind === "taskbar" && !glass ? null : mode); }
      catch (e) {
        this.status[kind] = e.code === 4 && !this.journal[kind] ? "모드 설치 필요"
          : /unrecognized subcommand|unexpected argument/i.test(e.message) ? "Windhawk CLI 버전이 설정 명령을 지원하지 않습니다."
          : e.message;
        if (!mode && this.journal[kind]) failures.push(names[kind] + " 복원 필요");
      }
    }
    return failures.join(" · ");
  }
}
module.exports = {Windhawk,profilePatch};
