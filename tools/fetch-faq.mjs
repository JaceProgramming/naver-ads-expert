#!/usr/bin/env node
/**
 * 네이버 광고주센터(네이버애즈) 도움말(FAQ) 원문 수집기
 *
 * searchadvisor 쪽과 달리 이 사이트는 Next.js App Router 라 HTML 이 껍데기다.
 * (문서 페이지의 <title> 이 전부 "네이버 광고주센터: 도움말 조회" 하나뿐이다.)
 * 대신 뷰가 쓰는 공개 JSON API 가 무인증으로 열려 있어서 그쪽을 직접 읽는다.
 * 관측 결과와 함정은 NOTES.md 에 적어뒀다. 고치기 전에 먼저 읽을 것.
 *
 *   GET /sub/api/v1/faqs?categorySeq=0&pageSize=2000   전체 목록 (재귀. 1회면 끝)
 *   GET /sub/api/v1/faqs/categories/{seq}              카테고리 1단계 자식들
 *   GET /sub/api/v1/faqs/{seq}                         본문 (스마트에디터 HTML)
 *
 * 변환·요청 코드는 shared.mjs 에 있다 (공지 수집기 fetch-notices.mjs 와 같이 쓴다).
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/ads-help/fetch-faq.mjs
 *   사본  naver-ads-expert 리포의 tools/fetch-faq.mjs  (references/faq/ 재수집용)
 * 바이트 동일하게 유지한다 — 배선(OUT 경로)만 각자 package.json 에서 다르게 준다.
 */

import { writeFile, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  getJson,
  pool,
  extractBody,
  ymd,
  yamlStr,
  yamlList,
  readFrontMatter,
  parseArgs,
} from './shared.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const API = `${BASE}/sub/api/v1/faqs`;
const PAGE = `${BASE}/help/faq`; // 사람이 보는 URL
const OUT = process.env.OUT || path.join(HERE, 'out');
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const PAGE_SIZE = Number(process.env.PAGE_SIZE || 2000);
const MAX_DEPTH = Number(process.env.MAX_DEPTH || 4); // 관측된 트리 최대 깊이

const USAGE = `사용법: node fetch-faq.mjs [옵션]     (출력 폴더: 환경변수 OUT, 기본 ./out)

  (옵션 없음)          전량 수집 — OUT 을 비우고 문서별 .md + INDEX.md 를 새로 쓴다 (약 1350 요청)
  --changed            바뀐 것만 받고 INDEX.md 를 새로 쓴다 (목록 1요청 + 바뀐 문서 수). 매일 돌리는 용도.
                       목록의 수정일·제목·카테고리가 파일과 다른 문서, 새 문서, 그리고 파일들의 가장 늦은
                       수정일 이후에 고쳐진 문서(같은 날 두 번 고친 것을 놓치지 않게)를 받는다.
                       받아 보니 조회수만 다르면 파일을 그대로 둔다.
                       카테고리 트리는 모르는 카테고리가 보일 때만 다시 받는다. 목록에서 사라진 파일은 그대로 둔다
  --list               목록만 출력 (파일 안 씀)
  --tree               카테고리 트리만 출력
  --limit N            앞 N 건만 (스모크 테스트. OUT 을 비우지 않는다)
  --only 1082,1162     해당 번호만 (OUT 을 비우지 않는다)
  --since 2026-01-01   그 날짜 이후 수정분만 (증분. OUT 을 비우지 않는다)
  --reindex            본문은 받지 않고 OUT 에 있는 파일로 INDEX.md 만 다시 쓴다
                       (부분 수집으로 실패분을 되살린 뒤 쓴다. 목록 1요청 + _categories.json)
  --json               원본 JSON 도 OUT/_raw/ 에 보존
  --all                상세가 404 인 고아 항목도 강제 시도
  -h, --help           이 도움말

환경변수: OUT · CONCURRENCY(4) · TIMEOUT_MS(20000) · PAGE_SIZE(2000) · MAX_DEPTH(4)`;

