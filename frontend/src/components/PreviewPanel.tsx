import { useEffect, useState } from "react";
import { api, type Build } from "../api";

/**
 * 見たい所の前後だけを、実物と同じ道のりで書き出して確かめる。
 *
 * 当たり付けはブラウザの描き方で、実物とは必ずどこか違う。
 * 位置を数字で決める以上、合っているかは実物で見るしかない。
 */
export default function PreviewPanel({
  build,
  total,
  at: playhead,
  onError,
}: {
  build: () => Build;
  total: number;
  at: number;
  onError: (message: string) => void;
}) {
  const [at, setAt] = useState(0);

  // いま見ている所を既定にする。数字を入れ直させない
  useEffect(() => setAt(Math.max(0, Math.round(playhead * 10) / 10)), [playhead]);
  const [seconds, setSeconds] = useState(4);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async () => {
    onError("");
    setBusy(true);
    try {
      const made = await api.preview({ ...build(), at, seconds });
      // 同じ所を二度確かめても作り直されるよう、毎回違う URL にする
      setUrl(`${made.url}?t=${Date.now()}`);
    } catch (e) {
      onError((e as Error).message);
      setUrl("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <div className="row">
        <h3 className="grow">プレビュー書き出し</h3>
        <label className="muted">
          開始位置
          <input type="number" step={0.5} min={0} max={Math.max(total, 0)} value={at}
            onChange={(e) => setAt(Number(e.target.value))} />
        </label>
        <label className="muted">
          長さ（秒）
          <input type="number" step={1} min={1} max={15} value={seconds}
            onChange={(e) => setSeconds(Number(e.target.value))} />
        </label>
        <button onClick={run} disabled={busy || !total}>
          {busy ? "作っています…" : "この範囲を書き出す"}
        </button>
      </div>
      <p className="muted">
        書き出しと同じ手順で作ります。保存先には残りません。
      </p>
      {url && <video src={url} controls autoPlay />}
    </section>
  );
}
