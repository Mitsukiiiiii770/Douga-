import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { Range, Source } from "../api";
import { clamp, formatTime } from "../format";
import NumberField from "./NumberField";

interface Props {
  source: Source;
  src: string;
  range: Range;
  maxSeconds: number;
  speed: number;
  overlay: ReactNode; // 動画の上に重ねるもの
  onRange: (range: Range) => void;
  onUnplayable: () => void;
}

const MIN_SECONDS = 0.2;

/** 動画のプレビューと、開始・終了を決めるタイムライン。 */
export default function RangePicker({
  source, src, range, maxSeconds, speed, overlay, onRange, onUnplayable,
}: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<"start" | "end" | "seek" | null>(null);
  const grabOffset = useRef(0); // つまみをつかんだ瞬間に位置が飛ばないようにする
  const [time, setTime] = useState(range.start);
  const [playing, setPlaying] = useState(false);
  const { duration } = source;
  const minSeconds = Math.min(MIN_SECONDS, duration);

  const seek = useCallback((to: number) => {
    setTime(to);
    if (video.current) video.current.currentTime = to;
  }, []);

  const stop = () => {
    video.current?.pause();
    setPlaying(false);
  };

  /** 片方の端を動かす。長さの上限・下限を外れるときは、もう片方もついてくる。 */
  const move = (edge: "start" | "end", to: number) => {
    let { start, end } = range;
    if (edge === "start") {
      start = clamp(to, 0, duration - minSeconds);
      end = clamp(end, start + minSeconds, start + maxSeconds);
    } else {
      end = clamp(to, minSeconds, duration);
      start = clamp(start, end - maxSeconds, end - minSeconds);
    }
    onRange({ start: Math.max(0, start), end: Math.min(duration, end) });
    seek(edge === "start" ? start : end);
  };

  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed]);

  // 再生中は範囲の終わりで先頭に戻す
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        if (v.currentTime >= range.end || v.ended || v.currentTime < range.start - 0.1) {
          v.currentTime = range.start;
          if (v.paused) void v.play().catch(() => setPlaying(false));
        }
        setTime(v.currentTime);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, range.start, range.end]);

  const toggle = () => {
    if (playing) return stop();
    setPlaying(true);
    void video.current?.play().catch(() => setPlaying(false));
  };

  const timeAt = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect();
    return clamp((e.clientX - box.left) / box.width, 0, 1) * duration;
  };

  const follow = (e: PointerEvent) => {
    if (dragging.current === "seek") seek(timeAt(e));
    else if (dragging.current) move(dragging.current, timeAt(e) - grabOffset.current);
  };

  const grab = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const edge = (e.target as HTMLElement).dataset.edge as "start" | "end" | undefined;
    dragging.current = edge ?? "seek";
    track.current!.setPointerCapture(e.pointerId);
    stop();
    if (edge) grabOffset.current = timeAt(e) - range[edge];
    else follow(e);
  };

  const nudge = (edge: "start" | "end") => (e: KeyboardEvent) => {
    const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 }[e.key];
    if (!step) return;
    e.preventDefault();
    stop();
    move(edge, range[edge] + step * (e.shiftKey ? 10 : 1));
  };

  const percent = (t: number) => `${(t / duration) * 100}%`;
  const handle = (edge: "start" | "end") => (
    <div
      className={`handle ${edge}`}
      data-edge={edge}
      role="slider"
      tabIndex={0}
      aria-label={edge === "start" ? "開始位置" : "終了位置"}
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={range[edge]}
      aria-valuetext={formatTime(range[edge])}
      style={{ left: percent(range[edge]) }}
      onKeyDown={nudge(edge)}
    />
  );
  const edgeInput = (edge: "start" | "end", label: string) => (
    <div className="range-edge">
      <NumberField label={label} value={range[edge]} min={0} max={duration} step={0.1} unit="秒"
        onChange={(v) => move(edge, v)} />
      <button type="button" onClick={() => move(edge, time)}>今の位置にする</button>
    </div>
  );

  return (
    <section className="picker" aria-label="範囲の指定">
      <div
        className="stage"
        style={{
          aspectRatio: `${source.width} / ${source.height}`,
          width: `min(100%, 62vh * ${source.width / source.height})`,
        }}
      >
        <video
          key={src}
          ref={video}
          src={src}
          muted
          playsInline
          preload="auto"
          onClick={toggle}
          onError={onUnplayable}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            // 音だけ再生できる形式や、長さの情報が無くて頭出しできない録画もある
            if (v.videoWidth === 0 || !Number.isFinite(v.duration)) onUnplayable();
            else v.currentTime = range.start;
            v.playbackRate = speed;
          }}
        />
        {overlay}
      </div>
      <div
        className="track"
        ref={track}
        onPointerDown={grab}
        onPointerMove={follow}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        <div className="selected" style={{ left: percent(range.start), width: percent(range.end - range.start) }} />
        <div className="playhead" style={{ left: percent(time) }} />
        {handle("start")}
        {handle("end")}
      </div>
      <div className="track-labels">
        <span>0:00.0</span>
        <span>現在 {formatTime(time)}</span>
        <span>{formatTime(duration)}</span>
      </div>
      <div className="range-row">
        <button type="button" onClick={toggle}>{playing ? "止める" : "範囲を再生"}</button>
        {edgeInput("start", "開始")}
        {edgeInput("end", "終了")}
        <span className="range-length">
          長さ <strong>{(range.end - range.start).toFixed(1)}秒</strong>
        </span>
      </div>
    </section>
  );
}
