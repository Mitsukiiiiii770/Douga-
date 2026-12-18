import { useRef } from "react";
import { ALIGNS, api, type Align, type AudioItem, type Mouth } from "../api";

let nextKey = 1;

/**
 * 読み上げに合わせて口を動かす。
 *
 * 絵は「閉じ → 開き」の順に並べてもらう。何枚でもよい。2 枚なら閉じ／開き、
 * 5 枚なら開き具合が 4 段階になる。
 *
 * 合わせる音は「重ねる音」から選ぶ。読み上げも BGM も同じ扱いなので、
 * 自分で録った声にも効く。
 */
export default function MouthPanel({
  mouths,
  audio,
  onChange,
  onError,
}: {
  mouths: Mouth[];
  audio: AudioItem[];
  onChange: (next: Mouth[]) => void;
  onError: (message: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);

  const take = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    if (files.length < 2) {
      onError("閉じた口と開いた口の 2 枚以上を、まとめて選んでください。");
      return;
    }
    try {
      const images: string[] = [];
      const previews: string[] = [];
      // 名前の順に並べる。閉じ → 開き の順になるよう、名前を付けてもらう
      for (const file of Array.from(files).sort((a, b) => a.name.localeCompare(b.name))) {
        const data = await asDataUrl(file);
        const saved = await api.image(file.name, data);
        images.push(saved.path);
        previews.push(data);
      }
      onChange([
        ...mouths,
        {
          key: `m${nextKey++}`,
          images,
          previews,
          audio: 0,
          x: 0.5,
          y: 1,
          width: 0.3,
          anchor: "bottom",
          opacity: 1,
        },
      ]);
    } catch (e) {
      onError((e as Error).message);
    }
    if (picker.current) picker.current.value = "";
  };

  const edit = (key: string, patch: Partial<Mouth>) =>
    onChange(mouths.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">口パク</strong>
        <span className="muted">閉じた口 → 開いた口 の順になるよう、名前を付けて選びます</span>
        <input ref={picker} type="file" accept="image/*" multiple hidden
          onChange={(e) => take(e.target.files)} />
        <button onClick={() => picker.current?.click()} disabled={!audio.length}>
          口の絵を選ぶ
        </button>
      </div>

      {!audio.length && (
        <p className="muted">先に「重ねる音」で読み上げか声を足すと、それに合わせて動かせます。</p>
      )}

      {mouths.length > 0 && (
        <ol className="clips">
          {mouths.map((item) => (
            <li key={item.key} className="telop">
              <div className="row">
                {item.previews.map((src, n) => (
                  <img key={n} src={src} alt="" className="thumb" />
                ))}
                <span className="grow muted">{item.images.length} 枚</span>
                <button onClick={() => onChange(mouths.filter((x) => x.key !== item.key))}>
                  外す
                </button>
              </div>
              <div className="row">
                <label className="muted">
                  合わせる音
                  <select value={item.audio}
                    onChange={(e) => edit(item.key, { audio: Number(e.target.value) })}>
                    {audio.map((sound, n) => (
                      <option key={sound.key} value={n}>{sound.name}</option>
                    ))}
                  </select>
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
