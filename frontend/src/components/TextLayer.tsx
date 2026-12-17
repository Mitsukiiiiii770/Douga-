import { useEffect, useState } from "react";
import { textUrl } from "../api";
import type { TextSettings } from "../api";

interface Props {
  text: TextSettings;
  /** 出力の大きさ。折り返しの位置を出力と同じにするため */
  width: number;
  height: number;
}

/** 文字入れのプレビュー。出力と同じ描き方をした画像を、サーバーから受け取って重ねる。 */
export default function TextLayer({ text, width, height }: Props) {
  const url = text.text.trim() ? textUrl(text, width, height) : null;
  const [shown, setShown] = useState(url);

  useEffect(() => {
    if (!url) return setShown(null);
    let current = true;
    // 読み終えてから差し替えて、入力中のちらつきを防ぐ
    const timer = setTimeout(() => {
      const image = new Image();
      image.onload = () => current && setShown(url);
      image.src = url;
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [url]);

  return shown && <img className="text-layer" src={shown} alt={`重ねる文字: ${text.text}`} draggable={false} />;
}
