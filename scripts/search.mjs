#!/usr/bin/env node
/**
 * search.mjs — references/ 의 네이버애즈(구 네이버 광고) 공식 문서에서 질문에 맞는 글을 찾는다.
 *
 * 왜 필요한가: 문서가 2천 건이 넘어 SKILL.md 에 "이 질문이면 이 파일" 라우팅 표를 넣을 수 없다.
 * 목차(references/INDEX.md)도 200KB 가 넘어 통째로 읽으면 컨텍스트만 태운다.
 * 그래서 질문 → 문서 몇 개로 좁히는 일을 이 스크립트가 대신한다.
 *
 * 읽는 것
 *   references/faq/faq-NNNN.md            도움말 — "지금 어떻게 하나"
 *   references/adguide/adguide-NNNN.md    광고 등록 기준 — "무엇이 되고 안 되나" (업종 · 소재 · 문구 · 규격)
 *   references/adguide/{terms,policy}-NN.md   이용약관 · 운영정책 (조마다 파일 하나)
 *   references/tips/tip-NNNN.md           광고 소식 & 팁 — 등록 순서와 요령 (수정일이 없는 글)
 *   references/notices/notice-NNNNN.md    공지 — "무엇이 언제부터 바뀌나" (도움말보다 먼저 바뀐다)
 *   references/UPDATES.md                 공지 중 도움말을 뒤집는 것만 골라 정리한 것 — 걸리면 맨 위, 해당 문서에 ⚠
 *   references/REMOVED.md                 목록에서 사라진 도움말 — --show 로 옛 번호를 물으면 「지금은 없다 · 대신 볼 문서」
 *
 * 의존성 없음, Node 18+. 어느 디렉터리에서 실행해도 된다.
 * 순위를 매기는 코드는 core.mjs 에 있다 — 여기는 파일을 읽고 출력하는 일만 한다.
 *
 *   node scripts/search.mjs "파워링크 노출 순위"
 *   node scripts/search.mjs "학원 광고 문구" --adguide          광고 등록 기준 · 약관 · 정책에서만
 *   node scripts/search.mjs "파워링크 세팅" --tips              광고 소식 & 팁에서만
 *   node scripts/search.mjs "클릭 기대지수" --notices           공지에서만
 *   node scripts/search.mjs --menu "제외 검색어"                원문에 적힌 메뉴 경로 · 버튼 이름 찾기
 *   node scripts/search.mjs "입찰" --cat "쇼핑검색"             카테고리 안에서만
 *   node scripts/search.mjs --cat "광고 검토"                   질의 없이 카테고리 훑기 (조회수 순)
 *   node scripts/search.mjs --since 2026-11-01                  그날 이후 고쳐진 도움말 (최신순. --notices · --adguide · --tips 와 함께 쓴다)
 *   node scripts/search.mjs --show 189 notice-35979 powerlink   전문 여러 건 (문서 id · 번호 · 원문 주소 · 안내서 이름 · UPDATES 항목의 날짜)
 *   node scripts/search.mjs --tree                              카테고리 트리
 *   node scripts/search.mjs "환불" --json                       기계 판독용 (객체 하나)
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adguideDoc, docId, faqDoc, faqId, findScreens, koreaDate, narrowAds, noticeDoc, parseRemoved, parseUpdates, searchAds, snippet, tipDoc } from './core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, '..', 'references');

const USAGE = `사용법:
  node scripts/search.mjs "<질문이나 키워드>"          도움말 순위 + 관련 공지 · 등록 기준 · 팁 + 정리된 공지(UPDATES.md)
  node scripts/search.mjs "<질의>" --adguide            광고 등록 기준 · 약관 · 운영정책에서만
  node scripts/search.mjs "<질의>" --tips               광고 소식 & 팁에서만
  node scripts/search.mjs "<질의>" --notices            공지에서만
  node scripts/search.mjs --menu "<화면 이름>"          원문에 적힌 메뉴 경로 · 버튼 · 탭 — 없으면 공식 문서에 없는 화면이다
  node scripts/search.mjs "<질의>" --cat "<카테고리 일부>"
  node scripts/search.mjs --cat "<카테고리 일부>"       그 카테고리의 도움말 (조회수 순. --adguide 면 등록 기준)
  node scripts/search.mjs --since 2026-11-01            그날 이후 고쳐진 도움말 (--notices · --adguide · --tips 도 된다)
  node scripts/search.mjs --show <문서 id> [<문서 id> …]  전문. 번호 · 원문 주소 · 안내서 이름(powerlink) · 정리된 공지의 날짜(2026-11-09)도 된다
  node scripts/search.mjs --tree                       카테고리 트리 (도움말 · 등록 기준)

옵션: --limit N · --json`;

// ── 인자 ─────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = { limit: 0, cat: '', json: false, tree: false, show: [], menu: '', only: '', since: '', query: [] };
const die = (msg) => {
  console.error(`${msg}\n\n${USAGE}`);
  process.exit(2);
};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '-h' || a === '--help') {
    console.log(USAGE);
    process.exit(0);
  }
  if (a === '--show') {
    while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opt.show.push(...argv[++i].split(/[\s,]+/).filter(Boolean));
    if (!opt.show.length) die('--show 에는 문서 id 가 필요합니다. 여러 개를 한 번에 적어도 됩니다.');
  } else if (['--limit', '--cat', '--since', '--menu'].includes(a)) {
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) die(`${a} 에는 값이 필요합니다.`);
    if (a === '--limit') {
      opt.limit = Number(v);
      if (!Number.isInteger(opt.limit) || opt.limit < 1) die('--limit 은 1 이상의 정수입니다.');
    } else if (a === '--cat') opt.cat = v;
    else if (a === '--menu') opt.menu = v;
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) die('--since 는 YYYY-MM-DD 입니다.');
      opt.since = v;
    }
  } else if (a === '--json') opt.json = true;
  else if (a === '--tree') opt.tree = true;
  else if (['--notices', '--adguide', '--tips'].includes(a)) {
    if (opt.only && opt.only !== a.slice(2)) die('--notices · --adguide · --tips 는 하나만 고릅니다.');
    opt.only = a.slice(2);
  }
  else if (a.startsWith('--')) die(`알 수 없는 옵션: ${a}`);
  else opt.query.push(a);
}
const query = opt.query.join(' ').trim();
if (!query && !opt.cat && !opt.tree && !opt.show.length && !opt.menu && !opt.only && !opt.since) {
  console.log(USAGE);
  process.exit(0);
}

// ── 로딩 ─────────────────────────────────────────────────────────────────────
const raw = new Map(); // 파일 이름 → 원문 그대로 (--show 가 쓴다)
/**
 * 문서 묶음 하나를 읽는다. 저장소에는 문서마다 파일이 하나씩 있고, 앱에 올리는 zip 은 파일 수 제한 때문에
 * 여러 문서를 pack-NN.md 로 합쳐 둔다 (tools/build-packs.mjs) — 그때는 「<!-- file: … -->」 줄에서 나눈다
 */
