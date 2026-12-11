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
    category: String(fm.category || ''),
    tags: [],
    registered: String(fm.registered || ''),
    updated: String(fm.updated || fm.registered || ''),
    source: String(fm.source || ''),
    reads: Number(fm.read_count) || 0,
    pinned: fm.pinned === true,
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

/**
 * UPDATES.md — "| faq-NNNN | 바뀐 내용 | …" 표 행은 ⚠, "## YYYY-MM-DD · 제목" 절은 정리된 공지 항목.
 * 절 첫머리의 <!-- meta: effective=2026-12-14..2026-12-18; notices=35836 --> 가 시행 기간과 근거 공지다.
 * 없으면 제목의 날짜부터 무기한으로 본다.
 */
export function parseUpdates(src) {
  const out = { overrides: new Map(), entries: [] };
  for (const m of src.matchAll(/^\|\s*faq-(\d+)\s*\|\s*(.+?)\s*\|/gm)) out.overrides.set(Number(m[1]), m[2]);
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

function countIn(hay, needle) {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

/**
 * 한 문서 집합 안에서 IDF 를 재고 랭킹한다. 도움말 · 공지 · 가이드는 말의 분포가 달라 따로 잰다.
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

/** 매치 주변 발췌. 걸린 낱말이 없으면 빈 문자열. */
export function snippet(d, hits, idf) {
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

/* ── 검색 ─────────────────────────────────────────────────────────────────── */

/** 카테고리 일부와 날짜로 좁힌다. */
export function narrowAds(corpus, { cat = '', since = '' } = {}) {
  let { faq, notices } = corpus;
  if (cat) {
    const c = cat.toLowerCase();
    faq = faq.filter((d) => d.lcCat.includes(c));
  }
  if (since) {
    faq = faq.filter((d) => d.updated >= since);
    notices = notices.filter((n) => n.registered >= since || n.updated >= since);
  }
  return { faq, notices };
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

const UPDATE_MIN = 3; // "파워링크"·"순위"처럼 흔한 말 몇 개로는 안 걸리고, 드문 말 하나나 제목 일치면 걸리는 정도

/**
 * 광고 묶음 검색. corpus = { faq, notices, updates, removed }
 *   only: 'notices' 면 공지에서만 찾는다
 *   today: 공지의 최신순 가산에 쓴다 (YYYY-MM-DD, 한국 시간)
 */
export function searchAds(corpus, query, { limit = 0, today, cat = '', since = '', only = '' } = {}) {
  const terms = tokenize(query);
  if (!terms.length) return { error: 'too_short' };
  const lcQuery = query.toLowerCase();
  const top = limit || 8;
  const { faq, notices } = narrowAds(corpus, { cat, since });
  const faqRanker = (corpus.faqRanker ??= makeRanker(corpus.faq));
  const noticeRanker = (corpus.noticeRanker ??= makeRanker(corpus.notices));

  // 도움말 조회수는 "실제 광고주가 많이 겪는 문제"라는 약한 신호다. 동점 정리용으로만 쓴다.
  const faqScored = only === 'notices' ? [] : faqRanker.rank(terms, lcQuery, (d) => Math.log10(d.reads + 10) * 0.15, faq);

  // 공지: 동점이면 최근 것. 기본 검색에서는 제목에 한 낱말 이상 걸리고, 질의 낱말이 (3개 이하면) 전부 ·
  // (4개 이상이면) 60% 이상 걸린 것만 3건까지 — 본문 한 귀퉁이에 낱말이 스친 공지까지 올리면 도움말 답을 가린다.
  const noticeScored = noticeRanker.rank(terms, lcQuery, (n) => 0.3 * Math.max(0, 1 - ageDays(n.registered, today) / 365), notices);
  const noticeTop =
    only === 'notices'
      ? noticeScored.slice(0, top)
      : noticeScored.filter((r) => r.titleHits >= 1 && r.matched >= (terms.length <= 3 ? terms.length : Math.ceil(terms.length * 0.6))).slice(0, 3);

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
    terms.length >= 2 && only !== 'notices'
      ? [...corpus.removed.values()]
          .filter((r) => terms.every((t) => r.title.toLowerCase().includes(t) || (t.length >= 3 && JOSA.test(t) && r.title.toLowerCase().includes(t.slice(0, -1)))))
          .slice(0, 2)
      : [];

  return {
    terms,
    updates: updates.map(({ e, s }) => ({ id: `update:${e.heading.slice(0, 10)}`, heading: e.heading, notices: e.notices, score: s, e })),
    notices: noticeTop.map((r) => ({ id: `notice-${r.d.id}`, title: r.d.title, ...r })),
    notice_hits: noticeScored.length,
    results: faqScored.slice(0, top).map((r) => ({ id: faqId(r.d.seq), title: r.d.title, ...r })),
    total_hits: faqScored.length,
    removed: removed.map((r) => ({ id: faqId(r.seq), ...r })),
    idf: { faq: faqRanker.idf, notices: noticeRanker.idf },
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
