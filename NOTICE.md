# 저작권 및 출처 고지 (NOTICE)

## 원문 자료

이 저장소의 두 폴더는 네이버애즈(N Ads, 구 네이버 광고주센터)의 공개 문서를 Markdown 으로 변환한 것입니다.

- `references/faq/` 아래 1182개 문서 — **네이버애즈 도움말** (<https://ads.naver.com/help/faq>)
- `references/notices/` 아래 311개 문서 — **네이버애즈 공지사항** (<https://ads.naver.com/notice>), 수집일 기준 최근 1년 등록분과 고정 공지

공통 사항:

- **저작권자: 네이버 주식회사 (NAVER Corp.)**
- 본 저장소는 네이버(주)와 아무런 관련이 없으며, 공식 제공물이나 승인을 받은 배포물이 아닙니다.
- 문서 본문에는 어떠한 수정·요약·재해석도 가하지 않았습니다. HTML → Markdown 형식 변환만 수행했습니다.
- 각 파일은 front matter 에 원문 URL(`source`)과 네이버가 명시한 날짜(도움말 `updated`, 공지 `registered`·`updated`)를 보존합니다.
- 본문의 이미지는 **내려받지 않고 네이버 서버의 원본 URL을 그대로 참조**합니다.
  이미지 파일 자체는 이 저장소에 포함되어 있지 않습니다.
- 도움말 중 365건은 제목에 `[AI작성]` 이 붙어 있습니다. 네이버 쪽에서 AI 로 작성해 게시한 도움말이며,
  이 표기 역시 네이버 원문 그대로입니다.
- 수집 시점: 2026년 12월 11일. 이후 원문이 변경되었을 수 있으므로,
  **정확한 최신 내용은 항상 `source` 의 원문을 확인하십시오.**

재배포 목적은 AI 에이전트가 오프라인에서 정확한 근거 자료를 참조하도록 하는 것입니다.
네이버 광고는 상품마다 규칙이 다르고 광고 센터가 자주 개편되어, AI 가 기억으로 답하면 사용자가 실제로
보고 있는 화면과 어긋납니다. 요약본을 쓰면 그 과정에서 금액·기간·정책이 왜곡되므로 원문을 그대로 두었습니다.

**네이버(주)의 요청이 있을 경우 `references/faq/` 와 `references/notices/` 전체를 즉시 삭제하고,
사용자가 `tools/fetch-faq.mjs` · `tools/fetch-notices.mjs` 로 직접 내려받는 방식으로 전환합니다.**
이슈 또는 저장소 소유자에게 연락 주시기 바랍니다.

## 이 저장소가 직접 작성한 부분

다음은 이 프로젝트의 창작물이며 MIT 라이선스를 따릅니다 ([LICENSE](LICENSE)).

- `SKILL.md` — 스킬 지침, 상품 지도, 워크플로
- `scripts/search.mjs` · `scripts/core.mjs` — 도움말·공지 랭킹 검색 스크립트
- `tools/shared.mjs` · `tools/fetch-faq.mjs` · `tools/fetch-notices.mjs` — 수집 스크립트
- `tools/build-index.mjs` — 목차·카테고리 지도·사라진 문서 목록 생성
- `tools/check-skill.mjs` · `tools/probes.json` — 스킬 본문과 원문 대조
- `README.md`, `NOTICE.md`, `references/CATEGORIES.md`, `references/INDEX.md`, `references/NOTICES.md`
- `references/REMOVED.md` — 목록에서 사라진 도움말의 제목·카테고리(네이버 원문)와, 이 프로젝트가 찾아 적은 대체 문서
- `references/UPDATES.md` — 네이버애즈 공지 원문에서 도움말을 바꾸는 내용만 골라 이 프로젝트가 정리한 것.
  원문 전재가 아니며, 각 항목에 근거 공지의 번호와 URL을 밝힌다.

`references/faq/_categories.json` 은 도움말 카테고리 트리(네이버 원문의 카테고리 이름)를 그대로 저장한 것으로,
재수집 도구가 목차를 다시 만들 때 씁니다.

## 상표

NAVER, 네이버, 네이버애즈, N Ads, 네이버광고주센터, 파워링크, 파워컨텐츠, 쇼핑검색광고, 브랜드검색, ADVoost 는
네이버 주식회사의 상표입니다. 이 저장소에서는 식별 목적으로만 사용합니다.

---

# Copyright Notice (English)

Two folders in this repository are Markdown conversions of publicly available NAVER Ads (formerly NAVER Advertiser Center) pages:

- `references/faq/` — 1,182 **NAVER Ads Help** articles (<https://ads.naver.com/help/faq>)
- `references/notices/` — 311 **NAVER Ads notices** (<https://ads.naver.com/notice>) posted within one year of collection, plus pinned notices

- **Copyright: NAVER Corporation**
- This repository is **not** affiliated with, endorsed by, or approved by NAVER Corporation.
- Document bodies are unmodified — only HTML-to-Markdown format conversion was applied.
- Images are **not** redistributed; documents reference NAVER's original image URLs.
- Each file preserves the original URL (`source`) and NAVER's stated dates in its front matter.
  Snapshot taken 11 December 2026 — always verify against the `source` URL.
- 365 help articles carry an `[AI작성]` ("AI-written") prefix in their titles. That label is NAVER's
  own, applied to help articles NAVER generated with AI.

Redistribution serves to give AI agents offline access to accurate primary sources. Naver's ad
products follow different rules per product and the ad center is redesigned often, so
an agent answering from memory contradicts what the user actually sees on screen.

**If NAVER Corporation requests removal, `references/faq/` and `references/notices/` will be deleted immediately** and
replaced with a fetch-it-yourself flow via `tools/fetch-faq.mjs` and `tools/fetch-notices.mjs`.

Original work in this repository (`SKILL.md`, `scripts/`, `tools/`, docs, and the curated
`references/UPDATES.md` / `references/REMOVED.md`) is MIT licensed.
NAVER, N Ads, Powerlink, Shopping Search Ad, Brand Search, and ADVoost are trademarks of NAVER
Corporation, used here for identification purposes only.
