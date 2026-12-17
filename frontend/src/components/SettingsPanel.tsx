import type { Settings, Status } from "../api";
import NumberField from "./NumberField";

interface Props {
  kind: "video" | "images";
  /** 出力の縦横比の元になる大きさと、拡大せずに出せる最大の幅 */
  original: { width: number; height: number; maxWidth: number };
  output: { width: number; height: number };
  settings: Settings;
  limits: Status["limits"];
  gifskiMissing: boolean;
  onChange: (change: Partial<Settings>) => void;
}

const WIDTHS = [320, 480, 640, 800];
const RATES = [8, 12, 15, 24];
const FORMATS = [["gif", "GIF"], ["webp", "WebP"], ["mp4", "MP4"]] as const;
const DEFAULT_TARGET_MB = 8;

export default function SettingsPanel({
  kind, original, output: { width, height }, settings, limits, gifskiMissing, onChange: set,
}: Props) {
  const maxWidth = Math.min(limits.max_width, Math.max(original.maxWidth, limits.min_width));

  const choices = (name: string, values: number[], current: number, pick: (v: number) => void) => (
    <div className="choices" role="group" aria-label={name}>
      {values.map((v) => (
        <button type="button" key={v} aria-pressed={v === current} onClick={() => pick(v)}>{v}</button>
      ))}
    </div>
  );

  return (
    <div className="settings">
      <div className="setting">
        <div className="choices" role="group" aria-label="形式">
          {FORMATS.map(([format, name]) => (
            <button type="button" key={format} aria-pressed={format === settings.format} onClick={() => set({ format })}>
              {name}
            </button>
          ))}
        </div>
        {settings.format === "webp" && <p className="muted">GIFより色がきれいですが、動かないアプリもあります。</p>}
        {settings.format === "mp4" && <p className="muted">動画ファイルになります。音は入りません。</p>}
      </div>
      <div className="setting">
        <NumberField label="幅" value={width} min={limits.min_width} max={maxWidth} step={1} unit="px"
          onChange={(v) => set({ width: Math.round(v) })} />
        {choices("幅の候補", WIDTHS.filter((w) => w <= maxWidth), width, (w) => set({ width: w }))}
        <p className="muted">
          出力 {width}×{height}
          {kind === "video" ? `（縮小前 ${original.width}×${original.height}）` : "（縦横比は1枚目に合わせます）"}
        </p>
      </div>
      {kind === "video" ? (
        <div className="setting">
          <NumberField label="なめらかさ" value={settings.fps} min={limits.min_fps} max={limits.max_fps} step={1} unit="fps"
            onChange={(fps) => set({ fps })} />
          {choices("fpsの候補", RATES, settings.fps, (fps) => set({ fps }))}
        </div>
      ) : (
        <>
          <label className="setting row">
            <span>形が違う画像</span>
            <select value={settings.fit} onChange={(e) => set({ fit: e.target.value as Settings["fit"] })}>
              <option value="contain">余白を足す</option>
              <option value="cover">はみ出しを切る</option>
            </select>
          </label>
          <label className="setting row">
            <span>余白・透明部分の色</span>
            <select value={settings.background}
              onChange={(e) => set({ background: e.target.value as Settings["background"] })}>
              <option value="white">白</option>
              <option value="black">黒</option>
            </select>
          </label>
        </>
      )}
      {settings.format !== "mp4" && (
        <label className="setting row">
          <span>繰り返し</span>
          <select value={settings.loop} onChange={(e) => set({ loop: Number(e.target.value) })}>
            <option value={0}>ずっと</option>
            {[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}回で止める</option>)}
          </select>
        </label>
      )}
      {settings.format === "gif" && (
        <label className="setting row">
          <span>変換方式</span>
          <select value={settings.engine} onChange={(e) => set({ engine: e.target.value as Settings["engine"] })}>
            <option value="gifski" disabled={gifskiMissing}>gifski（おすすめ）</option>
            <option value="ffmpeg">ffmpeg</option>
          </select>
        </label>
      )}
      {settings.format === "gif" && gifskiMissing && (
        <p className="muted">gifskiを入れると、より軽くてきれいなGIFになります。入れ方は「ツールの確認」にあります。</p>
      )}
      {(settings.format !== "gif" || settings.engine === "gifski") && (
        <label className="setting">
          <span className="row"><span>画質</span><output>{settings.quality}</output></span>
          <input type="range" min={30} max={100} step={5} value={settings.quality}
            onChange={(e) => set({ quality: Number(e.target.value) })} />
          <span className="row muted"><span>軽い</span><span>きれい</span></span>
        </label>
      )}
      <div className="setting row">
        <label className="check">
          <input type="checkbox" checked={settings.target_mb !== null}
            onChange={(e) => set({ target_mb: e.target.checked ? DEFAULT_TARGET_MB : null })} />
          容量の上限
        </label>
        {settings.target_mb !== null && (
          <NumberField label="容量の上限" hideLabel value={settings.target_mb} min={limits.min_target_mb}
            max={limits.max_target_mb} step={1} unit="MB" onChange={(target_mb) => set({ target_mb })} />
        )}
      </div>
    </div>
  );
}
