#!/usr/bin/env node
/**
 * search.mjs — references/ 의 네이버애즈 도움말(FAQ)과 공지 원문에서 관련 문서를 찾는다.
 *
 * 왜 필요한가: FAQ 가 1천 건이 넘어 SKILL.md 에 "이 질문이면 이 파일" 라우팅 표를 넣을 수 없다.
 * 목차(references/INDEX.md)도 200KB 가 넘어 통째로 읽으면 컨텍스트만 태운다.
 * 그래서 질문 → 문서 3~5개로 좁히는 일을 이 스크립트가 대신한다.
 *
 * 읽는 것
 *   references/faq/faq-NNNN.md          도움말 원문 — "지금 어떻게 동작하나"
 *   references/notices/notice-NNNNN.md  공지 원문 — "무엇이 언제부터 바뀌나" (도움말보다 먼저 바뀐다)
 *   references/UPDATES.md               공지 중 도움말을 뒤집는 것만 골라 정리한 것 — 걸리면 맨 위, 해당 FAQ 에 ⚠
 *   references/REMOVED.md               목록에서 사라진 FAQ — --show 로 옛 번호를 물으면 「지금은 없다 · 대신 볼 문서」
 *
 * 의존성 없음, Node 18+. 어느 디렉터리에서 실행해도 된다.
 *
 *   node scripts/search.mjs "파워링크 노출 순위"
 *   node scripts/search.mjs "입찰" --cat "쇼핑검색"            카테고리 안에서만
 *   node scripts/search.mjs --cat "광고 검토"                  질의 없이 카테고리 훑기 (조회수 순)
 *   node scripts/search.mjs "클릭 기대지수" --notices          공지에서만
 *   node scripts/search.mjs --notices --since 2026-11-01       그날 이후 공지 목록 (최신순)
 *   node scripts/search.mjs --since 2026-11-01                 그날 이후 고쳐진 FAQ 목록 (최신순)
 *   node scripts/search.mjs --show 189                         FAQ 전문 (사라진 번호면 묘비)
 *   node scripts/search.mjs --show notice-35979                공지 전문
 *   node scripts/search.mjs --tree                             카테고리 트리
 *   node scripts/search.mjs "환불" --json                      기계 판독용 (객체 하나)
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, '..', 'references');
const FAQ_DIR = path.join(REF, 'faq');
const NOTICE_DIR = path.join(REF, 'notices');
const UPDATES_FILE = path.join(REF, 'UPDATES.md');
const REMOVED_FILE = path.join(REF, 'REMOVED.md');

const USAGE = `사용법:
  node scripts/search.mjs "<질문이나 키워드>"          FAQ 랭킹 + 관련 공지 + 정리된 공지(UPDATES.md)
  node scripts/search.mjs "<질의>" --cat "<카테고리 일부>"
  node scripts/search.mjs --cat "<카테고리 일부>"       해당 카테고리 FAQ 나열 (조회수 순)
  node scripts/search.mjs "<질의>" --notices            공지에서만 검색
  node scripts/search.mjs --notices [--since 날짜]      공지 목록 (최신순)
  node scripts/search.mjs --since 2026-11-01            그날 이후 고쳐진 FAQ (최신순)
  node scripts/search.mjs --show <번호|faq-번호|notice-번호>
  node scripts/search.mjs --tree                       카테고리 트리

옵션: --limit N · --json`;

// ── 인자 ─────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = { limit: 0, cat: '', json: false, tree: false, show: '', notices: false, since: '', query: [] };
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
  if (['--limit', '--cat', '--show', '--since'].includes(a)) {
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) die(`${a} 에는 값이 필요합니다.`);
    if (a === '--limit') {
      opt.limit = Number(v);
      if (!Number.isInteger(opt.limit) || opt.limit < 1) die('--limit 은 1 이상의 정수입니다.');
    } else if (a === '--cat') opt.cat = v;
    else if (a === '--show') opt.show = v;
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) die('--since 는 YYYY-MM-DD 입니다.');
      opt.since = v;
    }
  } else if (a === '--json') opt.json = true;
  else if (a === '--tree') opt.tree = true;
  else if (a === '--notices') opt.notices = true;
  else if (a.startsWith('--')) die(`알 수 없는 옵션: ${a}`);
  else opt.query.push(a);
}
const query = opt.query.join(' ').trim();
if (!query && !opt.cat && !opt.tree && !opt.show && !opt.notices && !opt.since) {
  console.log(USAGE);
  process.exit(0);
}

// ── 로딩 ─────────────────────────────────────────────────────────────────────
/** front matter 값은 수집기가 JSON 으로 쓴다 (문자열·배열은 JSON, 숫자·불리언은 그대로). */
function parseDoc(src) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  const fm = {};
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = /^([a-z_]+): (.*)$/.exec(line);
      if (!kv) continue;
      const raw = kv[2].trim();
      try {
        fm[kv[1]] = /^["[\d]|^(true|false)$/.test(raw) ? JSON.parse(raw) : raw;
      } catch {
        fm[kv[1]] = raw;
      }
    }
  }
  return { fm, body: m ? src.slice(m[0].length) : src };
}

