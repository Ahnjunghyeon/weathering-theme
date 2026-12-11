"use client";
import { useEffect, useState, useRef } from "react";

const scenes = [
  { id: "clear", name: "맑은 오후" },
  { id: "rain", name: "비 오는 오후" },
];
const initial = {
  active: true,
  mode: "clear",
  glass: true,
  paused: false,
  login: false,
};
const materials = {
  system: "기본 재질",
  requested: "재질 요청됨",
  acrylic: "아크릴 설정 확인됨",
  blurred: "흐림 설정 확인됨",
  tinted: "반투명 설정 확인됨",
  limited: "지원 제한",
  "restore-needed": "복원 재시도 필요",
  unknown: "연결 확인 필요",
};
const alignmentLabels = {
  centered: "가운데 정렬 확인됨", requested: "가운데 정렬 중",
  limited: "가운데 정렬 제한", waiting: "앱 아이콘 확인 중",
  vertical: "가로 작업표시줄에서 가운데 정렬 가능", "restore-needed": "정렬 복원 재시도 필요",
};
const paths = {
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
    </>
  ),
  rain: (
    <>
      <path d="M5 15a4 4 0 0 1-.2-8 6 6 0 0 1 11.4-1 4.6 4.6 0 0 1 2 8.8H5Z" />
      <path d="m8 18-1 2m6-2-1 2m6-2-1 2" />
    </>
  ),
  cloud: (
    <path d="M5.5 18a5 5 0 0 1-.4-10 6.6 6.6 0 0 1 12.3-.3 5.2 5.2 0 1 1 .2 10.3Z" />
  ),
  meteor: (
    <>
      <path d="m4 17 3-2 2 2-2 3-3-1Z M10 13l8-8m-5 9 7-7" />
    </>
  ),
  restore: (
    <>
      <path d="M4 5v5h5M4 10a8 8 0 1 1 .9 7" />
    </>
  ),
  check: <path d="m5 12 4 4 10-10" />,
  expand: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />,
};
function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
function Switch({ label, checked, change, disabled }) {
  return (
    <button
      className="switch"
      role="switch"
      aria-checked={checked}
      onClick={change}
      disabled={disabled}
    >
      <span>{label}</span>
      <i />
    </button>
  );
}
function Weather({ moving, rainy, meteor, active }) {
  const [fadingRain, setFadingRain] = useState(false);
  useEffect(() => {
    if (!moving || !active) {
      setFadingRain(false);
      return;
    }
    if (rainy) {
      setFadingRain(true);
      return;
    }
    const stop = setTimeout(() => setFadingRain(false), 800);
    return () => clearTimeout(stop);
  }, [moving, active, rainy]);
  // The SVG has the wallpaper aspect ratio so puddles stay on the road under cover cropping.
  return (
    <div className="scenery" aria-hidden="true">
      <div className="art sun" />
      <div className="art wet" />
      {moving && active && (rainy || fadingRain) && (
        <>
          <div className="drops">
            {Array.from({ length: 44 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: ((i * 37) % 101) + "%",
                  "--cycle": (i % 2 ? 1.25 : 0.76) + "s",
                  "--delay": -(i * 0.37) + "s",
                  "--size": (i % 2 ? 9 : 19) + "px",
                }}
              />
            ))}
          </div>
          <svg
            className="ripples"
            viewBox="0 0 1672 941"
            preserveAspectRatio="xMidYMid slice"
          >
            {[
              [1190, 790],
              [1280, 841],
              [998, 885],
              [1440, 832],
              [1055, 854],
              [1320, 900],
            ].map(([x, y], i) => (
              <g key={x} transform={`translate(${x} ${y})`}>
                <ellipse
                  rx="21"
                  ry="3.6"
                  style={{ animationDelay: -(i * 0.46) + "s" }}
                />
              </g>
            ))}
          </svg>
        </>
      )}
      {moving && active && !rainy && meteor > 0 && (
        <i key={meteor} className="meteor" />
      )}
    </div>
  );
}

