#!/usr/bin/env node
/**
 * 네이버 광고(네이버애즈) 공지사항 원문 수집기
 *
 * 도움말(FAQ)은 "지금 어떻게 동작하나"를, 공지는 "무엇이 언제부터 바뀌나"를 말한다.
 * 도움말은 공지보다 늦게 고쳐진다 — 2026-10-23 공지된 쇼핑검색 품질지수 종료가 도움말에
 * 들어간 건 11-26 이었다. 그래서 공지 원문도 근거 자료로 둔다.
 *
 *   GET /sub/api/v1/notices?page={1..}&pageSize=20   목록 (최신 등록순. pageSize 상한 20 — 50 이면 400)
 *   GET /sub/api/v1/notices/{id}                      상세 (renderHtml = 스마트에디터 HTML, contents = 평문)
 *
 * 증분이 기본이다. 이미 받은 파일의 modified_at 이 목록의 modDate 와 같으면 상세를 다시 부르지 않는다.
 * 기간 밖으로 밀려난 공지 파일은 지운다. 고정(pinned) 공지는 기간과 무관하게 둔다.
 * 관측 결과는 NOTES.md "공지사항" 절에 있다.
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/ads-help/fetch-notices.mjs
 *   사본  naver-ads-expert 리포의 tools/fetch-notices.mjs  (references/notices/ 재수집용)
 * shared.mjs 와 함께 바이트 동일하게 유지한다.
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

const API = `${BASE}/sub/api/v1/notices`;
const PAGE = `${BASE}/notice`; // 사람이 보는 URL
const OUT = process.env.OUT || path.join(HERE, 'out-notices');
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);
const PAGE_SIZE = 20; // 관측된 상한. 더 크면 400 이 온다
const WINDOW_DAYS = Number(process.env.WINDOW_DAYS || 365);

const USAGE = `사용법: node fetch-notices.mjs [옵션]     (출력 폴더: 환경변수 OUT, 기본 ./out-notices)

  (옵션 없음)          최근 ${WINDOW_DAYS}일 공지를 증분 수집 — 바뀐 것만 상세를 받고, 기간 밖 파일은 지운다
  --since 2026-01-01   그 날짜 이후 등록분 (기본: 오늘 - WINDOW_DAYS)
  --list               목록만 출력 (파일 안 씀)
  --only 35877,35979   해당 공지만 받는다 (다른 파일·INDEX 는 그대로)
  --force              바뀌지 않은 공지도 상세를 다시 받는다
  --json               원본 JSON 도 OUT/_raw/ 에 보존
  -h, --help           이 도움말

환경변수: OUT · CONCURRENCY(4) · TIMEOUT_MS(20000) · WINDOW_DAYS(365)`;

const args = parseArgs(
  process.argv.slice(2),
  { '--list': false, '--force': false, '--json': false, '--since': true, '--only': true },
  USAGE
);

const LIST_ONLY = Boolean(args['--list']);
const FORCE = Boolean(args['--force']);
const SAVE_JSON = Boolean(args['--json']);
const ONLY = new Set(
  (args['--only'] || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean)
);
// 공지 날짜는 한국 시간이다 — 기간의 시작일도 한국 시간으로 센다
const kstDate = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(d);
const SINCE = args['--since'] || kstDate(new Date(Date.now() - WINDOW_DAYS * 86400e3));

if (!/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) {
  console.error(`--since 는 YYYY-MM-DD 형식이어야 합니다: "${SINCE}"`);
  process.exit(2);
}
if (args['--only'] && !ONLY.size) {
  console.error(`--only 에 번호가 없습니다: "${args['--only']}"`);
  process.exit(2);
}

const fileNameOf = (id) => `notice-${String(id).padStart(5, '0')}.md`;

/* ------------------------------------------------------------------ list */