async function loadDir(dir, re) {
  let files;
  try {
    files = (await readdir(dir)).filter((f) => re.test(f)).sort();
  } catch {
    return null;
  }
  return Promise.all(files.map(async (file) => ({ file, ...parseDoc(await readFile(path.join(dir, file), 'utf8')) })));
}

const faqRaw = await loadDir(FAQ_DIR, /^faq-\d+\.md$/);
if (!faqRaw?.length) {
  console.error(`원문이 없습니다: ${FAQ_DIR}\ntools/ 에서 재수집하세요:  cd tools && npm install && npm run refresh`);
  process.exit(1);
}
const docs = faqRaw.map(({ file, fm, body }) => ({
  kind: 'faq',
  file,
  seq: Number(fm.faq_seq) || Number(file.slice(4, -3)),
  title: String(fm.title || file),
  category: String(fm.category || '(미분류)'),
  tags: Array.isArray(fm.tags) ? fm.tags : [],
  updated: String(fm.updated || ''),
  source: String(fm.source || ''),
  reads: Number(fm.read_count) || 0,
  body,
}));
const notices = ((await loadDir(NOTICE_DIR, /^notice-\d+\.md$/)) || []).map(({ file, fm, body }) => ({
  kind: 'notice',
  file,
  id: Number(fm.notice_id) || Number(file.slice(7, -3)),
  title: String(fm.title || file),
  category: String(fm.category || ''),
  tags: [],
  registered: String(fm.registered || ''),
  updated: String(fm.updated || fm.registered || ''),
  source: String(fm.source || ''),
  reads: Number(fm.read_count) || 0,
  pinned: fm.pinned === true,
  body,
}));
for (const d of [...docs, ...notices]) {
  d.lcTitle = d.title.toLowerCase();
  d.lcCat = d.category.toLowerCase();
  d.lcTags = d.tags.join(' ').toLowerCase();
  d.lcBody = d.body.toLowerCase();
}

// UPDATES.md — "| faq-NNNN | 바뀐 내용 | ..." 표 행 → ⚠, "## YYYY-MM-DD · 제목" 섹션 → 걸리면 맨 위
async function loadUpdates() {
  const out = { overrides: new Map(), entries: [] };
  const src = await readFile(UPDATES_FILE, 'utf8').catch(() => '');
  for (const m of src.matchAll(/^\|\s*faq-(\d+)\s*\|\s*(.+?)\s*\|/gm)) out.overrides.set(Number(m[1]), m[2]);
  for (const p of src.split(/^## /m).slice(1)) {
    const nl = p.indexOf('\n');
    const heading = p.slice(0, nl).trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(heading)) continue; // 표·출처 섹션은 제외
    const body = p.slice(nl + 1).split(/^---$/m)[0];
    out.entries.push({ heading, body, lc: (heading + '\n' + body).toLowerCase() });
  }
  return out;
}
const updates = await loadUpdates();