const args = parseArgs(
  process.argv.slice(2),
  {
    '--list': false,
    '--tree': false,
    '--json': false,
    '--all': false,
    '--reindex': false,
    '--changed': false,
    '--limit': true,
    '--since': true,
    '--only': true,
  },
  USAGE
);

const LIST_ONLY = Boolean(args['--list']);
const TREE_ONLY = Boolean(args['--tree']);
const SAVE_JSON = Boolean(args['--json']);
const WITH_ORPHANS = Boolean(args['--all']);
const REINDEX = Boolean(args['--reindex']);
const CHANGED = Boolean(args['--changed']);
const LIMIT = Number(args['--limit'] || 0);
const SINCE = args['--since'] || '';
const ONLY = new Set(
  (args['--only'] || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean)
); // 변환 디버깅용: 특정 시퀀스만

if (SINCE && !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) {
  console.error(`--since 는 YYYY-MM-DD 형식이어야 합니다: "${SINCE}"`);
  process.exit(2);
}
if (args['--limit'] && !(LIMIT > 0)) {
  console.error(`--limit 은 1 이상의 정수여야 합니다: "${args['--limit']}"`);
  process.exit(2);
}
if (args['--only'] && !ONLY.size) {
  console.error(`--only 에 번호가 없습니다: "${args['--only']}"`);
  process.exit(2);
}
if ((REINDEX || CHANGED) && (LIMIT || SINCE || ONLY.size || LIST_ONLY || TREE_ONLY || WITH_ORPHANS || (REINDEX && CHANGED))) {
  console.error(`${REINDEX ? '--reindex' : '--changed'} 는 다른 수집 옵션과 함께 쓸 수 없습니다.`);
  process.exit(2);
}

/* -------------------------------------------------------- category tree */

/**
 * 트리는 노드마다 자기 "자식 1단계"만 알려준다. 그래서 레벨별로 훑어 내려간다.
 * 깊이 4 가 잎이라 depth 4 노드는 호출하지 않는다 (호출 151회 vs 304회).
 * 잎 카테고리 상당수(관측 시점 303개 중 108개)가 이름이 'category_temp' 인
 * 플레이스홀더라, 경로를 만들 때는 그런 노드를 건너뛴다.
 */
async function fetchCategoryTree() {
  const nodes = new Map(); // seq -> { name, parent, depth }
  let level = [0];
  let depth = 0;
  let requests = 0;

  while (level.length && depth < MAX_DEPTH) {
    depth++;
    const responses = await pool(level, CONCURRENCY, async (seq) => {
      try {
        return await getJson(`${API}/categories/${seq}`);
      } catch {
        return null;
      }
    });
    requests += level.length;

    const next = [];
    for (const res of responses) {
      for (const c of res?.childCategories || []) {
        nodes.set(c.categorySequence, {
          name: c.name,
          parent: c.parentCategorySequence,
          depth: c.depth,
        });
        next.push(c.categorySequence);
      }
    }
    level = next;
  }

  // MAX_DEPTH 에서 멈췄으므로 그 아래가 정말 잎인지는 확인되지 않았다.
  // 표본 몇 개만 찔러 구조가 깊어졌는지 감지한다 (2026-07-30 관측: depth 4 가 잎).
  if (level.length) {
    const sample = level.slice(0, 5);
    const probes = await pool(sample, CONCURRENCY, async (seq) => {
      try {
        return (await getJson(`${API}/categories/${seq}`))?.childCategories?.length || 0;
      } catch {
        return 0;
      }
    });
    requests += sample.length;
    if (probes.some((n) => n > 0)) {
      console.warn(
        `  ! depth ${MAX_DEPTH} 아래에 카테고리가 더 있습니다 (표본 ${sample.length}개 중 ${probes.filter((n) => n > 0).length}개에 자식 존재).` +
          ` MAX_DEPTH=${MAX_DEPTH + 1} 로 다시 받으세요.`
      );
    }
  }
  return { nodes, requests };
}

