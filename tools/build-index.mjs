#!/usr/bin/env node
/**
 * build-index.mjs — 재수집 후 references/ 를 스킬이 쓰는 모양으로 정리한다.
 *
 * 수집기는 목차를 출력 폴더 안에 만들고 링크도 그 폴더 기준으로 쓴다. 스킬은 목차를 한 단계 위에 둔다.
 *
 *   references/faq/INDEX.md      → references/INDEX.md      링크 faq-0189.md      → faq/faq-0189.md
 *   references/notices/INDEX.md  → references/NOTICES.md    링크 notice-35979.md  → notices/notice-35979.md
 *   references/adguide/INDEX.md  → references/ADGUIDE.md    링크 adguide-0028.md  → adguide/adguide-0028.md
 *   references/tips/INDEX.md     → references/TIPS.md       링크 tip-0157.md      → tips/tip-0157.md
 *
 * 그리고
 *   references/CATEGORIES.md  도움말 · 등록 기준의 카테고리 지도. 목차는 통째로 읽기엔 크다 — 지도만 있으면 --cat 으로 좁힌다.
 *   references/REMOVED.md     목록에서 사라진 FAQ. 옛 INDEX.md 와 새 목차를 비교해 남긴다.
 *                             사용자가 옛 링크(faq/1491)를 들고 와도 "지금은 없다 · 언제 사라졌다 · 대신 볼 문서"를
 *                             말할 수 있게 한다. 이미 적힌 행의 「대체·비고」는 사람이 채운 것이라 보존한다.
 *   references/COLLECTED.json 원문마다 마지막으로 받은(=네이버와 맞춰 본) 날. 문서의 수집일 표기가 이 값을 따른다.
 *
 * 수집에 실패한 도움말이 있으면(목차에 "## 수집 실패") 아무것도 옮기지 않고 멈춘다 — 그대로 진행하면
 * 실패한 문서가 "사라진 문서"로 기록된다. 실패분을 --only 로 받고 --reindex 한 뒤 다시 돌린다.
 * 공지 · 등록 기준 · 팁은 실패가 있는 묶음만 건너뛴다.
 *
 *   node build-index.mjs            (tools/ 에서 실행. 새로 만든 목차만 처리한다)
 *   node build-index.mjs --prune    목록에서 사라진 문서의 파일도 지운다 — REMOVED.md 에 적은 뒤에. 증분 수집(--changed) 뒤에 쓴다
 */
import { readFile, writeFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REF = path.resolve(HERE, '..', 'references');
const FAQ = path.join(REF, 'faq');
const FAQ_SRC = path.join(FAQ, 'INDEX.md');
const FAQ_DEST = path.join(REF, 'INDEX.md');
const REMOVED = path.join(REF, 'REMOVED.md');
const COLLECTED = path.join(REF, 'COLLECTED.json');
/** 목차만 옮기면 되는 묶음 — 목록에서 사라진 문서의 파일은 수집기가 지운다. dir 이 COLLECTED.json 의 이름이기도 하다 */
const LISTS = [
  { dir: 'notices', dest: 'NOTICES.md', link: /\]\((notice-\d+\.md)\)/g, name: '공지' },
  { dir: 'adguide', dest: 'ADGUIDE.md', link: /\]\(((?:adguide|terms|policy)-\d+\.md)\)/g, name: '등록 기준 · 약관 · 정책' },
  { dir: 'tips', dest: 'TIPS.md', link: /\]\((tip-\d+\.md)\)/g, name: '광고 소식 & 팁' },
];

const unknown = process.argv.slice(2).filter((a) => a !== '--prune');
if (unknown.length) {
  console.error(`모르는 인자: ${unknown.join(' ')}   (쓸 수 있는 것: --prune)`);
  process.exit(2);
}
const PRUNE = process.argv.includes('--prune');

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const tryRead = (p) => readFile(p, 'utf8').catch(() => null);
const LICENSE_LINE = '라이선스: 아래 문서 본문의 저작권은 네이버(주)에 있습니다. NOTICE.md 참고.';