export default function Home() {
  const [state, setState] = useState(initial);
  const [native, setNative] = useState(false);
  const [tray, setTray] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [visible, setVisible] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [meteor, setMeteor] = useState(0);
  const lock = useRef(false);
  useEffect(() => {
    const api = window.sky;
    const visibility = () => setVisible(!document.hidden);
    const escape = (e) => {
      if (e.key !== "Escape") return;
      setHidden(false);
      setTray(false);
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("keydown", escape);
    let unsubscribe;
    if (api) {
      setNative(true);
      setState((s) => ({ ...s, active: false }));
      unsubscribe = api.subscribe(setState);
      api
        .state()
        .then(setState)
        .catch(() => setMsg("Windows 연결을 확인해 주세요."));
    }
    return () => {
      unsubscribe?.();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  async function send(action, value) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMsg("");
    try {
      if (native) {
        setState(await window.sky.command(action, value));
      } else {
        setState((s) =>
          action === "apply"
            ? { ...s, mode: value, active: true }
            : action === "restore"
              ? { ...s, active: false }
              : { ...s, [action]: value },
        );
      }
      if (action === "meteor") setMeteor((n) => n + 1);
      else if (["restore", "apply", "paused"].includes(action)) setMeteor(0);
      if (action === "restore" && !native) setMsg("미리보기를 해제했습니다.");
    } catch (e) {
      setMsg(e.message.replace(/^.*?Error: /, ""));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function setFolderIcon(style) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await window.sky.setFolderIcon(style);
      if (result) setMsg(result);
    } catch (error) {
      setMsg(error.message.replace(/^.*?Error: /, ""));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function copyWindhawk(target) {
    try {
      await window.sky.copyWindhawk(target);
      setMsg("설정을 복사했습니다. Windhawk에서 해당 모드의 고급 → Mod settings에 붙여 넣고 저장하세요.");
    } catch (error) {
      setMsg(error.message);
    }
  }
  const rainy = state.mode === "rain" && state.active;
  const compact = tray && !hidden;
  const canRestore = (state.managedFolderCount > 0) || state.shellRecovery || state.active || (state.taskbar === "restore-needed" || state.alignment === "restore-needed");
  const themeName = scenes.find((s) => s.id === state.mode)?.name;
  const controls = (
    <>
      <div className="choices" aria-label="날씨 선택">
        {scenes.map((s) => {
          const selected = state.active && state.mode === s.id;
          return (
            <button
              key={s.id}
              aria-pressed={selected}
              disabled={busy}
              className={"choice " + s.id}
              onClick={() => send("apply", s.id)}
            >
              <span className="thumb">
                <img src={"/sky/" + s.id + ".jpg"} alt="" />
                {selected && (
                  <i>
                    <Icon name="check" />
                  </i>
                )}
              </span>
              <span className="cardlabel">
                <Icon name={s.id === "rain" ? "rain" : "sun"} />
                {s.name}
              </span>
            </button>
          );
        })}
      </div>
      <div className="options">
        {!compact && (
          <Switch
            label="작업표시줄 유리 효과"
            checked={state.glass}
            change={() => send("glass", !state.glass)}
            disabled={busy}
          />
        )}
        <Switch
          label="움직임 일시정지"
          checked={state.paused}
          change={() => send("paused", !state.paused)}
          disabled={busy}
        />
        {native && !compact && (
          <Switch
            label="로그인 시 실행"
            checked={state.login}
            change={() => send("login", !state.login)}
            disabled={busy}
          />
        )}
      </div>
      <div className="actions">
        <button
          disabled={busy || rainy || !state.active || state.paused}
          onClick={() => send("meteor")}
        >
          <Icon name="meteor" />
          유성 보기
        </button>
        <button disabled={busy || !canRestore} onClick={() => send("restore")}>
          <Icon name="restore" />
          {(state.taskbar === "restore-needed" || state.alignment === "restore-needed")
            ? "복원 재시도"
            : native
              ? "기본 테마 복원"
              : "미리보기 해제"}
        </button>
      </div>
    </>
  );
  return (
    <main
      className={[
        "stage",
        native ? "settings-window" : "",
        rainy ? "rain" : "",
        state.active || native ? "" : "baseline",
        state.paused ? "paused" : "",
        compact ? "compact" : "",
        compact && native ? "flyout" : "",
      ].join(" ")}
    >
      {!native && (
        <Weather
          active={state.active}
          moving={visible && !state.paused}
          rainy={rainy}
          meteor={meteor}
        />
      )}
      {!compact && !native && (
        <header>
          <strong>
            <Icon name="cloud" />
            오늘의 하늘
          </strong>
          <button onClick={() => setHidden(!hidden)}>
            <Icon name="expand" />
            {hidden ? "설정 열기" : "풍경만 보기"}
          </button>
        </header>
      )}
      {!hidden && (
        <section
          className="panel"
          aria-label={compact ? "빠른 설정" : "테마 설정"}
        >
          <div className="heading">
            <small>
              {compact
                ? "빠른 설정"
                : native
                  ? "Windows 테마"
                  : "브라우저 미리보기"}
            </small>
            <h1>
              {compact
                ? state.active
                  ? themeName
                  : "날씨 선택"
                : "오늘의 하늘"}
            </h1>
          </div>
          {controls}
          {native && !compact && (
            <dl className="status">
              <div>
                <dt>바탕화면</dt>
                <dd>
                  {state.wallpaper === "unknown"
                    ? "연결 확인 필요"
                    : state.active
                      ? themeName + " 적용됨"
                      : "기본 배경"}
                </dd>
              </div>
              <div>
                <dt>작업표시줄</dt>
                <dd>{state.shellStatus?.taskbar === "설정 확인됨" ? "Windhawk 설정 확인됨" : materials[state.taskbar] || "상태 확인 중"}</dd>
              </div>
              {alignmentLabels[state.alignment] && <div><dt>앱 아이콘 위치</dt><dd>{alignmentLabels[state.alignment]}</dd></div>}
            </dl>
          )}
          {native && !compact && state.legacyTaskbar && (
            <label className="material-mode">
              작업표시줄 재질
              <select value={state.materialMode || "auto"} disabled={busy || !state.glass} onChange={e => send("material", e.target.value)}>
                <option value="auto">자동</option>
                <option value="blur">흐림</option>
                <option value="acrylic">아크릴</option>
                <option value="tint">반투명</option>
              </select>
            </label>
          )}
          {native && !compact && (
            <details className="windhawk">
              <summary>폴더 아이콘{state.managedFolderCount ? ` · ${state.managedFolderCount}개 연결됨` : ""}</summary>
              <div className="folder-icons">
                {[["download", "다운로드"], ["work", "작업"], ["photos", "사진"]].map(([style, label]) => (
                  <button key={style} type="button" disabled={busy} onClick={() => setFolderIcon(style)}>
                    <img src={`/sky/icons/${state.mode}-${style}.png`} alt="" />
                    {label}
                  </button>
                ))}
              </div>
              <div className="actions"><button type="button" disabled={busy} onClick={() => setFolderIcon("restore")}>폴더 아이콘 복원</button></div>
            </details>
          )}
          {native && !compact && !state.legacyTaskbar && (
            <details className="windhawk">
              <summary>Windows 11 Windhawk 설정</summary>
              <Switch label="날씨에 맞춰 Windows 테마 적용" checked={!!state.shellIntegration} disabled={busy} change={() => send("shellIntegration", !state.shellIntegration)}/>
              <p>파일 탐색기 · {state.shellStatus?.explorer || "확인 중"}</p>
              <p>작업표시줄 · {state.shellStatus?.taskbar || "확인 중"}</p>
              <p>수동으로 설정하려면 해당 모드의 프리셋을 복사하세요.</p>
              <div className="actions">
                <button onClick={() => copyWindhawk("taskbar")}>작업표시줄 설정 복사</button>
                <button onClick={() => copyWindhawk("explorer")}>파일 탐색기 설정 복사</button>
              </div>
            </details>
          )}
          {compact && (
            <button
              className="open"
              onClick={() =>
                setTray(false)
              }
            >
              전체 설정 열기 <span aria-hidden="true">↗</span>
            </button>
          )}
          {(msg || state.notice) && <p role="status">{msg || state.notice}</p>}
        </section>
      )}
      {!native && (
        <footer
          className={
            "samplebar " + (state.glass && state.active ? "glassy" : "")
          }
        >
          <span className="sampletitle">작업표시줄 미리보기</span>
          <button
            aria-label="트레이 빠른 설정"
            aria-expanded={compact}
            onClick={() => {
              setHidden(false);
              setTray(!compact);
            }}
          >
            <Icon name="cloud" />
            <span>빠른 설정</span>
          </button>
        </footer>
      )}
    </main>
  );
}