async function loadDir(dir, re, make) {
  const read = (f) => readFile(path.join(REF, dir, f), 'utf8');
  const names = (await readdir(path.join(REF, dir)).catch(() => [])).sort();
  let files = await Promise.all(names.filter((f) => re.test(f)).map(async (f) => [f, await read(f)]));
  if (!files.length) {
    const packs = await Promise.all(names.filter((f) => /^pack-\d+\.md$/.test(f)).map(read));
    files = packs.flatMap((t) => t.split(/^<!-- file: (?=\S+ -->$)/m).slice(1).map((x) => [x.slice(0, x.indexOf(' -->')), x.slice(x.indexOf('\n') + 1)]));
  }
  for (const [f, body] of files) raw.set(f, body);
  return files.map(([f, body]) => make(f, body));
}
const text = (f) => readFile(path.join(REF, f), 'utf8').catch(() => '');
const [faq, notices, adguide, tips] = await Promise.all([
  loadDir('faq', /^faq-\d+\.md$/, faqDoc),
  loadDir('notices', /^notice-\d+\.md$/, noticeDoc),
  loadDir('adguide', /^(?:adguide|terms|policy)-\d+\.md$/, adguideDoc),
  loadDir('tips', /^tip-\d+\.md$/, tipDoc),
]);
if (!faq.length) {
  console.error(`원문이 없습니다: ${path.join(REF, 'faq')}\ntools/ 에서 재수집하세요:  cd tools && npm install && npm run refresh`);
  process.exit(1);
}
const updatesText = await text('UPDATES.md');
const updates = parseUpdates(updatesText); // ⚠ 표와 정리된 공지 항목
const removed = parseRemoved(await text('REMOVED.md')); // 사라진 도움말
const corpus = { faq, notices, adguide, tips, updates, removed };
const collected = JSON.parse((await text('COLLECTED.json')) || '{}');
const today = koreaDate(new Date());

