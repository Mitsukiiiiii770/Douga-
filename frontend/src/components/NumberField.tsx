import { useEffect, useState } from "react";
import { clamp } from "../format";

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}

/** 入力の途中では値を変えず、確定（Enter・フォーカス移動）したときに範囲内へ丸める。 */
export default function NumberField({ label, value, min, max, step, unit, onChange }: Props) {
  const shown = String(Number(value.toFixed(2)));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  const commit = () => {
    const typed = Number(text);
    if (text.trim() === "" || !Number.isFinite(typed)) return setText(shown);
    const next = clamp(typed, min, max);
    setText(String(next));
    if (next !== Number(shown)) onChange(next);
  };

  return (
    <label className="number">
      <span>{label}</span>
      <span className="number-box">
        <input
          type="number"
          value={text}
          min={min}
          max={max}
          step={step}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
        />
        {unit}
      </span>
    </label>
  );
}
