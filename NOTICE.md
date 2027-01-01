# 저작권 및 출처 고지 (NOTICE)

## 네이버 원문

`references/` 의 아래 폴더는 네이버애즈(N Ads, 구 네이버 광고주센터)의 공개 문서를 Markdown 으로 변환한 것입니다.
**이 원문은 MIT 라이선스의 대상이 아니며, 저작권은 네이버 주식회사(NAVER Corp.)에 있습니다.**

| 폴더 | 무엇 | 원문 |
|---|---|---|
| `references/faq/` | 도움말 1188건 | <https://ads.naver.com/help/faq> |
| `references/adguide/` | 광고 등록 기준 569건 | <https://ads.naver.com/adguide> |
| `references/adguide/` | 이용약관과 운영정책 — 약관 · 운영정책 38개 조를 조마다 파일 하나로 나눈 것 | <https://ads.naver.com/adguide/terms> · <https://ads.naver.com/adguide/policy> |
| `references/tips/` | 광고 소식 & 팁 110건 | <https://ads.naver.com/sub/insight/adtips> |
| `references/notices/` | 공지 311건 — 2026-01-01 이후 등록분과 고정 공지 | <https://ads.naver.com/notice> |

- 이 저장소는 네이버(주)와 아무런 관련이 없으며, 공식 제공물이나 승인을 받은 배포물이 아닙니다.
- 문서 본문을 고치거나 요약하지 않았습니다. HTML 을 Markdown 으로 바꾸기만 했습니다.
- 파일마다 front matter 에 원문 주소(`source`)와 네이버가 밝힌 날짜(`updated` 또는 `registered`)를 남겼습니다.
- 이미지는 내려받지 않고 네이버 서버의 주소를 그대로 참조합니다. 이미지 파일은 이 저장소에 없습니다.
- 도움말 가운데 제목에 `[AI작성]` 문서가 365건 있습니다. 네이버가 AI 로 써서 올린 도움말이고, 이 표기도 네이버 원문 그대로입니다.
- 2027-01-01 수집본입니다. 그 뒤에 원문이 바뀌었을 수 있으니 **정확한 최신 내용은 `source` 의 원문에서 확인하십시오.**

원문을 함께 두는 까닭은 AI 가 기억이나 요약본이 아니라 정확한 근거를 읽고 답하게 하려는 것입니다.
네이버 광고는 상품마다 규칙이 다르고 화면이 자주 바뀝니다. 요약본을 쓰면 그 과정에서 금액 · 기간 · 정책이 왜곡됩니다.

**네이버(주)의 요청이 있으면 위 폴더의 원문을 모두 즉시 삭제하고, 사용자가 `tools/` 의 수집기로 직접 내려받는 방식으로 바꿉니다.**
이슈를 남기거나 저장소 소유자에게 연락해 주십시오.

앱에 올리는 묶음(`tools/build-packs.mjs` 가 만드는 zip)에도 같은 원문이 들어 있고, 같은 고지가 적용됩니다.

## 이 저장소가 직접 쓴 것

아래는 이 프로젝트의 창작물이며 [MIT 라이선스](LICENSE)를 따릅니다.

- `SKILL.md`, `scripts/`, `tools/`, `docs/`, `.claude-plugin/`, 그리고 README · CHANGELOG · CONTRIBUTING · NOTICE
- `references/setup/` — 세팅 안내서. 원문에서 순서를 뽑아 새로 썼습니다. 「」 안의 문장만 원문 인용이고, 근거 문서를 단계마다 밝힙니다
- `references/UPDATES.md` — 공지 가운데 다른 문서를 뒤집는 것을 골라 정리한 것. 항목마다 근거 공지의 번호와 주소를 밝힙니다
- `references/REMOVED.md` — 사라진 도움말의 제목 · 카테고리(네이버 원문)와, 이 프로젝트가 찾아 적은 대신 볼 문서
- `references/` 의 목록 파일(`INDEX.md` · `ADGUIDE.md` · `TIPS.md` · `NOTICES.md` · `CATEGORIES.md`)의 구성

`references/faq/_categories.json` 과 `references/adguide/_categories.json` 은 네이버의 카테고리 이름을 그대로 저장한 것이고, 목록을 다시 만들 때 씁니다.

`docs/benchmark.md` 에는 AI 가 쓴 답이 그대로 실려 있습니다. 측정 기록이며, 그 내용을 사실로 보증하지 않습니다.

## 상표

NAVER, 네이버, 네이버애즈, N Ads, 네이버 광고주센터, 파워링크, 파워컨텐츠, 쇼핑검색광고, 브랜드검색, ADVoost 는 네이버 주식회사의 상표입니다.
이 저장소에서는 무엇에 관한 자료인지 알리는 데에만 씁니다.

---

# Copyright notice (English)

The folders `references/faq/`, `references/adguide/`, `references/tips/` and `references/notices/` are Markdown conversions of public NAVER Ads (N Ads, formerly NAVER Advertiser Center) pages:
1,188 help articles, 569 ad registration standards, 38 articles of terms and operating policy, 110 tips and 311 notices.

- **They are not covered by the MIT license. Copyright belongs to NAVER Corporation.**
- This repository is not affiliated with, endorsed by, or approved by NAVER Corporation.
- Document bodies are unmodified; only the format was converted from HTML to Markdown. Terms and policy are split into one file per article.
- Each file keeps the original URL (`source`) and NAVER's stated dates. Images are not redistributed; documents link to NAVER's servers.
- 365 help articles carry an `[AI작성]` ("written by AI") prefix. The label is NAVER's own.
- Collected on 2027-01-01. Always check the `source` URL for the current text.

**If NAVER Corporation asks for removal, all of these originals will be deleted immediately** and replaced with a flow in which users download them with the collectors in `tools/`.
The upload packs built by `tools/build-packs.mjs` contain the same originals and carry the same notice.

Everything else in this repository — `SKILL.md`, `scripts/`, `tools/`, `docs/`, the setup guides in `references/setup/`, and the curated `UPDATES.md` / `REMOVED.md` — is original work under the [MIT license](LICENSE).

NAVER, N Ads, Powerlink, Shopping Search Ads, Brand Search and ADVoost are trademarks of NAVER Corporation, used here for identification only.
