#!/usr/bin/env node
/**
 * build-packs.mjs — 앱에 올릴 묶음 둘을 tools/out/packs/ 에 만든다. 원문은 바꾸지 않는다.
 *
 *   node build-packs.mjs        (tools/ 에서. npm run packs)
 *
 * naver-ads-expert-skill.zip   스킬을 zip 으로 받는 앱(Claude · Gemini · ChatGPT 업무용). 저장소를 그대로 압축하면 파일이
 *                              2천 개가 넘어 받아 주지 않으므로 원문을 pack-NN.md 로 합친다. search 는 두 모양을 다 읽는다.
 *                              앱이 아는 확장자만 남기려고 스크립트는 .js 로 바꿔 넣는다
 * naver-ads-expert-files.zip   스킬을 못 넣는 곳(ChatGPT 프로젝트 · NotebookLM 등). 파일 다섯 개와 지침 하나.
 *                              잘라서 찾아 읽는 방식이라 어느 조각에도 출처가 들어가게 출처 줄을 되풀이해 넣는다
 *
 * 만든 뒤에 스스로 확인한다 — 합친 판의 검색 결과가 저장소와 똑같은가, 빠진 문서가 없는가, 앱의 한도 안인가.
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PICTURE, docId, parseUpdates, screenNames } from '../scripts/core.mjs';
import { REF, ROOT, parseSources, readSources } from './docs.mjs';

const OUT = path.join(ROOT, 'tools', 'out', 'packs');
const SKILL = path.join(OUT, 'naver-ads-expert');
const FILES = path.join(OUT, 'naver-ads-expert-files');
const PER_PACK = 40;

const die = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const swap = (text, from, to) => (text.split(from).length === 2 ? text.replace(from, () => to) : die(`SKILL.md 에서 이 문장을 한 번 찾지 못했다 — build-packs.mjs 를 맞춘다: ${from}`));
const tree = async (dir) => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? tree(path.join(dir, e.name)) : [path.join(dir, e.name)])))).flat();
const zip = (name, dir) => execFileSync('zip', ['-qrX', `${name}.zip`, dir], { cwd: OUT });

await rm(OUT, { recursive: true, force: true });
await mkdir(FILES, { recursive: true });
const version = JSON.parse(await readFile(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;
const collected = Object.values(JSON.parse(await readFile(path.join(REF, 'COLLECTED.json'), 'utf8'))).sort()[0];
const docs = await readSources();

// ── 1. 스킬 zip ─────────────────────────────────────────────────────────
for (const f of ['SKILL.md', 'LICENSE', 'NOTICE.md', 'scripts']) await cp(path.join(ROOT, f), path.join(SKILL, f), { recursive: true });
await cp(REF, path.join(SKILL, 'references'), { recursive: true, filter: (src) => !/[/\\](?:faq|adguide|notices|tips)[/\\][a-z]+-\d+\.md$/.test(src) });
for (const [dir, list] of Object.entries(docs)) {
  for (let i = 0; i < list.length; i += PER_PACK) {
    const text = list.slice(i, i + PER_PACK).map(([f, src]) => `<!-- file: ${f} -->\n${src.endsWith('\n') ? src : `${src}\n`}`).join('');
    await writeFile(path.join(SKILL, 'references', dir, `pack-${String(i / PER_PACK + 1).padStart(2, '0')}.md`), text);
  }
}
let skill = await readFile(path.join(SKILL, 'SKILL.md'), 'utf8');
skill = swap(skill, '(파일은 `references/faq/faq-0189.md`)', '(이 판은 문서를 `pack-NN.md` 로 합쳐 두었다. 문서 하나는 언제나 `--show` 로 연다)');
skill = swap(skill, '로 찾고, 답하기 전에 `UPDATES.md`', '로 찾고(문서 번호는 그 위의 가장 가까운 `<!-- file: … -->` 줄이다), 답하기 전에 `UPDATES.md`');
skill = swap(skill, '네이버 원문. 파일 번호는 네이버 원문 번호', `네이버 원문. ${PER_PACK}건씩 pack-NN.md 로 합쳐 두었다`);
skill = swap(skill, /^allowed-tools: .*\n/m.exec(skill)?.[0] ?? 'allowed-tools:', ''); // Claude Code 의 허락 창에만 쓰는 줄이다
skill = skill.replace(/^tools\/ .*\n/m, '').trimEnd();
skill += `\n\n이 판은 앱에 올리는 ${version} 이다(${collected}에 받은 문서). 앱에 올린 스킬은 저절로 새로워지지 않는다 — 오래됐다는 ⚠ 가 뜨면 https://github.com/JaceProgramming/naver-ads-expert 에서 새 zip 을 받아 다시 올리라고 알린다.\n`;
await writeFile(path.join(SKILL, 'SKILL.md'), skill);
for (const name of ['search', 'core']) await rename(path.join(SKILL, 'scripts', `${name}.mjs`), path.join(SKILL, 'scripts', `${name}.js`));
await writeFile(path.join(SKILL, 'scripts', 'package.json'), '{ "type": "module" }\n');
const js = (t) => t.replace(/\b(search|core)\.mjs\b/g, '$1.js');
const inSkill = await tree(SKILL);
for (const f of inSkill.filter((x) => !/[/\\]pack-\d+\.md$/.test(x))) await writeFile(f, js(await readFile(f, 'utf8')));
zip('naver-ads-expert-skill', 'naver-ads-expert');

// ── 2. 파일 다섯 개 ─────────────────────────────────────────────────────
const parsed = parseSources(docs);
const every = Object.values(parsed).flat();
const updates = await readFile(path.join(REF, 'UPDATES.md'), 'utf8');
const { overrides } = parseUpdates(updates);
const day = (d) => (d.kind === 'tip' ? `등록 ${d.registered}` : d.effective ? `시행 ${d.effective}` : `수정 ${d.updated}`);
const REPEAT = 1200; // 글자. 이만큼 지날 때마다 출처를 다시 적는다
/** 문서 하나 — 첫 줄이 출처, 그림 주소는 빼고, 본문의 제목은 문서 제목보다 낮춘다 */
function section(d) {
  const id = docId(d);
  const body = d.body.replace(/^\s*# .*\n/, '').replace(PICTURE, '(그림)').replace(/(?:\(그림\)\s*){2,}/g, '(그림)\n\n').replace(/^#{1,4} /gm, '#### ').trim();
  let since = 0;
  const parts = body.split(/\n{2,}/).map((p) => {
    since += p.length;
    if (since < REPEAT) return p;
    since = 0;
    return `${p}\n\n(${id} 「${d.title}」 · ${day(d)} · ${d.source} — 이어서)`;
  });
  if (since < REPEAT / 4 && parts.length > 1) parts.push(parts.pop().replace(/\n\n\([^\n]* — 이어서\)$/, ''));
  return `## ${id} — ${d.title}\n${day(d)} · ${d.source} · ${d.category}\n${overrides.has(id) ? `⚠ 그대로 인용하지 않는다: ${overrides.get(id)}\n` : ''}\n${parts.join('\n\n')}\n`;
}
const SETUP = /^(?:광고 시작하기|광고 상품|광고 등록|광고 검토)/;
const guides = await Promise.all((await readdir(path.join(REF, 'setup'))).sort((a, b) => (b === 'start.md') - (a === 'start.md') || a.localeCompare(b)).map((f) => readFile(path.join(REF, 'setup', f), 'utf8')));
/** 스크립트가 없는 곳에서 읽는 글이다 — 스크립트를 부르는 말을 파일 이름으로 바꾸고, 제목을 한 단계 낮춘다 */
const plain = (t) => t.replace(/^<!--.*-->\n/gm, '').replace(/^- .*(?:scripts\/search\.mjs|--notices|check-skill\.mjs).*\n/gm, '').replace(/ `node scripts\/search\.mjs [^`]*` [^.\n]*\./g, '').replace(/`search\.mjs ("[^"]+") --adguide`/g, '4-ad-standards.md 에서 $1').replace(/`search\.mjs --show (\d{4}-\d{2}-\d{2})` 에 있다/g, '위의 $1 항목에 있다').replace(/^(#+) /gm, '#$1 ');
const names = screenNames(every).filter((x) => !x.old).map((x) => `- [${x.name}] — ${docId(x.docs[0].d)}`);
const books = {
  '1-start-here.md': [
    `# 네이버애즈 안내 — 여기부터 읽는다\n\n네이버 공식 문서 원문 ${every.length}건을 ${collected}에 받아 파일 다섯 개로 묶었다(판 ${version}).`,
    plain(updates),
    ...guides.map((g) => plain(g).replace(/\[([^\]\n]+)\]\([a-z-]+\.md\)/g, '「$1」')),
    `## 공식 문서에 나오는 메뉴 · 버튼 이름\n\n여기에도 문서에도 없는 이름은 공식 문서에서 확인되지 않은 화면이다.\n\n${names.join('\n')}`,
    plain(await readFile(path.join(REF, 'REMOVED.md'), 'utf8')),
  ],
  '2-help-setup.md': ['# 네이버애즈 도움말 — 시작하기 · 광고 상품 · 광고 등록 · 광고 검토', ...parsed.faq.filter((d) => SETUP.test(d.category)).map(section)],
  '3-help-operation.md': ['# 네이버애즈 도움말 — 운영 · 도구 · 입찰 · 성과 · 결제 · 계정', ...parsed.faq.filter((d) => !SETUP.test(d.category)).map(section)],
  '4-ad-standards.md': ['# 네이버애즈 광고 등록 기준 · 이용약관 · 운영정책 — 기준은 상품마다 다르다', ...parsed.adguide.map(section)],
  '5-notices-tips.md': ['# 네이버애즈 공지(최근 1년) · 운영 팁', ...[...parsed.notices].reverse().map(section), ...parsed.tips.map(section)],
};
const OWNER = `원문의 저작권은 네이버(주)에 있다. ${collected}에 받은 것이고, 지금 화면과 다르면 출처 주소의 원문이 맞다. 비공식 자료다 — https://github.com/JaceProgramming/naver-ads-expert`;
for (const [f, [title, ...rest]] of Object.entries(books)) await writeFile(path.join(FILES, f), `${[title.trim(), OWNER, ...rest.map((p) => p.trim())].join('\n\n')}\n`);
const count = (kind) => String(every.filter((d) => docId(d).startsWith(`${kind}-`)).length);
const instructions = (await readFile(path.join(ROOT, 'tools', 'packs', 'instructions.txt'), 'utf8')).replace(/\{\{(\w+)\}\}/g, (_, k) => ({ total: every.length.toLocaleString('en'), collected })[k] ?? count(k));
await writeFile(path.join(FILES, 'instructions.txt'), instructions);
zip('naver-ads-expert-files', 'naver-ads-expert-files');