/** --reindex · --changed 용: 직전 수집이 남긴 _categories.json 으로 트리를 복원한다 (요청 0회). */
async function loadCategoryTree() {
  try {
    const j = JSON.parse(await readFile(path.join(OUT, '_categories.json'), 'utf8'));
    const nodes = new Map();
    for (const [seq, n] of Object.entries(j)) {
      nodes.set(Number(seq), { name: n.name, parent: n.parent, depth: n.depth });
    }
    return nodes.size ? { nodes, requests: 0 } : null;
  } catch {
    return null;
  }
}

/** 카테고리 시퀀스 → ["광고 운영", "캠페인", "정의"] */
function categoryPath(nodes, seq) {
  const out = [];
  let cur = seq;
  for (let guard = 0; cur && nodes.has(cur) && guard < 10; guard++) {
    const n = nodes.get(cur);
    if (n.name && n.name !== 'category_temp') out.unshift(n.name);
    cur = n.parent;
  }
  return out;
}

/** 최상위 카테고리의 order 로 정렬해야 사이트 메뉴 순서와 같아진다. */
function rootOf(nodes, seq) {
  let cur = seq;
  for (let guard = 0; cur && nodes.has(cur) && guard < 10; guard++) {
    const n = nodes.get(cur);
    if (n.depth === 1) return cur;
    cur = n.parent;
  }
  return 0;
}

/* ------------------------------------------------------------ front matter */

function frontMatter(doc, detail) {
  const lines = [
    '---',
    `title: ${yamlStr(doc.title)}`,
    `category: ${yamlStr(doc.categoryPath.join(' > ') || '(미분류)')}`,
    `faq_seq: ${doc.seq}`,
    `source: ${yamlStr(`${PAGE}/${doc.seq}`)}`,
  ];
  if (doc.tags?.length) lines.push(`tags: ${yamlList(doc.tags)}`);
  if (doc.updated) lines.push(`updated: ${yamlStr(doc.updated)}`);
  if (doc.created) lines.push(`created: ${yamlStr(doc.created)}`);
  if (typeof doc.readCount === 'number') lines.push(`read_count: ${doc.readCount}`);
  const related = (detail.relatedFAQs || []).map((r) => r.faqSequence).filter(Boolean);
  if (related.length) lines.push(`related: ${yamlList(related)}`);
  lines.push('---', '');
  return lines.join('\n');
}

const fileNameOf = (seq) => `faq-${String(seq).padStart(4, '0')}.md`;

/* ----------------------------------------------------------------- index */

async function writeIndex(docs, failed, orphans, collected, total) {
  const lines = [
    '# 네이버애즈(N Ads, 구 광고주센터) 도움말 (FAQ)',
    '',
    `출처: ${PAGE}`,
    `수집: ${collected} / ${total}건` + (orphans.length ? ` (고아 항목 ${orphans.length}건 제외)` : ''),
    '',
  ];
  let cur = '';
  for (const d of docs) {
    if (!d.file) continue;
    const p = d.categoryPath.join(' > ') || '(미분류)';
    if (p !== cur) {
      cur = p;
      lines.push('', `## ${p}`, '');
    }
    const meta = [d.updated && `수정 ${d.updated}`, d.tags?.length && d.tags.join('·')]
      .filter(Boolean)
      .join(', ');
    lines.push(`- [${d.title}](${d.file})${meta ? ` — ${meta}` : ''}`);
  }
  if (failed.length) {
    lines.push('', '## 수집 실패', '');
    for (const f of failed) lines.push(`- ${f.seq} ${f.title}: ${f.error}`);
  }
  if (orphans.length) {
    lines.push(
      '',
      '## 카테고리 미배정(고아) 항목',
      '',
      '목록 API 에는 있지만 상세가 404 로 떨어진다. `--all` 로 강제 시도할 수 있다.',
      ''
    );
    for (const o of orphans) lines.push(`- ${o.faqSequence} ${o.title}`);
  }
  await writeFile(path.join(OUT, 'INDEX.md'), lines.join('\n') + '\n');
}

