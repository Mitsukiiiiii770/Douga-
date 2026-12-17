import type { Crop, Material, Settings, Status, TextSettings } from "../api";
import { formatTime } from "../format";
import { largestCrop } from "./CropLayer";
import NumberField from "./NumberField";

interface Props {
  material: Material;
  settings: Settings;
  limits: Status["limits"];
  onCrop: (crop: Crop | null) => void;
  onChange: (change: Partial<Settings>) => void;
}

const SPEEDS = [0.5, 1, 1.5, 2];
const RATIOS: [string, number | null][] = [
  ["自由な形", null], ["1:1（正方形）", 1], ["16:9（横長）", 16 / 9], ["4:3", 4 / 3], ["4:5", 4 / 5],
  ["9:16（縦長）", 9 / 16],
];

/** 切り抜き・速さ・再生の向き・文字入れ。 */
export default function EditPanel({ material, settings, limits, onCrop, onChange: set }: Props) {
  const { text } = settings;
  const setText = (change: Partial<TextSettings>) => set({ text: { ...text, ...change } });

  const videoEdits = () => {
    if (material.kind !== "video") return null;
    const { crop, source, range } = material;
    const seconds = ((range.end - range.start) / settings.speed) * (settings.direction === "boomerang" ? 2 : 1);
    return (
      <>
        <div className="setting">
          <label className="row">
            <span>切り抜き</span>
            <select
              value={crop ? RATIOS.findIndex(([, ratio]) => ratio === crop.ratio) : "none"}
              onChange={(e) =>
                onCrop(e.target.value === "none" ? null : largestCrop(source, RATIOS[Number(e.target.value)][1]))}
            >
              <option value="none">しない</option>
              {RATIOS.map(([name], i) => <option key={name} value={i}>{name}</option>)}
            </select>
          </label>
          {crop && <p className="muted">動画の上の枠は、中をつかむと動き、角や縁をつかむと大きさが変わります。</p>}
        </div>
        <div className="setting">
          <NumberField label="速さ" value={settings.speed} min={limits.min_speed} max={limits.max_speed} step={0.1}
            unit="倍" onChange={(speed) => set({ speed })} />
          <div className="choices" role="group" aria-label="速さの候補">
            {SPEEDS.map((v) => (
              <button type="button" key={v} aria-pressed={v === settings.speed} onClick={() => set({ speed: v })}>
                {v}
              </button>
            ))}
          </div>
        </div>
        <div className="setting">
          <label className="row">
            <span>再生の向き</span>
            <select value={settings.direction}
              onChange={(e) => set({ direction: e.target.value as Settings["direction"] })}>
              <option value="normal">そのまま</option>
              <option value="reverse">逆再生</option>
              <option value="boomerang">往復（行って戻る）</option>
            </select>
          </label>
          <p className="muted">
            できあがりの長さ 約{formatTime(seconds)}
            {settings.direction !== "normal" && "。向きはプレビューには出ず、変換後に反映されます。"}
          </p>
        </div>
      </>
    );
  };

  return (
    <div className={material.kind === "video" ? "settings edits" : "settings"}>
      {videoEdits()}
      <div className="setting">
        <label className="setting">
          <span>文字入れ</span>
          <textarea rows={2} maxLength={limits.text} placeholder="重ねる文字（空なら入れません）" value={text.text}
            onChange={(e) => setText({ text: e.target.value })} />
        </label>
        {text.text.trim() && (
          <>
            <div className="row pair">
              <select aria-label="文字の位置" value={text.position}
                onChange={(e) => setText({ position: e.target.value as TextSettings["position"] })}>
                <option value="top">上</option>
                <option value="middle">中央</option>
                <option value="bottom">下</option>
              </select>
              <select aria-label="文字の色" value={text.color}
                onChange={(e) => setText({ color: e.target.value as TextSettings["color"] })}>
                <option value="white">白い文字</option>
                <option value="black">黒い文字</option>
                <option value="yellow">黄色い文字</option>
              </select>
            </div>
            <label className="setting">
              <span className="row"><span>文字の大きさ</span><output>{text.size}</output></span>
              <input type="range" min={3} max={25} value={text.size}
                onChange={(e) => setText({ size: Number(e.target.value) })} />
            </label>
          </>
        )}
      </div>
    </div>
  );
}