/** 최신 등록순으로 페이지를 넘기다가, 고정 공지가 아닌 항목이 전부 SINCE 이전인 페이지에서 멈춘다. */
async function fetchList() {
  const items = [];
  let total = 0;
  let pages = 0;
  for (let page = 1; ; page++) {
    const res = await getJson(`${API}?page=${page}&pageSize=${PAGE_SIZE}`);
    pages++;
    const list = res.item || [];
    total = res.pageInfo?.totalSize ?? total;
    let fresh = 0;
    for (const it of list) {
      const reg = ymd(it.regDate);
      if (it.isPinned || reg >= SINCE) items.push(it);
      if (!it.isPinned && reg >= SINCE) fresh++;
    }
    const last = res.pageInfo?.totalPageSize ?? page;
    if (!list.length || page >= last || fresh === 0) break;
  }
  // 고정 공지는 매 페이지 맨 위에 다시 실릴 수 있다 — id 로 중복 제거
  const seen = new Map();
  for (const it of items) if (!seen.has(it.id)) seen.set(it.id, it);
  const out = [...seen.values()].sort((a, b) => (a.regDate < b.regDate ? 1 : a.regDate > b.regDate ? -1 : b.id - a.id));
  return { items: out, total, pages };
}

/* ------------------------------------------------------------ front matter */

function attachmentNames(detail) {
  return (detail.attachments || [])
    .map((a) => a?.fileName || a?.originalFileName || a?.name || a?.url || JSON.stringify(a))
    .filter(Boolean);
}

function frontMatter(n, detail) {
  const lines = [
    '---',
    `title: ${yamlStr(detail.title || n.title)}`,
    `category: ${yamlStr(detail.category?.categoryName || n.category?.categoryName || '(미분류)')}`,
    `notice_id: ${n.id}`,
    `source: ${yamlStr(`${PAGE}/${n.id}`)}`,
    `registered: ${yamlStr(ymd(detail.regDate || n.regDate))}`,
    `updated: ${yamlStr(ymd(detail.modDate || n.modDate || n.regDate))}`,
    `modified_at: ${yamlStr(detail.modDate || n.modDate || n.regDate)}`,
  ];
  if (typeof detail.readCount === 'number') lines.push(`read_count: ${detail.readCount}`);
  if (detail.isPinned) lines.push('pinned: true');
  if (detail.isEmergency) lines.push('emergency: true');
  const att = attachmentNames(detail);
  if (att.length) lines.push(`attachments: ${yamlList(att)}`);
  if (detail.legacyNoticeUrl) lines.push(`legacy_source: ${yamlStr(detail.legacyNoticeUrl)}`);
  lines.push('---', '');
  return lines.join('\n');
}

