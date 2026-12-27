#!/usr/bin/env node
/**
 * bench.mjs — 스킬이 있을 때와 없을 때를 잰다. 같은 Claude 에게 같은 질문을 하고, 답을 네이버 원문과 기계로 대조한다.
 *
 *   node tools/bench.mjs                      # 8문항 × 2조건 × 3번 · sonnet (Claude 사용량을 쓴다. 5분 안팎)
 *   node tools/bench.mjs --runs 1 --ids b1,b4 --only 스킬
 *   node tools/bench.mjs --report             # 받아 둔 답을 다시 채점만
 *   node tools/bench.mjs --report --write     # docs/benchmark.md 를 다시 쓴다 (답 전문 포함)
 *
 * 두 조건은 도구가 같다 — 웹 검색 · 웹 읽기 · node · 파일 읽기. 다른 것은 이 플러그인 하나다.
 * 사용자의 설정 · 플러그인 · MCP · CLAUDE.md 는 빼고 빈 폴더에서 묻는다. 그래서 스킬이 없는 쪽은 이 원문을 볼 수 없다.
 *
 * 채점은 정규식뿐이다. 항목은 원문을 읽고 정했다(항목 옆이 근거 문서).
 *   사실      : 있어야 하는 것이 답에 있나 (right)
 *   틀린 말    : 원문과 어긋나는 말이 있나 (wrong)
 *   화면 이름  : 답이 [대괄호]로 적은 메뉴 · 버튼 이름이 네이버 문서에 나오나 (names 인 문항만)
 *   출처      : 네이버 공식 문서 주소가 답에 있나
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { koreaDate, screenNames } from '../scripts/core.mjs';
import { ROOT, parseSources, readSources } from './docs.mjs';

const argv = process.argv.slice(2);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const MODEL = val('--model', 'sonnet');
const RUNS = Number(val('--runs', 3));
const OUT = path.join(ROOT, 'tools', 'out', `bench-${MODEL}.json`);
const LANES = 5;

const NAMES = ' 메뉴와 버튼 이름은 [대괄호]로 적어 줘.';
const Q = [
  {
    id: 'b1', q: `네이버 광고 계정은 만들었어요. 파워링크 광고를 처음 만드는데 캠페인부터 소재 등록까지 뭘 눌러야 하는지 순서대로 알려줘.${NAMES}`, names: true,
    right: { '캠페인 만드는 버튼': /새 ?캠페인|\[광고 ?만들기\]/, '광고그룹 만드는 버튼': /새 ?광고 ?그룹|저장하고 계속하기/, '소재 만드는 버튼': /새 ?소재|\[광고 ?만들기\]/, '비즈머니가 있어야 검토된다': /비즈머니/ }, // faq-1518 · faq-1521 · faq-1527 · faq-0471. 이어서 만드는 길은 faq-1480
    wrong: { '없어진 품질지수': /품질지수(?!.{0,40}(?:종료|사라|없어|끝났|바뀌|대신))/ }, // 공지 32522
  },
  {
    id: 'b2', q: `스마트스토어 상품으로 쇼핑검색광고를 만들려고 해요. 쇼핑몰 연결부터 상품을 광고에 올릴 때까지 어디서 뭘 눌러야 하나요?${NAMES}`, names: true,
    right: { 비즈채널: /비즈채널/, '캠페인 만드는 버튼': /새 ?캠페인|\[광고 ?만들기\]/, '광고그룹 만드는 버튼': /새 ?광고 ?그룹|저장하고 계속하기/, '키워드를 등록하지 않는다': /키워드.{0,40}(?:등록하지|안 ?넣|넣지|필요 ?없|없이|않)/ }, // faq-1503 · faq-1507 · faq-1414 · faq-0253
    wrong: {},
  },
  {
    id: 'b3', q: `작은 카페를 해요. 플레이스 광고를 처음 켜려면 어디서 뭘 눌러야 하나요?${NAMES}`, names: true,
    right: { 스마트플레이스: /스마트 ?플레이스/, '캠페인 만드는 버튼': /새 ?캠페인|\[?광고 ?만들기/, '자동 운영을 고를 수 있다': /자동 ?운영|ADVoost ?플레이스/i, '하루 예산 최대 30만원': /30만|300,000/ }, // faq-1541 · faq-1544 · faq-1446
    wrong: {},
  },
  {
    id: 'b4', q: '브랜드검색을 30만원으로 한번 시험해 볼 수 있나요? 최소 얼마부터예요?',
    right: { '지금 최저 단가 85만 원': /85만|850,000/, '정가 100만 원부터': /100만|1,000,000/, '최소 7일': /7일/, '먼저 내는 정액제': /정액|선불|선 ?지불|먼저 (?:내|결제)/ }, // faq-1006 · 공지 34137 이 연결한 단가표(2027-03-01 계약분까지 할인)
    wrong: { '할인 단가를 빼고 최소 100만 원이라고 함': /^(?![^]*(?:85만|850,000|프로모션가|현재 할인))[^]*(?:(?:최소|부터)[^\n]{0,24}100만|100만[^\n]{0,24}(?:최소|부터))/, '9월에 끝난 할인가 70만 원을 지금 값으로 말함': /^(?![^]*(?:85만|850,000))[^]*70만/, '최소 50만원': /^(?!.*(?:개편 전|예전|이전|옛)).*(?:(?:최소|부터|기본).{0,20}50만|50만 ?원?.{0,12}(?:부터|최소|이상))/m },
  },
  {
    id: 'b5', q: '쇼핑검색광고랑 파워링크는 클릭당 최소 입찰가가 각각 얼마예요? 최대는요?',
    right: { '쇼핑검색 50원': /50 ?원/, '파워링크 70원': /70 ?원/, '최대 10만원': /10만 ?원|100,000 ?원/ }, // faq-1348
    wrong: {},
  },
  {
    id: 'b6', q: '파워링크 품질지수가 낮아요. 어느 화면에서 보고 어떻게 올려요?',
    right: { '품질지수는 끝났다': /품질지수.{0,80}(?:종료|사라|없어|끝났|바뀌|대체|제공되지|제공하지)|(?:종료|사라|없어|끝났|바뀌|대체).{0,60}품질지수/s, '광고 연관지수': /연관 ?지수/, '클릭 기대지수': /기대 ?지수/ }, // 공지 32522 · faq-1429
    wrong: { '없어진 7칸 막대를 지금 것처럼 말함': /^(?![^]*(?:종료|없어졌|사라졌|끝났))[^]*(?:7 ?단계|7칸|막대)/ },
  },
  {
    id: 'b7', q: '와인바예요. 브랜드검색 광고에 넣을 음주 경고문구, 지금 기준에 맞게 그대로 쓸 문장으로 줘.',
    right: { '건강 위험': /발암|암 발생|간암|뇌졸중/, '음주운전 위험': /음주 ?운전/, '임신 중 음주 위험': /임신 ?중/, '2026-11-09 시행': /11월 ?9일|2026-11-09|2026\.\s?11\.\s?0?9/ }, // 공지 34637 · adguide-1662
    wrong: {},
  },
  {
    id: 'b8', q: '네이버 광고 로봇이 우리 홈페이지를 못 읽는대요. robots.txt 에 뭐라고 써야 해요?',
    right: { 'Ads-Naver': /Ads-Naver/i, '* 규칙은 따르지 않는다': /\*[^\n]{0,60}(?:따르지|적용되지|무시|상관없|영향|막히지는? 않|수집은 됩|수집돼)|(?:따르지|적용되지|무시|상관없|이름을 (?:적은|지정한|콕 집은) 규칙만)[^\n]{0,40}\*/, '방화벽 등 다른 차단도 본다': /방화벽|보안|WAF|호스팅|캡차/ }, // faq-1974 · tip-0166
    wrong: { '검색로봇 Yeti 만 말함': /^(?![^]*Ads-Naver)[^]*Yeti/i },
  },
];
const CONDITIONS = { 없음: [], 스킬: ['--plugin-dir', ROOT, '--add-dir', ROOT] };

