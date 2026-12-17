import type { Clip } from "../api";
import { clock } from "../App";

/** 並べた切り抜き。順番がそのまま書き出す順になる。 */
export default function Timeline({
  clips,
  onChange,
}: {
  clips: Clip[];
  onChange: (next: Clip[]) => void;
}) {
  const move = (from: number, to: number) => {
    if (to < 0 || to >= clips.length) return;
    const next = [...clips];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const total = clips.reduce((sum, clip) => sum + (clip.end - clip.start), 0);

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">並び</strong>
        <span className="muted">{clips.length} 個 ／ 全体 {clock(total)}</span>
      </div>
      {clips.length === 0 ? (
        <p className="muted">まだ何も並んでいません。上で範囲を決めて「並べる」を押します。</p>
      ) : (
        <ol className="clips">
          {clips.map((clip, index) => (
            <li key={clip.key}>
              <span className="grow">
                {index + 1}. {clip.name}
                <span className="muted">
                  {" "}
                  {clock(clip.start)} 〜 {clock(clip.end)}
                </span>
              </span>
              <label className="muted">
                音量
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  max={4}
                  value={clip.volume}
                  onChange={(e) =>
                    onChange(
                      clips.map((item) =>
                        item.key === clip.key ? { ...item, volume: Number(e.target.value) } : item,
                      ),
                    )
                  }
                />
              </label>
              <button onClick={() => move(index, index - 1)} disabled={index === 0}>
                ↑
              </button>
              <button onClick={() => move(index, index + 1)} disabled={index === clips.length - 1}>
                ↓
              </button>
              <button onClick={() => onChange(clips.filter((item) => item.key !== clip.key))}>
                外す
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