// ── 출력 모양 ────────────────────────────────────────────────────────────────
/** 안내에 적는 명령 — 그대로 복사해 쓸 수 있게, 다른 폴더에서 불렀으면 절대 경로로 */
const self = path.relative(process.cwd(), fileURLToPath(import.meta.url));
const CMD = self.startsWith('..') ? `node "${fileURLToPath(import.meta.url)}"` : `node ${self}`;
const LANE = {
  faq: { name: '도움말', path: 'references/faq' },
  notices: { name: '공지', path: 'references/notices' },
  adguide: { name: '광고 등록 기준 · 약관 · 정책', path: 'references/adguide' },
  tips: { name: '광고 소식 & 팁', path: 'references/tips' },
};
const warned = (d) => updates.overrides.get(docId(d));
const dateOf = (d) => (d.kind === 'tip' ? `등록 ${d.registered}` : d.effective ? `시행 ${d.effective}` : `수정 ${d.updated}`);
const emit = (obj) => {
  console.log(JSON.stringify(obj, null, 2));
  process.exit(0);
};
/** --json 의 문서 하나. 있는 값만 싣는다 */
function out(d, score) {
  const o = { file: d.file, [d.kind === 'faq' ? 'seq' : 'id']: d.kind === 'faq' ? d.seq : d.id, title: d.title, category: d.category };
  if (d.kind === 'faq' || d.kind === 'tip') o.tags = d.tags;
  if (d.registered) o.registered = d.registered;
  if (d.kind !== 'tip') o.updated = d.updated;
  if (d.effective) o.effective = d.effective;
  o.source = d.source;
  if (d.kind !== 'tip') o.read_count = d.reads;
  if (d.pinned) o.pinned = true;
  if (warned(d)) o.notice_override = warned(d);
  if (score !== undefined) o.score = Number(score.toFixed(2));
  return o;
}
const noticeLine = (n) => `${n.registered}  ${docId(n)}  ${n.title}${n.category ? `  [${n.category}]` : ''}${n.updated && n.updated !== n.registered ? `  (수정 ${n.updated})` : ''}`;
const shortLine = (d) => (d.kind === 'notice' ? noticeLine(d) : `${docId(d)}  ${d.title}  [${d.category}] · ${dateOf(d)}`);

/** 원문을 네이버에서 받은 날. 오래됐으면 새로 받는 법을 함께 알린다 */
const STALE_DAYS = 7;
const oldest = Object.values(collected).sort()[0];
const age = oldest ? Math.round((Date.parse(today) - Date.parse(oldest)) / 864e5) : 0;
const asOf = oldest && `원문 수집일 ${oldest}${age > STALE_DAYS ? ` — ⚠ ${age}일 지났다. 그 뒤 바뀐 내용은 없을 수 있다고 답에 밝힌다. 새로 받기: 스킬(플러그인)을 최신 판으로 올리거나  cd tools && npm install && npm run update` : ''}`;

