#!/usr/bin/env node
/**
 * daily.mjs — 하루치 원문 갱신. 네이버에서 바뀐 문서를 받아 스킬과 대조하고, 올려도 되는지 정한다.
 *
 *   node daily.mjs             받고 대조만 한다. 커밋하지 않는다 (npm run daily)
 *   node daily.mjs --commit    올려도 되면 커밋까지 한다. 푸시는 하지 않는다 (.github/workflows/daily.yml 이 쓴다)
 *   node daily.mjs --reviewed  지금 커밋에 있는 공지를 모두 봤다고 reviewed.json 에 적는다. 네이버에 묻지 않는다
 *
 * 판정
 *   멈춤    받기가 실패했거나, 한꺼번에 너무 많이 사라지거나 바뀌었다. 아무것도 커밋하지 않고 종료 코드 1
 *   그대로  바뀐 문서가 없다. 받은 날이 닷새 넘게 지났을 때만 날짜를 새로 적는다 — 이레가 넘으면 스킬이 답마다 ⚠ 를 띄운다
 *   올림    바뀐 원문을 커밋한다. 마지막 버전에서 이레가 지났고 대조를 통과했으면 버전도 올린다
 *
 * 원문은 사람을 기다리지 않는다 — 우리 안내서와 어긋나도 네이버의 새 글이 맞다. 사람이 할 일(새 공지를 UPDATES.md 에 넣을지,
 * 원문이 고쳐져 어긋난 문장)은 out/daily/review.md 에 적고, 워크플로가 이슈 하나로 올린다.
 */
import { spawnSync } from 'node:child_process';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { koreaDate, parseDoc, parseRemoved } from '../scripts/core.mjs';
import { REF, ROOT, readSources } from './docs.mjs';

const TOOLS = path.join(ROOT, 'tools');
const OUT = path.join(TOOLS, 'out', 'daily');
const REVIEWED = path.join(TOOLS, 'reviewed.json');
const KINDS = [
  { dir: 'faq', name: '도움말', fetch: ['fetch-faq.mjs', '--changed'] },
  { dir: 'notices', name: '공지', fetch: ['fetch-notices.mjs'] },
  { dir: 'adguide', name: '등록 기준 · 약관', fetch: ['fetch-adguide.mjs'] },
  { dir: 'tips', name: '팁', fetch: ['fetch-tips.mjs'] },
];
/** 이 도구가 고치는 것 전부 — 여기 없는 파일은 커밋하지 않는다 */
const TOUCHED = ['references', 'SKILL.md', 'README.md', 'README.en.md', 'NOTICE.md', 'CHANGELOG.md', '.claude-plugin'];

const VERSION_EVERY = 7; // 일
const DATE_EVERY = 5; // 일
// 네이버가 덜 준 목록이나 깨진 수집기 때문에 멀쩡한 원문을 버리지 않게. 한 달 기준이고, 오래 쉬었으면 쉰 만큼 늘린다
const MAX_DROP = 20; // 건
const MAX_DROP_RATE = 0.03;
const MAX_CHANGE_RATE = 0.3;

const args = process.argv.slice(2);
const unknown = args.filter((a) => !['--commit', '--reviewed'].includes(a));
if (unknown.length) {
  console.error(`모르는 인자: ${unknown.join(' ')}   (쓸 수 있는 것: --commit · --reviewed)`);
  process.exit(2);
}
const COMMIT = args.includes('--commit');

