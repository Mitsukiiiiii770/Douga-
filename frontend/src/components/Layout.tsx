import type { Overlay, Telop } from "../api";

/** 画面に出す位置の当たり付け。 */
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

/**
 * 書き出したときの見え方の当たり付け。
 *
 * ここに出るのは「どこに・どの大きさで」までで、書体も縁の付き方も
 * ブラウザのもの。実物と同じ絵にはならない。位置を数字で決める以上、
 * 当たりを付ける所と、実物で確かめる所を分けている。
 *
 * 時間は見せない。全部を重ねて出す。いつ出るかは「確かめる」で見る。
 */
export default function Layout({
  telops,
  overlays,
  width,
  height,
}: {
  telops: Telop[];
  overlays: Overlay[];
  width: number;
  height: number;
}) {
  if (!telops.length && !overlays.length) return null;

  return (
    <section className="panel">
      <div className="row">
        <strong className="grow">位置の当たり付け</strong>
        <span className="muted">
          出る場所と大きさだけです。書体や縁の付き方、出る時間は「確かめる」で見てください
        </span>
      </div>

      <div className="stage" style={{ aspectRatio: `${width} / ${height}` }}>
        {overlays.map((item) => (
          <img
            key={item.key}
            src={item.preview}
            alt={item.name}
            className="stage-image"
            style={placeOverlay(item)}
          />
        ))}
        {telops.map((telop) => {
          const place = PLACE[telop.align] ?? PLACE.bottom;
          return (
            <div
              key={telop.key}
              className="stage-telop"
              style={{
                justifyContent: place.h,
                alignItems: place.v,
                padding: `${(telop.margin / height) * 100}% ${(telop.margin / width) * 100}%`,
              }}
            >
              <span
                style={{
                  // 文字の大きさも画面に対する割合で出す。枠が小さくても見え方が揃う
                  fontSize: `${(telop.size / height) * 100}cqh`,
                  color: telop.color,
                  WebkitTextStroke: `${(telop.outline / height) * 100}cqh ${telop.outlineColor}`,
                  paintOrder: "stroke fill",
                }}
              >
                {telop.text || "（文字なし）"}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function placeOverlay(item: Overlay): React.CSSProperties {
  const [down, across] = splitAnchor(item.anchor);
  return {
    left: `${item.x * 100}%`,
    top: `${item.y * 100}%`,
    width: `${item.width * 100}%`,
    opacity: item.opacity,
    transform: `translate(${shift(across)}, ${shift(down)})`,
  };
}

function splitAnchor(anchor: string): [string, string] {
  const [down, across = "center"] = anchor.split("-");
  return [down, across];
}

/** 画像のどの点を (x, y) に合わせるか。主処理の overlay と同じ数え方 */
function shift(side: string): string {
  if (side === "left" || side === "top") return "0";
  if (side === "right" || side === "bottom") return "-100%";
  return "-50%";
}
