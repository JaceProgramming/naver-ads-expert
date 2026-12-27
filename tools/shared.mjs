/**
 * ads.naver.com 수집기 넷(fetch-faq · fetch-notices · fetch-adguide · fetch-tips)이 같이 쓰는 것
 *
 *   getJson()       JSON 요청 — 타임아웃 · 지수 백오프 재시도 (404 는 재시도하지 않는다)
 *   getText()       같은 요청을 HTML 로 (약관 · 운영정책 페이지)
 *   pool()          동시 실행 풀
 *   extractBody()   스마트에디터 HTML → Markdown
 *                   (도움말 · 등록 기준 · 팁 상세의 content 와 공지 상세의 renderHtml 이 같은 스마트에디터 출력이다)
 *   ymd() 등        front matter 직렬화
 *   parseArgs()     모르는 인자를 거부하는 인자 파서
 *
 * README 의 "공통 lib 을 만들지 않는다"는 사이트를 넘나드는 공통화를 막자는 원칙이다.
 * 이 파일은 한 사이트(ads.naver.com) 안에서 같은 HTML 을 같은 방식으로 다루려고 둔다.
 * 변환 코드는 2026-07-31 전량 수집으로 검증된 fetch-faq.mjs 의 것을 글자 그대로 옮겼다.
 *
 * ── 이 파일은 두 곳에 산다 ──────────────────────────────────────────────
 *   정본  naver-doc-fetchers/ads-help/shared.mjs
 *   사본  naver-ads-expert 리포의 tools/shared.mjs
 * 수집기 넷과 함께 바이트 동일하게 유지한다. 고쳤으면 복사하고 diff 로 확인할 것.
 */

import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

export const BASE = 'https://ads.naver.com';
export const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/* ------------------------------------------------------------------ args */

/**
 * 모르는 인자는 거부한다.
 *
 * 2026-12-11 에 `fetch-faq.mjs --help` 를 불렀더니 그런 플래그가 없어서 조용히 무시되고
 * 전량 수집이 시작돼 out/ 이 지워졌다. 인자 오타 하나가 1300 요청 + 기존 결과 삭제로 번지지 않게 한다.
 *
 *   spec = { '--list': false, '--since': true }   true = 값을 받는 플래그
 */
export function parseArgs(argv, spec, usage) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(usage);
      process.exit(0);
    }
    if (!(a in spec)) {
      console.error(`모르는 인자: ${a}\n\n${usage}`);
      process.exit(2);
    }
    if (spec[a]) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) {
        console.error(`${a} 에는 값이 필요합니다.\n\n${usage}`);
        process.exit(2);
      }
      out[a] = v;
      i++;
    } else {
      out[a] = true;
    }
  }
  return out;
}

/* ---------------------------------------------------------------- fetching */

/**
 * fetch 에는 기본 타임아웃이 없다. 2026-12-11 전량 수집에서 응답이 끝나지 않은 연결 3개가
 * 프로세스를 4분 넘게 붙잡아 INDEX.md 를 쓰기 전에 멈췄다. 반드시 신호를 건다.
 * AbortSignal.timeout 은 본문(res.json())을 읽는 동안에도 유효하다.
 */
export const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 20000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const getJson = (url, opts) => request(url, 'application/json', (res) => res.json(), opts);
export const getText = (url, opts) => request(url, 'text/html', (res) => res.text(), opts);

async function request(url, accept, read, { tries = 4, timeout = TIMEOUT_MS } = {}) {
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'ko' },
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        // 404 는 재시도해도 의미가 없다 (고아 항목이 실제로 이렇게 나온다)
        if (res.status === 404) throw Object.assign(err, { fatal: true });
        // 400 은 파라미터가 틀린 것이다 (공지 목록 pageSize > 20 이 이렇게 나온다)
        if (res.status === 400) throw Object.assign(err, { fatal: true });
        throw err;
      }
      return await read(res);
    } catch (err) {
      lastErr = err;
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        lastErr = new Error(`타임아웃 ${timeout}ms`);
      } else if (err.cause?.code) {
        // "fetch failed" 만으로는 원인을 알 수 없다 — ECONNRESET 등 하위 코드를 붙인다
        lastErr = Object.assign(new Error(`${err.message} (${err.cause.code})`), { status: err.status });
      }
      if (err.fatal || i === tries) break;
      await sleep(500 * 2 ** (i - 1)); // 0.5s → 1s → 2s
    }
  }
  throw Object.assign(new Error(`${url} → ${lastErr.message}`), { status: lastErr.status });
}

