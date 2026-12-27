#!/usr/bin/env node
/**
 * 네이버애즈 「광고 소식 & 팁」 원문 수집기
 *
 * 네이버가 초보 광고주에게 쓴 안내 글이다. 도움말이 기능을 하나씩 설명한다면 팁은 등록 순서를 처음부터 끝까지 보여 준다
 * (예: 「10분이면 끝나는 파워링크 세팅 가이드」). 화면의 버튼 이름도 순서대로 나온다.
 *
 *   GET /sub/api/v1/insights/search?sourceType=AD_INFO&page={1..}&pageSize={n}&sortType=REGYMDT&sortOrder=DESC   목록
 *   GET /sub/api/v1/insights/{seq}                                                                               본문
 *
 * 이 글에는 등록일만 있고 수정일이 없다 — 목록만 보고는 고쳐졌는지 알 수 없어서 돌릴 때마다 전부(110건 남짓) 다시 받고,
 * 달라진 것만 쓴다. 목록에서 사라진 글의 파일은 지운다. 관측 결과는 NOTES.md "광고 소식 & 팁" 절에 있다.
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/ads-help/fetch-tips.mjs
 *   사본  naver-ads-expert 리포의 tools/fetch-tips.mjs  (references/tips/ 재수집용)
 * shared.mjs 와 함께 바이트 동일하게 유지한다.
 */

import { writeFile, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, getJson, pool, extractBody, ymd, yamlStr, yamlList, parseArgs } from './shared.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const API = `${BASE}/sub/api/v1/insights`;
const PAGE = `${BASE}/sub/insight/adtips`; // 사람이 보는 URL
const OUT = process.env.OUT || path.join(HERE, 'out-tips');
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const PAGE_SIZE = Number(process.env.PAGE_SIZE || 500);

const USAGE = `사용법: node fetch-tips.mjs [옵션]     (출력 폴더: 환경변수 OUT, 기본 ./out-tips)

  (옵션 없음)          전부 다시 받아 달라진 것만 쓴다. 목록에서 사라진 파일은 지운다 (약 110 요청)
  --only 157,162       해당 글만 받는다 (다른 파일 · INDEX 는 그대로)
  --list               목록만 출력 (파일 안 씀)
  --json               원본 JSON 도 OUT/_raw/ 에 보존
  -h, --help           이 도움말

환경변수: OUT · CONCURRENCY(4) · TIMEOUT_MS(20000) · PAGE_SIZE(500)`;

const args = parseArgs(process.argv.slice(2), { '--list': false, '--json': false, '--only': true }, USAGE);
const LIST_ONLY = Boolean(args['--list']);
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

const fileNameOf = (seq) => `tip-${String(seq).padStart(4, '0')}.md`;
/** 제목에 <br> 가 그대로 들어 있는 글이 있다 */
const cleanTitle = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/[\s\u200b\u00a0]+/g, ' ').trim();

console.log('팁 목록 조회…');
const list = [];
for (let page = 1, last = 1; page <= last; page++) {
  const res = await getJson(`${API}/search?sourceType=AD_INFO&page=${page}&pageSize=${PAGE_SIZE}&sortType=REGYMDT&sortOrder=DESC`);
  list.push(...(res.results || []));
  last = res.totalPage ?? 1;
  if (page === last && list.length < res.totalCount) {
    console.error(`목록이 잘렸습니다: ${list.length}/${res.totalCount}`);
    process.exit(1);
  }
}
const docs = [...new Map(list.map((x) => [x.insightSequence, x])).values()].map((x) => ({
  seq: x.insightSequence,
  title: cleanTitle(x.title),
  category: x.tagName || '(미분류)',
}));
console.log(`  전체 ${docs.length}건`);

if (LIST_ONLY) {
  for (const d of docs) console.log(`  ${String(d.seq).padStart(4)}  [${d.category}] ${d.title}`);
  process.exit(0);
}

