import { useEffect, useRef, useState } from "react";
import { api, type AudioItem, type Speaker } from "../api";
import { clock } from "../App";

let nextKey = 1;

/**
 * 重ねる音。BGM・効果音・読み上げを、同じ形で並べる。
 *
 * 読み上げ（VOICEVOX）は同梱していない。利用者が自分で入れて動かして
 * いるものにつなぐだけなので、入っていない前提で画面を作る。
 */
export default function AudioPanel({
  audio,
  total,
  onChange,
  onError,
}: {
  audio: AudioItem[];
  total: number;
  onChange: (next: AudioItem[]) => void;
  onError: (message: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [voice, setVoice] = useState<{ available: boolean; reason?: string } | null>(null);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [who, setWho] = useState(0);
  const [line, setLine] = useState("");
  const [speed, setSpeed] = useState(1);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .voiceStatus()
      .then((got) => {
        setVoice(got);
        if (got.available) {
          api.voiceSpeakers().then((list) => {
            setSpeakers(list);
            if (list.length) setWho(list[0].id);
          }).catch(() => {});
        }
      })
      .catch(() => setVoice({ available: false }));
  }, []);

  const add = (source: string, name: string, seconds: number) =>
    onChange([
      ...audio,
      {
        key: `s${nextKey++}`,
        source,
        name,
        at: 0,
        start: 0,
        end: seconds || 0,
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
        loop: false,
      },
    ]);

  const take = async (files: FileList | null) => {
    if (!files?.length) return;
    onError("");
    for (const file of Array.from(files)) {
      try {
        const data = await asDataUrl(file);
        const saved = await api.sound(file.name, data);
        add(saved.path, saved.name, saved.seconds);
      } catch (e) {
        onError((e as Error).message);
      }
    }
    if (picker.current) picker.current.value = "";
  };

  const say = async () => {
    onError("");
    setBusy(true);
    try {
      const made = await api.voiceSay(line, who, speed);
      add(made.path, line.slice(0, 16) || "読み上げ", made.seconds);
      setLine("");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const edit = (key: string, patch: Partial<AudioItem>) =>
    onChange(audio.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">重ねる音</strong>
        <span className="muted">全体 {clock(total)} の中で指定します</span>
        <input ref={picker} type="file" accept="audio/*" multiple hidden
          onChange={(e) => take(e.target.files)} />
        <button onClick={() => picker.current?.click()}>音を選ぶ</button>
      </div>

      <div className="voice">
        {voice?.available ? (
          <div className="row">
            <select value={who} onChange={(e) => setWho(Number(e.target.value))}>
              {speakers.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </select>
            <input className="grow" type="text" value={line} placeholder="読み上げる文"
              onChange={(e) => setLine(e.target.value)} />
            <label className="muted">
              速さ
              <input type="number" step={0.1} min={0.5} max={2} value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))} />
            </label>
            <button onClick={say} disabled={busy || !line.trim()}>
              {busy ? "作っています…" : "読み上げを作る"}
            </button>
          </div>
        ) : (
          <p className="muted">
            {voice?.reason ??
              "読み上げ（VOICEVOX）は入っていません。使うときは、VOICEVOX を自分で入れて起動してください。"}
            <br />
            このアプリには同梱していません。音声合成は、エンジンにもキャラクターにも
            それぞれの利用規約があります（表記が要る、使える範囲が決まっている、など）。
            入れた方の規約に従ってお使いください。
          </p>
        )}
      </div>

      {audio.length === 0 ? (
        <p className="muted">まだありません。BGM・効果音・読み上げを重ねられます。</p>
      ) : (
        <ol className="clips">
          {audio.map((item) => (
            <li key={item.key} className="telop">
              <div className="row">
                <span className="grow">{item.name}</span>
                <button onClick={() => onChange(audio.filter((x) => x.key !== item.key))}>
                  外す
                </button>
              </div>
              <div className="row">
                <label className="muted">
                  置く位置
                  <input type="number" step={0.1} min={0} value={item.at}
                    onChange={(e) => edit(item.key, { at: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  音量
                  <input type="number" step={0.1} min={0} max={4} value={item.volume}
                    onChange={(e) => edit(item.key, { volume: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  入り
                  <input type="number" step={0.5} min={0} value={item.fadeIn}
                    onChange={(e) => edit(item.key, { fadeIn: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  終わり
                  <input type="number" step={0.5} min={0} value={item.fadeOut}
                    onChange={(e) => edit(item.key, { fadeOut: Number(e.target.value) })} />
                </label>
                <label className="muted">
                  <input type="checkbox" checked={item.loop}
                    onChange={(e) => edit(item.key, { loop: e.target.checked })} />
                  本編の終わりまで繰り返す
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