// ── 3. 확인 ─────────────────────────────────────────────────────────────
const problems = [];
const need = (ok, msg) => ok || problems.push(msg);
const size = async (list) => (await Promise.all(list.map((f) => stat(f)))).reduce((s, x) => s + x.size, 0);
const mb = (n) => `${(n / 1048576).toFixed(1)}MB`;
const skillSize = await size(inSkill);
need(inSkill.length <= 100, `스킬 zip 의 파일이 ${inSkill.length}개다 — Gemini 는 100개까지 받는다`);
need(inSkill.every((f) => /\.(?:md|js|json)$|[/\\]LICENSE$/.test(f)), '스킬 zip 에 앱이 받지 않을 수 있는 파일이 있다');
need(skillSize < 30e6, `스킬 zip 을 풀면 ${mb(skillSize)} 다 — 30MB 까지다`);
const description = /^description: (.*)$/m.exec(skill)?.[1] ?? '';
need(description && [...description].length <= 1024 && !/[<>]/.test(description), `SKILL.md 설명이 ${[...description].length}자다 — 1,024자까지이고 < > 를 쓸 수 없다`);
const run = (root, script, args) => js(execFileSync(process.execPath, [`scripts/${script}`, ...args], { cwd: root, encoding: 'utf8' }));
const TRY = [['파워링크 노출되지 않는 경우 확인', '--json'], ['파워링크 병원', '--adguide', '--json'], ['클릭 기대지수', '--notices', '--json'], ['소재 문구', '--tips', '--json'], ['--menu', '새 캠페인', '--json'], ['--tree'], ['--show', 'faq-0189'], ['--show', 'adguide-1662'], ['--show', 'notice-34943'], ['--show', 'tip-0173'], ['--show', 'policy-07']];
for (const args of TRY) need(run(ROOT, 'search.mjs', args) === run(SKILL, 'search.js', args), `합친 판의 결과가 저장소와 다르다: ${args.join(' ')}`);
const text = (await Promise.all(Object.keys(books).map((f) => readFile(path.join(FILES, f), 'utf8')))).join('\n');
const heads = [...text.matchAll(/^## ([a-z]+-\d+) — /gm)].map((m) => m[1]);
need(heads.length === every.length && new Set(heads).size === every.length, `파일 다섯 개에 문서가 ${new Set(heads).size}건 들어 있다 — ${every.length}건이어야 한다`);
need(!/search\.mjs|\$SKILL/.test(text.split('\n## faq-')[0] + instructions), '파일 다섯 개나 지침이 스크립트를 부르라고 한다 — 채팅 앱에는 스크립트가 없다');
need([...instructions].length <= 8000 && !instructions.includes('{{'), `지침이 ${[...instructions].length}자다 — 8,000자까지다`);
for (const [id] of instructions.matchAll(/\b(?:faq|adguide|tip|notice)-\d+\b/g)) need(heads.includes(id), `지침이 없는 문서 ${id} 를 가리킨다`);
if (problems.length) die(problems.join('\n✗ '));

const zipSize = async (f) => mb((await stat(path.join(OUT, f))).size);
console.log(`판 ${version} · ${collected} 수집 · 원문 ${every.length}건
✓ naver-ads-expert-skill.zip  ${await zipSize('naver-ads-expert-skill.zip')} (파일 ${inSkill.length}개, 풀면 ${mb(skillSize)}) — 검색 ${TRY.length}가지가 저장소와 똑같다
✓ naver-ads-expert-files.zip  ${await zipSize('naver-ads-expert-files.zip')} — 문서 ${heads.length}건 모두 들어 있다, 지침 ${[...instructions].length}자`);
for (const f of Object.keys(books)) console.log(`    ${f.padEnd(22)} ${mb((await stat(path.join(FILES, f))).size)}`);
