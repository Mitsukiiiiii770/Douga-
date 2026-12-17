import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";
import { messageOf } from "./api";
import type { Crop, ImageItem, Job, Material, Settings, Source, Status, Tool } from "./api";
import DropZone, { DropOverlay } from "./components/DropZone";
import EditPanel from "./components/EditPanel";
import ErrorMessage from "./components/ErrorMessage";
import ExportPanel from "./components/ExportPanel";
import type { Estimate } from "./components/ExportPanel";
import ImageEditor from "./components/ImageEditor";
import SettingsPanel from "./components/SettingsPanel";
import ToolsPanel from "./components/ToolsPanel";
import UrlPanel from "./components/UrlPanel";
import VideoEditor from "./components/VideoEditor";
import { embedded, takeSourceId } from "./embed";
import { outputSize } from "./format";

// 素材ごとの編集。別の素材を開いたら元に戻す
const NO_EDITS = {
  speed: 1, direction: "normal", text: { text: "", position: "bottom", size: 8, color: "white" },
} satisfies Partial<Settings>;
const DEFAULTS: Settings = {
  width: 480, fps: 12, loop: 0, engine: "gifski", quality: 90, format: "gif", target_mb: 8,
  fit: "contain", background: "white", ...NO_EDITS,
};
const DEFAULT_RANGE_SECONDS = 5;
const DEFAULT_IMAGE_SECONDS = 1;

