#!/usr/bin/env node
/**
 * 네이버애즈 광고 등록 기준(adguide) · 이용약관 · 운영정책 원문 수집기
 *
 * 도움말은 "어떻게 하나"를, 여기 글은 "무엇이 되고 안 되나"를 말한다 — 업종별 등록 조건, 소재 규격, 금지 표현.
 * 검토에서 반려된 광고의 근거가 대부분 여기 있다.
 *
 *   GET /sub/api/v1/adguides?categorySeq=0&pageSize=2000   전체 목록 (재귀. 1회면 끝)
 *   GET /sub/api/v1/adguides/categories/{seq}              카테고리 1단계 자식들
 *   GET /sub/api/v1/adguides/{seq}                         본문 (content = 스마트에디터 HTML)
 *   GET /adguide/terms · /adguide/policy                   약관 · 운영정책 (HTML. API 가 없다) — 조마다 파일 하나
 *
 * 증분이 기본이다. 파일의 modified_at · 제목 · 카테고리가 목록과 같으면 본문을 다시 부르지 않는다.
 * 목록에서 사라진 문서의 파일은 지운다. 관측 결과는 NOTES.md "광고 등록 기준" 절에 있다.
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/ads-help/fetch-adguide.mjs
 *   사본  naver-ads-expert 리포의 tools/fetch-adguide.mjs  (references/adguide/ 재수집용)
 * shared.mjs 와 함께 바이트 동일하게 유지한다.
 */

