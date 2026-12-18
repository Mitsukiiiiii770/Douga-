import { ALIGNS, type Align, type Telop } from "../api";
import { clock } from "../App";

let nextKey = 1;

/** テロップ。時刻は、つないだ後の全体で数える。 */
export default function TelopPanel({
  telops,
  total,
  onChange,
}: {
  telops: Telop[];
  total: number;
  onChange: (next: Telop[]) => void;
}) {
  const add = () => {
    // 直前のものの終わりから続ける。毎回 0 から入れ直すのは手間
    const last = telops[telops.length - 1];
    const start = last ? Math.min(last.end, Math.max(total - 1, 0)) : 0;
    onChange([
      ...telops,
      {
        key: `t${nextKey++}`,
        text: "",
        start,
        end: Math.min(start + 2, total || start + 2),
        size: 48,
        color: "#ffffff",
        outlineColor: "#000000",
        outline: 3,
        align: "bottom",
        margin: 48,
      },
    ]);
  };

  const edit = (key: string, patch: Partial<Telop>) =>
    onChange(telops.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">テロップ</strong>
        <span className="muted">全体 {clock(total)} の中で指定します</span>
        <button onClick={add} disabled={!total}>
          足す
        </button>
      </div>

      {telops.length === 0 ? (
        <p className="muted">まだありません。並べてから「足す」を押します。</p>
      ) : (
        <ol className="clips">
          {telops.map((telop) => (
            <li key={telop.key} className="telop">
              <textarea
                rows={2}
                value={telop.text}
                placeholder="出したい文字（改行できます）"
                onChange={(e) => edit(telop.key, { text: e.target.value })}
              />
              <div className="row">
                <label className="muted">
                  開始
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={telop.start}
                    onChange={(e) => edit(telop.key, { start: Number(e.target.value) })}
                  />
                </label>
                <label className="muted">
                  終了
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={telop.end}
                    onChange={(e) => edit(telop.key, { end: Number(e.target.value) })}
                  />
                </label>
                <label className="muted">
                  大きさ
                  <input
                    type="number"
                    min={8}
                    max={400}
                    value={telop.size}
                    onChange={(e) => edit(telop.key, { size: Number(e.target.value) })}
                  />
                </label>
                <label className="muted">
                  位置
                  <select
                    value={telop.align}
                    onChange={(e) => edit(telop.key, { align: e.target.value as Align })}
                  >
                    {ALIGNS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="muted">
                  余白
                  <input
                    type="number"
                    min={0}
                    value={telop.margin}
                    onChange={(e) => edit(telop.key, { margin: Number(e.target.value) })}
                  />
                </label>
                <label className="muted">
                  文字
                  <input
                    type="color"
                    value={telop.color}
                    onChange={(e) => edit(telop.key, { color: e.target.value })}
                  />
                </label>
                <label className="muted">
                  縁
                  <input
                    type="color"
                    value={telop.outlineColor}
                    onChange={(e) => edit(telop.key, { outlineColor: e.target.value })}
                  />
                </label>
                <label className="muted">
                  縁の太さ
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    max={20}
                    value={telop.outline}
                    onChange={(e) => edit(telop.key, { outline: Number(e.target.value) })}
                  />
                </label>
                <button onClick={() => onChange(telops.filter((item) => item.key !== telop.key))}>
                  外す
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