const isImage = (file: File) => file.type.startsWith("image/");

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [material, setMaterial] = useState<Material | null>(null);
  const [choosing, setChoosing] = useState(false); // 素材を開いたまま、入口の画面に戻っている
  const [settings, setSettings] = useState(DEFAULTS);
  const [estimate, setEstimate] = useState<Estimate>({ state: "loading" });
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTools, setShowTools] = useState(false);
  const session = useRef(0); // 素材を開き直すたびに増やし、前の素材の結果が遅れて届いても捨てる

  useEffect(() => {
    api.getStatus().then((s) => {
      setStatus(s);
      if (s.missing_tools.gifski) setSettings((v) => ({ ...v, engine: "ffmpeg" }));
    }, (e) => setError(messageOf(e)));
  }, []);

  const onToolsChecked = useCallback((tools: Tool[]) => {
    const missing = Object.fromEntries(tools.filter((t) => t.problem).map((t) => [t.name, t.problem!]));
    setStatus((s) => {
      if (!s) return s;
      // gifskiが使えるようになった・ならなくなったときだけ、変換方式を合わせる
      if ("gifski" in missing !== "gifski" in s.missing_tools) {
        setSettings((v) => ({ ...v, engine: "gifski" in missing ? "ffmpeg" : "gifski" }));
      }
      return { ...s, missing_tools: missing };
    });
  }, []);

  const startSession = useCallback(() => {
    session.current++;
    setJob(null);
    setSettings((v) => ({ ...v, ...NO_EDITS }));
  }, []);

  const showVideo = useCallback((source: Source) => {
    startSession();
    setMaterial({
      kind: "video", source, crop: null,
      range: { start: 0, end: Math.min(DEFAULT_RANGE_SECONDS, source.duration) },
    });
    setChoosing(false);
    setError(null);
  }, [startSession]);

  // 組み込み先のアプリが「この動画をGIFに」と渡してきたとき
  useEffect(() => {
    if (!embedded) return;
    const open = () => {
      const id = takeSourceId();
      if (id) api.getSource(id).then(showVideo, (e) => setError(messageOf(e)));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [showVideo]);

  /** 画像を加える。画像を編集中なら末尾に足し、そうでなければ新しく始める。 */
  const appendImage = useCallback((added: Omit<ImageItem, "seconds">) => {
    setMaterial((current) => {
      const images = current?.kind === "images" ? current.images : [];
      const seconds = images.at(-1)?.seconds ?? DEFAULT_IMAGE_SECONDS;
      return { kind: "images", images: [...images, { ...added, seconds }] };
    });
    setChoosing(false);
  }, []);

  const kind = material?.kind;
  const openFiles = useCallback(async (files: File[]) => {
    setError(null);
    const images = files.filter(isImage);
    if (images.length && images.length < files.length) {
      return setError("動画と画像は一緒に開けません。どちらかだけを選んでください。");
    }
    if (!images.length && files.length > 1) {
      return setError("動画は1本ずつ開いてください。");
    }
    const failures: string[] = [];
    if (images.length) {
      if (kind !== "images") startSession();
      for (const [i, file] of images.entries()) {
        setBusy(`画像を読み込んでいます…（${i + 1}/${images.length}）`);
        try {
          appendImage(await api.addImage(file));
        } catch (e) {
          failures.push(messageOf(e));
        }
      }
    } else {
      setBusy("動画を読み込んでいます…");
      try {
        showVideo(await api.openSource(files[0]));
      } catch (e) {
        failures.push(messageOf(e));
      }
    }
    setBusy(null);
    if (failures.length) setError(failures.join("\n"));
  }, [kind, appendImage, showVideo, startSession]);

  const imageCount = material?.kind === "images" ? material.images.length : 0;
  const blocked =
    material?.kind !== "images" || !status ? undefined
    : imageCount < 2 ? "画像を2枚以上にすると変換できます。"
    : imageCount > status.limits.images ? `画像は${status.limits.images}枚までです。`
    : undefined;

  useEffect(() => {
    setEstimate({ state: "loading" });
    if (!material || blocked || busy) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      api.getEstimate(material, settings, abort.signal).then(
        ({ size }) => !abort.signal.aborted && size !== null && setEstimate({ state: "ready", size }),
        (e) => !abort.signal.aborted && setEstimate({ state: "failed", message: messageOf(e) }),
      );
    }, 500);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [material, settings, blocked, busy]);

  const convert = async () => {
    if (!material) return;
    const mine = session.current;
    const show = (j: Job) => session.current === mine && setJob(j);
    try {
      const started = await api.startConvert(material, settings);
      show(started);
      await api.followJob(started, show);
    } catch (e) {
      show({ id: "", status: "error", progress: 0, message: messageOf(e), update_may_help: false });
    }
  };

  const removeImage = (id: string) => {
    if (material?.kind !== "images") return;
    const images = material.images.filter((image) => image.id !== id);
    setMaterial(images.length ? { kind: "images", images } : null);
    void api.removeImage(id).catch(() => {}); // 消し残しても、終了時に片付く
  };

  const toolsNeeded = !!status && ("ffmpeg" in status.missing_tools || "ffprobe" in status.missing_tools);
  const tooling = toolsNeeded || showTools;
  const editing = material && !choosing && status && !tooling;
  const change = (some: Partial<Settings>) => setSettings((v) => ({ ...v, ...some }));
  const setCrop = (crop: Crop | null) => setMaterial((m) => (m?.kind === "video" ? { ...m, crop } : m));
  const original = material && originalSize(material);
  const output = original && outputSize(settings.width, original);
  const edits = editing && (
    <EditPanel material={material} settings={settings} limits={status.limits} onCrop={setCrop} onChange={change} />
  );

  return (
    <>
      <header>
        {!embedded && <h1>gifmaker</h1>}
        <p className="source-name">
          {material?.kind === "video" ? material.source.name : material && `画像 ${material.images.length}枚`}
        </p>
        {!tooling && <button type="button" className="link" onClick={() => setShowTools(true)}>ツールの確認</button>}
        {material && !tooling && (
          <button type="button" disabled={!!busy} onClick={() => setChoosing(!choosing)}>
            {choosing ? "編集に戻る" : "別の素材を開く"}
          </button>
        )}
      </header>
      <main>
        {error && <ErrorMessage message={error} onClose={() => setError(null)} />}
        {tooling ? (
          <ToolsPanel blocking={toolsNeeded} onChecked={onToolsChecked} onClose={() => setShowTools(false)} />
        ) : (
          <DropOverlay
            busy={busy}
            message={kind === "images" ? "画像なら末尾に追加、動画なら切り替え" : "ドロップして開く"}
            onFiles={openFiles}
          />
        )}
        {!editing && !tooling && (
          <>
            <DropZone busy={busy} onFiles={openFiles} />
            <UrlPanel
              fetchSeconds={status?.limits.fetch_seconds ?? 120}
              missing={status?.missing_tools["yt-dlp"]}
              onVideo={showVideo}
              onImage={(image) => {
                if (kind !== "images") startSession();
                appendImage(image);
              }}
            />
          </>
        )}
        {editing && original && output && (
          <div className="workspace">
            {material.kind === "video" ? (
              <div className="video-column">
                <VideoEditor
                  key={material.source.id}
                  source={material.source}
                  range={material.range}
                  crop={material.crop}
                  settings={settings}
                  output={output}
                  maxSeconds={status.limits.seconds}
                  onRange={(range) => setMaterial({ ...material, range })}
                  onCrop={setCrop}
                />
                {edits}
              </div>
            ) : (
              <ImageEditor
                images={material.images}
                settings={settings}
                output={output}
                limits={status.limits}
                busy={busy}
                onChange={(images) => setMaterial({ kind: "images", images })}
                onRemove={removeImage}
                onAdd={openFiles}
              />
            )}
            <aside>
              {material.kind === "images" && edits}
              <SettingsPanel
                kind={material.kind}
                original={original}
                output={output}
                settings={settings}
                limits={status.limits}
                gifskiMissing={"gifski" in status.missing_tools}
                onChange={change}
              />
              <ExportPanel
                estimate={estimate}
                settings={settings}
                fpsToo={material.kind === "video"}
                job={job}
                blocked={blocked}
                onConvert={() => void convert()}
                onRenamed={(renamed) => setJob((j) => (j?.id === renamed.id ? renamed : j))}
                onCancel={() => job && void api.cancelJob(job.id).catch((e) => setError(messageOf(e)))}
              />
            </aside>
          </div>
        )}
      </main>
    </>
  );
}

function originalSize(material: Material) {
  if (material.kind === "video") {
    const { source, crop } = material;
    const width = Math.max(1, Math.round(source.width * (crop?.width ?? 1)));
    const height = Math.max(1, Math.round(source.height * (crop?.height ?? 1)));
    return { width, height, maxWidth: width };
  }
  const { width, height } = material.images[0];
  return { width, height, maxWidth: Math.max(...material.images.map((image) => image.width)) };
}