// REMOVED.md — | faq-NNNN | 제목 | 카테고리 | 사라짐 확인 | 대체·비고 |
const removed = new Map();
for (const m of (await readFile(REMOVED_FILE, 'utf8').catch(() => '')).matchAll(
  /^\| faq-(\d+) \| (.*?) \| (.*?) \| (\d{4}-\d{2}-\d{2}) \| (.*?) \|$/gm
)) {
  removed.set(Number(m[1]), { seq: Number(m[1]), title: m[2].replace(/\\\|/g, '|'), category: m[3], removed_on: m[4], note: m[5] });
}

// ── 출력 모양 ────────────────────────────────────────────────────────────────
const pad4 = (n) => String(n).padStart(4, '0');
function faqOut(d, score) {
  const o = { file: d.file, seq: d.seq, title: d.title, category: d.category, tags: d.tags, updated: d.updated, source: d.source, read_count: d.reads };
  if (updates.overrides.has(d.seq)) o.notice_override = updates.overrides.get(d.seq);
  if (score !== undefined) o.score = Number(score.toFixed(2));
  return o;
}
function noticeOut(n, score) {
  const o = { file: n.file, id: n.id, title: n.title, category: n.category, registered: n.registered, updated: n.updated, source: n.source, read_count: n.reads };
  if (n.pinned) o.pinned = true;
  if (score !== undefined) o.score = Number(score.toFixed(2));
  return o;
}
const emit = (obj) => {
  console.log(JSON.stringify(obj, null, 2));
  process.exit(0);
};
const noticeLine = (n) => `${n.registered}  ${n.file.replace(/\.md$/, '')}  ${n.title}${n.category ? `  [${n.category}]` : ''}${n.updated && n.updated !== n.registered ? `  (수정 ${n.updated})` : ''}`;

// ── --show ───────────────────────────────────────────────────────────────────
if (opt.show) {
  const s = opt.show.trim().replace(/\.md$/, '');
  const nm = /^(?:notice-?|n)(\d+)$/i.exec(s);
  const fm = /^(?:faq-?)?(\d+)$/i.exec(s);
  const showNotice = async (n) => {
    if (opt.json) emit({ kind: 'notice', ...noticeOut(n), body: n.body });
    console.log(await readFile(path.join(NOTICE_DIR, n.file), 'utf8'));
    process.exit(0);
  };
  if (nm) {
    const n = notices.find((x) => x.id === Number(nm[1]));
    if (n) await showNotice(n);
    console.error(`없는 공지: ${opt.show} — references/notices/ 에는 최근 1년치만 있다. 원문: https://ads.naver.com/notice/${nm[1]}`);
    process.exit(1);
  }
  if (fm) {
    const seq = Number(fm[1]);
    const d = docs.find((x) => x.seq === seq);
    if (d) {
      if (opt.json) emit({ kind: 'faq', ...faqOut(d), body: d.body });
      console.log(await readFile(path.join(FAQ_DIR, d.file), 'utf8'));
      if (updates.overrides.has(d.seq)) console.log(`\n⚠ 이 문서는 이후 공지로 바뀐 부분이 있다 (references/UPDATES.md):\n  ${updates.overrides.get(d.seq)}`);
      process.exit(0);
    }
    const r = removed.get(seq);
    if (r) {
      if (opt.json) emit({ kind: 'removed', ...r });
      console.log(`faq-${pad4(seq)} 「${r.title}」 는 지금 네이버 도움말 목록에 없다 (${r.removed_on} 재수집에서 사라짐 확인).
카테고리(사라지기 전): ${r.category}
대신: ${r.note || '(아직 정리 안 됨 — search.mjs 로 같은 주제를 찾는다)'}

삭제 전 내용을 현재 기준처럼 안내하지 않는다. (references/REMOVED.md)`);
      process.exit(0);
    }
    const n = notices.find((x) => x.id === seq);
    if (n) await showNotice(n);
  }
  console.error(`없는 문서: ${opt.show}`);
  process.exit(1);
}

