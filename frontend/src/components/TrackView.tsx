import { useEffect, useRef, useState } from "react";
import { TRACKS, type Band, type Kind } from "../items";
import { clock } from "../App";

/** 1 秒あたりの幅の目安。ここを変えると全体の拡大率が変わる */
const BASE_PX = 60;

/** 目盛りの間隔。全体の長さで変える */
function stepFor(seconds: number): number {
  for (const step of [1, 2, 5, 10, 15, 30, 60, 120, 300]) {
    if (seconds / step <= 14) return step;
  }
  return 600;
}

/**
 * 段に並べて見せる。
 *
 * 上から 動画・テロップ・画像・音・口パク。動画は順につながるだけなので
 * 好きな時刻へは置けない（engine がつないだ順に書き出す）。それ以外は
 * つまんで動かせる。端をつまむと長さが変わる。
 */
export default function TrackView({
  bands,
  total,
  at,
  selected,
  zoom,
  onZoom,
  onSelect,
  onMove,
  onSeek,
}: {
  bands: Band[];
  total: number;
  at: number;
  selected: { kind: Kind; key: string } | null;
  zoom: number;
  onZoom: (next: number) => void;
  onSelect: (what: { kind: Kind; key: string } | null) => void;
  onMove: (band: Band, start: number, end: number) => void;
  onSeek: (seconds: number) => void;
}) {
  const lane = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<
    { band: Band; edge: "move" | "start" | "end"; fromX: number; start: number; end: number } | null
  >(null);

  const px = BASE_PX * zoom;
  const width = Math.max(total * px, 320);
  const step = stepFor(total || 10);

  // 動かしている間は画面の外でも追いかける。押したまま外へ出ると
  // 「つかんだまま戻れない」状態になる
  useEffect(() => {
    if (!drag) return;
    // 0.05 秒きざみに丸める。つまんで動かすと 5.033333… のような数が入り、
    // 設定の欄が読めなくなる
    const tidy = (seconds: number) => Math.round(seconds * 20) / 20;
    const move = (event: MouseEvent) => {
      const moved = (event.clientX - drag.fromX) / px;
      if (drag.edge === "move") {
        const length = drag.end - drag.start;
        const start = Math.max(0, tidy(drag.start + moved));
        onMove(drag.band, start, tidy(start + length));
      } else if (drag.edge === "start") {
        const start = Math.max(0, Math.min(tidy(drag.start + moved), drag.end - 0.1));
        onMove(drag.band, start, drag.end);
      } else {
        onMove(drag.band, drag.start, Math.max(drag.start + 0.1, tidy(drag.end + moved)));
      }
    };
    const stop = () => setDrag(null);
    addEventListener("mousemove", move);
    addEventListener("mouseup", stop);
    return () => {
      removeEventListener("mousemove", move);
      removeEventListener("mouseup", stop);
    };
  }, [drag, px, onMove]);

  const seekHere = (event: React.MouseEvent) => {
    const box = lane.current?.getBoundingClientRect();
    if (!box) return;
    onSeek(Math.max(0, (event.clientX - box.left + (lane.current?.scrollLeft ?? 0)) / px));
  };

  return (
    <section className="tracks">
      <div className="tracks-head">
        <strong>タイムライン</strong>
        <span className="muted">全体 {clock(total)}</span>
        <span className="grow" />
        <button onClick={() => onZoom(Math.max(0.25, zoom / 1.5))} title="表示を縮める">－</button>
        <button onClick={() => onZoom(Math.min(8, zoom * 1.5))} title="表示を広げる">＋</button>
      </div>

      <div className="tracks-body" ref={lane}>
        <div className="tracks-names">
          <div className="ruler-name" />
          {TRACKS.map((track) => (
            <div key={track.kind} className="track-name">{track.name}</div>
          ))}
        </div>

        <div className="tracks-lanes" style={{ width }} onMouseDown={seekHere}>
          <div className="ruler">
            {Array.from({ length: Math.floor((total || 10) / step) + 1 }, (_, n) => (
              <span key={n} style={{ left: n * step * px }}>{clock(n * step)}</span>
            ))}
          </div>

          {TRACKS.map((track) => (
            <div key={track.kind} className="track">
              {bands
                .filter((band) => band.kind === track.kind)
                .map((band) => {
                  const chosen = selected?.kind === band.kind && selected.key === band.key;
                  return (
                    <div
                      key={band.key}
                      className={`band is-${band.kind}${chosen ? " is-chosen" : ""}`}
                      style={{
                        left: band.start * px,
                        width: Math.max((band.end - band.start) * px, 10),
                      }}
                      title={`${band.label}（${clock(band.start)} 〜 ${clock(band.end)}）`}
                      onMouseDown={(event) => {
                        event.stopPropagation();
                        onSelect({ kind: band.kind, key: band.key });
                        if (band.movable) {
                          setDrag({
                            band,
                            edge: "move",
                            fromX: event.clientX,
                            start: band.start,
                            end: band.end,
                          });
                        }
                      }}
                    >
                      {band.movable && (
                        <i
                          className="grab left"
                          onMouseDown={(event) => {
                            event.stopPropagation();
                            onSelect({ kind: band.kind, key: band.key });
                            setDrag({ band, edge: "start", fromX: event.clientX, start: band.start, end: band.end });
                          }}
                        />
                      )}
                      <span>{band.label}</span>
                      {band.movable && (
                        <i
                          className="grab right"
                          onMouseDown={(event) => {
                            event.stopPropagation();
                            onSelect({ kind: band.kind, key: band.key });
                            setDrag({ band, edge: "end", fromX: event.clientX, start: band.start, end: band.end });
                          }}
                        />
                      )}
                    </div>
                  );
                })}
            </div>
          ))}

          <div className="playhead" style={{ left: at * px }} />
        </div>
      </div>
    </section>
  );
}