/** 스마트에디터 본문이 없으면 평문(contents)으로 대신한다. 줄바꿈은 하드 개행으로 살린다. */
function bodyOf(detail) {
  const md = extractBody(detail.renderHtml);
  if (md) return md;
  const plain = (detail.contents || '')
    .replace(/\u200b/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return plain ? plain.replace(/\n(?!\n)/g, '  \n') : null;
}

/* ----------------------------------------------------------------- index */

async function writeIndex(items, total) {
  const lines = [
    '# 네이버 광고(네이버애즈) 공지사항',
    '',
    `출처: ${PAGE}`,
    `범위: ${SINCE} 이후 등록분 + 고정 공지 — 전체 공지 ${total.toLocaleString()}건 중 ${items.length}건`,
    '',
    '공지는 "무엇이 언제부터 바뀌나"를 말한다. 일정에는 대부분 "내부 사정에 따라 변동될 수 있다"는 단서가 붙는다.',
    '제목의 (수정)·(업데이트N) 은 같은 공지를 고쳐 다시 올린 것이다 — 등록일이 그때로 바뀐다.',
    '',
  ];
  let month = '';
  for (const n of items) {
    if (!n.file) continue;
    const m = ymd(n.regDate).slice(0, 7);
    if (m !== month) {
      month = m;
      lines.push('', `## ${m}`, '');
    }
    const upd = ymd(n.modDate) && ymd(n.modDate) !== ymd(n.regDate) ? `, 수정 ${ymd(n.modDate)}` : '';
    const pin = n.isPinned ? ' · 고정' : '';
    lines.push(`- ${ymd(n.regDate)} [${n.title}](${n.file}) — ${n.category?.categoryName || '(미분류)'}${upd}${pin}`);
  }
  const failed = items.filter((n) => n.error);
  if (failed.length) {
    lines.push('', '## 수집 실패', '');
    for (const f of failed) lines.push(`- ${f.id} ${f.title}: ${f.error}`);
  }
  await writeFile(path.join(OUT, 'INDEX.md'), lines.join('\n') + '\n');
}

/* ------------------------------------------------------------------- main */

console.log(`공지 목록 조회… (${SINCE} 이후 등록분 + 고정 공지)`);
const { items, total, pages } = await fetchList();
console.log(`  전체 ${total.toLocaleString()}건 중 ${items.length}건 (목록 ${pages}쪽)`);

if (LIST_ONLY) {
  for (const n of items) {
    console.log(
      `  ${ymd(n.regDate)}  ${String(n.id).padStart(5)}  [${n.category?.categoryName || '-'}] ${n.title}${n.isPinned ? '  (고정)' : ''}`
    );
  }
  process.exit(0);
}

await mkdir(OUT, { recursive: true });
if (SAVE_JSON) await mkdir(path.join(OUT, '_raw'), { recursive: true });

// 이미 받은 파일 — modified_at 이 같으면 다시 받지 않는다
const existing = new Map();
for (const f of (await readdir(OUT)).filter((x) => /^notice-\d+\.md$/.test(x))) {
  const { fm } = readFrontMatter(await readFile(path.join(OUT, f), 'utf8'));
  existing.set(Number(fm.notice_id), { file: f, modifiedAt: fm.modified_at });
}

let targets = items;
if (ONLY.size) {
  targets = items.filter((n) => ONLY.has(n.id));
  const missing = [...ONLY].filter((id) => !targets.some((n) => n.id === id));
  // 기간 밖 공지도 --only 로는 받을 수 있게 한다 (목록에 없으니 상세만 부른다)
  for (const id of missing) targets.push({ id, title: `공지 ${id}`, outside: true });
}

let fetched = 0;
let skipped = 0;
await pool(targets, CONCURRENCY, async (n) => {
  const have = existing.get(n.id);
  if (!FORCE && !ONLY.size && have && have.modifiedAt === n.modDate) {
    n.file = have.file;
    skipped++;
    return;
  }
  try {
    const detail = await getJson(`${API}/${n.id}`);
    if (SAVE_JSON) await writeFile(path.join(OUT, '_raw', `${n.id}.json`), JSON.stringify(detail, null, 2));
    const md = bodyOf(detail);
    if (!md) throw new Error('본문이 비어 있음 (renderHtml·contents 모두 없음)');
    const title = detail.title || n.title;
    const file = fileNameOf(n.id);
    await writeFile(path.join(OUT, file), `${frontMatter(n, detail)}# ${title}\n\n${md}\n`);
    Object.assign(n, {
      file,
      title,
      regDate: detail.regDate || n.regDate,
      modDate: detail.modDate || n.modDate,
      category: detail.category || n.category,
    });
    fetched++;
    console.log(`  ✓ ${file}  ${ymd(n.regDate)}  ${String(md.length).padStart(5)}자  ${title.slice(0, 40)}`);
  } catch (err) {
    n.error = err.message;
    if (have) n.file = have.file; // 실패하면 이전 판을 남긴다
    console.log(`  ✗ ${n.id}  ${err.message}`);
  }
});

const failed = targets.filter((n) => n.error);

if (!ONLY.size) {
  // 기간 밖으로 밀려난(또는 삭제된) 공지 파일 정리
  const keep = new Set(items.map((n) => n.file).filter(Boolean));
  let removed = 0;
  for (const [, have] of existing) {
    if (!keep.has(have.file)) {
      await rm(path.join(OUT, have.file), { force: true });
      removed++;
    }
  }
  await writeIndex(items, total);
  console.log(
    `\n완료: 새로 받음 ${fetched} · 그대로 ${skipped} · 정리 ${removed} · 실패 ${failed.length} → ${path.relative(process.cwd(), OUT) || OUT}/`
  );
} else {
  console.log(`\n완료: ${fetched}/${targets.length}건 (INDEX.md 는 그대로 — 전체 목록 갱신은 옵션 없이 다시 실행)`);
}
if (failed.length) {
  console.log(`실패: ${failed.map((n) => n.id).join(', ')}  → node fetch-notices.mjs --only ${failed.map((n) => n.id).join(',')}`);
  process.exitCode = 1;
}