/* ------------------------------------------------------------------ list */

/**
 * 태그는 목록 응답에만 있다 (상세 응답에는 tags 필드가 아예 없다).
 * 그런데 목록 API 가 태그를 비운 응답(tags: null)을 섞어 보낸다 — 2026-12-12 관측:
 * 연속 호출 10회 중 9회가 1214건 전부 null, 1회만 전부 채워져 왔고, 전날 전량 수집 때는
 * 195건만 null 인 "부분" 응답이 왔다. 정상 응답에서는 null 도 빈 배열도 0건이다.
 * 그래서 태그가 다 찬 응답이 올 때까지 다시 묻고, 끝내 안 오면 가장 많이 찬 응답을 쓴다.
 */
const TAG_TRIES = Number(process.env.TAG_TRIES || 15);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchList(tries = TAG_TRIES) {
  let best = null;
  let bestCov = -1;
  for (let i = 1; i <= tries; i++) {
    const res = await getJson(`${API}?categorySeq=0&pageSize=${PAGE_SIZE}`);
    const r = res.results || [];
    const cov = r.length ? r.filter((x) => Array.isArray(x.tags)).length / r.length : 1;
    if (cov > bestCov) {
      best = res;
      bestCov = cov;
    }
    if (cov >= 1) break;
    if (i < tries) {
      console.warn(`  ! 태그가 빈 목록 응답 (${(cov * 100).toFixed(0)}% 채워짐) — 다시 요청 ${i}/${tries}`);
      await sleep(1000);
    }
  }
  return { listRes: best, tagCoverage: bestCov };
}

/** 이미 받아둔 파일의 front matter — 번호 → { title, category, updated, tags … } */
async function readExisting() {
  const out = new Map();
  let files = [];
  try {
    files = (await readdir(OUT)).filter((f) => /^faq-\d+\.md$/.test(f));
  } catch {
    return out;
  }
  for (const f of files) {
    const { fm } = readFrontMatter(await readFile(path.join(OUT, f), 'utf8'));
    out.set(Number(fm.faq_seq), fm);
  }
  return out;
}

/* ------------------------------------------------------------------- main */

console.log('목록 조회…');
// --reindex 는 태그를 파일에서 읽고, --list/--tree 는 태그를 쓰지 않는다 → 다시 묻지 않는다.
// --changed 는 받을 문서가 있을 때만 아래에서 다시 묻는다
const { listRes, tagCoverage } =
  REINDEX || LIST_ONLY || TREE_ONLY
    ? { listRes: await getJson(`${API}?categorySeq=0&pageSize=${PAGE_SIZE}`), tagCoverage: 1 }
    : await fetchList(CHANGED ? 1 : TAG_TRIES);
const raw = listRes.results || [];
if (tagCoverage < 1 && !CHANGED) {
  console.warn(
    `  ! 태그가 다 찬 목록을 ${TAG_TRIES}회 안에 못 받았습니다 (최선 ${(tagCoverage * 100).toFixed(0)}%). 빈 태그는 기존 파일에서 이어받습니다.`
  );
}

if (raw.length < listRes.totalCount) {
  console.warn(
    `  ! 목록이 잘렸습니다: ${raw.length}/${listRes.totalCount}. PAGE_SIZE 를 올리거나 page 파라미터로 나눠 받으세요.`
  );
}

// categorySequence 0 = 카테고리에 붙지 않은 고아 항목. 상세가 404 로 떨어진다.
const orphans = raw.filter((x) => x.categorySequence === 0);
let entries = WITH_ORPHANS ? raw : raw.filter((x) => x.categorySequence !== 0);