// ── --show ───────────────────────────────────────────────────────────────────
/** faq-0189 · 189 · notice-35979 · adguide-28 · terms-3 · policy-07 · tip-157 · 원문 주소 → [묶음, id] */
function parseShow(raw) {
  const s = raw.trim().replace(/\.md$/, '');
  const num = (re) => Number(re.exec(s)?.[1]);
  const find = (re, key, make) => (re.test(s) ? [key, make(num(re))] : null);
  const pad = (kind, n) => (x) => `${kind}-${String(x).padStart(n, '0')}`;
  return (
    find(/ads\.naver\.com\/help\/faq\/(\d+)/, 'faq', faqId) ??
    find(/ads\.naver\.com\/notice\/(\d+)/, 'notices', (x) => `notice-${x}`) ??
    find(/ads\.naver\.com\/adguide\/(\d+)/, 'adguide', pad('adguide', 4)) ??
    find(/ads\.naver\.com\/(?:sub\/)?insight\/adtips\/(\d+)/, 'tips', pad('tip', 4)) ??
    find(/^faq[- ]?(\d+)$/i, 'faq', faqId) ??
    find(/^(?:notice[- ]?|n)(\d+)$/i, 'notices', (x) => `notice-${x}`) ??
    find(/^adguide[- ]?(\d+)$/i, 'adguide', pad('adguide', 4)) ??
    find(/^terms[- ]?(\d+)$/i, 'adguide', pad('terms', 2)) ??
    find(/^policy[- ]?(\d+)$/i, 'adguide', pad('policy', 2)) ??
    find(/^tip[- ]?(\d+)$/i, 'tips', pad('tip', 4)) ??
    find(/^(\d+)$/, '', String)
  );
}
/** ⚠ 문서를 뒤집은 정리된 공지 항목 — ⚠ 표의 셋째 칸이 그 항목의 날짜로 시작한다 */
function entryFor(id) {
  const date = new RegExp(`^\\| ${id} \\|.*\\| (\\d{4}-\\d{2}-\\d{2})[^|]*\\|$`, 'm').exec(updatesText)?.[1];
  const same = updates.entries.filter((e) => e.from === date);
  return same.find((e) => e.body.includes(id)) ?? same[0];
}
/** 하나를 찾아 { id, text, doc?, json } 으로. 없으면 { id, missing } */
async function open(want) {
  const entries = updates.entries.filter((e) => e.heading.startsWith(want));
  if (/^\d{4}-\d{2}-\d{2}$/.test(want)) {
    if (!entries.length) return { id: want, missing: 'references/UPDATES.md 에 이 날짜의 항목이 없다' };
    return { id: want, text: entries.map(entryText).join('\n\n'), json: { kind: 'update', entries: entries.map(({ heading, body }) => ({ heading, body })) } };
  }
  const guide = /^(?:.*setup\/)?([a-z-]+)(?:\.md)?$/.exec(want)?.[1];
  const body = guide && (await text(`setup/${guide}.md`));
  if (body) return { id: guide, text: body, json: { kind: 'guide', id: guide, body } };

  const ref = parseShow(want);
  const bare = ref && !ref[0]; // 번호만 — 도움말, 없으면 공지
  const [key, id] = bare ? ['faq', faqId(ref[1])] : ref ?? [];
  const seq = key === 'faq' && Number(id.slice(4));
  const doc = key && (corpus[key].find((d) => docId(d) === id) ?? (bare && !removed.has(seq) ? notices.find((d) => d.id === seq) : undefined));
  if (doc) return { id: docId(doc), doc, text: raw.get(doc.file), json: { kind: doc.kind, ...out(doc), body: doc.body } };
  const r = seq && removed.get(seq);
  if (r) {
    return {
      id: faqId(seq),
      json: { kind: 'removed', ...r },
      text: `${faqId(seq)} 「${r.title}」 는 지금 네이버 도움말 목록에 없다 (${r.removed_on} 재수집에서 사라짐 확인).
카테고리(사라지기 전): ${r.category}
대신: ${r.note || '(아직 정리 안 됨 — search.mjs 로 같은 주제를 찾는다)'}

삭제 전 내용을 현재 기준처럼 안내하지 않는다. (references/REMOVED.md)`,
    };
  }
  const why = {
    notices: `references/notices/ 에는 최근 1년치만 있다. 원문: https://ads.naver.com/notice/${id?.slice(7)}`,
    adguide: `${collected.adguide ?? ''} 네이버 등록 기준 목록에 없다 — 내려갔거나 번호가 틀렸다. 같은 주제를 --adguide 로 찾는다`,
    tips: `${collected.tips ?? ''} 네이버 팁 목록에 없다 — 내려갔거나 번호가 틀렸다. 같은 주제를 --tips 로 찾는다`,
  }[key];
  return { id: want, missing: why ?? '' };
}
const entryText = (e) => `## ${e.heading}\n${e.body.trim()}`;