export async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

/* ------------------------------------------------------- html → markdown */

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '_',
});
turndown.use(gfm);

/** 표 셀 안의 줄바꿈은 마크다운 표를 깨뜨린다. 셀 안에서만 <br> 를 그대로 남긴다. */
function insideTableCell(node) {
  for (let p = node.parentNode; p; p = p.parentNode) {
    if (p.nodeName === 'TD' || p.nodeName === 'TH') return true;
    if (p.nodeName === 'TABLE') return false;
  }
  return false;
}

turndown.addRule('lineBreak', {
  filter: 'br',
  replacement: (_c, node) => (insideTableCell(node) ? '<br>' : '  \n'),
});

turndown.addRule('seHorizontalLine', {
  filter: 'hr',
  replacement: () => '\n\n---\n\n',
});

const tagOf = (el) => String(el?.tagName || el?.name || '').toLowerCase();

/** 장식용 빈 문단 판별. 스마트에디터가 제로폭 공백(U+200B)만 든 <p> 를 잔뜩 심어둔다. */
function meaningful($, el) {
  const $el = $(el);
  if ($el.find('img').length) return true;
  return ($el.text() || '').replace(/[\s\u200b\u00a0\u3164\ufeff]+/g, '').length > 0;
}

const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/**
 * 표 셀 안의 | 는 열 구분자로 먹혀 표를 깨뜨린다. turndown 도 turndown-plugin-gfm 도
 * 이걸 이스케이프해주지 않는다(확인함). 그런데 미리 "\|" 를 넣으면 turndown 이 역슬래시를
 * 다시 이스케이프해서 "\\|" 가 된다. 그래서 사용자 영역 문자로 표시해두고 변환 후 되돌린다.
 */
const PIPE = '\uE000'; // private use area — 본문에 나올 수 없는 문자

/**
 * 셀 안의 | 를 무해하게 만든다.
 *  - 본문 텍스트: 센티넬 → 변환 후 "\|"
 *  - href/src: 퍼센트 인코딩. URL 은 이스케이프해도 링크가 깨지므로 %7C 가 맞다.
 */
function maskPipes(root) {
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.type === 'text') {
        c.data = (c.data || '').replace(/\|/g, PIPE);
        continue;
      }
      for (const attr of ['href', 'src']) {
        const v = c.attribs?.[attr];
        if (v?.includes('|')) c.attribs[attr] = v.replace(/\|/g, '%7C');
      }
      if (c.children) walk(c);
    }
  };
  walk(root);
}

/**
 * 노드 안을 "인라인 HTML 한 줄"로 평탄화한다. 표 셀 전용.
 *
 * 셀 안은 <div><p>…</p></div> 에 <ul><li><p>…</p></li></ul> 까지 겹쳐 있다.
 * p·li 를 골라 html() 을 이어붙이는 식으로는 안 된다 —
 * li 를 고르면 안쪽 p 가 딸려와 줄바꿈이 새고, 둘 다 고르면 같은 문장이 두 번 들어간다.
 * 그래서 직접 순회하면서 블록 경계는 <br>, 인라인은 태그째 살린다.
 */
function inlineHtml($, node) {
  const parts = [];
  const pushBreak = () => {
    if (!parts.length) return;
    // 이미 줄바꿈이거나, 방금 찍은 불릿 마커 바로 뒤면 넣지 않는다
    if (/(?:<br>|•)\s*$/.test(parts[parts.length - 1])) return;
    parts.push('<br>');
  };

  const walk = (n) => {
    for (const child of n.children || []) {
      if (child.type === 'text') {
        parts.push(child.data || '');
        continue;
      }
      if (child.type === 'comment') continue;
      const tag = tagOf(child);
      if (tag === 'br') {
        parts.push('<br>');
        continue;
      }
      if (BLOCK.has(tag)) {
        pushBreak();
        if (tag === 'li') parts.push('• ');
        walk(child);
        continue;
      }
      parts.push($.html(child)); // b, span, a, img, u, em …
    }
  };
  walk(node);

  return parts
    .join('')
    .replace(/(?:<br>\s*)+/g, '<br>')
    .replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '')
    .trim();
}

