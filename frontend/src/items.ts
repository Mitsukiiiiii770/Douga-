/**
 * タイムラインに並ぶもの。
 *
 * 種類ごとに持っている値は違うが、「いつからいつまで、どの段か」だけは
 * 同じ形で扱えるようにする。並べる所と、選んで直す所で別々に数えると、
 * 画面の位置と書き出しの位置がずれる。
 */

import type { AudioItem, Clip, Mouth, Overlay, Telop } from "./api";

export type Kind = "clip" | "telop" | "overlay" | "audio" | "mouth";

export interface Band {
  kind: Kind;
  key: string;
  label: string;
  start: number;
  end: number;
  /** 動画は順に並ぶだけで、好きな時刻へは置けない */
  movable: boolean;
}

export const TRACKS: { kind: Kind; name: string }[] = [
  { kind: "clip", name: "動画" },
  { kind: "telop", name: "テロップ" },
  { kind: "overlay", name: "画像" },
  { kind: "audio", name: "音声" },
  { kind: "mouth", name: "口パク" },
];

/** 動画は順につながる。何秒目から始まるかはここで数える */
export function clipBands(clips: Clip[]): Band[] {
  const bands: Band[] = [];
  let at = 0;
  for (const clip of clips) {
    const length = Math.max(clip.end - clip.start, 0);
    bands.push({
      kind: "clip",
      key: clip.key,
      label: clip.name,
      start: at,
      end: at + length,
      movable: false,
    });
    at += length;
  }
  return bands;
}

export function telopBands(telops: Telop[]): Band[] {
  return telops.map((item) => ({
    kind: "telop" as const,
    key: item.key,
    label: item.text.split("\n")[0] || "（文字なし）",
    start: item.start,
    end: item.end,
    movable: true,
  }));
}

export function overlayBands(overlays: Overlay[]): Band[] {
  return overlays.map((item) => ({
    kind: "overlay" as const,
    key: item.key,
    label: item.name,
    start: item.start,
    end: item.end,
    movable: true,
  }));
}

export function audioBands(audio: AudioItem[]): Band[] {
  return audio.map((item) => ({
    kind: "audio" as const,
    key: item.key,
    label: item.name,
    start: item.at,
    end: item.at + (item.end > item.start ? item.end - item.start : 0),
    movable: true,
  }));
}

/** 口パクは、合わせている音と同じところに出る */
export function mouthBands(mouths: Mouth[], audio: AudioItem[]): Band[] {
  return mouths.map((item) => {
    const sound = audio[item.audio];
    const start = sound ? sound.at : 0;
    const length = sound && sound.end > sound.start ? sound.end - sound.start : 0;
    return {
      kind: "mouth" as const,
      key: item.key,
      label: `${item.images.length} 枚`,
      start,
      end: start + length,
      movable: false,
    };
  });
}

/** いま出ているものを選ぶ。プレビューに重ねるときに使う */
export function activeAt<T extends { start: number; end: number }>(items: T[], at: number): T[] {
  return items.filter((item) => item.start <= at && at < item.end);
}