console.log(
  `전체 ${listRes.totalCount}건 / 수집 대상 ${entries.length}건` +
    (orphans.length ? ` / 고아 항목 ${orphans.length}건 ${WITH_ORPHANS ? '포함' : '제외'}` : '')
);

if (SINCE) {
  const before = entries.length;
  entries = entries.filter((x) => ymd(x.modYmdt) && ymd(x.modYmdt) >= SINCE);
  console.log(`  --since ${SINCE} → ${entries.length}건 (${before - entries.length}건 제외)`);
}

let tree = REINDEX || CHANGED ? await loadCategoryTree() : null;
if (CHANGED && tree) {
  const unknown = new Set(entries.map((e) => e.categorySequence).filter((s) => !tree.nodes.has(s)));
  if (unknown.size) {
    console.log(`모르는 카테고리 ${unknown.size}개 (${[...unknown].slice(0, 5).join(', ')}) — 트리를 다시 받습니다`);
    tree = null;
  }
}
if (tree) {
  console.log(`카테고리 트리 — ${path.join(OUT, '_categories.json')} 에서 복원 (${tree.nodes.size}개, 요청 0회)`);
} else {
  console.log('카테고리 트리 조회…');
  tree = await fetchCategoryTree();
  console.log(`  카테고리 ${tree.nodes.size}개 (요청 ${tree.requests}회)`);
}
const cats = tree.nodes;

if (TREE_ONLY) {
  const roots = [...cats.entries()].filter(([, n]) => n.depth === 1);
  for (const [seq] of roots) {
    const walk = (parent, indent) => {
      for (const [s, n] of cats) {
        if (n.parent !== parent) continue;
        const count = entries.filter((e) => e.categorySequence === s).length;
        console.log(`${indent}${n.name}  (${s}${count ? `, 직속 ${count}건` : ''})`);
        walk(s, indent + '  ');
      }
    };
    console.log(`\n${cats.get(seq).name}  (${seq})`);
    walk(seq, '  ');
  }
  process.exit(0);
}

// 태그가 빈 응답이었으면 (전량 수집이 OUT 을 비우기 전에) 기존 파일의 태그를 읽어둔다 (null = 모름, [] = 없음)
const existing = CHANGED || (tagCoverage < 1 && !REINDEX) ? await readExisting() : new Map();
let carried = 0;

const docs = entries.map((e) => {
  let tags = e.tags;
  if (!Array.isArray(tags)) {
    tags = existing.get(e.faqSequence)?.tags || [];
    if (tags.length) carried++;
  }
  return {
    seq: e.faqSequence,
    title: e.title || `FAQ ${e.faqSequence}`,
    categorySeq: e.categorySequence,
    categoryPath: categoryPath(cats, e.categorySequence),
    root: rootOf(cats, e.categorySequence),
    tags,
    updated: ymd(e.modYmdt),
    created: ymd(e.regYmdt),
    readCount: e.readCount,
  };
});
if (carried && !CHANGED) console.warn(`  ! 태그 ${carried}건을 기존 파일에서 이어받았습니다`);

// 사이트 메뉴 순서(최상위 노드가 응답에 실려온 순서) → 카테고리 경로 → 시퀀스
const rootOrder = new Map(
  [...cats.entries()]
    .filter(([, n]) => n.depth === 1)
    .map(([seq], i) => [seq, i])
);
docs.sort((a, b) => {
  const ra = rootOrder.get(a.root) ?? 999;
  const rb = rootOrder.get(b.root) ?? 999;
  if (ra !== rb) return ra - rb;
  const pa = a.categoryPath.join(' > ');
  const pb = b.categoryPath.join(' > ');
  if (pa !== pb) return pa < pb ? -1 : 1;
  return a.seq - b.seq;
});

