import { Component } from "react";
import type { ReactNode } from "react";
import ErrorMessage from "./ErrorMessage";

/** 画面の部品が壊れても真っ白にせず、読み直しを案内する。 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main>
        <ErrorMessage message={`画面の表示中に問題が起きました。画面を読み直してください。\n詳細: ${error}`} />
        <div>
          <button type="button" className="primary" onClick={() => location.reload()}>画面を読み直す</button>
        </div>
      </main>
    );
  }
}
