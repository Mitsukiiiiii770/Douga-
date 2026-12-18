import { useRef } from "react";
import { ALIGNS, api, type Align, type Overlay } from "../api";
import { clock } from "../App";

let nextKey = 1;

/**
 * 重ねる画像（立ち絵・ロゴ・吹き出し）。
 *
 * ブラウザからは、選んだファイルの置き場所が分からない（分からないように
 * なっている）。中身を主処理へ送り、置き場所はあちらで決めてもらう。
 */
export default function OverlayPanel({
  overlays,
  total,
  onChange,
  onError,
}: {
  overlays: Overlay[];
  total: number;
  onChange: (next: Overlay[]) => void;
  onError: (message: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);

  const take = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    for (const file of Array.from(files)) {
      try {
        const data = await asDataUrl(file);
        const saved = await api.image(file.name, data);
        onChange([
          ...overlays,
          {
            key: `o${nextKey++}`,
            source: saved.path,
            name: saved.name,
            preview: data,
            start: 0,
            end: Math.max(total, 1),
            x: 0.5,
            y: 0.5,
            width: 0.3,
            opacity: 1,
            anchor: "middle",
          },
        ]);
      } catch (e) {
        onError((e as Error).message);
      }
    }
    if (picker.current) picker.current.value = "";
  };

  const edit = (key: string, patch: Partial<Overlay>) =>
    onChange(overlays.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">重ねる画像</strong>
        <span className="muted">全体 {clock(total)} の中で指定します</span>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => take(e.target.files)}
        />
        <button onClick={() => picker.current?.click()}>画像を選ぶ</button>
      </div>

      {overlays.length === 0 ? (
        <p className="muted">まだありません。立ち絵やロゴを重ねられます。</p>
      ) : (
        <ol className="clips">
          {overlays.map((item) => (
            <li key={item.key} className="telop">
              <div className="row">
                <img src={item.preview} alt="" className="thumb" />
                <span className="grow">{item.name}</span>
                <button onClick={() => onChange(overlays.filter((x) => x.key !== item.key))}>
                  外す
                </button>
              </div>
              <div className="row">
                <label className="muted">
                  開始
                  <input type="number" step={0.1} min={0} value={item.start}
                    onChange={(e) => edit(item.key, { start: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  終了
                  <input type="number" step={0.1} min={0} value={item.end}
                    onChange={(e) => edit(item.key, { end: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  横 (0〜1)
                  <input type="number" step={0.05} min={0} max={1} value={item.x}
                    onChange={(e) => edit(item.key, { x: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  縦 (0〜1)
                  <input type="number" step={0.05} min={0} max={1} value={item.y}
                    onChange={(e) => edit(item.key, { y: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  大きさ
                  <input type="number" step={0.05} min={0.01} max={1} value={item.width}
                    onChange={(e) => edit(item.key, { width: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  濃さ
                  <input type="number" step={0.1} min={0} max={1} value={item.opacity}
                    onChange={(e) => edit(item.key, { opacity: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  合わせる点
                  <select value={item.anchor}
                    onChange={(e) => edit(item.key, { anchor: e.target.value as Align })}>
                    {ALIGNS.map((a) => (
                      <option key={a.value} value={a.value}>{a.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function asDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`${file.name} を読み取れませんでした。`));
    reader.readAsDataURL(file);
  });
}