if (LIST_ONLY) {
  let cur = '';
  for (const d of docs) {
    const p = d.categoryPath.join(' > ') || '(미분류)';
    if (p !== cur) {
      cur = p;
      console.log(`\n## ${p}`);
    }
    console.log(`  ${String(d.seq).padStart(4)}  ${d.title}  (수정 ${d.updated || '?'})`);
  }
  console.log(`\n합계 ${docs.length}건`);
  process.exit(0);
}

/* ------------------------------------------------------------- --reindex */

if (REINDEX) {
  // 본문은 다시 받지 않는다. 제목·수정일·태그는 파일 front matter 가 더 정확하다
  // (상세 응답이 목록보다 최신인 경우가 있어 수집 때 상세 값으로 덮어썼기 때문).
  let present;
  try {
    present = new Set((await readdir(OUT)).filter((f) => /^faq-\d+\.md$/.test(f)));
  } catch {
    console.error(`${OUT} 가 없습니다. --reindex 는 이미 받은 파일로 INDEX.md 만 다시 씁니다.`);
    process.exit(1);
  }
  for (const d of docs) {
    const f = fileNameOf(d.seq);
    if (!present.has(f)) continue;
    const { fm } = readFrontMatter(await readFile(path.join(OUT, f), 'utf8'));
    if (fm.title) d.title = fm.title;
    if (fm.updated) d.updated = fm.updated;
    if (Array.isArray(fm.tags)) d.tags = fm.tags;
    d.file = f;
    present.delete(f);
  }
  const missing = docs
    .filter((d) => !d.file)
    .map((d) => ({ ...d, error: '파일 없음 — `--only` 로 받은 뒤 다시 --reindex' }));
  await writeIndex(docs, missing, orphans, docs.length - missing.length, docs.length);
  console.log(`\nINDEX.md 재작성: ${docs.length - missing.length} / ${docs.length}건 → ${path.join(OUT, 'INDEX.md')}`);
  if (missing.length) {
    console.log(`  ! 파일이 없는 문서 ${missing.length}건: ${missing.map((d) => d.seq).join(',')}`);
    console.log(`    → node fetch-faq.mjs --only ${missing.map((d) => d.seq).join(',')}  후 다시 --reindex`);
    process.exitCode = 1;
  }
  if (present.size) {
    console.log(
      `  ! 목록에 없는 파일 ${present.size}개 (네이버에서 삭제됐을 수 있다 — INDEX 에서 뺐다): ${[...present].slice(0, 10).join(', ')}${present.size > 10 ? ' …' : ''}`
    );
  }
  process.exit();
}

/* --------------------------------------------------------------- collect */

let targets = ONLY.size ? docs.filter((d) => ONLY.has(d.seq)) : docs;
if (LIMIT > 0) targets = targets.slice(0, LIMIT);
if (CHANGED) {
  if (!existing.size) {
    console.error(`${OUT} 에 받아둔 도움말이 없습니다. 처음에는 옵션 없이 전량 수집합니다.`);
    process.exit(1);
  }
  const latest = [...existing.values()].reduce((m, f) => (f.updated > m ? f.updated : m), '');
  targets = docs.filter((d) => {
    const f = existing.get(d.seq);
    const had = f?.updated || ''; // 한 번도 안 고친 문서에는 수정일이 없다
    const same = f && d.title === f.title && (d.categoryPath.join(' > ') || '(미분류)') === f.category && d.updated <= had && d.updated < latest;
    // 그대로인 문서는 파일에 적힌 값으로 목차를 쓴다
    if (same) Object.assign(d, { updated: had, tags: f.tags || [], file: fileNameOf(d.seq) });
    return !same;
  });
  if (targets.length && tagCoverage < 1) {
    const { listRes: again } = await fetchList();
    const tags = new Map((again.results || []).filter((x) => Array.isArray(x.tags)).map((x) => [x.faqSequence, x.tags]));
    for (const d of targets) if (tags.has(d.seq)) d.tags = tags.get(d.seq);
  }
}
const partial = LIMIT > 0 || Boolean(SINCE) || ONLY.size > 0 || CHANGED;

