import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AudioItem, type Build, type Clip, type Job, type Mouth, type Overlay, type Source, type Telop } from "./api";
import Timeline from "./components/Timeline";
import TelopPanel from "./components/TelopPanel";
import OverlayPanel from "./components/OverlayPanel";
import AudioPanel from "./components/AudioPanel";
import MouthPanel from "./components/MouthPanel";
import Layout from "./components/Layout";
import PreviewPanel from "./components/PreviewPanel";
import ExportPanel from "./components/ExportPanel";

/** 時刻を 0:03.5 の形に */
export function clock(seconds: number): string {
  const whole = Math.max(0, seconds);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${(whole % 60).toFixed(1).padStart(4, "0")}`;
}

let nextKey = 1;

export default function App() {
  const [source, setSource] = useState<Source | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [telops, setTelops] = useState<Telop[]>([]);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [audio, setAudio] = useState<AudioItem[]>([]);
  const [mouths, setMouths] = useState<Mouth[]>([]);
  const [size, setSize] = useState({ width: 1280, height: 720, fps: 30 });
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  /** Douga から渡されるときは、場所が # の後ろに入っている */
  useEffect(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get("source");
    if (!id) return;
    api
      .state()
      .then((state) => {
        const found = state.sources.find((item) => item.id === id);
        if (found) {
          setSource(found);
          setRange({ start: 0, end: Math.min(found.duration, 10) });
        }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  // Douga は同じ画面のまま # だけを変えて次の動画を渡してくる
  useEffect(() => {
    const onHash = () => location.reload();
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const addClip = useCallback(() => {
    if (!source || range.end <= range.start) return;
    setClips((before) => [
      ...before,
      {
        key: `c${nextKey++}`,
        sourceId: source.id,
        name: source.name,
        start: range.start,
        end: range.end,
        volume: 1,
      },
    ]);
  }, [source, range]);

  const atPlayhead = (which: "start" | "end") => {
    const at = video.current?.currentTime ?? 0;
    setRange((before) => ({ ...before, [which]: Number(at.toFixed(2)) }));
  };

  const total = clips.reduce((sum, clip) => sum + (clip.end - clip.start), 0);

  /** 書き出しと確認で、同じ中身を送る。2 か所で組み立てるとずれる */
  const build = (): Build => ({
    clips: clips.map(({ sourceId, start, end, volume }) => ({ sourceId, start, end, volume })),
    telops: telops.map(({ key, ...rest }) => rest),
    overlays: overlays.map(({ key, name, preview, ...rest }) => rest),
    audio: audio.map(({ key, name, ...rest }) => rest),
    mouths: mouths.map(({ key, previews, ...rest }) => rest),
    ...size,
  });

  return (
    <div className="app">
      {error && <p className="panel error">{error}</p>}

      <section className="panel">
        {source ? (
          <>
            <video ref={video} src={api.sourceUrl(source.id)} controls />
            <p className="muted">
              {source.name} ／ {clock(source.duration)} ／ {source.width}×{source.height}
              {source.hasAudio ? "" : " ／ 音なし"}
            </p>
            <div className="row">
              <button onClick={() => atPlayhead("start")}>ここを開始に</button>
              <input
                type="number"
                step={0.1}
                min={0}
                value={range.start}
                onChange={(e) => setRange({ ...range, start: Number(e.target.value) })}
              />
              <button onClick={() => atPlayhead("end")}>ここを終了に</button>
              <input
                type="number"
                step={0.1}
                min={0}
                value={range.end}
                onChange={(e) => setRange({ ...range, end: Number(e.target.value) })}
              />
              <button className="primary" onClick={addClip} disabled={range.end <= range.start}>
                並べる
              </button>
            </div>
          </>
        ) : (
          <p className="muted">
            Douga のキューから「編集」を押すと、その動画がここに開きます。
          </p>
        )}
      </section>

      <Timeline clips={clips} onChange={setClips} />
      <TelopPanel telops={telops} total={total} onChange={setTelops} />
      <OverlayPanel overlays={overlays} total={total} onChange={setOverlays} onError={setError} />
      <AudioPanel audio={audio} total={total} onChange={setAudio} onError={setError} />
      <MouthPanel mouths={mouths} audio={audio} onChange={setMouths} onError={setError} />
      <Layout telops={telops} overlays={overlays} width={size.width} height={size.height} />
      <PreviewPanel build={build} total={total} onError={setError} />
      <ExportPanel
        build={build}
        size={size}
        onSize={setSize}
        canStart={clips.length > 0}
        job={job}
        onJob={setJob}
        onError={setError}
      />
    </div>
  );
}
