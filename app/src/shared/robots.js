'use strict';

/**
 * robots.txt を読む。
 *
 * 次のページを辿って集めるとき、相手が「ここは見ないでくれ」と
 * 書いている場所には行かない。既定では従う。
 *
 * 守る理由は 2 つある。相手のサーバーに迷惑をかけないため、そして
 * 乱暴に取りに行くと、その IP ごと弾かれて普通に見ることもできなく
 * なるため。
 *
 * ここでやるのは、こちらから取りに行く分（次のページを辿る）だけの
 * 判断。人が自分で開いたページには関わらない。
 */

/** 見る相手の名前。細かい名乗り分けはしない */
const AGENT = '*';

/**
 * robots.txt を読んで、決まりの一覧にする。
 *
 * 自分に宛てられた区画（User-agent: *）だけを見る。他の相手に
 * 宛てた決まりは、こちらのものではない。
 */
function parse(text) {
  const rules = { allow: [], disallow: [], delay: 0 };
  const lines = String(text || '').split(/\r?\n/);
  let mine = false;
  let agentBlock = false;

  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const at = line.indexOf(':');
    if (at < 0) continue;
    const name = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();

    if (name === 'user-agent') {
      // 続けて書かれた User-agent は、同じ区画への宛名
      if (!agentBlock) mine = false;
      agentBlock = true;
      if (value === AGENT) mine = true;
      continue;
    }
    agentBlock = false;
    if (!mine) continue;

    if (name === 'disallow') {
      // 空の Disallow は「全部よい」の意味。決まりとしては置かない
      if (value) rules.disallow.push(value);
    } else if (name === 'allow') {
      if (value) rules.allow.push(value);
    } else if (name === 'crawl-delay') {
      const got = Number(value);
      if (Number.isFinite(got) && got > 0) rules.delay = Math.min(got, 60);
    }
  }
  return rules;
}

/** 決まり 1 つが、その場所に当たるか。* と $ だけ見る */
function matches(rule, path) {
  const text = String(rule || '');
  if (!text) return false;
  const ends = text.endsWith('$');
  const body = ends ? text.slice(0, -1) : text;
  const parts = body.split('*');

  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const found = i === 0 ? (path.startsWith(part) ? 0 : -1) : path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (ends) {
    const tail = parts[parts.length - 1];
    return tail ? path.endsWith(tail) && at === path.length : at === path.length;
  }
  return true;
}

/**
 * そこへ行ってよいか。
 *
 * 長く書いてあるほうを優先する（robots.txt の決まり）。同じ長さなら
 * 「行ってよい」を採る。
 */
function allows(rules, pathname) {
  const path = String(pathname || '/');
  const got = rules && typeof rules === 'object' ? rules : { allow: [], disallow: [] };
  let best = null;
  for (const rule of got.disallow || []) {
    if (matches(rule, path) && (!best || rule.length > best.length)) best = rule;
  }
  if (!best) return true;
  for (const rule of got.allow || []) {
    if (matches(rule, path) && rule.length >= best.length) return true;
  }
  return false;
}

/** 読めなかったときの扱い。置いていないサイトは「全部よい」 */
function empty() {
  return { allow: [], disallow: [], delay: 0 };
}

module.exports = { AGENT, parse, matches, allows, empty };
