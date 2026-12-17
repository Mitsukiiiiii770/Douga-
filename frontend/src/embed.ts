/** ほかのアプリ（Douga）の中に表示されているときの違い。約束は integration/README.md にある。 */
const params = new URLSearchParams(location.search);

export const embedded = params.has("embed");

const theme = params.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.style.colorScheme = theme;

/** 親のアプリが開いた動画のID。「#source=ID」で渡され、一度受け取ったら消す。 */
export function takeSourceId(): string | null {
  const id = new URLSearchParams(location.hash.slice(1)).get("source");
  if (id) history.replaceState(null, "", location.pathname + location.search);
  return id;
}