// ── --tree ───────────────────────────────────────────────────────────────────
if (opt.tree && !query) {
  const counts = new Map();
  for (const d of docs) counts.set(d.category, (counts.get(d.category) || 0) + 1);
  const roots = new Map();
  for (const [cat, n] of counts) {
    const root = cat.split(' > ')[0];
    if (!roots.has(root)) roots.set(root, { total: 0, subs: [] });
    const r = roots.get(root);
    r.total += n;
    r.subs.push([cat.split(' > ').slice(1).join(' > '), n]);
  }
  if (opt.json) emit({ total: docs.length, categories: Object.fromEntries(counts) });
  console.log(`카테고리 트리 — 문서 ${docs.length}건 / 카테고리 ${counts.size}개\n`);
  for (const [root, r] of roots) {
    console.log(`■ ${root}  (${r.total}건)`);
    for (const [sub, n] of r.subs) if (sub) console.log(`    ${sub}  (${n})`);
    console.log('');
  }
  process.exit(0);
}

// ── 범위 좁히기 ──────────────────────────────────────────────────────────────
let faqPool = docs;
if (opt.cat) {
  const c = opt.cat.toLowerCase();
  faqPool = faqPool.filter((d) => d.lcCat.includes(c));
  if (!faqPool.length) {
    console.error(`"${opt.cat}" 에 해당하는 카테고리가 없습니다. --tree 로 목록을 확인하세요.`);
    process.exit(1);
  }
}
let noticePool = notices;
if (opt.since) {
  faqPool = faqPool.filter((d) => d.updated >= opt.since);
  noticePool = noticePool.filter((n) => n.registered >= opt.since || n.updated >= opt.since);
}
if (opt.notices && !notices.length) {
  console.error(`공지 원문이 없습니다: ${NOTICE_DIR}\ntools/ 에서 재수집하세요:  cd tools && npm run refresh:notices`);
  process.exit(1);
}

// ── 질의 없는 목록 ───────────────────────────────────────────────────────────
if (!query) {
  if (opt.notices) {
    const list = [...noticePool].sort((a, b) => b.registered.localeCompare(a.registered) || b.id - a.id).slice(0, opt.limit || 30);
    if (opt.json) emit({ since: opt.since, total: noticePool.length, notices: list.map((n) => noticeOut(n)) });
    console.log(`공지${opt.since ? ` — ${opt.since} 이후 등록·수정` : ''} ${noticePool.length}건 중 최신 ${list.length}건\n`);
    for (const n of list) console.log(`  ${noticeLine(n)}`);
    console.log(`\n읽기:  references/notices/<파일명>.md   또는  node scripts/search.mjs --show notice-<번호>`);
    process.exit(0);
  }
  const bySince = Boolean(opt.since);
  const list = [...faqPool]
    .sort((a, b) => (bySince ? b.updated.localeCompare(a.updated) : 0) || b.reads - a.reads)
    .slice(0, opt.limit || 40);
  if (opt.json) emit({ cat: opt.cat, since: opt.since, total: faqPool.length, faq: list.map((d) => faqOut(d)) });
  const scope = [opt.cat && `카테고리 "${opt.cat}"`, bySince && `${opt.since} 이후 수정`].filter(Boolean).join(' · ');
  console.log(`${scope} — FAQ ${faqPool.length}건 중 ${bySince ? '최근 수정' : '조회수'} 상위 ${list.length}건\n`);
  for (const d of list) {
    console.log(`  ${d.file}  ${d.title}`);
    console.log(`      ${d.category} · 수정 ${d.updated} · 조회 ${d.reads.toLocaleString()}`);
    if (updates.overrides.has(d.seq)) console.log(`      ⚠ 공지로 바뀐 부분 있음 — references/UPDATES.md`);
  }
  if (bySince && noticePool.length) console.log(`\n같은 기간 공지 ${noticePool.length}건 — node scripts/search.mjs --notices --since ${opt.since}`);
  process.exit(0);
}