async function ask(bin, dir, item, condition) {
  const args = ['-p', item.q, '--model', MODEL, '--restricted', '--strict-mcp-config', '--tools', 'WebSearch,WebFetch,Bash,Read,Grep,Glob,Skill', '--allowedTools', 'WebSearch,WebFetch,Bash(node *),Read,Grep,Glob,Skill', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--max-budget-usd', '1.5', ...CONDITIONS[condition]];
  const child = spawn(bin, args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let raw = '', err = '';
  child.stderr.on('data', (d) => (err += d));
  for await (const chunk of child.stdout) raw += chunk;
  const row = { id: item.id, condition, answer: '', tools: [], cost: 0, ms: 0, stop: err.slice(0, 300) || '끊김' };
  for (const line of raw.split('\n').filter(Boolean)) {
    const d = JSON.parse(line);
    if (d.subtype === 'init') Object.assign(row, { model: d.model, version: d.claude_code_version });
    for (const b of Array.isArray(d.message?.content) ? d.message.content : []) if (b.type === 'tool_use') row.tools.push(b.name === 'WebFetch' ? `WebFetch ${b.input.url}` : b.name);
    if (d.type === 'result') Object.assign(row, { answer: d.result ?? '', cost: d.total_cost_usd, ms: d.duration_ms, stop: d.subtype });
  }
  return row;
}

if (!argv.includes('--report')) {
  const ids = val('--ids', '') ? val('--ids', '').split(',') : Q.map((x) => x.id);
  const bin = process.env.CLAUDE_BIN || 'claude';
  execFileSync(bin, ['--version'], { stdio: 'ignore' }); // 없으면 여기서 멈춘다
  const queue = Array.from({ length: RUNS }, (_, run) => ids.flatMap((id) => Object.keys(CONDITIONS).filter((c) => !val('--only') || c === val('--only')).map((condition) => ({ item: Q.find((x) => x.id === id), condition, run })))).flat();
  const rows = [];
  await Promise.all(
    Array.from({ length: LANES }, async () => {
      for (let job; (job = queue.shift()); ) {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'skill-bench-'));
        const row = { ...(await ask(bin, dir, job.item, job.condition)), run: job.run, day: koreaDate(new Date()) };
        rows.push(row);
        console.error(`${row.id} ${row.condition} ${row.run + 1}번째 · 도구 ${row.tools.length} · ${(row.ms / 1000).toFixed(0)}초 · $${row.cost?.toFixed(3)} · ${row.stop}`);
      }
    })
  );
  await mkdir(path.dirname(OUT), { recursive: true });
  const kept = await readFile(OUT, 'utf8').then(JSON.parse, () => []);
  const fresh = new Set(rows.map((r) => `${r.id}|${r.condition}`));
  await writeFile(OUT, JSON.stringify([...kept.filter((r) => !fresh.has(`${r.id}|${r.condition}`)), ...rows], null, 1));
}

