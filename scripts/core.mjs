/**
 * core.mjs — 네이버 공식문서 검색의 공용 부품. 파일 · 네트워크 · 시계를 모르는 순수 함수만 둔다.
 *
 * 스킬의 search.mjs, 검색 측정, MCP 서버가 모두 이 파일을 쓴다 — 같은 질문에는 어디서든 같은 근거가 나와야 한다.
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/core/core.mjs
 *   사본  naver-ads-expert 리포의 scripts/core.mjs
 * 바이트 동일하게 유지한다. 고치면 검색 결과가 같은지(또는 의도한 만큼만 다른지) 골드셋으로 다시 잰다.
 */

/* ── 날짜 ─────────────────────────────────────────────────────────────────── */

/** 네이버가 쓰는 날짜는 한국 시간이다. UTC 로 찍으면 자정~오전 9시 사이에 하루가 어긋난다. */
export const koreaDate = (date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(date);

/** 공지의 시행일 상태. to 가 없으면 끝나는 날이 정해지지 않은 변경이다. */
export const changeStatus = ({ from, to }, today) => (today < from ? 'upcoming' : to && today > to ? 'ended' : 'in_effect');

const ageDays = (d, today) => Math.max(0, (Date.parse(today) - Date.parse(d)) / 864e5) || 0;

/* ── 원문 읽기 ────────────────────────────────────────────────────────────── */

/** front matter 값은 수집기가 JSON 으로 쓴다 (문자열·배열은 JSON, 숫자·불리언은 그대로). */
export function parseDoc(src) {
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

/** 검색에 쓰는 소문자 사본. 묶음에는 싣지 않고 올릴 때 만든다. */
export function prepare(d) {
  d.lcTitle = d.title.toLowerCase();
  d.lcCat = d.category.toLowerCase();
  d.lcTags = d.tags.join(' ').toLowerCase();
  d.lcBody = d.body.toLowerCase();
  return d;
}

export function faqDoc(file, src) {
  const { fm, body } = parseDoc(src);
  return prepare({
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
  });
}

export function noticeDoc(file, src) {
  const { fm, body } = parseDoc(src);
  return prepare({
    kind: 'notice',
    file,
    id: Number(fm.notice_id) || Number(file.slice(7, -3)),
    title: String(fm.title || file),
    category: String(fm.category || '').replace('(미분류)', ''), // 네이버가 분류를 비워 보낸 공지가 많다
    tags: [],
    registered: String(fm.registered || ''),
    updated: String(fm.updated || fm.registered || ''),
    source: String(fm.source || ''),
    reads: Number(fm.read_count) || 0,
    pinned: fm.pinned === true,
    body,
  });
}

/** 광고 등록 기준(adguide-NNNN)과 약관 · 운영정책의 조(terms-NN · policy-NN). 파일 이름이 곧 id 다 */
export function adguideDoc(file, src) {
  const { fm, body } = parseDoc(src);
  return prepare({
    kind: 'adguide',
    file,
    id: file.slice(0, -3),
    title: String(fm.title || file),
    category: String(fm.category || ''),
    tags: [],
    updated: String(fm.updated || ''),
    created: String(fm.created || ''),
    effective: String(fm.effective || ''),
    source: String(fm.source || ''),
    reads: Number(fm.read_count) || 0,
    body,
  });
}

/** 광고 소식 & 팁. 네이버가 등록일만 적고 수정일은 적지 않는다 */
export function tipDoc(file, src) {
  const { fm, body } = parseDoc(src);
  const list = (x) => (Array.isArray(x) ? x : []);
  return prepare({
    kind: 'tip',
    file,
    id: file.slice(0, -3),
    title: String(fm.title || file),
    category: String(fm.category || ''),
    tags: [...list(fm.tags), ...list(fm.products)],
    registered: String(fm.registered || ''),
    updated: String(fm.registered || ''),
    source: String(fm.source || ''),
    reads: 0,
    body,
  });
}

export function guideDoc(file, src) {
  const { fm, body } = parseDoc(src);
  return prepare({
    kind: 'guide',
    file,
    guid: String(fm.guid || file.slice(0, -3)),
    title: String(fm.title || file),
    category: String(fm.category || ''),
    tags: [],
    updated: String(fm.updated || ''),
    source: String(fm.source || ''),
    reads: 0,
    body,
  });
}

export const faqId = (seq) => `faq-${String(seq).padStart(4, '0')}`;
export const docId = (d) => (d.kind === 'faq' ? faqId(d.seq) : d.kind === 'notice' ? `notice-${d.id}` : d.kind === 'guide' ? `guide:${d.guid}` : d.id);

/** 광고 문서 id → references/ 아래의 폴더 이름 */
export const folderOf = (id) => ({ faq: 'faq', notice: 'notices', adguide: 'adguide', terms: 'adguide', policy: 'adguide', tip: 'tips' })[id.split('-')[0]];

/**
 * UPDATES.md — "| faq-NNNN | 바뀐 내용 | …" 표 행은 ⚠(등록 기준 · 팁도 같다), "## YYYY-MM-DD · 제목" 절은 정리된 공지 항목.
 * 절 첫머리의 <!-- meta: effective=2026-12-14..2026-12-18; notices=35836 --> 가 시행 기간과 근거 공지다.
 * 없으면 제목의 날짜부터 무기한으로 본다.
 */
export function parseUpdates(src) {
  const out = { overrides: new Map(), entries: [] };
  for (const m of src.matchAll(/^\|\s*((?:faq|adguide|tip|terms|policy)-\d+)\s*\|\s*(.+?)\s*\|/gm)) out.overrides.set(m[1], m[2]);
  for (const p of src.split(/^## /m).slice(1)) {
    const nl = p.indexOf('\n');
    const heading = p.slice(0, nl).trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(heading)) continue; // 표·출처 절은 제외
    const raw = p.slice(nl + 1).split(/^---$/m)[0];
    const meta = /^<!-- meta: effective=(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?; notices=([\d,]+) -->\n/m.exec(raw);
    const body = meta ? raw.replace(meta[0], '') : raw;
    out.entries.push({
      heading,
      body,
      lc: (heading + '\n' + body).toLowerCase(),
      from: meta?.[1] ?? heading.slice(0, 10),
      to: meta?.[2] ?? '',
      notices: meta ? meta[3].split(',').map(Number) : [...new Set([...body.matchAll(/notice[-/](\d{4,6})/g)].map((x) => Number(x[1])))],
    });
  }
  return out;
}

/** REMOVED.md — | faq-NNNN | 제목 | 카테고리 | 사라짐 확인 | 대체·비고 | */
export function parseRemoved(src) {
  const removed = new Map();
  for (const m of src.matchAll(/^\| faq-(\d+) \| (.*?) \| (.*?) \| (\d{4}-\d{2}-\d{2}) \| (.*?) \|$/gm)) {
    removed.set(Number(m[1]), { seq: Number(m[1]), title: m[2].replace(/\\\|/g, '|'), category: m[3], removed_on: m[4], note: m[5] });
  }
  return removed;
}

/**
 * probes.json 한 건 — 정리된 문장이 기대는 원문 문장이 그대로인가. 어긋난 것을 돌려준다(빈 배열이면 맞다).
 * kind=override 가 어긋나면 네이버가 도움말을 고쳤다는 뜻이라, 그 문서의 ⚠ 는 낡은 것이다.
 */
export function probeMisses(probe, src) {
  const flat = src.replace(/\s+/g, ' ');
  return [
    ...(probe.must || []).filter((s) => !flat.includes(s)).map((text) => ({ text, now: 'gone' })),
    ...(probe.must_not || []).filter((s) => flat.includes(s)).map((text) => ({ text, now: 'appeared' })),
  ];
}

/* ── 순위 ─────────────────────────────────────────────────────────────────────
 *
 * 한국어는 띄어쓰기로 형태소가 갈리지 않아서 토크나이저 없이는 정확히 못 자른다.
 * 대신 (1) 부분 문자열 매칭 — 한국어 합성어는 붙여 쓰므로 "입찰가"가 "입찰가변경"에 걸린다
 *      (2) 조사 1글자 절삭 — "광고가" → "광고"
 *      (3) IDF 가중 — 거의 모든 문서에 있는 말("네이버", "광고")은 자동으로 가중치가 0에 수렴한다.
 *          불용어 목록을 손으로 관리하지 않아도 되고, 문서 집합이 바뀌면 알아서 따라간다.
 */

export const JOSA = /[은는이가을를의에도로과와만도]$/;
const W_TITLE = 6, W_TAG = 4, W_CAT = 2, W_BODY = 1;

export const tokenize = (query) =>
  query
    .toLowerCase()
    .split(/[\s,./?!"'()[\]{}·]+/)
    .filter((t) => t.length >= 2);

const has = (d, form) => d.lcTitle.includes(form) || d.lcTags.includes(form) || d.lcCat.includes(form) || d.lcBody.includes(form);

function countIn(hay, needle) {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

/**
 * 한 문서 집합 안에서 IDF 를 재고 랭킹한다. 도움말 · 공지 · 등록 기준 · 팁 · 가이드는 말의 분포가 달라 따로 잰다.
 * IDF 는 질의와 무관하므로 랭커를 들고 있으면 다음 질의에서 다시 쓴다.
 *
 * rank 의 docs 는 카테고리 · 날짜로 좁힌 문서들이다. 좁혀도 IDF 는 전체(pool)로 잰다 —
 * 좁힌 문서로 재면 그 모두에 있는 낱말이 0점이 되어, 「환불」 카테고리에서 「환불」을 찾으면 0건이 된다.
 */
export function makeRanker(pool) {
  const cache = new Map();
  const idf = (form) => {
    if (cache.has(form)) return cache.get(form);
    let df = 0;
    for (const d of pool) if (has(d, form)) df++;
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
  const rank = (terms, lcQuery, tieBreak, docs = pool) => {
    const out = [];
    for (const d of docs) {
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

/** 그림. 주소에 괄호가 든 것도 있다 */
export const PICTURE = /!\[([^\]]*)\]\((?:\\.|[^()\\]|\([^()]*\))*\)/g;
/** 발췌용 글 — 첫 줄 제목(목록에 이미 있다) · 그림 · 링크 주소 · 굵게 · 역슬래시를 뺀다 */
export const plainText = (body) =>
  body.replace(/^\s*# .*\n/, '').replace(PICTURE, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|\\(?=[^\w\s])/g, '').replace(/\s+/g, ' ').trim();

/** 매치 주변 발췌. 걸린 낱말이 본문에 없으면(제목에만 있으면) 빈 문자열. */
export function snippet(d, hits, idf) {
  const raw = plainText(d.body);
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

/* ── 화면 이름 ────────────────────────────────────────────────────────────── */

const SCREEN = /\\\[([^[\]\n]{2,100}?)\\\]\s{0,2}([^\s[(]{0,5})/g; // 원문의 [ ] 는 마크다운에서 \[ \] 로 적힌다. 링크의 [ ] 는 역슬래시가 없다
const USED = /^(?:버튼|탭|메뉴|드롭|체크|아이콘|토글|화면|팝업|대화|클릭|선택|을|를|에서|으로|로|→|>)/; // 누르거나 여는 말이 뒤따르면 화면에 있는 것이다
const flat = (s) => s.toLowerCase().replace(/[\s'‘’"“”「」]+/g, '').replace(/^\+/, ''); // 띄어쓰기와 앞의 + 만 다른 이름은 한 이름이다
const plain = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\\(?=[^\w\s])/g, '').replace(/\s+/g, ' ').trim();
const seenOn = (d) => d.registered || d.updated; // 공지 · 팁은 등록한 날의 화면이다

/**
 * 원문이 대괄호로 적은 메뉴 경로([네이버애즈 > 검색광고 > 도구 > 대량 관리])와 버튼 · 탭([새 캠페인] 버튼)을 모은다.
 * 여기 없는 이름은 공식 문서에서 확인되지 않은 것이다.
 * @returns [{ name, path, old, docs: [{ d, on, line }] }]
 *   docs 는 최근 화면이 먼저다 (on = 그 화면의 날짜, line = 이름이 처음 나온 원문 한 줄, lines = 이름이 나온 줄 모두) · old 는 네이버애즈로 바뀌기 전 이름(광고주센터)이 든 경로
 */
export function screenNames(docs) {
  const found = new Map();
  for (const d of docs) {
    for (const raw of d.body.replace(PICTURE, '').replace(/\*\*/g, '').split('\n')) {
      for (const [, label, next] of raw.matchAll(SCREEN)) {
        const name = plain(label).replace(/['‘’"“”]/g, '').replace(/\s*[>→›]\s*/g, ' > ').trim();
        if (/^>|>$/.test(name) || !/[가-힣a-z]/i.test(name)) continue;
        const key = flat(name);
        const x = found.get(key) ?? { used: false, docs: [] };
        x.used ||= name.includes(' > ') || USED.test(next);
        const line = plain(raw);
        if (x.docs.at(-1)?.d === d) x.docs.at(-1).lines.push(line);
        else x.docs.push({ d, on: seenOn(d), name, line, lines: [line] });
        found.set(key, x);
      }
    }
  }
  return [...found.values()]
    .filter((x) => x.used)
    .map(({ docs: seen }) => {
      seen.sort((a, b) => b.on.localeCompare(a.on));
      const [{ name }] = seen;
      return { name, path: name.includes(' > '), old: name.includes('광고주센터'), docs: seen };
    });
}

/**
 * 물은 낱말이 모두 들어간 화면 이름 — 물은 말과 같은 것, 물은 말끝이 붙어 나오는 것, 지금 이름, 여러 문서에 나오는 것, 최근 것 순서.
 * 물은 말이 그대로 든 이름이 없으면 같은 줄의 다른 이름과 문서 제목 · 분류까지 넓혀 찾는다: "쇼핑검색 새 캠페인" → 쇼핑검색 문서의 [새 캠페인].
 * 그렇게 찾은 것은 split: true — 물은 이름이 그대로 있는 것은 아니다.
 */
export function findScreens(docs, query) {
  const want = query.split(/[>\s,]+/).map(flat).filter(Boolean);
  if (!want.length) return [];
  const solid = (s) => flat(s).replace(/>/g, ''); // "도구 대량 관리" 는 [도구 > 대량 관리] 다
  const names = screenNames(docs);
  const run = (x) => want.findIndex((_, i) => solid(x.name).includes(want.slice(i).join(''))); // 0 이면 물은 말이 통째로 들어 있다. 클수록 말끝만 맞는다
  const found = names.filter((x) => want.every((w) => flat(x.name).includes(w)));
  if (!found.some((x) => run(x) === 0)) {
    const together = (d, line) => {
      const near = [d.title, d.category ?? '', ...[...line.matchAll(/\[([^[\]]{2,100})\]/g)].map((m) => m[1])].map(flat).join('|');
      return want.every((w) => near.includes(w));
    };
    for (const x of names) {
      if (found.includes(x) || !flat(x.name).includes(want.at(-1))) continue;
      const seen = x.docs.map((s) => ({ ...s, line: s.lines.find((l) => together(s.d, l)) })).filter((s) => s.line);
      if (seen.length) found.push({ ...x, split: true, docs: seen });
    }
  }
  const last = (x) => (run(x) === -1 ? want.length : run(x));
  return found.sort(
    (a, b) =>
      (solid(b.name) === want.join('')) - (solid(a.name) === want.join('')) || last(a) - last(b) || Boolean(a.split) - Boolean(b.split) || a.old - b.old || b.docs.length - a.docs.length || b.docs[0].on.localeCompare(a.docs[0].on)
  );
}

/* ── 검색 ─────────────────────────────────────────────────────────────────── */

/** 카테고리 일부와 날짜로 좁힌다. */
export function narrowAds(corpus, { cat = '', since = '' } = {}) {
  let { faq, notices, adguide = [], tips = [] } = corpus;
  if (cat) {
    const c = cat.toLowerCase();
    faq = faq.filter((d) => d.lcCat.includes(c));
    adguide = adguide.filter((d) => d.lcCat.includes(c));
    tips = tips.filter((d) => d.lcCat.includes(c) || d.lcTags.includes(c)); // 팁의 분류는 둘뿐이라 상품 이름은 태그에 있다
  }
  if (since) {
    const after = (d) => d.updated >= since;
    faq = faq.filter(after);
    adguide = adguide.filter(after);
    tips = tips.filter(after);
    notices = notices.filter((n) => n.registered >= since || n.updated >= since);
  }
  return { faq, notices, adguide, tips };
}

export function narrowGuides(corpus, { cat = '', since = '' } = {}) {
  let { guides } = corpus;
  if (cat) {
    const c = cat.toLowerCase();
    guides = guides.filter((d) => d.lcCat.includes(c));
  }
  if (since) guides = guides.filter((d) => d.updated >= since);
  return { guides };
}

const named = (r) => ({ id: docId(r.d), title: r.d.title, ...r });
const RARE = Math.log(20); // 20건에 한 건 이하로 나오는 말
const UPDATE_MIN = 3; // "파워링크"·"순위"처럼 흔한 말 몇 개로는 안 걸리고, 드문 말 하나나 제목 일치면 걸리는 정도
/** 되는지 · 문구 · 규격 · 심의를 묻는 말 — 도움말이 아니라 등록 기준이 답이다 */
const ASKS_RULE = /되나|될까|돼요|해도|써도|넣어도|가능|수 [있없]|못 ?하|안 [되돼]|금지|제한|허용|반려|거절|심의|심사|기준|규격|사이즈|크기|픽셀|용량|글자|문구|몇 ?자|증빙|서류|허가|등록증|신고/;

/**
 * 광고 묶음 검색. corpus = { faq, notices, adguide, tips, updates, removed }
 *   only: 'notices' | 'adguide' | 'tips' 면 거기서만 찾는다
 *   today: 공지 · 팁의 최신순 가산에 쓴다 (YYYY-MM-DD, 한국 시간)
 */
export function searchAds(corpus, query, { limit = 0, today, cat = '', since = '', only = '' } = {}) {
  const terms = tokenize(query);
  if (!terms.length) return { error: 'too_short' };
  const lcQuery = query.toLowerCase();
  const top = limit || 8;
  const pool = narrowAds(corpus, { cat, since });
  const rankers = (corpus.rankers ??= Object.fromEntries(Object.keys(pool).map((k) => [k, makeRanker(corpus[k] ?? [])])));

  // 조회수는 "실제 광고주가 많이 겪는 문제"라는 약한 신호다. 동점 정리용으로만 쓴다.
  const popular = (d) => Math.log10(d.reads + 10) * 0.15;
  const recent = (d) => 0.3 * Math.max(0, 1 - ageDays(d.registered, today) / 365); // 공지 · 팁은 동점이면 최근 것
  const scored = {};
  for (const [k, tieBreak] of [['faq', popular], ['notices', recent], ['adguide', popular], ['tips', recent]]) {
    scored[k] = only && only !== k ? [] : rankers[k].rank(terms, lcQuery, tieBreak, pool[k]);
  }

  // 도움말 옆에 곁들이는 줄. 본문 한 귀퉁이에 낱말이 스친 문서까지 올리면 도움말 답을 가린다. 그래서 두 가지를 본다 —
  //   제목에 걸린 낱말이 있는가 (rare 는 그 낱말의 무게 하한. "광고 · 기준" 만 겹친 제목을 거른다)
  //   걸린 낱말의 무게(IDF)가 질문의 need 를 넘는가. 그 묶음에 없는 말은 0 이라, 말끝("되나요")이 붙어도 줄이 사라지지 않는다
  const side = (k, n, { rare = 0, need }) => {
    if (only) return only === k ? scored[k].slice(0, top) : [];
    const { idf } = rankers[k];
    const words = terms.map((t) => (t.length >= 3 && JOSA.test(t) && idf(t.slice(0, -1)) ? t.slice(0, -1) : t)).map((f) => ({ f, w: idf(f) })).filter(({ w }) => w);
    const all = words.reduce((s, { w }) => s + w, 0);
    return scored[k]
      .filter(({ d }) => words.some(({ f, w }) => w >= rare && d.lcTitle.includes(f)) && words.reduce((s, { f, w }) => s + (has(d, f) ? w : 0), 0) >= all * need)
      .slice(0, n);
  };
  const noticeTop = side('notices', 3, { rare: RARE, need: 0.4 });
  const adguideTop =
    !only && ASKS_RULE.test(query)
      ? scored.adguide.filter((r) => r.score - popular(r.d) >= UPDATE_MIN).slice(0, 3)
      : side('adguide', 3, { rare: RARE, need: 0.4 });
  const tipTop = side('tips', 2, { need: 0.6 }); // 글이 100여 건뿐이라 드묾으로는 못 가른다. 대신 더 많이 겹쳐야 한다

  // 정리된 공지 — 도움말 전체 기준 IDF. 도움말에 한 번도 안 나오는 말은 공지에만 있는 새 개념이라 가중치를 최대로 준다.
  corpus.weights ??= new Map();
  const weight = (form) => {
    if (corpus.weights.has(form)) return corpus.weights.get(form);
    let df = 0;
    for (const d of corpus.faq) if (d.lcTitle.includes(form) || d.lcTags.includes(form) || d.lcBody.includes(form)) df++;
    const v = Math.log(corpus.faq.length / Math.max(df, 1));
    corpus.weights.set(form, v);
    return v;
  };
  const updates = corpus.updates.entries
    .map((e) => {
      const lcHead = e.heading.toLowerCase();
      const w = (f) => (e.lc.includes(f) ? weight(f) * (lcHead.includes(f) ? 2 : 1) : 0); // 제목의 말은 두 배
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
  const removed =
    terms.length >= 2 && !only
      ? [...corpus.removed.values()]
          .filter((r) => terms.every((t) => r.title.toLowerCase().includes(t) || (t.length >= 3 && JOSA.test(t) && r.title.toLowerCase().includes(t.slice(0, -1)))))
          .slice(0, 2)
      : [];

  return {
    terms,
    updates: updates.map(({ e, s }) => ({ id: `update:${e.heading.slice(0, 10)}`, heading: e.heading, notices: e.notices, score: s, e })),
    notices: noticeTop.map(named),
    notice_hits: scored.notices.length,
    adguide: adguideTop.map(named),
    adguide_hits: scored.adguide.length,
    tips: tipTop.map(named),
    tip_hits: scored.tips.length,
    results: scored.faq.slice(0, top).map(named),
    total_hits: scored.faq.length,
    removed: removed.map((r) => ({ id: faqId(r.seq), ...r })),
    idf: Object.fromEntries(Object.entries(rankers).map(([k, r]) => [k, r.idf])),
  };
}

/** 가이드 검색 — 같은 랭커. 조회수가 없으므로 동점 정리는 없다. corpus = { guides } */
export function searchGuides(corpus, query, { limit = 0, cat = '', since = '' } = {}) {
  const terms = tokenize(query);
  if (!terms.length) return { error: 'too_short' };
  const { guides } = narrowGuides(corpus, { cat, since });
  const ranker = (corpus.guideRanker ??= makeRanker(corpus.guides));
  const scored = ranker.rank(terms, query.toLowerCase(), () => 0, guides);
  return {
    terms,
    results: scored.slice(0, limit || 8).map((r) => ({ id: `guide:${r.d.guid}`, title: r.d.title, ...r })),
    total_hits: scored.length,
    idf: { guides: ranker.idf },
  };
}
