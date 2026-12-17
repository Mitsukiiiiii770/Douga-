import { useEffect, useState } from "react";
import { imageUrl } from "../api";
import type { ImageItem, Settings, Status } from "../api";
import { FileButton } from "./DropZone";
import NumberField from "./NumberField";
import TextLayer from "./TextLayer";

interface Props {
  images: ImageItem[];
  settings: Settings;
  output: { width: number; height: number };
  limits: Status["limits"];
  busy: string | null;
  onChange: (images: ImageItem[]) => void;
  onRemove: (id: string) => void;
  onAdd: (files: File[]) => void;
}

/** 画像の並べ替えと、1枚ごとの表示秒数。 */
export default function ImageEditor({
  images, settings, output, limits, busy, onChange, onRemove, onAdd,
}: Props) {
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [dragged, setDragged] = useState<string | null>(null);
  const index = Math.min(shown, images.length - 1);
  const current = images[index];
  const total = images.reduce((sum, image) => sum + image.seconds, 0);

  useEffect(() => {
    if (!playing || images.length < 2) return;
    const timer = setTimeout(() => setShown((index + 1) % images.length), current.seconds * 1000);
    return () => clearTimeout(timer);
  }, [playing, index, images.length, current.seconds]);

  const moveTo = (from: number, to: number) => {
    if (from === to || to < 0 || to >= images.length) return;
    const next = [...images];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const setSeconds = (seconds: number, id?: string) => {
    const rounded = Math.round(seconds * 10) / 10;
    onChange(images.map((image) => (!id || image.id === id ? { ...image, seconds: rounded } : image)));
  };
  const secondsField = { min: limits.min_image_seconds, max: limits.max_image_seconds, step: 0.1, unit: "秒" };
  const shared = images.every((image) => image.seconds === images[0].seconds) ? images[0].seconds : null;

  return (
    <section className="picker" aria-label="画像の並びと秒数">
      <button type="button" className="slides" aria-label={playing ? "プレビューを止める" : "プレビューを再生"}
        onClick={() => setPlaying(!playing)}>
        <span
          className="stage"
          style={{
            aspectRatio: `${images[0].width} / ${images[0].height}`,
            width: `min(100%, 52vh * ${images[0].width / images[0].height})`,
          }}
        >
          <img src={imageUrl(current.id)} alt={current.name}
            style={{ objectFit: settings.fit, background: settings.background }} />
          <TextLayer text={settings.text} {...output} />
        </span>
      </button>
      <div className="range-row">
        <button type="button" onClick={() => setPlaying(!playing)}>{playing ? "止める" : "再生"}</button>
        <NumberField label="全部の秒数" value={shared} {...secondsField} onChange={(v) => setSeconds(v)} />
        <FileButton label="画像を追加" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onFiles={onAdd} />
        {busy && <span className="muted" role="status">{busy}</span>}
        <span className="range-length">{images.length}枚・合計 <strong>{total.toFixed(1)}秒</strong></span>
      </div>
      <ol className="images">
        {images.map((image, i) => (
          <li
            key={image.id}
            className={`${i === index ? "current" : ""} ${image.id === dragged ? "dragged" : ""}`}
            onDragOver={(e) => {
              if (!dragged) return;
              e.preventDefault();
              moveTo(images.findIndex((x) => x.id === dragged), i);
            }}
            onDrop={(e) => dragged && e.preventDefault()}
          >
            <div
              className="image-face"
              draggable
              title={`${image.name}（ドラッグで並べ替え）`}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", image.name);
                setDragged(image.id);
              }}
              onDragEnd={() => setDragged(null)}
              onClick={() => {
                setPlaying(false);
                setShown(i);
              }}
            >
              <img src={imageUrl(image.id)} alt="" draggable={false} />
              <span className="image-number">{i + 1}</span>
            </div>
            <NumberField label={`${i + 1}枚目の秒数`} hideLabel value={image.seconds} {...secondsField}
              onChange={(v) => setSeconds(v, image.id)} />
            <div className="image-tools">
              <button type="button" aria-label={`${i + 1}枚目を前へ`} disabled={i === 0} onClick={() => moveTo(i, i - 1)}>←</button>
              <button type="button" aria-label={`${i + 1}枚目を後ろへ`} disabled={i === images.length - 1} onClick={() => moveTo(i, i + 1)}>→</button>
              <button type="button" aria-label={`${i + 1}枚目を外す`} onClick={() => onRemove(image.id)}>×</button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
