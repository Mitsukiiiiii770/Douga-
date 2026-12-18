import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api, type AudioItem, type Build, type Clip, type Job, type Mouth, type Overlay, type Source, type Telop,
} from "./api";
import { audioBands, clipBands, mouthBands, overlayBands, telopBands, type Band, type Kind } from "./items";
import Stage from "./components/Stage";
import TrackView from "./components/TrackView";
import Inspector from "./components/Inspector";
import Toolbar, { newKey } from "./components/Toolbar";
import PreviewPanel from "./components/PreviewPanel";
import ExportPanel from "./components/ExportPanel";

/** 時刻を 0:03.5 の形に。数でない値はここで止める */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00.0";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

const num = (value: unknown, fallback = 0) => {
  const got = Number(value);
  return Number.isFinite(got) ? got : fallback;
};

export default function App() {
  const [source, setSource] = useState<Source | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [telops, setTelops] = useState<Telop[]>([]);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [audio, setAudio] = useState<AudioItem[]>([]);
  const [mouths, setMouths] = useState<Mouth[]>([]);
  const [size, setSize] = useState({ width: 1280, height: 720, fps: 30 });
  const [at, setAt] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<{ kind: Kind; key: string } | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  const open = useCallback((found: Source) => {
    setSource(found);
    setClips([{
      key: newKey("c"), sourceId: found.id, name: found.name,
      start: 0, end: num(found.duration), volume: 1,
    }]);
  }, []);

  /** Douga から渡されるときは、どの動画かが # の後ろに入っている */
  useEffect(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get("source");
    if (!id) return;
    api.state()
      .then((state) => {
        const found = state.sources.find((item) => item.id === id);
        if (found) open(found);
      })
      .catch((e: Error) => setError(e.message));
  }, [open]);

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
    setClips((before) =>
      before.map((clip) => (clip.end > 0 ? clip : { ...clip, end: known as number })));
  };

  const total = clips.reduce((sum, clip) => sum + Math.max(clip.end - clip.start, 0), 0);

  const bands: Band[] = useMemo(
    () => [
      ...clipBands(clips),
      ...telopBands(telops),
      ...overlayBands(overlays),
      ...audioBands(audio),
      ...mouthBands(mouths, audio),
    ],
    [clips, telops, overlays, audio, mouths],
  );

  /** タイムラインでつまんで動かしたとき */
  const moveBand = useCallback((band: Band, start: number, end: number) => {
    if (band.kind === "telop") {
      setTelops((list) => list.map((x) => (x.key === band.key ? { ...x, start, end } : x)));
    } else if (band.kind === "overlay") {
      setOverlays((list) => list.map((x) => (x.key === band.key ? { ...x, start, end } : x)));
    } else if (band.kind === "audio") {
      // 音は「置く位置」と「切り出し」で持つ。端をつまんだら切り出しを変える
      setAudio((list) =>
        list.map((x) => {
          if (x.key !== band.key) return x;
          const length = Math.max(end - start, 0.1);
          return { ...x, at: start, end: x.start + length };
        }));
    }
  }, []);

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
    <div className="editor">
      {error && (
        <p className="panel error row">
          <span className="grow">{error}</span>
          <button onClick={() => setError("")}>閉じる</button>
        </p>
      )}

      <div className="top">
        <div className="viewer">
          {source ? (
            <>
              {/* 動画の上に重ねる。別々に出すと、どう見えるのかが分からない */}
              <div className="screen" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
                <video ref={video} src={api.sourceUrl(source.id)} controls
                  onLoadedMetadata={learnLength}
                  onTimeUpdate={() => setAt(num(video.current?.currentTime))} />
                <Stage telops={telops} overlays={overlays} mouths={mouths} at={at}
                  width={size.width} height={size.height} />
              </div>
              <p className="muted break">
                {source.name}
                {num(source.duration) > 0 && ` ／ ${clock(source.duration)}`}
                {num(source.width) > 0 && ` ／ ${source.width}×${source.height}`}
                {source.hasAudio === false && " ／ 音なし"}
              </p>
            </>
          ) : (
            <p className="muted">
              Douga のキュータブで、落とした動画の「編集」を押すと、ここに開きます。
            </p>
          )}
        </div>

        <Inspector
          selected={selected}
          clips={clips} telops={telops} overlays={overlays} audio={audio} mouths={mouths}
          onClips={setClips} onTelops={setTelops} onOverlays={setOverlays}
          onAudio={setAudio} onMouths={setMouths}
          onClose={() => setSelected(null)}
        />
      </div>

      <Toolbar
        at={at} total={total} audio={audio}
        onTelop={(item) => { setTelops((x) => [...x, item]); setSelected({ kind: "telop", key: item.key }); }}
        onOverlay={(item) => { setOverlays((x) => [...x, item]); setSelected({ kind: "overlay", key: item.key }); }}
        onAudio={(item) => { setAudio((x) => [...x, item]); setSelected({ kind: "audio", key: item.key }); }}
        onMouth={(item) => { setMouths((x) => [...x, item]); setSelected({ kind: "mouth", key: item.key }); }}
        onError={setError}
      />

      <TrackView
        bands={bands} total={total} at={at} selected={selected} zoom={zoom}
        onZoom={setZoom} onSelect={setSelected} onMove={moveBand}
        onSeek={(seconds) => {
          setAt(seconds);
          if (video.current) video.current.currentTime = seconds;
        }}
      />

      <div className="bottom">
        <PreviewPanel build={build} total={total} at={at} onError={setError} />
        <ExportPanel
          build={build} size={size} onSize={setSize} canStart={clips.length > 0}
          job={job} onJob={setJob} onError={setError}
        />
      </div>
    </div>
  );
}