if (opt.show.length) {
  const items = await Promise.all([...new Set(opt.show)].map(open));
  for (const x of items) if (x.missing !== undefined) console.error(`없는 문서: ${x.id}${x.missing ? ` — ${x.missing}` : ''}`);
  const got = items.filter((x) => x.text);
  if (!got.length) process.exit(1);
  if (opt.json) emit(opt.show.length === 1 ? got[0].json : got.map((x) => x.json));

  // AI 도구는 긴 출력을 자른다(Claude Code 는 3만 자). 잘려서 못 읽는 것보다 나눠 읽게 하는 편이 낫다
  const LIMIT = 28_000;
  const told = new Set(), later = [], shown = [];
  let used = 0;
  for (const x of got) {
    let part = got.length > 1 ? `■ ${x.id}\n${x.text.trim()}` : x.text.trim();
    if (x.doc && warned(x.doc)) {
      part += `\n\n⚠ ${x.id} 는 그대로 인용하지 않는다: ${warned(x.doc)}`;
      const e = entryFor(x.id);
      if (e && !told.has(e.heading) && !opt.show.includes(e.from)) part += `\n\n[바뀐 내용 — references/UPDATES.md]\n${entryText(e)}`;
      if (e) told.add(e.heading);
    }
    if (shown.length && used + part.length > LIMIT) {
      later.push(x.id);
      continue;
    }
    used += part.length;
    shown.push(x);
    console.log(`${shown.length > 1 ? '\n────────────────────\n' : ''}${part}`);
  }
  if (later.length) console.log(`\n길어서 여기까지 냈다. 나머지:  ${CMD} --show ${later.join(' ')}`);
  // 다음에 쓸 것이 답이라, 답의 처음과 끝을 여기서 한 번 더 말한다
  const cited = shown.filter((x) => x.doc);
  if (cited.length) console.log(`\n출처 표기 (쓴 것만):\n${cited.map((x) => `  \`${x.id}\` (${dateOf(x.doc)}) ${x.doc.source}`).join('\n')}\n답의 첫 문장은 결론, 마지막은 출처다.`);
  process.exit(0);
}

// ── --menu ───────────────────────────────────────────────────────────────────
if (opt.menu) {
  const found = findScreens([...faq, ...tips, ...adguide, ...notices], opt.menu);
  const list = found.slice(0, opt.limit || 12);
  /** 원문 한 줄에서 그 이름 둘레만 */
  const around = ({ line, name }) => {
    const i = line.indexOf(name);
    if (i === -1 || line.length <= 180) return line.length <= 180 ? line : `${line.slice(0, 180)}…`;
    const from = Math.max(0, i - 80);
    return `${from ? '…' : ''}${line.slice(from, i + name.length + 90)}${i + name.length + 90 < line.length ? '…' : ''}`;
  };
  if (opt.json) emit({ menu: opt.menu, total: found.length, screens: list.map(({ name, path: isPath, old, split, docs }) => ({ name, kind: isPath ? 'path' : 'button', old_name: old, ...(split && { split: true }), docs: docs.slice(0, 5).map(({ d, on, line }) => ({ id: docId(d), title: d.title, on, source: d.source, line })) })) });
  if (!found.length) {
    console.log(`"${opt.menu}" — 원문에 이런 이름의 메뉴나 버튼이 없다.

