#!/usr/bin/env node
/**
 * check-skill.mjs — 스킬 본문이 원문과 어긋나지 않았는지 기계로 대조한다.
 *
 * 왜: 2026-12 재수집에서 SKILL.md 가 (1) 목록에서 사라진 도움말(faq-1491)을 진단 문서로 가리키고
 * (2) 바뀐 화면(쇼핑검색 품질지수)과 옛 공지 범위(애즈 어시스턴트 미제공 상품)를 그대로 들고 있었고
 * (3) UPDATES.md 의 ⚠ 표가 이미 고쳐진 도움말까지 덮어쓰고 있었다. 사람이 다시 읽어서는 매번 놓친다.
 *
 *   node check-skill.mjs          (tools/ 에서. npm run check / npm run refresh 의 마지막 단계)
 *   node check-skill.mjs --fix    5번의 개수 · 수집일 표기를 실제 값으로 고친 뒤 대조한다 (문장은 고치지 않는다)
 *
 * 보는 것
 *   1. SKILL.md · README.md · UPDATES.md 의 faq-NNNN 이 살아 있는가
 *      (사라진 문서는 REMOVED.md 나 "사라진/사라졌다"를 함께 말하는 문단에서만 허용)
 *   2. 공지 번호(notice-NNNNN · "공지 NNNNN")가 references/notices/ 에 있는가 — 1년 창 밖으로 밀려나면 실패
 *   3. UPDATES.md 의 ⚠ 표가 살아 있는 도움말만 가리키는가, 항목마다 시행 기간(meta) 줄이 있는가, REMOVED.md 행이 되살아나지 않았는가
 *   4. probes.json — fact: 인용한 문장이 원문에 그대로 있는가 / override: ⚠ 가 덮어쓰는 옛 문장이 도움말에 아직 남았는가
 *   5. 문서 개수(도움말 · 공지 · 사라진 문서 · [AI작성] · 카테고리)와 수집일 표기가 실제 · COLLECTED.json 과 같은가
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeMisses } from '../scripts/core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REF = path.join(ROOT, 'references');
const read = (p) => readFile(path.join(ROOT, p), 'utf8');
const tryRead = (p) => read(p).catch(() => null);

const unknown = process.argv.slice(2).filter((a) => a !== '--fix');
if (unknown.length) {
  console.error(`모르는 인자: ${unknown.join(' ')}   (쓸 수 있는 것: --fix)`);
  process.exit(2);
}
const FIX = process.argv.includes('--fix');

const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);

// ── 원문 ────────────────────────────────────────────────────────────────
const faq = new Map(); // seq → 본문 전체
for (const f of (await readdir(path.join(REF, 'faq'))).filter((x) => /^faq-\d+\.md$/.test(x))) {
  faq.set(Number(f.slice(4, -3)), await readFile(path.join(REF, 'faq', f), 'utf8'));
}
const notices = new Map();
for (const f of (await readdir(path.join(REF, 'notices')).catch(() => [])).filter((x) => /^notice-\d+\.md$/.test(x))) {
  notices.set(Number(f.slice(7, -3)), await readFile(path.join(REF, 'notices', f), 'utf8'));
}
const removed = new Set();
for (const m of ((await tryRead('references/REMOVED.md')) || '').matchAll(/^\| faq-(\d+) \|/gm)) removed.add(Number(m[1]));

// ── 1·2. 문서 번호 ──────────────────────────────────────────────────────
const REMOVED_TALK = /REMOVED\.md|사라진|사라졌|사라짐/;
for (const d of ['SKILL.md', 'README.md', 'references/UPDATES.md']) {
  const text = await tryRead(d);
  if (text === null) continue;
  const lines = text.split('\n');
  let start = 0;
  for (let i = 0; i <= lines.length; i++) {
    if (i < lines.length && lines[i].trim()) continue;
    const para = lines.slice(start, i);
    const talksRemoved = para.some((l) => REMOVED_TALK.test(l));
    para.forEach((line, k) => {
      const at = `${d}:${start + k + 1}`;
      for (const m of line.matchAll(/faq-(\d{4})/g)) {
        const seq = Number(m[1]);
        if (faq.has(seq)) continue;
        if (removed.has(seq) && talksRemoved) continue;
        fail(at, removed.has(seq) ? `사라진 문서 faq-${m[1]} 를 "사라졌다"는 말 없이 가리킨다` : `없는 문서 faq-${m[1]}`);
      }
      const ids = [...line.matchAll(/notice-(\d{5})/g)].map((m) => m[1]);
      for (const m of line.matchAll(/공지 ((?:\d{5})(?:\s*[·,]\s*\d{5})*)/g)) ids.push(...m[1].match(/\d{5}/g));
      for (const id of ids) {
        if (!notices.has(Number(id))) fail(at, `references/notices/ 에 없는 공지 ${id} — 1년 창 밖으로 밀려났으면 그 항목을 정리한다`);
      }
    });
    start = i + 1;
  }
}

// ── 3. ⚠ 표 · 묘비 ──────────────────────────────────────────────────────
const updates = (await tryRead('references/UPDATES.md')) || '';
for (const m of updates.matchAll(/^\|\s*faq-(\d+)\s*\|/gm)) {
  if (!faq.has(Number(m[1]))) fail('references/UPDATES.md', `⚠ 표가 없는 문서 faq-${m[1]} 를 덮어쓴다`);
}
for (const [, date, title, next] of updates.matchAll(/^## (\d{4}-\d{2}-\d{2}) · (.*)\n(.*)$/gm)) {
  const at = `references/UPDATES.md 「${date} · ${title}」`;
  const meta = /^<!-- meta: effective=(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?; notices=(\d+(?:,\d+)*) -->$/.exec(next);
  if (!meta) {
    fail(at, '제목 바로 아래에 <!-- meta: effective=YYYY-MM-DD[..YYYY-MM-DD]; notices=번호[,번호] --> 줄이 없다');
    continue;
  }
  if (meta[1] !== date) fail(at, `meta 의 시행일 ${meta[1]} 이 제목의 날짜와 다르다`);
  if (meta[2] && meta[2] < meta[1]) fail(at, `meta 의 끝나는 날 ${meta[2]} 이 시작보다 이르다`);
  for (const id of meta[3].split(',')) if (!notices.has(Number(id))) fail(at, `meta 의 공지 ${id} 가 references/notices/ 에 없다`);
}
for (const seq of removed) if (faq.has(seq)) fail('references/REMOVED.md', `faq-${String(seq).padStart(4, '0')} 가 되살아났다 — 행을 지운다 (build-index.mjs 가 다음 재수집 때 지운다)`);
for (const m of ((await tryRead('references/REMOVED.md')) || '').matchAll(/^\| faq-(\d+) \|.*\| ([^|]*) \|$/gm)) {
  for (const r of m[2].matchAll(/faq-(\d{4})/g)) {
    if (!faq.has(Number(r[1]))) fail('references/REMOVED.md', `faq-${m[1]} 의 대체 문서 faq-${r[1]} 도 없다`);
  }
}

// ── 4. 인용 대조 ────────────────────────────────────────────────────────
const { probes } = JSON.parse(await readFile(path.join(HERE, 'probes.json'), 'utf8'));
for (const p of probes) {
  const [kind, num] = p.doc.split('-');
  const src = (kind === 'faq' ? faq : notices).get(Number(num));
  if (!src) {
    fail(`probe ${p.doc}`, `원문이 없다 (${p.claim})`);
    continue;
  }
  const fix =
    p.kind === 'override'
      ? '네이버가 도움말을 고쳤다 → UPDATES.md 의 ⚠ 행(과 이 probe)을 지운다'
      : '원문이 바뀌었다 → 원문을 읽고 SKILL.md/UPDATES.md 의 그 문장을 고친다';
  for (const m of probeMisses(p, src)) fail(`probe ${p.doc}`, `"${m.text}" 가 ${m.now === 'gone' ? '없다' : '생겼다'} — ${p.claim}. ${fix}`);
}

// ── 5. 개수 · 수집일 표기 ───────────────────────────────────────────────
const titles = [...faq.values()].map((s) => /^title: (.*)$/m.exec(s)?.[1] || '');
const ai = titles.filter((t) => t.includes('[AI작성]')).length;
const catHead = /대분류 (\d+)개 \/ 카테고리 (\d+)개/.exec((await tryRead('references/CATEGORIES.md')) || '');
const collected = JSON.parse((await tryRead('references/COLLECTED.json')) || '{}');
const windowStart = /^범위: (\d{4}-\d{2}-\d{2}) 이후 등록분/m.exec((await tryRead('references/NOTICES.md')) || '')?.[1];
const inKorean = (d) => (d || '').replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1년 $2월 $3일');
if (!collected.faq || !collected.notices) fail('references/COLLECTED.json', '수집일(faq · notices)이 없다 — build-index.mjs 가 쓴다');
// [표기(그룹 1 = 값), 실제 값, 이름].  "N건 중 상위" 는 검색 결과 수(출력 예시)이지 문서 수가 아니다 → (?!\s*중)
const LABELS = [
  [/도움말 (\d{3,4})건(?!\s*중)/g, faq.size, '도움말 수'],
  [/도움말 (\d{3,4})건 중 \*\*/g, faq.size, '도움말 수'],
  [/\+ 본문 (\d{4})\)/g, faq.size, '도움말 수'],
  [/(\d{3,4})건 원문/g, faq.size, '도움말 수'],
  [/`references\/faq\/` (\d{3,4})건/g, faq.size, '도움말 수'],
  [/원문 (\d{4})건/g, faq.size, '도움말 수'],
  [/(\d{4})개 문서 — \*\*네이버애즈 도움말/g, faq.size, '도움말 수'],
  [/all ([\d,]{5}) official/g, faq.size, '도움말 수'],
  [/([\d,]{5}) \*\*NAVER Ads Help/g, faq.size, '도움말 수'],
  [/공지 (?:원문 )?(\d{3})건(?!\s*중)/g, notices.size, '공지 수'],
  [/(\d{3})개 문서 — \*\*네이버애즈 공지사항/g, notices.size, '공지 수'],
  [/(\d{3}) \*\*NAVER Ads notices/g, notices.size, '공지 수'],
  [/사라진 도움말 (\d+)건/g, removed.size, '사라진 문서 수'],
  [/\[AI작성\]` 문서가 (\d+)건/g, ai, '[AI작성] 수'],
  [/(\d+)건\(\d+%\)은 네이버가 AI로 작성한/g, ai, '[AI작성] 수'],
  [/(\d+)개 대분류/g, catHead ? Number(catHead[1]) : NaN, '대분류 수'],
  [/대분류 \/ (\d+)개 카테고리/g, catHead ? Number(catHead[2]) : NaN, '카테고리 수'],
  [/(\d{4}-\d{2}-\d{2}) 수집/g, collected.faq, '도움말 수집일'],
  [/수집은 (\d{4}-\d{2}-\d{2})/g, collected.faq, '도움말 수집일'],
  [/수집 시점은 (\d{4}-\d{2}-\d{2})/g, collected.faq, '도움말 수집일'],
  [/수집 시점: (\d{4}년 \d{1,2}월 \d{1,2}일)/g, inKorean(collected.faq), '도움말 수집일'],
  [/수집: 도움말 (\d{4}-\d{2}-\d{2})/g, collected.faq, '도움말 수집일'],
  [/· 공지 (\d{4}-\d{2}-\d{2}) \(최근/g, collected.notices, '공지 수집일'],
  [/(\d{4}-\d{2}-\d{2}) 이후 등록분/g, windowStart, '공지 범위의 첫날'],
];
const fixed = [];
for (const d of ['SKILL.md', 'README.md', 'NOTICE.md', 'references/UPDATES.md', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json']) {
  const raw = await tryRead(d);
  if (raw === null) continue;
  // 「변경 기록」은 그때의 값을 적은 역사라 대조하지도 고치지도 않는다
  const history = /^## 변경 기록\n[\s\S]*?(?=^## |(?![\s\S]))/m.exec(raw)?.[0];
  const before = history ? raw.replace(history, () => '\0') : raw;
  let after = before;
  for (const [re, want, what] of LABELS) {
    after = after.replace(re, (all, got) => {
      if (typeof want === 'number' ? Number(got.replace(/,/g, '')) === want : got === want) return all;
      if (!FIX || !want) {
        fail(d, `${what} 표기 "${all}" ≠ 실제 ${want}${FIX ? '' : ' — --fix 로 고친다'}`);
        return all;
      }
      fixed.push(`${d}: ${what} ${got} → ${want}`);
      return all.replace(got, () => (got.includes(',') ? want.toLocaleString('en-US') : String(want)));
    });
  }
  if (after !== before) await writeFile(path.join(ROOT, d), history ? after.replace('\0', () => history) : after);
}

// ── 결과 ────────────────────────────────────────────────────────────────
console.log(`도움말 ${faq.size}건 · 공지 ${notices.size}건 · 사라진 도움말 ${removed.size}건 · 대조 ${probes.length}건`);
if (fixed.length) console.log(`표기 ${fixed.length}곳을 고쳤다\n${[...new Set(fixed)].map((l) => `  · ${l}`).join('\n')}`);
if (problems.length) {
  console.log(`\n✗ 어긋난 곳 ${problems.length}개\n`);
  for (const p of problems) console.log(`  · ${p}`);
  process.exit(1);
}
console.log('✓ 번호·공지·⚠ 표·인용 문장·개수 표기 모두 원문과 맞다');
