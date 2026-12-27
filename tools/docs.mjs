/** references/ 의 원문을 읽는다 — 묶음 만들기(build-packs.mjs)와 측정(bench.mjs)이 함께 쓴다 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adguideDoc, faqDoc, noticeDoc, tipDoc } from '../scripts/core.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REF = path.join(ROOT, 'references');
const MAKE = { faq: faqDoc, adguide: adguideDoc, notices: noticeDoc, tips: tipDoc };

/** { faq: [[파일 이름, 원문]], adguide: … } — 이름순 */
export async function readSources() {
  const read = async (dir) => {
    const names = (await readdir(path.join(REF, dir))).filter((f) => /^[a-z]+-\d+\.md$/.test(f)).sort();
    return [dir, await Promise.all(names.map(async (f) => [f, await readFile(path.join(REF, dir, f), 'utf8')]))];
  };
  return Object.fromEntries(await Promise.all(Object.keys(MAKE).map(read)));
}

/** 같은 모양으로, 원문 대신 풀어 놓은 문서 */
export const parseSources = (sources) => Object.fromEntries(Object.entries(sources).map(([dir, list]) => [dir, list.map(([f, src]) => MAKE[dir](f, src))]));
