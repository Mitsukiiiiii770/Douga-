'use strict';

/**
 * robots.txt を読む。
 *
 * 次のページを辿って集めるときだけ使う。人が自分で開いたページには
 * 関わらない。ここを間違えると、行ってよい所へ行かなくなるか、
 * 行ってはいけない所へ行くかのどちらかになる。
 */

const { group, check, done } = require('./helper');
const robots = require('../src/shared/robots');

(() => {
  group('読み取り');
  const rules = robots.parse(
    ['User-agent: *', 'Disallow: /private/', 'Allow: /private/ok/', 'Crawl-delay: 2'].join('\n')
  );
  check('自分宛ての決まりを拾う', rules.disallow.join() === '/private/', rules);
  check('許しも拾う', rules.allow.join() === '/private/ok/', rules);
  check('間を空けろという指定も拾う', rules.delay === 2, rules);

  const other = robots.parse(['User-agent: BadBot', 'Disallow: /'].join('\n'));
  check('他の相手宛ては自分のものではない', other.disallow.length === 0, other);

  const both = robots.parse(
    ['User-agent: BadBot', 'User-agent: *', 'Disallow: /x/', '', 'User-agent: Other', 'Disallow: /'].join('\n')
  );
  check('並べて書かれた宛名も自分宛て', both.disallow.join() === '/x/', both);
  check('そのあとの別の相手宛ては混ぜない', !both.disallow.includes('/'), both);

  check('空の Disallow は決まりにしない', robots.parse('User-agent: *\nDisallow:').disallow.length === 0);
  check('# から後ろは読まない', robots.parse('User-agent: *\nDisallow: /a/ # なにか').disallow[0] === '/a/');
  check('空でも落ちない', robots.parse('').disallow.length === 0);
  check('壊れた値でも落ちない', robots.parse(null).disallow.length === 0);
  check('置いていないサイトは全部よい', robots.allows(robots.empty(), '/なんでも') === true);
})();

(() => {
  group('行ってよいか');
  const rules = robots.parse(['User-agent: *', 'Disallow: /private/', 'Allow: /private/ok/'].join('\n'));
  check('止められている所へは行かない', robots.allows(rules, '/private/a') === false);
  check('その中でも許された所へは行く', robots.allows(rules, '/private/ok/a') === true);
  check('関係のない所へは行く', robots.allows(rules, '/list?page=2') === true);
  check('何も決まりが無ければ行く', robots.allows({}, '/a') === true);
  check('壊れた値でも落ちない', robots.allows(null, null) === true);

  const star = robots.parse('User-agent: *\nDisallow: /*.pdf$');
  check('* と $ を見る', robots.allows(star, '/doc/a.pdf') === false, star);
  check('途中に入っているだけなら当たらない', robots.allows(star, '/doc/a.pdf.html') === true);
  check('前方一致で止める', robots.allows(robots.parse('User-agent: *\nDisallow: /x'), '/xyz') === false);

  const all = robots.parse('User-agent: *\nDisallow: /');
  check('全部止めているサイトでは行かない', robots.allows(all, '/any') === false);
})();

done('robots');