const faqSrc = await tryRead(FAQ_SRC);
for (const l of LISTS) l.src = await tryRead(path.join(REF, l.dir, 'INDEX.md'));
if (!faqSrc && !LISTS.some((l) => l.src)) {
  console.error(`새 목차가 없습니다 (references/{faq,${LISTS.map((l) => l.dir).join(',')}}/INDEX.md).
먼저 재수집하세요:  npm run update`);
  process.exit(1);
}

/** 목차 한 줄: - [제목](faq/faq-0189.md) — 수정 …   (## 카테고리 아래) */
function parseFaqIndex(t, prefix) {
  const out = new Map();
  let cat = '';
  const re = new RegExp(`^- \\[(.+)\\]\\(${prefix}faq-(\\d+)\\.md\\)`);
  for (const line of t.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      cat = h[1];
      continue;
    }
    const m = re.exec(line);
    if (m) out.set(Number(m[2]), { title: m[1], category: cat });
  }
  return out;
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const kb = (n) => `${Math.round(n / 1024)}KB`;
/** 목차의 "출처:" 줄 아래에 안내 줄을 붙인다. 이미 있는 줄은 다시 붙이지 않는다 (다시 돌려도 같은 결과). */
const addAfterSource = (t, extra) => {
  const missing = extra.filter((l) => !t.includes(l));
  return missing.length ? t.replace(/^출처: .*$/m, (m) => [m, ...missing].join('\n')) : t;
};
/** "## 제목" 절의 본문만 — 다음 "## " 절 앞까지 */
const section = (t, title) => {
  const parts = t.split(new RegExp(`^## ${title.replace(/[()]/g, '\\$&')}$`, 'm'));
  return parts.length > 1 ? parts[1].split(/^## /m)[0] : '';
};

// ── 1. FAQ 목차 ──────────────────────────────────────────────────────────
let faqReport = '';
if (faqSrc) {
  if (/^## 수집 실패$/m.test(faqSrc)) {
    const failed = [...section(faqSrc, '수집 실패').matchAll(/^- (\d+) /gm)].map((m) => m[1]);
    console.error(`수집 실패 ${failed.length}건이 있어 멈춥니다: ${failed.join(', ')}
  → OUT=../references/faq node fetch-faq.mjs --only ${failed.join(',')}
  → OUT=../references/faq node fetch-faq.mjs --reindex   그다음 이 스크립트를 다시`);
    process.exit(1);
  }

  const fresh = parseFaqIndex(faqSrc, '');
  // 목록에는 있지만 상세가 없는 고아 항목도 "아직 있는 것"으로 친다
  const orphanPart = section(faqSrc, '카테고리 미배정(고아) 항목');
  const stillListed = new Set([...fresh.keys(), ...[...orphanPart.matchAll(/^- (\d+) /gm)].map((m) => Number(m[1]))]);

  // 목차 ↔ 파일 대조
  const files = new Set((await readdir(FAQ)).filter((f) => /^faq-\d+\.md$/.test(f)).map((f) => Number(f.slice(4, -3))));
  const noFile = [...fresh.keys()].filter((s) => !files.has(s));
  const notListed = [...files].filter((s) => !fresh.has(s));
  if (noFile.length) {
    console.error(`목차에 있는데 파일이 없습니다: ${noFile.join(', ')} — 재수집이 덜 끝났습니다.`);
    process.exit(1);
  }

  // 사라진 문서
  const oldIndex = await tryRead(FAQ_DEST);
  const old = oldIndex ? parseFaqIndex(oldIndex, 'faq/') : new Map();
  const rows = new Map(); // seq → [title, category, date, note]
  const oldRemoved = (await tryRead(REMOVED)) || '';
  for (const m of oldRemoved.matchAll(/^\| faq-(\d+) \| (.*?) \| (.*?) \| (\d{4}-\d{2}-\d{2}) \| (.*?) \|$/gm)) {
    rows.set(Number(m[1]), [m[2], m[3], m[4], m[5]]);
  }
  const revived = [...rows.keys()].filter((s) => stillListed.has(s));
  for (const s of revived) rows.delete(s);
  const gone = [...old.keys()].filter((s) => !stillListed.has(s) && !rows.has(s));
  for (const s of gone) rows.set(s, [cell(old.get(s).title), cell(old.get(s).category), today, '']);

  if (rows.size || oldRemoved) {
    const lines = [
      '# 목록에서 사라진 도움말',
      '',
      '재수집 때 목차에서 빠진 FAQ 다. 원문 URL(`https://ads.naver.com/help/faq/<번호>`)도 더는 열리지 않는다.',
      '사용자가 옛 링크나 옛 글을 들고 오면 **지금 공식 도움말에 그 문서가 없다**고 말하고, 「대체·비고」의 문서로 답한다.',
      '삭제 전 내용을 현재 기준처럼 안내하지 않는다. `node scripts/search.mjs --show <번호>` 도 이 표를 보여 준다.',
      '',
      '「사라짐 확인」은 재수집에서 처음 빠진 것을 본 날이다(네이버가 실제로 내린 날은 그 이전일 수 있다).',
      '「대체·비고」는 사람이 채운다 — build-index.mjs 는 새로 사라진 행을 빈칸으로 더하고, 채운 칸은 건드리지 않는다.',
      '',
      '| 문서 | 제목 | 카테고리 | 사라짐 확인 | 대체·비고 |',
      '|---|---|---|---|---|',
      ...[...rows.entries()].sort((a, b) => a[0] - b[0]).map(([s, r]) => `| faq-${String(s).padStart(4, '0')} | ${r.join(' | ')} |`),
      '',
    ];
    await writeFile(REMOVED, lines.join('\n'));
  }

  let t = faqSrc.replace(/\]\((faq-\d+\.md)\)/g, '](faq/$1)');
  t = addAfterSource(t, [LICENSE_LINE, '목록에서 사라진 문서: REMOVED.md']);
  await writeFile(FAQ_DEST, t);
  await rm(FAQ_SRC, { force: true });

  // 사라진 문서의 파일 — REMOVED.md 에 적힌 것만 지운다
  const pruned = PRUNE ? notListed.filter((s) => rows.has(s)) : [];
  for (const s of pruned) await rm(path.join(FAQ, `faq-${String(s).padStart(4, '0')}.md`), { force: true });
  const left = notListed.filter((s) => !pruned.includes(s));

  faqReport =
    `references/INDEX.md 갱신 — 문서 ${fresh.size}건` +
    (left.length ? ` (목차에 없는 파일 ${left.length}건: ${left.slice(0, 8).join(', ')}${left.length > 8 ? ' …' : ''})` : '') +
    (pruned.length ? ` (사라진 문서의 파일 ${pruned.length}건을 지웠다: ${pruned.join(', ')})` : '') +
    `\nreferences/REMOVED.md — 사라진 문서 ${rows.size}건` +
    (gone.length ? ` (이번에 새로 ${gone.length}건: ${gone.map((s) => `faq-${String(s).padStart(4, '0')}`).join(', ')})` : '') +
    (revived.length ? ` · 되살아난 ${revived.length}건 제외` : '');
  if (gone.length) faqReport += `\n  → REMOVED.md 의 새 행에 「대체·비고」를 채운다 (search.mjs 로 같은 주제의 지금 문서를 찾아서)`;
}

