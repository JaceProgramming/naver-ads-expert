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
 *   1. SKILL.md · README.md · UPDATES.md 가 가리키는 문서(faq · adguide · terms · policy · tip)가 살아 있는가
 *      (사라진 문서는 REMOVED.md 나 "사라진/사라졌다"를 함께 말하는 문단에서만 허용)
 *   2. 공지 번호(notice-NNNNN · "공지 NNNNN")가 references/notices/ 에 있는가 — 1년 창 밖으로 밀려나면 실패
 *   3. UPDATES.md 의 ⚠ 표가 살아 있는 문서만 가리키는가, 항목마다 시행 기간(meta) 줄이 있는가, REMOVED.md 행이 되살아나지 않았는가
 *   4. probes.json — fact: 인용한 문장이 원문에 그대로 있는가 / override: ⚠ 가 덮어쓰는 옛 문장이 원문에 아직 남았는가
 *   5. 문서 개수(원문 묶음 다섯 · 사라진 문서 · [AI작성] · 카테고리)와 수집일 표기가 실제 · COLLECTED.json 과 같은가
 *   6. setup/*.md(세팅 안내서) — [화면 이름] · 「인용」 · 단위가 붙은 숫자가 모두 그 아래 「근거:」 줄의 문서에 있는가
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PICTURE, koreaDate, parseUpdates, probeMisses } from '../scripts/core.mjs';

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
const docs = new Map(); // faq-0189 · notice-35979 · adguide-0028 · terms-01 · policy-03 · tip-0157 → 파일 전체
for (const dir of ['faq', 'notices', 'adguide', 'tips']) {
  for (const f of await readdir(path.join(REF, dir)).catch(() => [])) {
    if (/^[a-z]+-\d+\.md$/.test(f)) docs.set(f.slice(0, -3), await readFile(path.join(REF, dir, f), 'utf8'));
  }
}
const kind = (k) => [...docs].filter(([id]) => id.startsWith(`${k}-`));
const count = Object.fromEntries(['faq', 'notice', 'adguide', 'terms', 'policy', 'tip'].map((k) => [k, kind(k).length]));
const meta = (id, name) => new RegExp(`^${name}: "?([^"\\n]*)`, 'm').exec(docs.get(id))?.[1] || '';
const removed = new Set([...((await tryRead('references/REMOVED.md')) || '').matchAll(/^\| (faq-\d+) \|/gm)].map((m) => m[1]));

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
      for (const [id] of line.matchAll(/\b(?:faq|adguide|tip)-\d{4}\b|\b(?:terms|policy)-\d{2}\b/g)) {
        if (docs.has(id) || (removed.has(id) && talksRemoved)) continue;
        fail(at, removed.has(id) ? `사라진 문서 ${id} 를 "사라졌다"는 말 없이 가리킨다` : `없는 문서 ${id}`);
      }
      const ids = [...line.matchAll(/notice-(\d{5})/g)].map((m) => m[1]);
      for (const m of line.matchAll(/공지 ((?:\d{5})(?:\s*[·,]\s*\d{5})*)/g)) ids.push(...m[1].match(/\d{5}/g));
      for (const id of ids) {
        if (!docs.has(`notice-${id}`)) fail(at, `references/notices/ 에 없는 공지 ${id} — 1년 창 밖으로 밀려났으면 그 항목을 정리한다`);
      }
    });
    start = i + 1;
  }
}

// ── 3. ⚠ 표 · 묘비 ──────────────────────────────────────────────────────
const updates = (await tryRead('references/UPDATES.md')) || '';
const { overrides, entries } = parseUpdates(updates);
for (const id of overrides.keys()) if (!docs.has(id)) fail('references/UPDATES.md', `⚠ 표가 없는 문서 ${id} 를 덮어쓴다`);
for (const [, date, title, next] of updates.matchAll(/^## (\d{4}-\d{2}-\d{2}) · (.*)\n(.*)$/gm)) {
  const at = `references/UPDATES.md 「${date} · ${title}」`;
  const when = /^<!-- meta: effective=(\d{4}-\d{2}-\d{2})(?:\.\.(\d{4}-\d{2}-\d{2}))?; notices=(\d+(?:,\d+)*) -->$/.exec(next);
  if (!when) {
    fail(at, '제목 바로 아래에 <!-- meta: effective=YYYY-MM-DD[..YYYY-MM-DD]; notices=번호[,번호] --> 줄이 없다');
    continue;
  }
  if (when[1] !== date) fail(at, `meta 의 시행일 ${when[1]} 이 제목의 날짜와 다르다`);
  if (when[2] && when[2] < when[1]) fail(at, `meta 의 끝나는 날 ${when[2]} 이 시작보다 이르다`);
  for (const id of when[3].split(',')) if (!docs.has(`notice-${id}`)) fail(at, `meta 의 공지 ${id} 가 references/notices/ 에 없다`);
}
for (const id of removed) if (docs.has(id)) fail('references/REMOVED.md', `${id} 가 되살아났다 — 행을 지운다 (build-index.mjs 가 다음 재수집 때 지운다)`);
for (const [, id, instead] of ((await tryRead('references/REMOVED.md')) || '').matchAll(/^\| (faq-\d+) \|.*\| ([^|]*) \|$/gm)) {
  for (const [r] of instead.matchAll(/faq-\d{4}/g)) if (!docs.has(r)) fail('references/REMOVED.md', `${id} 의 대체 문서 ${r} 도 없다`);
}

// ── 4. 인용 대조 ────────────────────────────────────────────────────────
const { probes } = JSON.parse(await readFile(path.join(HERE, 'probes.json'), 'utf8'));
for (const p of probes) {
  const src = docs.get(p.doc);
  if (!src) {
    fail(`probe ${p.doc}`, `원문이 없다 (${p.claim})`);
    continue;
  }
  const fix =
    p.kind === 'override'
      ? '네이버가 원문을 고쳤다 → UPDATES.md 의 ⚠ 행(과 이 probe)을 지운다'
      : '원문이 바뀌었다 → 원문을 읽고 SKILL.md/UPDATES.md 의 그 문장을 고친다';
  for (const m of probeMisses(p, src)) fail(`probe ${p.doc}`, `"${m.text}" 가 ${m.now === 'gone' ? '없다' : '생겼다'} — ${p.claim}. ${fix}`);
}

// ── 5. 개수 · 수집일 표기 ───────────────────────────────────────────────
const ai = kind('faq').filter(([id]) => meta(id, 'title').includes('[AI작성]')).length;
const catHead = /대분류 (\d+)개 \/ 카테고리 (\d+)개/.exec((await tryRead('references/CATEGORIES.md')) || '');
const collected = JSON.parse((await tryRead('references/COLLECTED.json')) || '{}');
const missing = ['faq', 'notices', 'adguide', 'tips'].filter((k) => !collected[k]);
if (missing.length) fail('references/COLLECTED.json', `수집일(${missing.join(' · ')})이 없다 — build-index.mjs 가 쓴다`);
const oldest = Object.values(collected).sort()[0]; // 묶음마다 받은 날이 다르면 가장 이른 날을 말한다
const windowStart = /^범위: (\d{4}-\d{2}-\d{2}) 이후 등록분/m.exec((await tryRead('references/NOTICES.md')) || '')?.[1];
// [표기(그룹 1 = 값), 실제 값, 이름].  "N건 중 상위" 는 검색 결과 수(출력 예시)이지 문서 수가 아니다
const LABELS = [
  [/(?:원문|문서) ([\d,]{5})건/g, docs.size, '전체 문서 수'],
  [/(?<!사라진 )도움말 ([\d,]{3,5})건(?! 중 상위)/g, count.faq, '도움말 수'],
  [/등록 기준 (\d{3})건/g, count.adguide, '등록 기준 수'],
  [/약관 · 운영정책 (\d+)개 조/g, count.terms + count.policy, '약관 · 운영정책 수'],
  [/팁 (\d{2,3})건/g, count.tip, '팁 수'],
  [/공지 (?:원문 )?(\d{3})건/g, count.notice, '공지 수'],
  [/사라진 도움말 (\d+)건/g, removed.size, '사라진 문서 수'],
  [/\[AI작성\]` 문서가 (\d+)건/g, ai, '[AI작성] 수'],
  [/(\d+)개 대분류/g, catHead ? Number(catHead[1]) : NaN, '대분류 수'],
  [/대분류 \/ (\d+)개 카테고리/g, catHead ? Number(catHead[2]) : NaN, '카테고리 수'],
  [/([\d,]{5}) official documents/g, docs.size, '전체 문서 수'],
  [/([\d,]{5}) help articles/g, count.faq, '도움말 수'],
  [/(\d{3}) ad registration standards/g, count.adguide, '등록 기준 수'],
  [/(\d+) articles of terms and operating policy/g, count.terms + count.policy, '약관 · 운영정책 수'],
  [/(\d{2,3}) tips/g, count.tip, '팁 수'],
  [/(\d{3}) notices/g, count.notice, '공지 수'],
  [/(\d+) help articles carry an `\[AI작성\]`/g, ai, '[AI작성] 수'],
  [/(\d{4}-\d{2}-\d{2}) 수집/g, oldest, '수집일'],
  [/[Cc]ollected on (\d{4}-\d{2}-\d{2})/g, oldest, '수집일'],
  [/(\d{4}-\d{2}-\d{2}) 이후 등록분/g, windowStart, '공지 범위의 첫날'],
];
const fixed = [];
for (const d of ['SKILL.md', 'README.md', 'README.en.md', 'NOTICE.md', 'references/UPDATES.md', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json']) {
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

// ── 6. 세팅 안내서 ──────────────────────────────────────────────────────
// 안내서의 문장은 바로 아래 「근거:」 줄의 문서가 받친다. 화면 이름 · 인용 · 숫자가 그 문서에 없으면 네이버가 바꾼 것이거나 잘못 적은 것이다
const squash = (s) =>
  s.replace(PICTURE, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[\s\\*'‘’"“”「」]+/g, '').toLowerCase();
const CLAIMS = [
  ['화면 이름', /\[([^\]\n]+)\](?!\()/g],
  ['인용', /「([^」\n]+)」/g],
  ['숫자', /((?:\d[\d,.]*\s*(?:원|자|개|%)?\s*[~×]\s*)?\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|원|자|개월|개|영업일|일|시간|분|%|장|MB|KB|GB|픽셀|점|년|회))/g],
];
const guides = (await readdir(path.join(REF, 'setup')).catch(() => [])).filter((f) => f.endsWith('.md'));
let claims = 0;
for (const f of guides) {
  const at = (i) => `references/setup/${f}:${i + 1}`;
  const lines = (await read(`references/setup/${f}`)).split('\n');
  let said = []; // 아직 근거를 못 만난 [줄 번호, 종류, 말]
  const orphan = () => {
    for (const [i, what, text] of said) fail(at(i), `${what} "${text}" 아래에 「근거:」 줄이 없다`);
    said = [];
  };
  lines.forEach((line, i) => {
    for (const [, to] of line.matchAll(/\]\(([\w-]+\.md)\)/g)) if (!guides.includes(to)) fail(at(i), `없는 안내서 ${to}`);
    if (line.startsWith('#')) return orphan();
    if (!line.startsWith('근거: ')) {
      const text = line.replace(/`search\.mjs [^`]*`/g, ''); // 명령 예시는 화면 이름이 아니다
      for (const [what, re] of CLAIMS) for (const [, x] of text.matchAll(re)) said.push([i, what, x]);
      return;
    }
    const ids = [...line.matchAll(/\b((?:faq|adguide|terms|policy|tip|notice)-\d+)(?: \((\d{4}-\d{2}-\d{2})\))?/g)];
    const sources = ids.filter(([, id]) => docs.has(id) || fail(at(i), `없는 문서 ${id}`)).map(([, id]) => squash(docs.get(id)));
    lines[i] = line.replace(/\b((?:faq|adguide|terms|policy|tip|notice)-\d+)(?: \(\d{4}-\d{2}-\d{2}\))?/g, (all, id) => {
      const now = `${id} (${meta(id, 'updated') || meta(id, 'registered')})`;
      if (all !== now && docs.has(id) && !FIX) fail(at(i), `${all} 의 수정일은 ${now} 이다 — --fix 로 고친다`);
      return docs.has(id) ? now : all;
    });
    for (const [, id] of ids) if (overrides.has(id) && !line.includes('⚠')) fail(at(i), `${id} 에는 ⚠ 가 있다(${overrides.get(id)}) — 「근거:」 줄에 ⚠ 와 이유를 적는다`);
    claims += said.length;
    for (const [j, what, text] of said) {
      const want = squash(text);
      const inSource = what === '숫자' ? (src) => new RegExp(`(?<!\\d[\\d,.]*)${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(src) : (src) => src.includes(want);
      if (!sources.some(inSource)) fail(at(j), `${what} "${text}" 가 근거 문서(${ids.map(([, id]) => id).join(' · ')})에 없다`);
    }
    said = [];
  });
  orphan();
  if (FIX) await writeFile(path.join(REF, 'setup', f), lines.join('\n'));
}

// ── 결과 ────────────────────────────────────────────────────────────────
console.log(
  `도움말 ${count.faq} · 공지 ${count.notice} · 등록 기준 ${count.adguide} · 약관 · 정책 ${count.terms + count.policy} · 팁 ${count.tip} (모두 ${docs.size}건) · 사라진 도움말 ${removed.size}건\n` +
    `인용 대조 ${probes.length}건 · 세팅 안내서 ${guides.length}개의 화면 이름 · 인용 · 숫자 ${claims}곳`,
);
if (fixed.length) console.log(`표기 ${fixed.length}곳을 고쳤다\n${[...new Set(fixed)].map((l) => `  · ${l}`).join('\n')}`);
// 기간이 끝났는데 ⚠ 가 남은 항목은 틀린 것이 아니라 치울 때가 된 것이라 알리기만 한다
const flagged = new Set([...updates.matchAll(/^\| \S+ \|.*\| (\d{4}-\d{2}-\d{2}) [^|]*\|$/gm)].map((m) => m[1]));
const ended = entries.filter((e) => e.to && e.to < koreaDate(new Date()) && flagged.has(e.from));
if (ended.length) console.log(`⏰ 기간이 끝났는데 ⚠ 가 남아 있다 — ⚠ 표의 행을 지우고, 이 날짜를 말하는 SKILL.md · 안내서 문장을 고친다\n${ended.map((e) => `  · UPDATES.md 「${e.heading}」 (~${e.to})`).join('\n')}`);
if (problems.length) {
  console.log(`\n✗ 어긋난 곳 ${problems.length}개\n`);
  for (const p of problems) console.log(`  · ${p}`);
  process.exit(1);
}
console.log('✓ 문서 번호 · ⚠ 표 · 인용 문장 · 개수 표기 · 세팅 안내서가 모두 원문과 맞다');
