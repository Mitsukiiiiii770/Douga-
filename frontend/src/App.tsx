import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { Job, Range, Settings, Source, Status } from "./api";
import DropZone from "./components/DropZone";
import ExportPanel from "./components/ExportPanel";
import type { Estimate } from "./components/ExportPanel";
import RangePicker from "./components/RangePicker";
import SettingsPanel from "./components/SettingsPanel";

const DEFAULTS: Settings = { width: 480, fps: 12, loop: 0, engine: "gifski", quality: 90 };
const DEFAULT_SECONDS = 5;

type Preview = { src: string } | { progress: number } | { error: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [preview, setPreview] = useState<Preview>({ progress: 0 });
  const [range, setRange] = useState<Range>({ start: 0, end: 0 });
  const [settings, setSettings] = useState(DEFAULTS);
  const [estimate, setEstimate] = useState<Estimate>({ state: "loading" });
  const [job, setJob] = useState<Job | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<string | null>(null); // 遅れて届いた前の素材の結果を捨てるため

  useEffect(() => {
    api.getStatus().then((s) => {
      setStatus(s);
      if (s.missing_tools.gifski) setSettings((v) => ({ ...v, engine: "ffmpeg" }));
    }, (e) => setError(messageOf(e)));
  }, []);

  const open = useCallback(async (file: File) => {
    setOpening(true);
    setError(null);
    try {
      const opened = await api.openSource(file);
      current.current = opened.id;
      setSource(opened);
      setPreview({ src: api.videoUrl(opened.id) });
      setRange({ start: 0, end: Math.min(DEFAULT_SECONDS, opened.duration) });
      setSettings((v) => ({ ...v, width: Math.max(16, Math.min(v.width, opened.width)) }));
      setJob(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setOpening(false);
    }
  }, []);

  /** ブラウザで再生できない形式なら、プレビュー用の動画をサーバーに作らせる。 */
  const makePreview = async (id: string) => {
    const show = (next: Preview) => current.current === id && setPreview(next);
    show({ progress: 0 });
    try {
      const done = await api.followJob(await api.startPreview(id), (j) => show({ progress: j.progress }));
      show(done.status === "done"
        ? { src: api.previewUrl(id) }
        : { error: done.message ?? "プレビューを作れませんでした。" });
    } catch (e) {
      show({ error: messageOf(e) });
    }
  };

  useEffect(() => {
    if (!source) return;
    setEstimate({ state: "loading" });
    const abort = new AbortController();
    const timer = setTimeout(() => {
      api.getEstimate(source.id, range, settings, abort.signal).then(
        ({ size }) => !abort.signal.aborted && size !== null && setEstimate({ state: "ready", size }),
        () => !abort.signal.aborted && setEstimate({ state: "failed" }),
      );
    }, 500);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [source, range, settings]);

  const convert = async () => {
    if (!source) return;
    const show = (j: Job) => current.current === source.id && setJob(j);
    try {
      const started = await api.startConvert(source.id, range, settings);
      show(started);
      await api.followJob(started, show);
    } catch (e) {
      show({ id: "", status: "error", progress: 0, message: messageOf(e) });
    }
  };

  const missing = Object.values(status?.missing_tools ?? {});

  return (
    <>
      <header>
        <h1>gifmaker</h1>
        {source && <p className="source-name" title={source.name}>{source.name}</p>}
        {source && <DropZone compact busy={opening} onFile={open} />}
      </header>
      <main>
        {error && <p className="error" role="alert">{error}</p>}
        {missing.map((message) => <p key={message} className="error" role="alert">{message}</p>)}
        {!source && <DropZone compact={false} busy={opening} onFile={open} />}
        {source && status && (
          <div className="workspace">
            {"src" in preview ? (
              <RangePicker
                key={source.id}
                source={source}
                src={preview.src}
                range={range}
                maxSeconds={status.limits.seconds}
                onRange={setRange}
                onUnplayable={() => {
                  if (preview.src === api.videoUrl(source.id)) void makePreview(source.id);
                  else setPreview({ error: "プレビューを再生できませんでした。" });
                }}
              />
            ) : (
              <div className="preview-wait">
                {"error" in preview ? (
                  <p className="error" role="alert">{preview.error}</p>
                ) : (
                  <>
                    <p>この形式はそのまま再生できないため、プレビュー用に変換しています。</p>
                    <progress value={preview.progress} max={1} aria-label="プレビューの準備" />
                  </>
                )}
              </div>
            )}
            <aside>
              <SettingsPanel
                source={source}
                settings={settings}
                limits={status.limits}
                gifskiMissing={"gifski" in status.missing_tools}
                onChange={(change) => setSettings((v) => ({ ...v, ...change }))}
              />
              <ExportPanel
                estimate={estimate}
                job={job}
                onConvert={() => void convert()}
                onCancel={() => job && void api.cancelJob(job.id).catch((e) => setError(messageOf(e)))}
              />
            </aside>
          </div>
        )}
      </main>
    </>
  );
}
