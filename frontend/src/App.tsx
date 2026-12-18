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

/**
 * 時刻を 0:03.5 の形に。
 *
 * 長さが分からないことがある（調べる前、読めない形式）。そのまま計算すると
 * 画面じゅうが NaN になるので、ここで止める。
 */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00.0";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

/** 数でないものを 0 にする。画面から来る値は空欄のことがある */
function num(value: unknown, fallback = 0): number {
  const got = Number(value);
  return Number.isFinite(got) ? got : fallback;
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

  const open = useCallback((found: Source) => {
    setSource(found);
    // 既定は「まるごと」。まず 1 本つながる状態にしてから、削っていくほうが早い
    setRange({ start: 0, end: num(found.duration) });
  }, []);

  /** Douga から渡されるときは、どの動画かが # の後ろに入っている */
  useEffect(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get("source");
    if (!id) return;
    api
      .state()
      .then((state) => {
        const found = state.sources.find((item) => item.id === id);
        if (found) open(found);
      })
      .catch((e: Error) => setError(e.message));
  }, [open]);

  // Douga は同じ画面のまま # だけを変えて次の動画を渡してくる
  useEffect(() => {
    const onHash = () => location.reload();
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  /** 長さが取れていなければ、再生側が知った時点で埋める */
  const learnLength = () => {
    const known = video.current?.duration;
    if (!source || !Number.isFinite(known) || num(source.duration) > 0) return;
    setSource({ ...source, duration: known as number });
    setRange((before) => ({ ...before, end: before.end || (known as number) }));
  };

  const addClip = (whole = false) => {
    if (!source) return;
    const start = whole ? 0 : num(range.start);
    const end = whole ? num(source.duration) : num(range.end);
    if (end <= start) {
      setError("終わりを始まりより後ろにしてください。");
      return;
    }
    setError("");
    setClips((before) => [
      ...before,
      { key: `c${nextKey++}`, sourceId: source.id, name: source.name, start, end, volume: 1 },
    ]);
  };

  const atPlayhead = (which: "start" | "end") => {
    const at = num(video.current?.currentTime);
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
      {error && (
        <p className="panel error row">
          <span className="grow">{error}</span>
          <button onClick={() => setError("")}>閉じる</button>
        </p>
      )}

      <ol className="howto">
        <li className={clips.length ? "done" : "now"}>使うところを選んで「並びに入れる」</li>
        <li className={clips.length ? "now" : ""}>（要るなら）テロップ・画像・音を足す</li>
        <li className={clips.length ? "now" : ""}>「書き出す」</li>
      </ol>

      <section className="panel">
        <h2>1. 使うところを選ぶ</h2>
        {source ? (
          <>
            <video ref={video} src={api.sourceUrl(source.id)} controls onLoadedMetadata={learnLength} />
            <p className="muted">
              {source.name}
              {num(source.duration) > 0 && ` ／ ${clock(source.duration)}`}
              {num(source.width) > 0 && ` ／ ${source.width}×${source.height}`}
              {source.hasAudio === false && " ／ 音なし"}
            </p>

            <div className="row">
              <button className="primary" onClick={() => addClip(true)}>
                まるごと並びに入れる
              </button>
              <span className="muted">まずこれでいいです。要らない所は後から削れます。</span>
            </div>

            <details className="trim">
              <summary>一部だけ使う</summary>
              <p className="muted">
                動画を再生して、使いたい所で下のボタンを押します。
              </p>
              <div className="row">
                <button onClick={() => atPlayhead("start")}>いまの位置を「始まり」に</button>
                <input type="number" step={0.1} min={0} value={range.start}
                  onChange={(e) => setRange({ ...range, start: num(e.target.value) })} />
                <span className="muted">秒</span>
              </div>
              <div className="row">
                <button onClick={() => atPlayhead("end")}>いまの位置を「終わり」に</button>
                <input type="number" step={0.1} min={0} value={range.end}
                  onChange={(e) => setRange({ ...range, end: num(e.target.value) })} />
                <span className="muted">秒</span>
              </div>
              <div className="row">
                <button className="primary" onClick={() => addClip(false)}
                  disabled={num(range.end) <= num(range.start)}>
                  この範囲を並びに入れる
                </button>
                <span className="muted">
                  {num(range.end) > num(range.start)
                    ? `${clock(range.start)} 〜 ${clock(range.end)}（${clock(range.end - range.start)}ぶん）`
                    : "終わりを始まりより後ろにしてください"}
                </span>
              </div>
            </details>
          </>
        ) : (
          <p className="muted">
            Douga のキュータブで、落とした動画の「編集」を押すと、ここに開きます。
          </p>
        )}
      </section>

      <Timeline clips={clips} onChange={setClips} />

      {clips.length > 0 && (
        <>
          <details className="more">
            <summary>テロップを入れる</summary>
            <TelopPanel telops={telops} total={total} onChange={setTelops} />
          </details>

          <details className="more">
            <summary>画像・立ち絵を重ねる</summary>
            <OverlayPanel overlays={overlays} total={total} onChange={setOverlays} onError={setError} />
          </details>

          <details className="more">
            <summary>BGM・効果音・読み上げを入れる</summary>
            <AudioPanel audio={audio} total={total} onChange={setAudio} onError={setError} />
          </details>

          <details className="more">
            <summary>読み上げに合わせて口を動かす</summary>
            <MouthPanel mouths={mouths} audio={audio} onChange={setMouths} onError={setError} />
          </details>

          {(telops.length > 0 || overlays.length > 0) && (
            <Layout telops={telops} overlays={overlays} width={size.width} height={size.height} />
          )}

          <details className="more">
            <summary>書き出す前に、一部だけ見てみる</summary>
            <PreviewPanel build={build} total={total} onError={setError} />
          </details>
        </>
      )}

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