import { writeFile, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { BASE, getJson, getText, pool, extractBody, ymd, yamlStr, readFrontMatter, parseArgs } from './shared.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const API = `${BASE}/sub/api/v1/adguides`;
const PAGE = `${BASE}/adguide`; // 사람이 보는 URL
const OUT = process.env.OUT || path.join(HERE, 'out-adguide');
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const PAGE_SIZE = Number(process.env.PAGE_SIZE || 2000);
const MAX_DEPTH = 6; // 2026-12-28 관측: 깊이 4 가 잎. 넘치면 멈추지 않고 알린다

// 화면에 탭이 보이는 것은 네이버애즈 약관 · 정책 하나씩이다. HTML 에는 옛 검색광고 · 디스플레이 약관도 남아 있다(탭 없음)
const RULES = [
  { key: 'terms', url: `${PAGE}/terms`, tab: 'naver_ad_terms', name: '네이버애즈 이용약관', min: 15 },
  { key: 'policy', url: `${PAGE}/policy`, tab: 'naver_ad_policy', name: '네이버애즈 운영정책', min: 8 },
];

const USAGE = `사용법: node fetch-adguide.mjs [옵션]     (출력 폴더: 환경변수 OUT, 기본 ./out-adguide)

  (옵션 없음)          등록 기준 · 약관 · 운영정책을 증분 수집 — 바뀐 것만 본문을 받고, 목록에서 사라진 파일은 지운다
  --force              바뀌지 않은 문서와 카테고리 트리도 다시 받는다
  --only 28,1671       해당 등록 기준만 받는다 (다른 파일 · INDEX 는 그대로)
  --list               등록 기준 목록만 출력 (파일 안 씀)
  --json               원본 JSON 도 OUT/_raw/ 에 보존
  -h, --help           이 도움말

환경변수: OUT · CONCURRENCY(4) · TIMEOUT_MS(20000) · PAGE_SIZE(2000)`;

const args = parseArgs(process.argv.slice(2), { '--list': false, '--force': false, '--json': false, '--only': true }, USAGE);
const LIST_ONLY = Boolean(args['--list']);
const FORCE = Boolean(args['--force']);
const SAVE_JSON = Boolean(args['--json']);
const ONLY = new Set(
  (args['--only'] || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean)
);
if (args['--only'] && !ONLY.size) {
  console.error(`--only 에 번호가 없습니다: "${args['--only']}"`);
  process.exit(2);
}

const FILE_RE = /^(?:adguide-\d+|terms-\d+|policy-\d+)\.md$/;
const fileNameOf = (seq) => `adguide-${String(seq).padStart(4, '0')}.md`;

/* -------------------------------------------------------- category tree */

/** 노드마다 자식 1단계만 준다 — 레벨별로 훑어 내려간다. 순서(order)는 응답에 실려온 차례다. */
async function fetchTree() {
  const nodes = new Map(); // seq -> { name, parent, depth }
  let level = [0];
  let depth = 0;
  let requests = 0;
  while (level.length && depth < MAX_DEPTH) {
    depth++;
    const responses = await pool(level, CONCURRENCY, (seq) => getJson(`${API}/categories/${seq}`));
    requests += level.length;
    level = [];
    for (const c of responses.flatMap((r) => r?.childCategories || [])) {
      nodes.set(c.categorySequence, { name: c.name, parent: c.parentCategorySequence, depth: c.depth });
      level.push(c.categorySequence);
    }
  }
  if (level.length) console.warn(`  ! 깊이 ${MAX_DEPTH} 아래에 카테고리가 더 있을 수 있습니다 — MAX_DEPTH 를 올리세요`);
  return { nodes, requests };
}

async function loadTree() {
  try {
    const j = JSON.parse(await readFile(path.join(OUT, '_categories.json'), 'utf8'));
    const nodes = new Map(j.map(({ seq, name, parent, depth }) => [seq, { name, parent, depth }]));
    return nodes.size ? { nodes, requests: 0 } : null;
  } catch {
    return null;
  }
}

function categoryPath(nodes, seq) {
  const out = [];
  let cur = seq;
  for (let guard = 0; cur && nodes.has(cur) && guard < 10; guard++) {
    const n = nodes.get(cur);
    if (n.name && n.name !== 'category_temp') out.unshift(n.name.trim());
    cur = n.parent;
  }
  return out.join(' > ') || '(미분류)';
}

/** 사이트 메뉴 순서 = 트리를 깊이 우선으로 훑은 순서 */
function menuOrder(nodes) {
  const children = new Map();
  for (const [seq, n] of nodes) children.set(n.parent, [...(children.get(n.parent) || []), seq]);
  const order = new Map();
  const walk = (parent) => {
    for (const seq of children.get(parent) || []) {
      order.set(seq, order.size);
      walk(seq);
    }
  };
  walk(0);
  return order;
}

/* ------------------------------------------------------ 약관 · 운영정책 */

const squash = (s) => s.replace(/[\s\u200b\u00a0]+/g, ' ').trim();

/**
 * 조 하나(li.article_cont)를 마크다운으로. 구조가 정해져 있어 직접 순회한다.
 *   strong.article_sub_title → ### 소제목 · ul > li → 목록(겹치면 들여쓴다) · span.num 은 원문의 번호 그대로 · table → 표
 */
function articleMarkdown($, root) {
  const lines = [];
  let buf = '';
  let prefix = '';
  const flush = () => {
    const t = squash(buf);
    if (t) lines.push(prefix + (prefix.endsWith('- ') ? t.replace(/^- /, '') : t)); // 원문이 글머리표를 글자로 적어 둔 항목이 있다
    buf = '';
  };
  const para = (fn, before = '') => {
    flush();
    const saved = prefix;
    prefix = before;
    if (!before && lines.length && lines[lines.length - 1] !== '') lines.push('');
    fn();
    flush();
    prefix = saved;
  };
  const walk = (node, depth) => {
    for (const c of node.children || []) {
      if (c.type === 'text') {
        buf += c.data || '';
        continue;
      }
      if (c.type !== 'tag') continue;
      const $c = $(c);
      if (c.tagName === 'h3') continue; // 제목은 따로 쓴다
      if (c.tagName === 'br') {
        buf += ' ';
      } else if ($c.hasClass('article_sub_title')) {
        para(() => (buf = $c.text()), '');
        if (lines.length) lines[lines.length - 1] = `### ${lines[lines.length - 1]}`;
        lines.push('');
      } else if (c.tagName === 'ul' || c.tagName === 'ol') {
        flush();
        if (depth === 0 && lines.length && lines[lines.length - 1] !== '') lines.push('');
        for (const li of $c.children('li').toArray()) para(() => walk(li, depth + 1), `${'  '.repeat(depth)}- `);
      } else if (c.tagName === 'table') {
        flush();
        lines.push('', ...tableMarkdown($, c), '');
      } else if (c.tagName === 'p') {
        para(() => walk(c, depth), prefix.replace('- ', '  '));
      } else if ($c.hasClass('num')) {
        buf += `${$c.text()} `;
      } else {
        walk(c, depth);
      }
    }
  };
  walk(root, 0);
  flush();
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function tableMarkdown($, table) {
  const rows = $(table)
    .find('tr')
    .toArray()
    .map((tr) => $(tr).children('th,td').toArray().map((c) => squash($(c).text()).replace(/\|/g, '\\|')));
  if (!rows.length) return [];
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  // thead 가 없는 표(용어 정의)는 첫 행도 내용이다 → 빈 머리글을 둔다
  const head = $(table).find('thead').length ? rows.shift() : [];
  return [line(head), `|${' --- |'.repeat(width)}`, ...rows.map(line)];
}

async function fetchRules({ key, url, tab, name, min }) {
  const $ = cheerio.load(await getText(url));
  const box = $(`#${tab}`);
  const items = box.find('.article_cont_list > li.article_cont').toArray();
  if (items.length < min) throw new Error(`${url} 에서 조를 ${items.length}개만 찾았습니다 — 페이지 구조가 바뀌었는지 확인하세요`);
  const effective = [...box.text().matchAll(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일부터\s*시행됩니다/g)][0];
  if (!effective) throw new Error(`${url} 에서 시행일을 못 찾았습니다 — 페이지 구조가 바뀌었는지 확인하세요`);
  const date = `${effective[1]}-${effective[2].padStart(2, '0')}-${effective[3].padStart(2, '0')}`;
  return items.map((li, i) => {
    const heading = squash($(li).children('h3').text()).replace(/^제 (\d+) 조/, '제$1조');
    const title = `${name} ${heading}`;
    return {
      file: `${key}-${String(i + 1).padStart(2, '0')}.md`,
      title,
      category: `약관 · 정책 > ${name}`,
      updated: date,
      text: [
        '---',
        `title: ${yamlStr(title)}`,
        `category: ${yamlStr(`약관 · 정책 > ${name}`)}`,
        `source: ${yamlStr(url)}`,
        `updated: ${yamlStr(date)}`,
        `effective: ${yamlStr(date)}`,
        '---',
        '',
        `# ${title}`,
        '',
        articleMarkdown($, li),
        '',
      ].join('\n'),
    };
  });
}

/* ----------------------------------------------------------------- index */

async function writeIndex(docs, rules) {
  const failed = docs.filter((d) => d.error);
  const lines = [
    '# 네이버애즈 광고 등록 기준 · 약관 · 정책',
    '',
    `출처: ${PAGE}`,
    `수집: 등록 기준 ${docs.length - failed.length} / ${docs.length}건 · 약관 · 정책 ${rules.length}개 조`,
    '',
  ];
  let cur = '';
  for (const d of [...docs.filter((x) => x.file), ...rules]) {
    if (d.category !== cur) {
      cur = d.category;
      lines.push('', `## ${cur}`, '');
    }
    lines.push(`- [${d.title}](${d.file}) — ${d.seq ? '수정' : '시행'} ${d.updated}`);
  }
  if (failed.length) {
    lines.push('', '## 수집 실패', '');
    for (const f of failed) lines.push(`- ${f.seq} ${f.title}: ${f.error}`);
  }
  await writeFile(path.join(OUT, 'INDEX.md'), lines.join('\n') + '\n');
}

/* ------------------------------------------------------------------- main */

const existing = new Map(); // seq → { file, modified_at, title, category }
for (const f of (await readdir(OUT).catch(() => [])).filter((x) => /^adguide-\d+\.md$/.test(x))) {
  const { fm } = readFrontMatter(await readFile(path.join(OUT, f), 'utf8'));
  existing.set(Number(fm.adguide_seq), { file: f, ...fm });
}

console.log('등록 기준 목록 조회…');
const listRes = await getJson(`${API}?categorySeq=0&pageSize=${PAGE_SIZE}`);
const raw = listRes.results || [];
if (raw.length < listRes.totalCount) {
  console.error(`목록이 잘렸습니다: ${raw.length}/${listRes.totalCount}. PAGE_SIZE 를 올리세요.`);
  process.exit(1);
}
// 목록이 갑자기 줄면 네이버가 덜 준 것일 수 있다 — 멀쩡한 파일을 지우기 전에 멈춘다
if (raw.length < existing.size * 0.8) {
  console.error(`목록이 ${raw.length}건뿐입니다 (받아 둔 것 ${existing.size}건). 덜 온 응답일 수 있어 아무것도 바꾸지 않습니다.`);
  process.exit(1);
}

let tree = FORCE ? null : await loadTree();
if (tree && raw.some((x) => !tree.nodes.has(x.categorySequence))) tree = null; // 모르는 카테고리가 생겼다
if (!tree) {
  tree = await fetchTree();
  console.log(`  카테고리 ${tree.nodes.size}개 (요청 ${tree.requests}회)`);
}
const order = menuOrder(tree.nodes);
const docs = raw
  .map((x) => ({
    seq: x.adguideSequence,
    title: squash(x.title || '') || `등록 기준 ${x.adguideSequence}`,
    category: categoryPath(tree.nodes, x.categorySequence),
    rank: order.get(x.categorySequence) ?? Infinity,
    modifiedAt: x.modYmdt || x.regYmdt || '', // 한 번도 안 고친 글에는 수정일이 없다
    created: ymd(x.regYmdt),
    readCount: x.readCount,
  }))
  .sort((a, b) => a.rank - b.rank || a.seq - b.seq);
for (const d of docs) d.updated = ymd(d.modifiedAt);
console.log(`  전체 ${docs.length}건`);

if (LIST_ONLY) {
  let cur = '';
  for (const d of docs) {
    if (d.category !== cur) console.log(`\n## ${(cur = d.category)}`);
    console.log(`  ${String(d.seq).padStart(4)}  ${d.title}  (수정 ${d.updated})`);
  }
  process.exit(0);
}

await mkdir(OUT, { recursive: true });
if (SAVE_JSON) await mkdir(path.join(OUT, '_raw'), { recursive: true });

const same = (d) => {
  const f = existing.get(d.seq);
  return !FORCE && !ONLY.size && f && f.modified_at === d.modifiedAt && f.title === d.title && f.category === d.category;
};
const targets = ONLY.size ? docs.filter((d) => ONLY.has(d.seq)) : docs;
if (ONLY.size && targets.length < ONLY.size) {
  console.warn(`  ! 목록에 없는 번호: ${[...ONLY].filter((s) => !targets.some((d) => d.seq === s)).join(', ')}`);
}

let fetched = 0;
let kept = 0;
await pool(targets, CONCURRENCY, async (d) => {
  if (same(d)) {
    d.file = existing.get(d.seq).file;
    kept++;
    return;
  }
  try {
    const detail = await getJson(`${API}/${d.seq}`);
    if (SAVE_JSON) await writeFile(path.join(OUT, '_raw', `${d.seq}.json`), JSON.stringify(detail, null, 2));
    const md = extractBody(detail.content);
    if (!md) throw new Error('본문이 비어 있음 (se-main-container 없음/공백)');
    const file = fileNameOf(d.seq);
    const head = [
      '---',
      `title: ${yamlStr(d.title)}`,
      `category: ${yamlStr(d.category)}`,
      `adguide_seq: ${d.seq}`,
      `source: ${yamlStr(`${PAGE}/${d.seq}`)}`,
      `updated: ${yamlStr(d.updated)}`,
      `modified_at: ${yamlStr(d.modifiedAt)}`,
      `created: ${yamlStr(d.created)}`,
      `read_count: ${d.readCount ?? 0}`,
      '---',
      '',
    ];
    await writeFile(path.join(OUT, file), `${head.join('\n')}# ${d.title}\n\n${md}\n`);
    d.file = file;
    fetched++;
    console.log(`  ✓ ${file}  ${String(md.length).padStart(6)}자  ${d.title.slice(0, 44)}`);
  } catch (err) {
    d.error = err.message;
    if (existing.has(d.seq)) d.file = existing.get(d.seq).file; // 실패하면 이전 판을 남긴다
    console.log(`  ✗ ${d.seq}  ${err.message}`);
  }
});

const failed = targets.filter((d) => d.error);

if (ONLY.size) {
  console.log(`\n완료: ${fetched}/${targets.length}건 (INDEX.md 는 그대로 — 전체 갱신은 옵션 없이 다시 실행)`);
} else {
  console.log('약관 · 운영정책 조회…');
  const rules = [];
  for (const r of RULES) rules.push(...(await fetchRules(r)));
  let rulesChanged = 0;
  for (const r of rules) {
    const file = path.join(OUT, r.file);
    if ((await readFile(file, 'utf8').catch(() => null)) === r.text) continue;
    await writeFile(file, r.text);
    rulesChanged++;
  }
  console.log(`  ${rules.length}개 조 (바뀜 ${rulesChanged})`);

  // 목록에서 사라진 문서의 파일 정리
  const keep = new Set([...docs, ...rules].map((d) => d.file).filter(Boolean));
  const gone = (await readdir(OUT)).filter((f) => FILE_RE.test(f) && !keep.has(f));
  for (const f of gone) await rm(path.join(OUT, f), { force: true });

  await writeFile(
    path.join(OUT, '_categories.json'),
    JSON.stringify([...tree.nodes].map(([seq, n]) => ({ seq, ...n })), null, 1) + '\n'
  );
  await writeIndex(docs, rules);
  console.log(
    `\n완료: 새로 받음 ${fetched} · 그대로 ${kept} · 정리 ${gone.length}${gone.length ? ` (${gone.join(', ')})` : ''} · 실패 ${failed.length} → ${path.relative(process.cwd(), OUT) || OUT}/`
  );
}
if (failed.length) {
  console.log(`실패: ${failed.map((d) => d.seq).join(', ')}  → 옵션 없이 다시 돌리면 실패분만 받는다`);
  process.exitCode = 1;
}