공식 문서에서 확인되지 않은 화면이다. 있다고 말하지 않는다. 다르게 찾아 보려면:
  · 더 짧은 낱말로 — "제외 검색어 추가하기" 보다 "제외 검색어"
  · ${CMD} "<하려는 일>" 로 문서를 찾아 화면 설명을 읽는다`);
    process.exit(0);
  }
  const what = found[0].split ? '이 이름 그대로는 원문에 없다. 가까운 이름' : '원문에 적힌 화면 이름';
  console.log(`"${opt.menu}" — ${what} ${found.length}개${found.length > list.length ? ` 중 ${list.length}개` : ''}. 날짜는 그 문서가 마지막으로 고쳐진(공지 · 팁은 등록된) 날이다\n`);
  for (const [isPath, title] of [[true, '메뉴 경로'], [false, '버튼 · 탭']]) {
    const mine = list.filter((x) => x.path === isPath);
    if (!mine.length) continue;
    console.log(`■ ${title}`);
    for (const { name, old, docs } of mine) {
      console.log(`  [${name}]${old ? '  (옛 이름 — 광고주센터는 지금 네이버애즈다)' : ''}`);
      console.log(`      ${docs.slice(0, 3).map(({ d, on }) => `${docId(d)} (${on})`).join(' · ')}${docs.length > 3 ? ` 외 ${docs.length - 3}건` : ''}`);
      console.log(`      ${around(docs[0])}`);
    }
    console.log('');
  }
  console.log(`순서대로 안내하기 전에 그 문서를 읽는다:  ${CMD} --show ${docId(list[0].docs[0].d)}`);
  process.exit(0);
}

// ── --tree ───────────────────────────────────────────────────────────────────
if (opt.tree && !query) {
  const tree = (docs) => {
    const counts = new Map();
    for (const d of docs) counts.set(d.category, (counts.get(d.category) || 0) + 1);
    return counts;
  };
  const shown = [['faq', faq], ['adguide', adguide]].filter(([k, docs]) => docs.length && (!opt.only || opt.only === k));
  if (opt.json) emit({ total: faq.length, categories: Object.fromEntries(tree(faq)), adguide_total: adguide.length, adguide_categories: Object.fromEntries(tree(adguide)) });
  for (const [k, docs] of shown) {
    const counts = tree(docs);
    const roots = new Map();
    for (const [cat, n] of counts) {
      const [root, ...rest] = cat.split(' > ');
      if (!roots.has(root)) roots.set(root, { total: 0, subs: [] });
      const r = roots.get(root);
      r.total += n;
      r.subs.push([rest.join(' > '), n]);
    }
    console.log(`${LANE[k].name} — 문서 ${docs.length}건 / 카테고리 ${counts.size}개\n`);
    for (const [root, r] of roots) {
      console.log(`■ ${root}  (${r.total}건)`);
      for (const [sub, n] of r.subs) if (sub) console.log(`    ${sub}  (${n})`);
      console.log('');
    }
  }
  process.exit(0);
}

// ── 범위 좁히기 ──────────────────────────────────────────────────────────────
const lane = opt.only || 'faq';
if (!corpus[lane].length) {
  console.error(`${LANE[lane].name} 원문이 없습니다: ${LANE[lane].path}\ntools/ 에서 재수집하세요:  cd tools && npm install && npm run update`);
  process.exit(1);
}
const pool = narrowAds(corpus, { cat: opt.cat, since: opt.since });
if (opt.cat && !narrowAds(corpus, { cat: opt.cat })[lane === 'notices' ? 'faq' : lane].length) {
  console.error(`"${opt.cat}" 에 해당하는 카테고리가 없습니다. --tree 로 목록을 확인하세요.`);
  process.exit(1);
}
const scope = [opt.cat && `카테고리: ${opt.cat}`, opt.since && `${opt.since} 이후`].filter(Boolean).join(' · ');

// ── 질의 없는 목록 ───────────────────────────────────────────────────────────
if (!query) {
  const newest = opt.since || lane === 'notices' || lane === 'tips';
  const born = (d) => d.registered || d.updated;
  const list = [...pool[lane]]
    .sort((a, b) => (newest ? (lane === 'notices' ? b.registered.localeCompare(a.registered) || b.id - a.id : born(b).localeCompare(born(a))) : 0) || b.reads - a.reads)
    .slice(0, opt.limit || (lane === 'notices' ? 30 : 40));
  if (opt.json) emit({ cat: opt.cat, since: opt.since, total: pool[lane].length, [lane]: list.map((d) => out(d)) });
  console.log(`${LANE[lane].name}${scope ? ` (${scope})` : ''} — ${pool[lane].length}건 중 ${newest ? '최근' : '조회수'} 순 ${list.length}건\n`);
  for (const d of list) {
    if (d.kind === 'notice') console.log(`  ${noticeLine(d)}`);
    else {
      console.log(`  ${docId(d)}  ${d.title}`);
      console.log(`      ${d.category} · ${dateOf(d)}${d.reads ? ` · 조회 ${d.reads.toLocaleString()}` : ''}`);
    }
    if (warned(d)) console.log(`      ⚠ 공지로 바뀐 부분 있음 — references/UPDATES.md`);
  }
  if (lane === 'faq' && opt.since) {
    const others = [['notices', '--notices'], ['adguide', '--adguide'], ['tips', '--tips']].filter(([k]) => pool[k].length);
    if (others.length) console.log(`\n같은 기간 ${others.map(([k, flag]) => `${LANE[k].name} ${pool[k].length}건(${flag})`).join(' · ')}`);
  }
  if (list.length) console.log(`\n읽기 (여러 건을 한 번에 적어도 된다):  ${CMD} --show ${list.slice(0, 2).map(docId).join(' ')}`);
  process.exit(0);
}

// ── 검색 ─────────────────────────────────────────────────────────────────────
const found = searchAds(corpus, query, { limit: opt.limit, today, cat: opt.cat, since: opt.since, only: opt.only });
if (found.error) {
  console.error('검색어가 너무 짧습니다 (2글자 이상).');
  process.exit(1);
}

if (opt.json) {
  emit({
    query,
    cat: opt.cat,
    since: opt.since,
    collected,
    updates: found.updates.map(({ heading }) => ({ heading })),
    notices: found.notices.map((r) => out(r.d, r.score)),
    faq: found.results.map((r) => out(r.d, r.score)),
    faq_hits: found.total_hits,
    adguide: found.adguide.map((r) => out(r.d, r.score)),
    tips: found.tips.map((r) => out(r.d, r.score)),
    removed: found.removed.map(({ id, ...r }) => r),
  });
}

if (asOf) console.log(`${asOf}\n`);

if (found.updates.length) {
  console.log(`정리된 공지 (references/UPDATES.md) — 도움말 원문보다 이쪽이 최신이다\n`);
  for (const { heading } of found.updates) console.log(`  ▶ ${heading}`);
  console.log(`\n  읽기:  ${CMD} --show ${[...new Set(found.updates.map((e) => e.heading.slice(0, 10)))].join(' ')}\n`);
}

/** references/setup/ 의 상품별 안내서와 그 상품을 부르는 말. 좁은 이름이 먼저다 */
const GUIDES = [
  ['advoost-shopping', /(?:ADVoost|애드부스트)\s*쇼핑/i],
  ['smartstore-ads', /스마트스토어\s*광고/],
  ['powerlink', /파워링크|사이트\s*검색/],
  ['shopping-search', /쇼핑\s*검색|쇼핑\s*광고/],
  ['power-contents', /파워\s*[컨콘]텐츠|콘텐츠\s*검색/],
  ['brand-search', /브랜드\s*검색|신제품\s*검색/],
  ['place', /플레이스|매장/],
  ['display', /디스플레이|배너|ADVoost/i],
];
// 처음부터 만드는 일이면 문서 여러 건을 이어 붙이는 것보다 순서를 정리해 둔 안내서가 낫다
if (!opt.only && /세팅|셋팅|처음|시작하|만들|등록\s*방법|등록하/.test(query)) {
  const guide = GUIDES.find(([, re]) => re.test(query))?.[0];
  console.log(`처음부터 세팅하는 일이면 안내서를 먼저 읽는다:  ${CMD} --show start ${guide ?? '<상품 안내서>'}\n`);
}

const readHint = (rows) => `원문 읽기 (여러 건을 한 번에):  ${CMD} --show ${rows.length ? rows.slice(0, 2).map((r) => docId(r.d)).join(' ') : '<문서 id>'}`;
/** 순위 목록 — 문서마다 제목 · 분류 · 날짜 · 걸린 부분 */
function ranked(rows, k, total) {
  console.log(`"${query}"${scope ? ` (${scope})` : ''} — ${LANE[k].name} ${total}건 중 상위 ${rows.length}건\n`);
  rows.forEach(({ d, hits }, i) => {
    console.log(`${String(i + 1).padStart(2)}. ${docId(d)}  ${d.title}`);
    console.log(`      ${d.category} · ${d.kind === 'notice' ? `등록 ${d.registered} · ` : ''}${dateOf(d)}${d.reads ? ` · 조회 ${d.reads.toLocaleString()}` : ''}`);
    if (d.tags.length) console.log(`      태그: ${d.tags.join('·')}`);
    const s = snippet(d, hits, found.idf[k]);
    if (s) console.log(`      ${s}`);
    if (warned(d)) console.log(`      ⚠ 그대로 인용하지 말 것: ${warned(d)}`);
    console.log('');
  });
}

if (opt.only) {
  const [rows, total] = { notices: [found.notices, found.notice_hits], adguide: [found.adguide, found.adguide_hits], tips: [found.tips, found.tip_hits] }[opt.only];
  if (rows.length) ranked(rows, opt.only, total);
  else console.log(`"${query}" — 걸리는 ${LANE[opt.only].name} 문서가 없습니다.${opt.only === 'notices' ? ' 공지는 최근 1년치만 있다 (references/NOTICES.md).' : ' 더 짧은 낱말로 찾거나 --tree 로 분류를 훑는다.'}`);
  if (rows.length) console.log(readHint(rows));
  process.exit(0);
}

if (found.notices.length) {
  console.log(`관련 공지 원문 (references/notices/) — 시행일이 도움말 수정일보다 늦으면 공지가 맞다\n`);
  for (const { d } of found.notices) console.log(`  ▶ ${noticeLine(d)}`);
  console.log('');
}

if (!found.results.length) {
  console.log(`"${query}" — 걸리는 도움말이 없습니다.

