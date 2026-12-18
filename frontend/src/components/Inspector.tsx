import { ALIGNS, type Align, type AudioItem, type Clip, type Mouth, type Overlay, type Telop } from "../api";
import type { Kind } from "../items";

/** 数でない値を入れさせない。空欄のまま計算すると画面じゅうが NaN になる */
const num = (value: string, fallback = 0) => {
  const got = Number(value);
  return Number.isFinite(got) ? got : fallback;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * 選んだものの設定。
 *
 * 種類ごとに出す項目は違うが、場所は 1 か所にまとめる。種類ごとに画面を
 * 分けると、どこを見ればよいか分からなくなる。
 */
export default function Inspector({
  selected,
  clips, telops, overlays, audio, mouths,
  onClips, onTelops, onOverlays, onAudio, onMouths,
  onClose,
}: {
  selected: { kind: Kind; key: string } | null;
  clips: Clip[]; telops: Telop[]; overlays: Overlay[]; audio: AudioItem[]; mouths: Mouth[];
  onClips: (next: Clip[]) => void;
  onTelops: (next: Telop[]) => void;
  onOverlays: (next: Overlay[]) => void;
  onAudio: (next: AudioItem[]) => void;
  onMouths: (next: Mouth[]) => void;
  onClose: () => void;
}) {
  if (!selected) {
    return (
      <aside className="inspector">
        <p className="muted">タイムラインの項目を選ぶと、ここで設定できます。</p>
      </aside>
    );
  }

  const edit = <T extends { key: string }>(list: T[], set: (n: T[]) => void, patch: Partial<T>) =>
    set(list.map((item) => (item.key === selected.key ? { ...item, ...patch } : item)));
  const drop = <T extends { key: string }>(list: T[], set: (n: T[]) => void) => {
    set(list.filter((item) => item.key !== selected.key));
    onClose();
  };

  const clip = clips.find((x) => x.key === selected.key);
  const telop = telops.find((x) => x.key === selected.key);
  const overlay = overlays.find((x) => x.key === selected.key);
  const sound = audio.find((x) => x.key === selected.key);
  const mouth = mouths.find((x) => x.key === selected.key);

  return (
    <aside className="inspector">
      {clip && selected.kind === "clip" && (
        <>
          <h3>動画</h3>
          <p className="muted break">{clip.name}</p>
          <Field label="開始位置（秒）">
            <input type="number" step={0.1} min={0} value={clip.start}
              onChange={(e) => edit(clips, onClips, { start: num(e.target.value) })} />
          </Field>
          <Field label="終了位置（秒）">
            <input type="number" step={0.1} min={0} value={clip.end}
              onChange={(e) => edit(clips, onClips, { end: num(e.target.value) })} />
          </Field>
          <Field label="音量">
            <input type="number" step={0.1} min={0} max={4} value={clip.volume}
              onChange={(e) => edit(clips, onClips, { volume: num(e.target.value, 1) })} />
          </Field>
          <div className="row">
            <button onClick={() => {
              const at = clips.findIndex((x) => x.key === clip.key);
              if (at <= 0) return;
              const next = [...clips];
              [next[at - 1], next[at]] = [next[at], next[at - 1]];
              onClips(next);
            }}>左へ</button>
            <button onClick={() => {
              const at = clips.findIndex((x) => x.key === clip.key);
              if (at < 0 || at >= clips.length - 1) return;
              const next = [...clips];
              [next[at], next[at + 1]] = [next[at + 1], next[at]];
              onClips(next);
            }}>右へ</button>
            <button onClick={() => drop(clips, onClips)}>削除</button>
          </div>
        </>
      )}

      {telop && (
        <>
          <h3>テロップ</h3>
          <textarea rows={3} value={telop.text} placeholder="出したい文字（改行できます）"
            onChange={(e) => edit(telops, onTelops, { text: e.target.value })} />
          <Field label="表示開始（秒）">
            <input type="number" step={0.1} min={0} value={telop.start}
              onChange={(e) => edit(telops, onTelops, { start: num(e.target.value) })} />
          </Field>
          <Field label="表示終了（秒）">
            <input type="number" step={0.1} min={0} value={telop.end}
              onChange={(e) => edit(telops, onTelops, { end: num(e.target.value) })} />
          </Field>
          <Field label="文字サイズ">
            <input type="number" min={8} max={400} value={telop.size}
              onChange={(e) => edit(telops, onTelops, { size: num(e.target.value, 48) })} />
          </Field>
          <Field label="位置">
            <select value={telop.align}
              onChange={(e) => edit(telops, onTelops, { align: e.target.value as Align })}>
              {ALIGNS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </Field>
          <Field label="余白">
            <input type="number" min={0} value={telop.margin}
              onChange={(e) => edit(telops, onTelops, { margin: num(e.target.value, 48) })} />
          </Field>
          <div className="row">
            <Field label="文字の色">
              <input type="color" value={telop.color}
                onChange={(e) => edit(telops, onTelops, { color: e.target.value })} />
            </Field>
            <Field label="縁取りの色">
              <input type="color" value={telop.outlineColor}
                onChange={(e) => edit(telops, onTelops, { outlineColor: e.target.value })} />
            </Field>
            <Field label="縁取りの太さ">
              <input type="number" step={0.5} min={0} max={20} value={telop.outline}
                onChange={(e) => edit(telops, onTelops, { outline: num(e.target.value, 3) })} />
            </Field>
          </div>
          <button onClick={() => drop(telops, onTelops)}>削除</button>
        </>
      )}

      {overlay && (
        <>
          <h3>画像</h3>
          <img src={overlay.preview} alt="" className="shot" />
          <p className="muted break">{overlay.name}</p>
          <Field label="表示開始（秒）">
            <input type="number" step={0.1} min={0} value={overlay.start}
              onChange={(e) => edit(overlays, onOverlays, { start: num(e.target.value) })} />
          </Field>
          <Field label="表示終了（秒）">
            <input type="number" step={0.1} min={0} value={overlay.end}
              onChange={(e) => edit(overlays, onOverlays, { end: num(e.target.value) })} />
          </Field>
          <div className="row">
            <Field label="横 (0〜1)">
              <input type="number" step={0.05} min={0} max={1} value={overlay.x}
                onChange={(e) => edit(overlays, onOverlays, { x: num(e.target.value, 0.5) })} />
            </Field>
            <Field label="縦 (0〜1)">
              <input type="number" step={0.05} min={0} max={1} value={overlay.y}
                onChange={(e) => edit(overlays, onOverlays, { y: num(e.target.value, 0.5) })} />
            </Field>
          </div>
          <Field label="サイズ（画面に対する割合）">
            <input type="number" step={0.05} min={0.01} max={1} value={overlay.width}
              onChange={(e) => edit(overlays, onOverlays, { width: num(e.target.value, 0.3) })} />
          </Field>
          <Field label="不透明度">
            <input type="number" step={0.1} min={0} max={1} value={overlay.opacity}
              onChange={(e) => edit(overlays, onOverlays, { opacity: num(e.target.value, 1) })} />
          </Field>
          <Field label="基準点">
            <select value={overlay.anchor}
              onChange={(e) => edit(overlays, onOverlays, { anchor: e.target.value as Align })}>
              {ALIGNS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </Field>
          <button onClick={() => drop(overlays, onOverlays)}>削除</button>
        </>
      )}

      {sound && (
        <>
          <h3>音</h3>
          <p className="muted break">{sound.name}</p>
          <Field label="開始位置（秒）">
            <input type="number" step={0.1} min={0} value={sound.at}
              onChange={(e) => edit(audio, onAudio, { at: num(e.target.value) })} />
          </Field>
          <Field label="音量">
            <input type="number" step={0.1} min={0} max={4} value={sound.volume}
              onChange={(e) => edit(audio, onAudio, { volume: num(e.target.value, 1) })} />
          </Field>
          <div className="row">
            <Field label="フェードイン（秒）">
              <input type="number" step={0.5} min={0} value={sound.fadeIn}
                onChange={(e) => edit(audio, onAudio, { fadeIn: num(e.target.value) })} />
            </Field>
            <Field label="フェードアウト（秒）">
              <input type="number" step={0.5} min={0} value={sound.fadeOut}
                onChange={(e) => edit(audio, onAudio, { fadeOut: num(e.target.value) })} />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" checked={sound.loop}
              onChange={(e) => edit(audio, onAudio, { loop: e.target.checked })} />
            繰り返す（ループ）
          </label>
          <button onClick={() => drop(audio, onAudio)}>削除</button>
        </>
      )}

      {mouth && (
        <>
          <h3>口パク</h3>
          <div className="row">
            {mouth.previews.map((src, n) => <img key={n} src={src} alt="" className="thumb" />)}
          </div>
          <Field label="対象の音声">
            <select value={mouth.audio}
              onChange={(e) => edit(mouths, onMouths, { audio: num(e.target.value) })}>
              {audio.map((item, n) => <option key={item.key} value={n}>{item.name}</option>)}
            </select>
          </Field>
          <div className="row">
            <Field label="横 (0〜1)">
              <input type="number" step={0.05} min={0} max={1} value={mouth.x}
                onChange={(e) => edit(mouths, onMouths, { x: num(e.target.value, 0.5) })} />
            </Field>
            <Field label="縦 (0〜1)">
              <input type="number" step={0.05} min={0} max={1} value={mouth.y}
                onChange={(e) => edit(mouths, onMouths, { y: num(e.target.value, 1) })} />
            </Field>
          </div>
          <Field label="サイズ">
            <input type="number" step={0.05} min={0.01} max={1} value={mouth.width}
              onChange={(e) => edit(mouths, onMouths, { width: num(e.target.value, 0.3) })} />
          </Field>
          <Field label="基準点">
            <select value={mouth.anchor}
              onChange={(e) => edit(mouths, onMouths, { anchor: e.target.value as Align })}>
              {ALIGNS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </Field>
          <button onClick={() => drop(mouths, onMouths)}>削除</button>
        </>
      )}
    </aside>
  );
}
