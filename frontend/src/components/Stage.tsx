import type { Mouth, Overlay, Telop } from "../api";
import { activeAt } from "../items";

const PLACE: Record<string, { v: string; h: string }> = {
  "top-left": { v: "flex-start", h: "flex-start" },
  top: { v: "flex-start", h: "center" },
  "top-right": { v: "flex-start", h: "flex-end" },
  "middle-left": { v: "center", h: "flex-start" },
  middle: { v: "center", h: "center" },
  "middle-right": { v: "center", h: "flex-end" },
  "bottom-left": { v: "flex-end", h: "flex-start" },
  bottom: { v: "flex-end", h: "center" },
  "bottom-right": { v: "flex-end", h: "flex-end" },
};

const shift = (side: string) =>
  side === "left" || side === "top" ? "0" : side === "right" || side === "bottom" ? "-100%" : "-50%";

/**
 * いまの位置の見え方。
 *
 * ここに出るのは「どこに・どの大きさで」まで。書体も縁の付き方もブラウザの
 * もので、書き出した絵とは必ずどこか違う。合っているかは「この範囲を書き出す」で
 * 実物を見る。
 */
export default function Stage({
  telops,
  overlays,
  mouths,
  at,
  width,
  height,
}: {
  telops: Telop[];
  overlays: Overlay[];
  mouths: Mouth[];
  at: number;
  width: number;
  height: number;
}) {
  return (
    <div className="stage">
      {activeAt(overlays, at).map((item) => {
        const [down, across = "center"] = item.anchor.split("-");
        return (
          <img key={item.key} src={item.preview} alt={item.name} className="stage-image"
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              width: `${item.width * 100}%`,
              opacity: item.opacity,
              transform: `translate(${shift(across)}, ${shift(down)})`,
            }} />
        );
      })}

      {/* 口は、どの絵が出るかが音しだい。ここでは閉じた口だけ置く */}
      {mouths.map((item) => {
        const [down, across = "center"] = item.anchor.split("-");
        return (
          <img key={item.key} src={item.previews[0]} alt="" className="stage-image"
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              width: `${item.width * 100}%`,
              opacity: item.opacity,
              transform: `translate(${shift(across)}, ${shift(down)})`,
            }} />
        );
      })}

      {activeAt(telops, at).map((telop) => {
        const place = PLACE[telop.align] ?? PLACE.bottom;
        return (
          <div key={telop.key} className="stage-telop"
            style={{
              justifyContent: place.h,
              alignItems: place.v,
              padding: `${(telop.margin / height) * 100}% ${(telop.margin / width) * 100}%`,
            }}>
            <span style={{
              fontSize: `${(telop.size / height) * 100}cqh`,
              color: telop.color,
              WebkitTextStroke: `${(telop.outline / height) * 100}cqh ${telop.outlineColor}`,
              paintOrder: "stroke fill",
            }}>
              {telop.text || "（文字なし）"}
            </span>
          </div>
        );
      })}
    </div>
  );
}