const today = koreaDate(new Date());
const daysSince = (day) => Math.round((Date.parse(today) - Date.parse(day)) / 864e5);
const text = (...p) => readFile(path.join(ROOT, ...p), 'utf8').catch(() => '');
const sh = (cmd, argv, opt = {}) => {
  const r = spawnSync(cmd, argv, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...opt });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}` };
};
const git = (...argv) => {
  const r = sh('git', argv);
  if (!r.ok) stop(`git ${argv[0]} 실패 — ${r.out.trim()}`);
  return r.out;
};
/** GitHub Actions 의 다음 단계가 읽는 값 */
const output = (k, v) => process.env.GITHUB_OUTPUT && appendFile(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
const summary = (md) => process.env.GITHUB_STEP_SUMMARY && appendFile(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
function stop(why) {
  console.error(`\n멈춤 — ${why}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${why.replace(/\n/g, '%0A')}`);
  process.exit(1);
}

/** 폴더 → 파일 이름 → { fm, body } */
const snapshot = async () => Object.fromEntries(Object.entries(await readSources()).map(([dir, list]) => [dir, new Map(list.map(([f, src]) => [f, parseDoc(src)]))]));
const facts = ({ fm }) => JSON.stringify({ ...fm, read_count: undefined }); // 조회수는 날마다 오른다
const stamp = ({ fm }) => fm.modified_at || fm.updated || fm.registered;
const link = ({ fm }) => `[${fm.title.replace(/[[\]]/g, '\\$&')}](${fm.source})`;

if (args.includes('--reviewed')) {
  if (git('status', '--porcelain', '--', 'references/notices').trim()) stop('커밋하지 않은 공지가 있다. 먼저 커밋한다');
  const commit = git('log', '-1', '--format=%H', '--', 'references/notices').trim(); // 공지가 마지막으로 바뀐 커밋 — 그 뒤의 내 커밋은 번호가 바뀌어도 된다
  await writeFile(REVIEWED, `${JSON.stringify({ commit }, null, 2)}\n`);
  console.log(`reviewed.json — ${commit.slice(0, 7)} 까지의 공지를 모두 봤다`);
  process.exit(0);
}
if (COMMIT && git('status', '--porcelain').trim()) stop('커밋하지 않은 변경이 있다. 먼저 정리한다');
const before = await snapshot();

/* ── 받기 ─────────────────────────────────────────────────────────────────── */

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const collected = Object.values(JSON.parse((await text('references', 'COLLECTED.json')) || '{}')).sort()[0] ?? today;

for (const k of KINDS) {
  const r = sh(process.execPath, k.fetch, { cwd: TOOLS, env: { ...process.env, OUT: path.join(REF, k.dir) } });
  if (!r.ok) stop(`${k.name} 받기 실패\n${r.out.trim().split('\n').slice(-6).join('\n')}`);
  console.log(`✓ ${k.name} 받음`);
}
const tidy = sh(process.execPath, ['build-index.mjs', '--prune'], { cwd: TOOLS });
if (!tidy.ok) stop(`목차 정리 실패\n${tidy.out.trim().split('\n').slice(-6).join('\n')}`);

/* ── 무엇이 달라졌나 ──────────────────────────────────────────────────────── */

const after = await snapshot();
const oldest = /^범위: (\d{4}-\d{2}-\d{2}) 이후 등록분/m.exec(await text('references', 'NOTICES.md'))?.[1] ?? '';
const months = Math.max(1, daysSince(collected) / 30);
for (const k of KINDS) {
  const [was, now] = [before[k.dir], after[k.dir]];
  const gone = [...was].filter(([f]) => !now.has(f));
  k.total = now.size;
  const kept = [...now].filter(([f]) => was.has(f));
  k.added = now.size - kept.length;
  k.changed = kept.filter(([f, d]) => was.get(f).body !== d.body).length;
  k.dated = kept.filter(([f, d]) => was.get(f).body === d.body && facts(was.get(f)) !== facts(d)).length;
  k.expired = gone.filter(([, d]) => k.dir === 'notices' && d.fm.registered < oldest).length; // 1년이 지난 공지는 빠지는 것이 정상이다
  k.removed = gone.length - k.expired;

  if (k.removed > Math.min(MAX_DROP, was.size * MAX_DROP_RATE) * months) stop(`${k.name} ${k.removed}건이 한꺼번에 사라졌다 (${was.size}건 가운데). 네이버에서 정말 지운 것인지 사람이 본다`);
  if (k.changed > was.size * MAX_CHANGE_RATE * months) stop(`${k.name} ${k.changed}건의 본문이 한꺼번에 바뀌었다 (${was.size}건 가운데). 수집기가 깨진 것은 아닌지 사람이 본다`);
}
const counts = (k) => [k.added && `새로 ${k.added}`, k.changed && `고쳐짐 ${k.changed}`, k.dated && `날짜나 분류만 바뀜 ${k.dated}`, k.removed && `사라짐 ${k.removed}`, k.expired && `1년이 지나 빠짐 ${k.expired}`].filter(Boolean).join(' · ');
const moved = KINDS.filter((k) => k.added + k.changed + k.dated + k.removed > 0);
console.log(`\n${KINDS.map((k) => `${k.name} ${k.total}건${counts(k) ? ` — ${counts(k)}` : ''}`).join('\n')}`);

/* ── 대조 ─────────────────────────────────────────────────────────────────── */

const check = sh(process.execPath, ['check-skill.mjs', '--fix'], { cwd: TOOLS });
const items = (from) => check.out.split(from)[1]?.split('\n\n').find((p) => p.includes('  · '))?.split('\n').filter((l) => l.startsWith('  · ')).map((l) => l.slice(4)) ?? [];
const wrong = items(/^✗ 어긋난 곳.*$/m);
if (!check.ok && !wrong.length) stop(`대조가 끝까지 돌지 못했다\n${check.out.trim().split('\n').slice(-6).join('\n')}`);
const ended = items(/^⏰ .*$/m);
const late = [];
for (const f of ['SKILL.md', 'references/UPDATES.md']) {
  (await text(f)).split('\n').forEach((line, i) => {
    for (const [said, day] of line.matchAll(/(\d{4}-\d{2}-\d{2})(?:부터)?\s?(?:종료 )?\(?예정/g)) if (day <= today) late.push(`${f}:${i + 1} — 시행일이 됐는데 「${said}」으로 적혀 있다`);
  });
}
const orphans = [...parseRemoved(await text('references', 'REMOVED.md'))].filter(([, r]) => !r.note).map(([seq, r]) => `faq-${String(seq).padStart(4, '0')} 「${r.title}」`);

// 마지막으로 모두 본 커밋과 견줘 새로 생겼거나 본문이 달라진 공지. 네이버는 수정일만 한꺼번에 바꾸기도 해서 날짜로 가르지 않는다
const seen = JSON.parse(await readFile(REVIEWED, 'utf8')).commit;
const known = new Set(git('ls-tree', '-r', '--name-only', seen, '--', 'references/notices').split('\n').map((f) => path.basename(f)));
const edited = new Set(git('diff', '--name-only', seen, '--', 'references/notices').split('\n').map((f) => path.basename(f)));
const old = (f) => parseDoc(git('show', `${seen}:references/notices/${f}`));
const unseen = [...after.notices]
  .map(([f, d]) => ({ f, d, note: !known.has(f) ? '' : edited.has(f) && old(f).body !== d.body ? ' — 고쳐짐' : null }))
  .filter((x) => x.note !== null)
  .sort((a, b) => (stamp(a.d) < stamp(b.d) ? 1 : -1));

const list = (title, lines) => (lines.length ? [`### ${title} (${lines.length})`, '', ...lines.map((l) => `- ${l}`), ''] : []);
const review = [
  ...list('원문이 고쳐져 어긋난 문장', wrong),
  ...list('시행일이 지난 「예정」', late),
  ...list('기간이 끝났는데 남은 ⚠', ended),
  ...list('대신 볼 문서를 안 적은 사라진 도움말', orphans),
  ...list('아직 안 본 공지', unseen.map(({ f, d, note }) => `${stamp(d).slice(0, 10)} ${link(d)} \`${f.slice(0, -3)}\`${note}`)),
];
if (review.length) {
  const how = `날마다 도는 갱신이 적는 목록이에요. 모두 처리하면 저절로 닫혀요.

- **공지**: 도움말이나 안내서와 다른 내용이면 \`references/UPDATES.md\` 에 넣어요. 다 봤으면 \`git pull\` 뒤에 \`node tools/daily.mjs --reviewed\` 를 돌리고 \`tools/reviewed.json\` 을 올려요
- **나머지**: 적힌 문장을 지금 원문에 맞게 고치고 \`node tools/check-skill.mjs\` 로 확인해요
`;
  await writeFile(path.join(OUT, 'review.md'), `${[how, ...review].join('\n')}\n`);
}