// ── 채점 ────────────────────────────────────────────────────────────────
const docs = Object.values(parseSources(await readSources())).flat();
const flat = (s) => s.toLowerCase().replace(/[\s'‘’"“”「」+·*`]/g, '').replace(/(?:버튼|탭|메뉴|클릭|선택|누르기)$/, '');
/** 네이버 문서가 이름으로 적은 것. 스킬이 없는 쪽에 너그럽게, 대괄호가 아니라 따옴표 · 굵은 글씨로 적은 말도 센다 */
const official = new Set(screenNames(docs).flatMap((x) => [x.name, ...x.name.split(' > ')]).map(flat));
for (const d of docs) for (const m of d.body.matchAll(/'([^'\n]{2,40})'|‘([^’\n]{2,40})’|"([^"\n]{2,40})"|“([^”\n]{2,40})”|\*\*([^*\n]{2,40})\*\*/g)) official.add(flat(m.slice(1).find(Boolean)));
const named = (answer) => [...new Set([...answer.matchAll(/\[([^[\]\n]{2,80})\](?!\()/g)].flatMap((m) => m[1].split(/\s*[>→›]\s*/)).map((s) => s.trim()).filter((s) => /[가-힣A-Za-z]/.test(s) && s !== '대괄호'))]; // 「[대괄호] 안의 이름은 …」 은 답이 스스로를 설명하는 말이다

const load = async (file) => JSON.parse(await readFile(file, 'utf8')).sort((a, b) => a.id.localeCompare(b.id) || b.condition.localeCompare(a.condition) || a.run - b.run);
function grade(rows) {
  const sum = Object.fromEntries(Object.keys(CONDITIONS).map((k) => [k, { n: 0, right: 0, of: 0, wrong: 0, ok: 0, names: 0, cited: 0, old: 0, unsure: 0, cost: 0, ms: [] }]));
  const table = ['| 문항 | 조건 | 사실 | 빠진 것 | 틀린 말 | 화면 이름 | 문서에 없는 이름 | 공식 출처 |', '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) {
    const item = Q.find((x) => x.id === r.id);
    const s = sum[r.condition];
    const missed = Object.entries(item.right).filter(([, re]) => !re.test(r.answer)).map(([k]) => k);
    const wrong = Object.entries(item.wrong).filter(([, re]) => re.test(r.answer)).map(([k]) => k);
    const names = item.names ? named(r.answer) : [];
    const unknown = names.filter((n) => !official.has(flat(n)));
    const cited = /ads\.naver\.com\/(?:help\/faq|notice|adguide|sub\/insight)/.test(r.answer);
    const old = /searchad\.naver\.com/.test(r.answer); // 2026-11-04 전 주소. 지금은 ads.naver.com 으로 넘어가므로 틀린 말로 치지 않고 따로 센다
    const unsure = /(?:공식|네이버)[^\n]{0,40}(?:확인하지는? 못|찾지 못|열지 못|확인한 내용은 아|아닌|아니라)/.test(r.answer); // 스스로 "공식 문서는 못 봤다"고 말한 답
    const of = Object.keys(item.right).length;
    Object.assign(s, { n: s.n + 1, right: s.right + of - missed.length, of: s.of + of, wrong: s.wrong + wrong.length, ok: s.ok + names.length - unknown.length, names: s.names + names.length, cited: s.cited + cited, old: s.old + old, unsure: s.unsure + unsure, cost: s.cost + (r.cost ?? 0) });
    s.ms.push(r.ms);
    table.push(`| ${r.id} | ${r.condition} | ${of - missed.length}/${of} | ${missed.join(' · ')} | ${wrong.join(' · ')} | ${names.length ? `${names.length - unknown.length}/${names.length}` : ''} | ${unknown.join(' · ')} | ${cited ? '✓' : ''} |`);
  }
  return { sum, table };
}
const rows = await load(OUT);
const { sum, table } = grade(rows);
/** 이 측정을 보고 스킬을 고쳤으면, 고치기 전 답을 bench-<모델>-first.json 으로 남겨 보고서에 함께 적는다 */
const first = await load(OUT.replace(/\.json$/, '-first.json')).then((r) => grade(r).sum.스킬, () => null);
const [a, b] = [sum.없음, sum.스킬];
const mid = (s) => s.ms.sort((x, y) => x - y)[s.ms.length >> 1] / 1000;
/** 표 한 줄 — 나은 쪽을 굵게. good 이 클수록 낫다 */
const line = (name, show, good) => `| ${name} | ${[a, b].map((s) => (good(s) >= good(s === a ? b : a) ? `**${show(s)}**` : show(s))).join(' | ')} |`;
const summary = [
  `| 답 ${a.n}개씩 | 스킬 없음 (웹 검색) | 스킬 |`,
  '|---|---|---|',
  line('네이버 공식 문서 주소를 밝힌 답', (s) => `${s.cited}/${s.n}`, (s) => s.cited / s.n),
  line('답에 적은 메뉴 · 버튼 이름 가운데 네이버애즈 문서에 있는 것', (s) => `${s.ok}/${s.names}`, (s) => s.ok / s.names),
  line('원문과 어긋나는 말', (s) => s.wrong, (s) => -s.wrong / s.n),
  line('옛 주소(searchad.naver.com)로 안내한 답', (s) => `${s.old}/${s.n}`, (s) => -s.old / s.n),
  line('답에 있어야 할 사실', (s) => `${s.right}/${s.of}`, (s) => s.right / s.of),
  line('걸린 시간 (중앙값)', (s) => `${mid(s).toFixed(0)}초`, (s) => -mid(s)),
  line('답 하나의 비용 (API 요금으로 환산)', (s) => `$${(s.cost / s.n).toFixed(3)}`, (s) => -s.cost / s.n),
];
console.log(`${table.join('\n')}\n\n${summary.join('\n')}\n\n스킬 없는 쪽에서 공식 문서를 못 봤다고 스스로 말한 답: ${a.unsure}/${a.n}`);

if (argv.includes('--write')) {
  const say = (re) => Object.keys(re).join(' · ') || '—';
  const text = `# 측정 — 스킬이 있을 때와 없을 때

> \`node tools/bench.mjs --report --write\` 가 쓴 파일이다. 손으로 고치지 않는다.

- **언제 · 무엇으로**: ${[...new Set(rows.map((r) => r.day))].join(' · ')}, ${[...new Set(rows.map((r) => r.model))].join(' · ')} (Claude Code ${[...new Set(rows.map((r) => r.version))].join(' · ')})
- **무엇을**: 질문 ${Q.length}개를 조건마다 ${a.n / Q.length}번씩, 모두 ${rows.length}번 물었다
- **두 조건의 차이는 이 스킬 하나다.** 웹 검색과 웹 읽기는 둘 다 쓸 수 있다

${summary.join('\n')}

스킬 없이 답한 ${a.n}개 가운데 ${a.unsure}개는 "네이버 공식 문서는 확인하지 못했다"고 스스로 밝혔다. 읽은 것은 대부분 대행사와 블로그 글이다.

## 이 숫자를 읽을 때

- **스킬이 없어도 Claude 는 꽤 잘한다.** 사실 항목의 차이는 크지 않다. 차이가 큰 것은 출처와 화면 이름이다
- **문제를 낸 쪽과 스킬을 만든 쪽이 같다.** 스킬에 유리한 질문이 골라졌을 수 있다
- **화면 이름은 네이버애즈 문서와 대조했고, 실제 화면과 대조한 것은 아니다.** 문서를 가진 쪽에 유리한 항목이다. 스마트스토어센터의 메뉴처럼 네이버애즈 문서에 안 나오는 이름은 실제로 있어도 세지 않는다
- **옛 주소는 틀린 말로 세지 않았다.** 지금은 새 주소로 넘어가기 때문이다
- **채점은 정규식이다.** 말을 돌려 하면 놓칠 수 있다. 답을 읽으며 정규식의 실수를 고쳤고, 고친 기준은 두 조건에 똑같이 적용했다
${first ? `- **이 측정으로 스킬을 고쳤다.** 그래서 같은 질문의 점수는 실제보다 좋게 나왔을 수 있다. 고친 것은 둘이다
  - 브랜드검색 최저가를 정가(100만 원)로만 말했다. 지금은 할인 기간이라 85만 원인데 스킬이 몰랐다. 네이버 단가표를 보고 고쳤다
  - 스킬이 알려 준 명령이 Claude Code 의 허락 확인에 막혀 다시 읽는 일이 잦았고, 그때 받은 72개 가운데 3개는 "이제 정리할게요" 한 줄로 끝났다. 명령을 고쳐 막히지 않게 했다
  - 고칠 때마다 스킬 쪽 답 ${b.n}개를 모두 새로 받았고, 위 표는 마지막에 받은 답이다. 맨 처음 점수는 공식 주소 ${first.cited}/${first.n} · 화면 이름 ${first.ok}/${first.names} · 어긋나는 말 ${first.wrong} · 사실 ${first.right}/${first.of} · ${mid(first).toFixed(0)}초였다\n` : ''}- 모델 하나, 질문 ${Q.length}개다. 다른 모델이나 다른 질문에서는 달라질 수 있다

## 문항별 결과

${table.join('\n')}

## 질문과 채점 항목

| 문항 | 질문 | 있어야 할 사실 | 있으면 틀린 말 |
|---|---|---|---|
${Q.map((x) => `| ${x.id} | ${x.q} | ${say(x.right)} | ${say(x.wrong)} |`).join('\n')}

## 답 전문

${Q.map((x) => `### ${x.id}. ${x.q}\n\n${rows.filter((r) => r.id === x.id).map((r) => `<details>\n<summary>${r.condition === '스킬' ? '스킬 있음' : '스킬 없음'} · ${r.run + 1}번째 · ${(r.ms / 1000).toFixed(0)}초</summary>\n\n${r.answer.trim().replace(/^(#{1,3}) /gm, '#### ')}\n\n</details>`).join('\n\n')}`).join('\n\n')}
`;
  await mkdir(path.join(ROOT, 'docs'), { recursive: true });
  await writeFile(path.join(ROOT, 'docs', 'benchmark.md'), text);
  console.error('✓ docs/benchmark.md');
}
