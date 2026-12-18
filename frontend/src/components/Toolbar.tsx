import { useEffect, useRef, useState } from "react";
import { api, type AudioItem, type Mouth, type Overlay, type Speaker, type Telop } from "../api";

let nextKey = 1;
export const newKey = (head: string) => `${head}${nextKey++}`;

function asDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`${file.name} を読み取れませんでした。`));
    reader.readAsDataURL(file);
  });
}

/**
 * 足すもの。
 *
 * 足した時点では、いま見ている位置に置く。置き場所を聞いてから足すのでは
 * 手数が増えるし、後からつまんで動かせる。
 */
export default function Toolbar({
  at, total, audio,
  onTelop, onOverlay, onAudio, onMouth, onError,
}: {
  at: number;
  total: number;
  audio: AudioItem[];
  onTelop: (item: Telop) => void;
  onOverlay: (item: Overlay) => void;
  onAudio: (item: AudioItem) => void;
  onMouth: (item: Mouth) => void;
  onError: (message: string) => void;
}) {
  const image = useRef<HTMLInputElement>(null);
  const sound = useRef<HTMLInputElement>(null);
  const mouth = useRef<HTMLInputElement>(null);
  const [voice, setVoice] = useState<{ available: boolean; reason?: string } | null>(null);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [who, setWho] = useState(0);
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.voiceStatus().then((got) => {
      setVoice(got);
      if (got.available) {
        api.voiceSpeakers().then((list) => {
          setSpeakers(list);
          if (list.length) setWho(list[0].id);
        }).catch(() => {});
      }
    }).catch(() => setVoice({ available: false }));
  }, []);

  const addTelop = () =>
    onTelop({
      key: newKey("t"), text: "テロップの文字", start: at, end: Math.min(at + 3, Math.max(total, at + 3)),
      size: 48, color: "#ffffff", outlineColor: "#000000", outline: 3, align: "bottom", margin: 48,
    });

  const takeImage = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    for (const file of Array.from(files)) {
      try {
        const data = await asDataUrl(file);
        const saved = await api.image(file.name, data);
        onOverlay({
          key: newKey("o"), source: saved.path, name: saved.name, preview: data,
          start: at, end: Math.min(at + 5, Math.max(total, at + 5)),
          x: 0.5, y: 0.5, width: 0.3, opacity: 1, anchor: "middle",
        });
      } catch (e) {
        onError((e as Error).message);
      }
    }
    if (image.current) image.current.value = "";
  };

  const takeSound = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    for (const file of Array.from(files)) {
      try {
        const data = await asDataUrl(file);
        const saved = await api.sound(file.name, data);
        onAudio({
          key: newKey("s"), source: saved.path, name: saved.name,
          at, start: 0, end: saved.seconds || 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false,
        });
      } catch (e) {
        onError((e as Error).message);
      }
    }
    if (sound.current) sound.current.value = "";
  };

  const takeMouth = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    if (files.length < 2) {
      onError("閉じた口と開いた口の 2 枚以上を、まとめて選んでください。");
      return;
    }
    try {
      const images: string[] = [];
      const previews: string[] = [];
      for (const file of Array.from(files).sort((a, b) => a.name.localeCompare(b.name))) {
        const data = await asDataUrl(file);
        const saved = await api.image(file.name, data);
        images.push(saved.path);
        previews.push(data);
      }
      onMouth({
        key: newKey("m"), images, previews, audio: 0,
        x: 0.5, y: 1, width: 0.3, anchor: "bottom", opacity: 1,
      });
    } catch (e) {
      onError((e as Error).message);
    }
    if (mouth.current) mouth.current.value = "";
  };

  const say = async () => {
    onError("");
    setBusy(true);
    try {
      const made = await api.voiceSay(line, who, 1);
      onAudio({
        key: newKey("s"), source: made.path, name: line.slice(0, 14) || "読み上げ",
        at, start: 0, end: made.seconds || 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false,
      });
      setLine("");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="toolbar">
      <button onClick={addTelop}>テロップを追加</button>

      <input ref={image} type="file" accept="image/*" multiple hidden
        onChange={(e) => takeImage(e.target.files)} />
      <button onClick={() => image.current?.click()}>画像を追加</button>

      <input ref={sound} type="file" accept="audio/*" multiple hidden
        onChange={(e) => takeSound(e.target.files)} />
      <button onClick={() => sound.current?.click()}>音声を追加</button>

      <input ref={mouth} type="file" accept="image/*" multiple hidden
        onChange={(e) => takeMouth(e.target.files)} />
      <button onClick={() => mouth.current?.click()} disabled={!audio.length}
        title={audio.length ? "閉じた口 → 開いた口 の順に 2 枚以上" : "先に音か読み上げを足してください"}>
        口パクを追加
      </button>

      <span className="grow" />

      {voice?.available ? (
        <>
          <select value={who} onChange={(e) => setWho(Number(e.target.value))}>
            {speakers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="text" value={line} placeholder="読み上げる文章"
            onChange={(e) => setLine(e.target.value)} />
          <button onClick={say} disabled={busy || !line.trim()}>
            {busy ? "作っています…" : "読み上げを追加"}
          </button>
        </>
      ) : (
        <span className="muted" title="このアプリには同梱していません。規約は入れた方のものに従ってください">
          読み上げ：VOICEVOX を入れて起動すると使えます
        </span>
      )}
    </div>
  );
}
