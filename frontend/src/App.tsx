import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Clip, type Job, type Source, type Telop } from "./api";
import Timeline from "./components/Timeline";
import TelopPanel from "./components/TelopPanel";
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
      <TelopPanel
        telops={telops}
        total={clips.reduce((sum, clip) => sum + (clip.end - clip.start), 0)}
        onChange={setTelops}
      />
      <ExportPanel clips={clips} telops={telops} job={job} onJob={setJob} onError={setError} />
    </div>
  );
}