// ── 검색 ─────────────────────────────────────────────────────────────────────
//
// 한국어는 띄어쓰기로 형태소가 갈리지 않아서 토크나이저 없이는 정확히 못 자른다.
// 대신 (1) 부분 문자열 매칭 — 한국어 합성어는 붙여 쓰므로 "입찰가"가 "입찰가변경"에 걸린다
//      (2) 조사 1글자 절삭 — "광고가" → "광고"
//      (3) IDF 가중 — 거의 모든 문서에 있는 말("네이버", "광고")은 자동으로 가중치가 0에 수렴한다.
//          불용어 목록을 손으로 관리하지 않아도 되고, 문서 집합이 바뀌면 알아서 따라간다.

const JOSA = /[은는이가을를의에도로과와만도]$/;
const terms = query
  .toLowerCase()
  .split(/[\s,./?!"'()[\]{}·]+/)
  .filter((t) => t.length >= 2);
if (!terms.length) {
  console.error('검색어가 너무 짧습니다 (2글자 이상).');
  process.exit(1);
}
const lcQuery = query.toLowerCase();
const W_TITLE = 6, W_TAG = 4, W_CAT = 2, W_BODY = 1;

function countIn(hay, needle) {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

/** 한 문서 집합 안에서 IDF 를 재고 랭킹한다. FAQ 와 공지는 말의 분포가 달라 따로 잰다. */
function makeRanker(pool) {
  const cache = new Map();
  const idf = (form) => {
    if (cache.has(form)) return cache.get(form);
    let df = 0;
    for (const d of pool) if (d.lcTitle.includes(form) || d.lcTags.includes(form) || d.lcCat.includes(form) || d.lcBody.includes(form)) df++;
    const v = df === 0 ? 0 : Math.log(pool.length / df); // 없으면 0, 전 문서에 있으면 0 에 수렴
    cache.set(form, v);
    return v;
  };
  const scoreTerm = (d, form) => {
    const w = idf(form);
    if (w === 0) return [0, false];
    let s = 0;
    const inTitle = d.lcTitle.includes(form);
    if (inTitle) s += W_TITLE;
    if (d.lcTags.includes(form)) s += W_TAG;
    if (d.lcCat.includes(form)) s += W_CAT;
    const bc = countIn(d.lcBody, form);
    if (bc) s += W_BODY * Math.min(bc, 3);
    return [s * w, inTitle];
  };
  const rank = (tieBreak) => {
    const out = [];
    for (const d of pool) {
      let score = 0, matched = 0, titleHits = 0;
      const hits = [];
      for (const t of terms) {
        // 원형과 조사 절삭형 중 점수가 높은 쪽만 센다 (중복 가산 방지)
        let [best, inTitle] = scoreTerm(d, t);
        let bestForm = t;
        if (t.length >= 3 && JOSA.test(t)) {
          const trimmed = t.slice(0, -1);
          const [s2, t2] = scoreTerm(d, trimmed);
          if (s2 * 0.6 > best) [best, inTitle, bestForm] = [s2 * 0.6, t2, trimmed];
        }
        if (best > 0) {
          matched++;
          hits.push(bestForm);
          if (inTitle) titleHits++;
        }
        score += best;
      }
      if (!score) continue;
      if (d.lcTitle.includes(lcQuery)) score *= 1.8; // 질의 전체가 제목에 그대로 있으면 확실한 정답이다
      if (terms.length > 1) score *= 1 + 0.35 * (matched - 1); // 여러 단어가 동시에 걸린 문서를 우대
      score += tieBreak(d);
      out.push({ d, score, hits, matched, titleHits });
    }
    return out.sort((a, b) => b.score - a.score);
  };
  return { idf, rank };
}

// FAQ 조회수는 "실제 광고주가 많이 겪는 문제"라는 약한 신호다. 동점 정리용으로만 쓴다.
const faqRanker = makeRanker(faqPool);
const faqScored = opt.notices ? [] : faqRanker.rank((d) => Math.log10(d.reads + 10) * 0.15);
const faqTop = faqScored.slice(0, opt.limit || 8);

// 공지: 동점이면 최근 것. 기본 검색에서는 제목에 한 낱말 이상 걸리고, 질의 낱말이 (3개 이하면) 전부 ·
// (4개 이상이면) 60% 이상 걸린 것만 3건까지 — 본문 한 귀퉁이에 낱말이 스친 공지까지 올리면 FAQ 답을 가린다.
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const ageDays = (d) => Math.max(0, (Date.parse(today) - Date.parse(d)) / 864e5) || 0;
const noticeRanker = makeRanker(noticePool);
const noticeScored = noticePool.length ? noticeRanker.rank((n) => 0.3 * Math.max(0, 1 - ageDays(n.registered) / 365)) : [];
const noticeTop = opt.notices
  ? noticeScored.slice(0, opt.limit || 8)
  : noticeScored.filter((r) => r.titleHits >= 1 && r.matched >= (terms.length <= 3 ? terms.length : Math.ceil(terms.length * 0.6))).slice(0, 3);

// UPDATES.md 항목 — FAQ 전체 기준 IDF. FAQ 에 한 번도 안 나오는 말은 공지에만 있는 새 개념이라 가중치를 최대로 준다.
const gCache = new Map();
function globalWeight(form) {
  if (gCache.has(form)) return gCache.get(form);
  let df = 0;
  for (const d of docs) if (d.lcTitle.includes(form) || d.lcTags.includes(form) || d.lcBody.includes(form)) df++;
  const v = Math.log(docs.length / Math.max(df, 1));
  gCache.set(form, v);
  return v;
}
const UPDATE_MIN = 3; // "파워링크"·"순위"처럼 흔한 말 몇 개로는 안 걸리고, 드문 말 하나나 제목 일치면 걸리는 정도
const updateHits = updates.entries
  .map((e) => {
    const lcHead = e.heading.toLowerCase();
    const w = (f) => (e.lc.includes(f) ? globalWeight(f) * (lcHead.includes(f) ? 2 : 1) : 0); // 제목의 말은 두 배
    let s = 0;
    for (const t of terms) {
      let best = w(t);
      if (t.length >= 3 && JOSA.test(t)) best = Math.max(best, w(t.slice(0, -1)) * 0.6);
      s += best;
    }
    return { e, s };
  })
  .filter((x) => x.s >= UPDATE_MIN)
  .sort((a, b) => b.s - a.s)
  .slice(0, 3);

// 사라진 문서 — 질의의 낱말이 전부 옛 제목에 있으면 알려 준다 (옛 글을 보고 온 사용자)
const removedHits =
  terms.length >= 2 && !opt.notices
    ? [...removed.values()]
        .filter((r) => terms.every((t) => r.title.toLowerCase().includes(t) || (t.length >= 3 && JOSA.test(t) && r.title.toLowerCase().includes(t.slice(0, -1)))))
        .slice(0, 2)
    : [];

if (opt.json) {
  emit({
    query,
    cat: opt.cat,
    since: opt.since,
    updates: updateHits.map(({ e }) => ({ heading: e.heading })),
    notices: noticeTop.map((r) => noticeOut(r.d, r.score)),
    faq: faqTop.map((r) => faqOut(r.d, r.score)),
    faq_hits: faqScored.length,
    removed: removedHits,
  });
}

// 매치 주변 발췌
function snippet(d, hits, idf) {
  const raw = d.body.replace(/\s+/g, ' ');
  const lcRaw = raw.toLowerCase();
  for (const f of [...hits].sort((a, b) => idf(b) - idf(a))) {
    const j = lcRaw.indexOf(f);
    if (j === -1) continue;
    const from = Math.max(0, j - 55);
    const to = Math.min(raw.length, j + f.length + 75);
    return (from > 0 ? '…' : '') + raw.slice(from, j) + '「' + raw.slice(j, j + f.length) + '」' + raw.slice(j + f.length, to) + (to < raw.length ? '…' : '');
  }
  return '';
}

const scope = [opt.cat && `카테고리: ${opt.cat}`, opt.since && `${opt.since} 이후`].filter(Boolean).join(' · ');

if (updateHits.length) {
  console.log(`정리된 공지 (references/UPDATES.md) — 도움말 원문보다 이쪽이 최신이다\n`);
  for (const { e } of updateHits) console.log(`  ▶ ${e.heading}`);
  console.log(`\n  읽기: references/UPDATES.md 의 해당 "## " 항목\n`);
}

if (noticeTop.length) {
  console.log(
    opt.notices
      ? `"${query}"${scope ? ` (${scope})` : ''} — 공지 ${noticeScored.length}건 중 상위 ${noticeTop.length}건\n`
      : `관련 공지 원문 (references/notices/) — 시행일이 도움말 수정일보다 늦으면 공지가 맞다\n`
  );
  for (const r of noticeTop) {
    console.log(`  ▶ ${noticeLine(r.d)}`);
    if (opt.notices) {
      const s = snippet(r.d, r.hits, noticeRanker.idf);
      if (s) console.log(`      ${s}`);
    }
  }
  console.log('');
}

if (opt.notices) {
  if (!noticeTop.length) console.log(`"${query}" — 걸리는 공지가 없습니다. 공지는 최근 1년치만 있다 (references/NOTICES.md).`);
  else console.log(`읽기:  references/notices/<파일명>.md   또는  node scripts/search.mjs --show notice-<번호>`);
  process.exit(0);
}

if (!faqTop.length) {
  console.log(`"${query}" — 걸리는 도움말이 없습니다.

다르게 시도해 보세요:
  · 상품명을 넣는다 — 파워링크 / 쇼핑검색 / 파워컨텐츠 / 브랜드검색 / 플레이스 / 디스플레이광고 / ADVoost
  · 더 짧은 낱말로 — "입찰가 어떻게 정하나요" 보다 "입찰가"
  · node scripts/search.mjs --tree 로 카테고리를 훑고 --cat 으로 좁힌다
  · 새 기능·바뀐 정책이면 공지에 먼저 나온다 — --notices`);
} else {
  console.log(`"${query}"${scope ? ` (${scope})` : ''} — 도움말 ${faqScored.length}건 중 상위 ${faqTop.length}건\n`);
  faqTop.forEach((r, i) => {
    const d = r.d;
    console.log(`${String(i + 1).padStart(2)}. ${d.file}  ${d.title}`);
    console.log(`      ${d.category} · 수정 ${d.updated} · 조회 ${d.reads.toLocaleString()}`);
    if (d.tags.length) console.log(`      태그: ${d.tags.join('·')}`);
    const s = snippet(d, r.hits, faqRanker.idf);
    if (s) console.log(`      ${s}`);
    if (updates.overrides.has(d.seq)) console.log(`      ⚠ 이후 공지로 바뀜: ${updates.overrides.get(d.seq)}`);
    console.log('');
  });
}

if (removedHits.length) {
  console.log(`사라진 도움말 — 옛 글에서 이 번호를 봤다면 지금은 없다 (references/REMOVED.md)`);
  for (const r of removedHits) console.log(`  faq-${pad4(r.seq)} 「${r.title}」 ${r.removed_on} 사라짐 → ${r.note || '대체 문서 정리 안 됨'}`);
  console.log('');
}

console.log(`원문 읽기:  references/faq/<파일명>   또는  node scripts/search.mjs --show <번호>`);
