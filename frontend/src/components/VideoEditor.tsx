import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { messageOf } from "../api";
import type { Range, Source } from "../api";
import RangePicker from "./RangePicker";

interface Props {
  source: Source;
  range: Range;
  maxSeconds: number;
  onRange: (range: Range) => void;
}

type Preview = { src: string } | { progress: number } | { error: string };

/** 動画の範囲指定。ブラウザで再生できない形式なら、プレビュー用の動画をサーバーに作らせる。 */
export default function VideoEditor({ source, range, maxSeconds, onRange }: Props) {
  const original = api.videoUrl(source.id);
  const [preview, setPreview] = useState<Preview>({ src: original });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const makePreview = async () => {
    const show = (next: Preview) => alive.current && setPreview(next);
    show({ progress: 0 });
    try {
      const done = await api.followJob(await api.startPreview(source.id), (j) => show({ progress: j.progress }));
      show(done.status === "done"
        ? { src: api.previewUrl(source.id) }
        : { error: done.message ?? "プレビューを作れませんでした。" });
    } catch (e) {
      show({ error: messageOf(e) });
    }
  };

  if ("src" in preview) {
    return (
      <RangePicker
        source={source}
        src={preview.src}
        range={range}
        maxSeconds={maxSeconds}
        onRange={onRange}
        onUnplayable={() => {
          if (preview.src === original) void makePreview();
          else setPreview({ error: "プレビューを再生できませんでした。" });
        }}
      />
    );
  }
  return (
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
  );
}