/**
 * 스마트에디터 본문을 마크다운으로.
 *
 * 손봐야 하는 지점 넷:
 *  1. <script class="__se_module_data"> — 컴포넌트별 JSON 이 본문 사이에 박혀 있다. 지운다.
 *  2. 제로폭 공백만 든 빈 <p> 가 문단 사이·문서 끝에 널려 있다. 지운다.
 *  3. 표에 thead/th 가 없다 — 첫 행을 <th> 로 올려 <thead> 로 감싸야 GFM 표로 변환된다.
 *  4. 셀 안 중첩 블록은 inlineHtml() 로 한 줄로 만든다.
 */
export function extractBody(contentHtml) {
  if (!contentHtml || !contentHtml.trim()) return null;

  const $ = cheerio.load(contentHtml);
  const body = $('.se-main-container').first().length
    ? $('.se-main-container').first()
    : $('.se-viewer').first();
  if (!body.length) return null;

  body.find('script, style').remove();

  // (2) 내용이 없는 장식용 문단 제거. <br> 만 든 문단은 의도된 빈 줄이라 남긴다.
  body.find('p').each((_, el) => {
    const $el = $(el);
    if ($el.find('img, br').length) return;
    if (!meaningful($, el)) $el.remove();
  });

  // 상대 경로 이미지·링크를 절대 URL 로 (원문 대조 가능하도록)
  body.find('img[src]').each((_, el) => {
    const src = $(el).attr('src') || '';
    if (src.startsWith('//')) $(el).attr('src', `https:${src}`);
    else if (src.startsWith('/')) $(el).attr('src', BASE + src);
  });
  body.find('a[href]').each((_, el) => {
    const $a = $(el);
    const href = $a.attr('href') || '';
    // 스마트에디터는 이미지를 라이트박스용 <a href="#"> 로 감싼다 → [![](url)](#) 가 되므로 벗긴다
    if (href.startsWith('#') && $a.find('img').length) {
      $a.replaceWith($a.html() || '');
      return;
    }
    if (href.startsWith('/')) $a.attr('href', BASE + href);
  });

  body.find('table').each((_, table) => {
    const $t = $(table);
    const rows = $t.find('tr').toArray();
    if (!rows.length) return;

    // (2) 첫 행 td → th 승격 후 thead 로 이동.
    //     first-row 휴리스틱에 맡기면 셀 사이 공백 텍스트 노드 때문에 판정이 실패한다.
    if (!$t.find('thead').length) {
      const $first = $(rows[0]);
      for (const td of $first.children('td').toArray()) {
        const $td = $(td);
        $td.replaceWith(`<th>${$td.html() ?? ''}</th>`);
      }
      $t.prepend($('<thead></thead>').append($first));
    }

    // (4) 셀 안을 인라인 한 줄로 평탄화하고, 셀 안 | 는 센티넬로 감춰둔다
    for (const cell of $t.find('th, td').toArray()) {
      $(cell).html(inlineHtml($, cell));
      maskPipes(cell);
    }
  });

  // 제로폭 공백은 스마트에디터 잔재다. 남겨두면 grep 이 조용히 빗나간다.
  // (줄 끝 공백은 건드리지 않는다 — turndown 이 <br> 를 "␣␣\n" 하드 개행으로 쓴다)
  const md = turndown
    .turndown(body.html() || '')
    .replace(/\u200b/g, '')
    .replace(new RegExp(PIPE, 'g'), '\\|')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return md || null;
}

/* ------------------------------------------------------------ front matter */

export const ymd = (s) => (typeof s === 'string' && s.length >= 10 ? s.slice(0, 10) : '');
export const yamlStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
export const yamlList = (arr) =>
  `[${arr.map((v) => (typeof v === 'number' ? v : yamlStr(v))).join(', ')}]`;

/** 우리가 쓴 front matter 를 다시 읽는다. 값은 yamlStr/yamlList 로 썼으므로 JSON 으로 풀린다. */
export function readFrontMatter(src) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  const fm = {};
  if (!m) return { fm, body: src };
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(': ');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 2).trim();
    try {
      fm[k] = JSON.parse(v);
    } catch {
      fm[k] = v;
    }
  }
  return { fm, body: src.slice(m[0].length) };
}
