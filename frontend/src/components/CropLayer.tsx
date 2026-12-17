import { useRef } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { Crop } from "../api";
import { clamp } from "../format";

interface Props {
  crop: Crop;
  source: { width: number; height: number };
  onChange: (crop: Crop) => void;
  children?: ReactNode;
}

const MIN_PIXELS = 32;
const CORNERS = ["nw", "ne", "sw", "se"];
const SIDES = ["n", "s", "w", "e"];

/** 指定の縦横比で、できるだけ大きく中央に取った範囲。 */
export function largestCrop(source: Props["source"], ratio: number | null): Crop {
  const wide = source.width / source.height / (ratio ?? 1);
  const width = ratio ? Math.min(1, 1 / wide) : 0.8;
  const height = ratio ? Math.min(1, wide) : 0.8;
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height, ratio };
}

/** 動画の上に重ねる切り抜き枠。中をドラッグで移動、縁と角で大きさを変える。 */
export default function CropLayer({ crop, source, onChange, children }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ edges: string; x: number; y: number; from: Crop } | null>(null);
  const minWidth = Math.min(1, MIN_PIXELS / source.width);
  const minHeight = Math.min(1, MIN_PIXELS / source.height);

  const moved = (from: Crop, dx: number, dy: number): Crop => ({
    ...from, x: clamp(from.x + dx, 0, 1 - from.width), y: clamp(from.y + dy, 0, 1 - from.height),
  });

  const resized = (from: Crop, edges: string, dx: number, dy: number): Crop => {
    let [left, top, right, bottom] = [from.x, from.y, from.x + from.width, from.y + from.height];
    if (from.ratio) {
      // 縦横比を保つので幅だけで決め、つかんだ角の反対側を動かさない
      const tall = source.width / source.height / from.ratio; // 幅1に対する高さ（どちらも割合）
      const roomX = edges.includes("e") ? 1 - left : right;
      const roomY = edges.includes("s") ? 1 - top : bottom;
      const most = Math.min(roomX, roomY / tall);
      const wanted = from.width + (edges.includes("e") ? dx : -dx);
      const width = clamp(wanted, Math.min(most, Math.max(minWidth, minHeight / tall)), most);
      const height = width * tall;
      return {
        ...from, width, height,
        x: edges.includes("e") ? left : right - width,
        y: edges.includes("s") ? top : bottom - height,
      };
    }
    if (edges.includes("w")) left = clamp(left + dx, 0, right - minWidth);
    if (edges.includes("e")) right = clamp(right + dx, left + minWidth, 1);
    if (edges.includes("n")) top = clamp(top + dy, 0, bottom - minHeight);
    if (edges.includes("s")) bottom = clamp(bottom + dy, top + minHeight, 1);
    return { ...from, x: left, y: top, width: right - left, height: bottom - top };
  };

  const grab = (e: PointerEvent) => {
    const edges = (e.target as HTMLElement).closest<HTMLElement>("[data-edges]")?.dataset.edges;
    if (e.button !== 0 || edges === undefined) return;
    drag.current = { edges, x: e.clientX, y: e.clientY, from: crop };
    layer.current!.setPointerCapture(e.pointerId);
  };
  const follow = (e: PointerEvent) => {
    if (!drag.current) return;
    const { edges, x, y, from } = drag.current;
    const box = layer.current!.getBoundingClientRect();
    const [dx, dy] = [(e.clientX - x) / box.width, (e.clientY - y) / box.height];
    onChange(edges ? resized(from, edges, dx, dy) : moved(from, dx, dy));
  };
  const drop = () => void (drag.current = null);

  const nudge = (e: KeyboardEvent) => {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01],
    };
    if (!(e.key in steps)) return;
    e.preventDefault();
    const [dx, dy] = steps[e.key];
    onChange(e.shiftKey ? resized(crop, "se", crop.ratio ? dx || dy : dx, dy) : moved(crop, dx, dy));
  };

  const percent = (v: number) => `${v * 100}%`;
  return (
    <div className="crop-layer" ref={layer} onPointerDown={grab} onPointerMove={follow}
      onPointerUp={drop} onPointerCancel={drop}>
      <div
        className="crop-box"
        data-edges=""
        role="group"
        tabIndex={0}
        aria-label="切り抜く範囲。矢印キーで移動、Shiftと矢印キーで大きさを変える"
        style={{
          left: percent(crop.x), top: percent(crop.y), width: percent(crop.width), height: percent(crop.height),
        }}
        onKeyDown={nudge}
      >
        {children}
        {(crop.ratio ? CORNERS : [...SIDES, ...CORNERS]).map((edges) => (
          <span key={edges} className={`crop-handle ${edges}`} data-edges={edges} />
        ))}
      </div>
    </div>
  );
}