/* ── 버전 ─────────────────────────────────────────────────────────────────── */

/** 마지막 버전 뒤로 원문이 얼마나 달라졌나 — 커밋마다 센 것을 더하지 않고 그때와 지금을 견준다 */
function sinceVersion() {
  const rev = git('log', '-1', '--format=%H', '-G"version": "', '--', '.claude-plugin/plugin.json').trim();
  const at = (k) => git('diff', '--cached', '--no-renames', '--name-status', rev, '--', `references/${k.dir}`).split('\n').map((l) => l.split('\t')).filter(([s, f]) => s && /-\d+\.md$/.test(f));
  return KINDS.map((k) => {
    const rows = at(k);
    const of = (s) => rows.filter(([x]) => x === s).map(([, f]) => f);
    const lost = of('D');
    const then = (f) => parseDoc(git('show', `${rev}:${f}`));
    const expired = lost.filter((f) => k.dir === 'notices' && then(f).fm.registered < oldest).length;
    const changed = of('M').filter((f) => then(f).body !== after[k.dir].get(path.basename(f)).body).length;
    return { ...k, added: of('A').length, changed, dated: 0, removed: lost.length - expired, expired, news: of('A').map((f) => path.basename(f)) };
  });
}

async function bump() {
  const log = await text('CHANGELOG.md');
  const [, old, day] = /^## (\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)/m.exec(log) ?? stop('CHANGELOG.md 에서 마지막 버전을 못 찾았다');
  const kinds = sinceVersion();
  if (daysSince(day) < VERSION_EVERY || !kinds.some((k) => k.added + k.changed + k.removed)) return '';
  const version = old.replace(/\d+$/, (n) => Number(n) + 1);
  for (const [f, times] of [['.claude-plugin/plugin.json', 1], ['.claude-plugin/marketplace.json', 2]]) {
    const parts = (await text(f)).split(`"version": "${old}"`);
    if (parts.length !== times + 1) stop(`${f} 의 버전이 ${old} 가 아니다`);
    await writeFile(path.join(ROOT, f), parts.join(`"version": "${version}"`));
  }
  const news = kinds.find((k) => k.dir === 'notices').news.map((f) => after.notices.get(f)).sort((a, b) => (stamp(a) < stamp(b) ? 1 : -1));
  const notes = [
    `네이버 원문을 다시 받았다 (${today} 수집).`,
    '',
    ...kinds.filter(counts).map((k) => `- ${k.name} ${k.total}건 — ${counts(k)}`),
    ...(news.length ? ['', '새 공지', ...news.slice(0, 20).map((d) => `- ${d.fm.registered} ${link(d)}`), ...(news.length > 20 ? [`- 그 밖에 ${news.length - 20}건`] : [])] : []),
    '',
  ].join('\n');
  await writeFile(path.join(ROOT, 'CHANGELOG.md'), log.replace(/^## /m, () => `## ${version} (${today})\n\n${notes}\n## `));
  await writeFile(path.join(OUT, 'notes.md'), notes);
  return version;
}

/* ── 커밋 ─────────────────────────────────────────────────────────────────── */

const stale = daysSince(collected) >= DATE_EVERY;
let said = moved.length ? '바뀐 원문을 올린다' : stale ? '바뀐 문서는 없고 받은 날만 새로 적는다' : '바뀐 문서가 없다';
if (COMMIT && (moved.length || stale)) {
  git('add', '--', ...TOUCHED);
  const version = check.ok ? await bump() : '';
  if (version) git('add', '--', ...TOUCHED);
  const what = moved.map((k) => `${k.name} ${counts(k)}`).join(', ') || '바뀐 문서 없음, 받은 날만';
  git('commit', '-q', '-m', `원문 갱신 ${today}: ${what}${version ? ` → ${version}` : ''}`);
  await output('committed', 'true');
  if (version) await output('version', version);
  said += `\n${git('log', '-1', '--format=%h %s').trim()}`;
}
console.log(`\n${said}${review.length ? `\n\n사람이 볼 것\n\n${review.join('\n')}` : ''}`);
await summary([`### ${said.split('\n')[0]}`, '', '| 원문 | 지금 | 달라진 것 |', '|---|---|---|', ...KINDS.map((k) => `| ${k.name} | ${k.total} | ${counts(k) || '—'} |`), '', ...review].join('\n'));
