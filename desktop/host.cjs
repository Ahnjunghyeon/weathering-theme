const { spawn, spawnSync } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");
const os = require("node:os");

const fs = require("node:fs");
const { createHash } = require("node:crypto");

function compileHost(root, cache) {
  const sources = ["Theme.cs", "TaskbarLayout.cs", "FolderIcons.cs"].map(name => path.join(root, "native", name));
  const digest = createHash("sha256")
    .update(Buffer.concat(sources.map(file => fs.readFileSync(file))))
    .digest("hex")
    .slice(0, 16);
  const binary = path.join(cache, "SkyTheme-" + digest + ".exe");
  if (fs.existsSync(binary)) return binary;
  const framework = path.join(process.env.SystemRoot, "Microsoft.NET");
  const compiler = ["Framework64", "Framework"]
    .map((dir) => path.join(framework, dir, "v4.0.30319", "csc.exe"))
    .find((file) => fs.existsSync(file));
  if (!compiler)
    throw Error("Windows .NET Framework 4.x의 C# 컴파일러를 찾을 수 없습니다.");
  fs.mkdirSync(cache, { recursive: true });
  const result = spawnSync(
    compiler,
    [
      "/nologo",
      "/target:exe",
      "/optimize+",
      "/out:" + binary,
      "/reference:System.Core.dll",
      "/reference:System.Windows.Forms.dll",
      "/reference:System.Drawing.dll",
      "/reference:Accessibility.dll",
      ...sources,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) {
    fs.rmSync(binary, { force: true });
    throw Error(
      "Windows 구성요소 빌드 실패: " +
        (result.stdout || result.stderr || result.error),
    );
  }
  return binary;
}

class ThemeHost {
  constructor(root, cache, onExit, onState) {
    this.queue = [];
    this.closed = false;
    this.ready = new Promise((resolve, reject) => {
      this.onReady = resolve;
      this.onFailure = reject;
    });
    this.ready.catch(() => {});
    this.child = spawn(
      compileHost(root, cache),
      [path.join(root, "public", "sky"), Number(os.release().split(".")[2]) < 22000 ? "windows10" : "modern", path.join(cache, "folder-icon-backups")],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    let detail = "";
    this.child.stderr.on("data", (chunk) => {
      detail = (detail + chunk).slice(-1800);
    });
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      if (line === "READY") {
        this.onReady();
        return;
      }
      const snapshot =
        /^STATE (clear|rain) (applied|original) (system|blurred|acrylic|tinted|requested|limited|restore-needed) (default|centered|requested|limited|waiting|vertical|restore-needed)$/.exec(
          line,
        );
      if (snapshot) {
        onState({
          mode: snapshot[1],
          wallpaper: snapshot[2],
          active: snapshot[2] === "applied",
          taskbar: snapshot[3],
          alignment: snapshot[4],
        });
        return;
      }
      if (!/^(OK$|WARN |ERR )/.test(line)) return;
      const item = this.queue.shift();
      if (!item) return;
      if (line.startsWith("ERR ")) item.reject(new Error(line.slice(4)));
      else item.resolve(line.startsWith("WARN ") ? line.slice(5) : "");
    });
    const end = () => {
      if (this.closed) return;
      this.closed = true;
      const error = new Error(
        "Windows 테마 연결이 종료되었습니다. " + detail.trim(),
      );
      this.onFailure(error);
      for (const item of this.queue.splice(0)) item.reject(error);
      onExit(error);
    };
    this.child.on("error", end);
    this.child.on("close", end);
    this.child.stdin.on("error", end);
  }
  async command(line) {
    await this.ready;
    if (this.closed) throw new Error("Windows 앱을 다시 실행해 주세요.");
    return new Promise((resolve, reject) => {
      this.queue.push({ resolve, reject });
      this.child.stdin.write(line + "\n");
    });
  }
  async stop() {
    if (this.closed) return;
    await new Promise((resolve) => {
      this.child.once("close", resolve);
      this.child.stdin.end("quit\n");
    });
  }
}
module.exports = { ThemeHost };