if (ONLY.size && targets.length < ONLY.size) {
  const missing = [...ONLY].filter((s) => !targets.some((d) => d.seq === s));
  console.warn(`  ! --only 에 지정한 ${missing.join(', ')} 는 수집 대상 목록에 없습니다 (고아 항목이거나 삭제됨)`);
}

// 전량 수집일 때만 비운다. 부분 수집이 기존 결과를 날리면 안 된다.
if (!partial) await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
if (SAVE_JSON) await mkdir(path.join(OUT, '_raw'), { recursive: true });

console.log(
  `\n본문 수집 ${targets.length}건 (동시 ${CONCURRENCY})` +
    (partial ? ' — 부분 수집이라 기존 OUT 을 유지합니다' : '')
);

const failed = [];
let done = 0;
let same = 0;
const noReads = (s) => s.replace(/^read_count: \d+$/m, '');

await pool(targets, CONCURRENCY, async (doc) => {
  try {
    const detail = await getJson(`${API}/${doc.seq}`);
    if (SAVE_JSON) {
      await writeFile(path.join(OUT, '_raw', `${doc.seq}.json`), JSON.stringify(detail, null, 2));
    }

    const md = extractBody(detail.content);
    if (!md) throw new Error('본문이 비어 있음 (se-main-container 없음/공백)');

    // 상세 쪽 제목·태그가 목록보다 최신인 경우가 있어 있으면 덮어쓴다
    if (detail.title) doc.title = detail.title;
    if (detail.tags?.length) doc.tags = detail.tags;
    if (detail.modYmdt) doc.updated = ymd(detail.modYmdt);

    const file = fileNameOf(doc.seq);
    const text = `${frontMatter(doc, detail)}# ${doc.title}\n\n${md}\n`;
    doc.file = file;
    doc.chars = md.length;
    done++;
    // 조회수는 날마다 오른다. 그것만 다르면 파일을 건드리지 않아야 「바뀐 문서」가 진짜 바뀐 문서가 된다
    if (CHANGED && noReads(await readFile(path.join(OUT, file), 'utf8').catch(() => '')) === noReads(text)) {
      same++;
      return;
    }
    await writeFile(path.join(OUT, file), text);
    console.log(`  ✓ ${file}  ${String(md.length).padStart(6)}자  ${doc.title.slice(0, 44)}`);
  } catch (err) {
    failed.push({ ...doc, error: err.message });
    console.log(`  ✗ ${doc.seq}  ${err.message}`);
  }
});

await writeFile(
  path.join(OUT, '_categories.json'),
  JSON.stringify(
    Object.fromEntries(
      [...cats.entries()].map(([seq, n]) => [
        seq,
        { name: n.name, depth: n.depth, parent: n.parent, path: categoryPath(cats, seq) },
      ])
    ),
    null,
    2
  )
);

// 부분 수집이면 INDEX 를 덮어쓰지 않는다 (전체 목록을 담을 수 없으므로).
// 실패분을 --only 로 되살렸으면 --reindex 로 INDEX 를 맞춘다. --changed 는 나머지 문서를 파일에서 읽어 전체를 안다.
if (!partial || CHANGED) await writeIndex(docs, failed, orphans, docs.length - failed.length, docs.length);

const total = docs.reduce((s, d) => s + (d.chars || 0), 0);
console.log(
  `\n완료: ${done}/${targets.length}건${same ? ` (그 가운데 ${same}건은 조회수 말고 그대로)` : ''}, 총 ${total.toLocaleString()}자 → ${path.relative(process.cwd(), OUT) || OUT}/`
);
if (failed.length) {
  console.log(`실패 ${failed.length}건: ${failed.slice(0, 10).map((f) => f.seq).join(', ')}${failed.length > 10 ? ' …' : ''}`);
  console.log(`  → node fetch-faq.mjs --only ${failed.map((f) => f.seq).join(',')}  후  --reindex`);
  process.exitCode = 1;
}