다르게 시도해 보세요:
  · 상품명을 넣는다 — 파워링크 / 쇼핑검색 / 파워컨텐츠 / 브랜드검색 / 플레이스 / 디스플레이광고 / ADVoost
  · 더 짧은 낱말로 — "입찰가 어떻게 정하나요" 보다 "입찰가"
  · ${CMD} --tree 로 카테고리를 훑고 --cat 으로 좁힌다
  · 새 기능·바뀐 정책이면 공지에 먼저 나온다 — --notices
  · 등록해도 되는지 · 문구 · 규격이면 등록 기준에 있다 — --adguide
`);
} else ranked(found.results, 'faq', found.total_hits);

if (found.adguide.length) {
  console.log(`광고 등록 기준 (references/adguide/) — 되는지 · 안 되는지, 문구 · 규격은 이쪽이 근거다. 기준은 상품마다 다르니 [상품] 을 본다\n`);
  for (const { d } of found.adguide) console.log(`  ▶ ${shortLine(d)}${warned(d) ? `\n      ⚠ ${warned(d)}` : ''}`);
  console.log('');
} else if (found.adguide_hits) {
  console.log(`되는지 · 안 되는지, 문구 · 규격 · 반려를 묻는 것이면 등록 기준에서 따로 찾는다:  ${CMD} "${query}" --adguide\n`);
}
if (found.tips.length) {
  console.log(`광고 소식 & 팁 (references/tips/) — 등록 순서와 요령. 수정일이 없는 글이라 금액 · 조건은 도움말로 확인한다\n`);
  for (const { d } of found.tips) console.log(`  ▶ ${shortLine(d)}${warned(d) ? `\n      ⚠ ${warned(d)}` : ''}`);
  console.log('');
}

if (found.removed.length) {
  console.log(`사라진 도움말 — 옛 글에서 이 번호를 봤다면 지금은 없다 (references/REMOVED.md)`);
  for (const r of found.removed) console.log(`  ${r.id} 「${r.title}」 ${r.removed_on} 사라짐 → ${r.note || '대체 문서 정리 안 됨'}`);
  console.log('');
}

console.log(readHint(found.results));