const have = (await readdir(OUT).catch(() => [])).filter((f) => /^tip-\d+\.md$/.test(f));
// 목록이 갑자기 줄면 네이버가 덜 준 것일 수 있다 — 멀쩡한 파일을 지우기 전에 멈춘다
if (docs.length < have.length * 0.8) {
  console.error(`목록이 ${docs.length}건뿐입니다 (받아 둔 것 ${have.length}건). 덜 온 응답일 수 있어 아무것도 바꾸지 않습니다.`);
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
if (SAVE_JSON) await mkdir(path.join(OUT, '_raw'), { recursive: true });

const targets = ONLY.size ? docs.filter((d) => ONLY.has(d.seq)) : docs;
let written = 0;
let kept = 0;
await pool(targets, CONCURRENCY, async (d) => {
  const file = fileNameOf(d.seq);
  try {
    const detail = (await getJson(`${API}/${d.seq}`)).insightDetail;
    if (SAVE_JSON) await writeFile(path.join(OUT, '_raw', `${d.seq}.json`), JSON.stringify(detail, null, 2));
    const md = extractBody(detail?.content);
    if (!md) throw new Error('본문이 비어 있음 (se-main-container 없음/공백)');
    d.title = cleanTitle(detail.title) || d.title;
    d.category = detail.showTagName || d.category;
    d.registered = ymd(detail.regYmdt);
    const tags = (detail.tags || []).map((t) => t.tagName).filter((t) => t && t !== d.category);
    const products = (detail.products || []).map((p) => p.name).filter(Boolean);
    const head = [
      '---',
      `title: ${yamlStr(d.title)}`,
      `category: ${yamlStr(d.category)}`,
      `tip_seq: ${d.seq}`,
      `source: ${yamlStr(`${PAGE}/${d.seq}`)}`,
      ...(tags.length ? [`tags: ${yamlList(tags)}`] : []),
      ...(products.length ? [`products: ${yamlList(products)}`] : []),
      `registered: ${yamlStr(d.registered)}`,
      '---',
      '',
    ];
    const text = `${head.join('\n')}# ${d.title}\n\n${md}\n`;
    d.file = file;
    if ((await readFile(path.join(OUT, file), 'utf8').catch(() => null)) === text) {
      kept++;
      return;
    }
    await writeFile(path.join(OUT, file), text);
    written++;
    console.log(`  ✓ ${file}  ${d.registered}  ${String(md.length).padStart(6)}자  ${d.title.slice(0, 44)}`);
  } catch (err) {
    d.error = err.message;
    if (have.includes(file)) d.file = file; // 실패하면 이전 판을 남긴다
    console.log(`  ✗ ${d.seq}  ${err.message}`);
  }
});

const failed = targets.filter((d) => d.error);
if (ONLY.size) {
  console.log(`\n완료: ${written + kept}/${targets.length}건 (INDEX.md 는 그대로 — 전체 갱신은 옵션 없이 다시 실행)`);
} else {
  const keep = new Set(docs.map((d) => d.file).filter(Boolean));
  const gone = have.filter((f) => !keep.has(f));
  for (const f of gone) await rm(path.join(OUT, f), { force: true });

  const lines = [
    '# 네이버애즈 광고 소식 & 팁',
    '',
    `출처: ${PAGE}`,
    `수집: ${docs.length - failed.length} / ${docs.length}건`,
    '',
    '등록일만 있고 수정일이 없는 글이다. 등록 순서와 요령을 볼 때 쓰고, 금액 · 조건 · 지금 화면은 도움말로 확인한다.',
    '',
  ];
  for (const cat of [...new Set(docs.map((d) => d.category))].sort()) {
    lines.push('', `## ${cat}`, '');
    for (const d of docs.filter((x) => x.category === cat && x.file)) lines.push(`- ${d.registered ?? ''} [${d.title}](${d.file})`);
  }
  if (failed.length) {
    lines.push('', '## 수집 실패', '');
    for (const f of failed) lines.push(`- ${f.seq} ${f.title}: ${f.error}`);
  }
  await writeFile(path.join(OUT, 'INDEX.md'), lines.join('\n') + '\n');
  console.log(
    `\n완료: 새로 쓰거나 바뀜 ${written} · 그대로 ${kept} · 정리 ${gone.length} · 실패 ${failed.length} → ${path.relative(process.cwd(), OUT) || OUT}/`
  );
}
if (failed.length) {
  console.log(`실패: ${failed.map((d) => d.seq).join(', ')}  → 다시 돌린다`);
  process.exitCode = 1;
}
