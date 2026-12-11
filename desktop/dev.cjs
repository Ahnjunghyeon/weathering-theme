// The Windows entry point starts the tray and applies the theme.
const { spawnSync } = require("node:child_process");

function run(script, args) {
  const child = spawnSync(
    process.execPath,
    [require.resolve(script), ...args],
    { stdio: "inherit" },
  );
  if (child.error) console.error(child.error.message);
  if (child.status !== 0) process.exit(child.status ?? 1);
}

if (process.platform !== "win32") {
  console.error("실제 Windows 테마를 적용하려면 Windows의 PowerShell 또는 CMD에서 Windows용 Node.js로 실행하세요. 웹 미리보기는 npm run dev:web입니다.");
  process.exit(1);
}

console.log("오늘의 하늘 설정 화면을 빌드합니다.");
run("next/dist/bin/next", ["build", "--webpack"]);
run("electron/install.js", []);
console.log("Windows 바탕화면에 오늘의 하늘을 적용합니다.");
run("electron/cli.js", ["."]);