// ── 2. 공지 · 등록 기준 · 팁 목차 ─────────────────────────────────────────
for (const l of LISTS.filter((x) => x.src)) {
  if (/^## 수집 실패$/m.test(l.src)) {
    console.error(`${l.name} 수집 실패가 있어 ${l.dest} 를 갱신하지 않습니다 — 수집기를 다시 돌리세요 (실패한 것만 다시 받는다).`);
    process.exitCode = 1;
    continue;
  }
  const t = addAfterSource(l.src.replace(l.link, `](${l.dir}/$1)`), [LICENSE_LINE]);
  await writeFile(path.join(REF, l.dest), t);
  await rm(path.join(REF, l.dir, 'INDEX.md'), { force: true });
  l.report = `references/${l.dest} 갱신 — ${l.name} ${t.split(`](${l.dir}/`).length - 1}건 (${kb(Buffer.byteLength(t))})`;
}

// ── 3. CATEGORIES.md ────────────────────────────────────────────────────
// 카테고리 순서는 목차의 '## ' 등장 순서를 따른다. 네이버 자신의 정보 구조라,
// 가나다순으로 다시 정렬하면 오히려 찾기 어려워진다.
/** 폴더의 문서를 분류마다 센다 → { files, kinds: 분류 수, roots: Map(대분류 → { total, subs: [[하위, n]] }) } */
async function countCategories(dir, re, indexText) {
  const files = (await readdir(path.join(REF, dir)).catch(() => [])).filter((f) => re.test(f));
  const counts = new Map();
  for (const f of files) {
    const m = /^category: (.*)$/m.exec(await readFile(path.join(REF, dir, f), 'utf8'));
    let cat = '(미분류)';
    if (m) {
      try {
        cat = JSON.parse(m[1].trim());
      } catch {
        cat = m[1].trim();
      }
    }
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const listed = [...indexText.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const roots = new Map();
  for (const cat of new Set([...listed, ...counts.keys()])) { // 목차에 없던 카테고리도 빠뜨리지 않는다
    const n = counts.get(cat);
    if (!n) continue;
    const [root, ...rest] = cat.split(' > ');
    if (!roots.has(root)) roots.set(root, { total: 0, subs: [] });
    const r = roots.get(root);
    r.total += n;
    r.subs.push([rest.join(' > '), n]);
  }
  return { files, kinds: counts.size, roots };
}
const indexText = (await tryRead(FAQ_DEST)) || '';
const help = await countCategories('faq', /^faq-\d+\.md$/, indexText);
const rules = await countCategories('adguide', /^(?:adguide|terms|policy)-\d+\.md$/, (await tryRead(path.join(REF, 'ADGUIDE.md'))) || '');

const indexSize = indexText ? (await stat(FAQ_DEST)).size : 0;
const cats = [
  '# 카테고리 지도',
  '',
  `문서 ${help.files.length}건 / 대분류 ${help.roots.size}개 / 카테고리 ${help.kinds}개. 네이버 도움말 자신의 분류 순서를 그대로 따른다.`,
  '',
  '검색어가 잘 안 걸릴 때 여기서 범위를 잡고 다시 찾는다:',
  '',
  '```bash',
  'node scripts/search.mjs "<질의>" --cat "<카테고리 일부>"',
  'node scripts/search.mjs --cat "<카테고리 일부>"     # 질의 없이 훑기 (조회수 순)',
  '```',
  '',
  `문서 전체 목록은 \`INDEX.md\` — ${kb(indexSize)}라 통째로 읽지 말고 grep 하거나 search.mjs 를 쓸 것.`,
  '',
];
const tree = ({ roots }, level) => {
  for (const [root, r] of roots) {
    cats.push(`${level} ${root} — ${r.total}건`, '');
    for (const [sub, n] of r.subs) cats.push(sub ? `- ${sub} (${n})` : `- (루트 직속) (${n})`);
    cats.push('');
  }
};
tree(help, '##');
if (rules.files.length) {
  cats.push(
    '## 광고 등록 기준 · 약관 · 정책의 분류',
    '',
    `문서 ${rules.files.length}건. 같은 업종이라도 상품마다 기준이 따로 있다 — 첫 칸(상품)이 묻는 상품과 같은지 본다.`,
    '`node scripts/search.mjs "<질의>" --adguide --cat "<상품이나 분류>"` 로 좁힌다. 전체 목록은 `ADGUIDE.md`.',
    ''
  );
  tree(rules, '###');
}
await writeFile(path.join(REF, 'CATEGORIES.md'), cats.join('\n'));

// ── 4. 수집일 ───────────────────────────────────────────────────────────
const collected = JSON.parse((await tryRead(COLLECTED)) || '{}');
if (faqReport) collected.faq = today;
for (const l of LISTS) if (l.report) collected[l.dir] = today;
await writeFile(COLLECTED, JSON.stringify(collected, null, 2) + '\n');

console.log(
  [
    faqReport,
    ...LISTS.map((l) => l.report),
    `references/CATEGORIES.md 갱신 — 도움말 대분류 ${help.roots.size}개 / 카테고리 ${help.kinds}개 / INDEX.md ${kb(indexSize)}`,
  ]
    .filter(Boolean)
    .join('\n')
);
