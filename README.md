<img src="docs/assets/banner.png" alt="네이버애즈 전문가 — 네이버 광고 세팅을 한 정거장씩 같이 가는 AI 스킬. 광고 계정, 비즈채널, 비즈머니를 지나 파워링크 · 쇼핑검색 · 플레이스 · 브랜드검색 · 디스플레이 노선으로 갈라지는 노선도" width="100%">

# 네이버애즈 전문가

**네이버애즈(구 네이버 광고) 세팅을 처음부터 끝까지 같이 해 주는 AI 스킬이에요.**
네이버 공식 문서 2,216건을 통째로 담았어요. 어디서 무엇을 누르는지 실제 버튼 이름으로 알려 주고, 답마다 출처와 수정일을 붙여요.

[![버전](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FJaceProgramming%2Fnaver-ads-expert%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=%EB%B2%84%EC%A0%84&color=1d4ed8)](CHANGELOG.md)
[![원문 수집일](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FJaceProgramming%2Fnaver-ads-expert%2Fmain%2Freferences%2FCOLLECTED.json&query=%24.faq&label=%EC%9B%90%EB%AC%B8%20%EC%88%98%EC%A7%91%EC%9D%BC&color=1d4ed8)](CONTRIBUTING.md)
[![날마다 원문 갱신](https://img.shields.io/github/actions/workflow/status/JaceProgramming/naver-ads-expert/daily.yml?branch=main&label=%EB%82%A0%EB%A7%88%EB%8B%A4%20%EC%9B%90%EB%AC%B8%20%EA%B0%B1%EC%8B%A0)](https://github.com/JaceProgramming/naver-ads-expert/actions/workflows/daily.yml)
[![라이선스 MIT](https://img.shields.io/badge/%EC%BD%94%EB%93%9C-MIT-1d4ed8)](LICENSE)

[English](README.en.md) · [설치](docs/install.md) · [측정 결과](docs/benchmark.md) · [변경 기록](CHANGELOG.md)

## 이렇게 말하면 돼요

| 말하면 | 이렇게 해 줘요 |
|---|---|
| "스마트스토어 하는데 네이버 광고는 처음이에요" | 맞는 상품을 같이 고르고, 계정부터 소재 등록까지 한 단계씩 가요. 새로 가입했다면 [쓴 광고비를 최대 50만 원까지 돌려받는 신청](https://ads.naver.com/help/faq/704)부터 챙겨 줘요 |
| "제외 검색어는 어디서 넣어요?" | 공식 문서에 적힌 메뉴 경로를 찾아 줘요. 문서에 없는 버튼이면 없다고 말해요 |
| "광고가 며칠째 안 보여요" | 상품마다 다른 점검 순서로 원인을 하나씩 좁혀요 |
| "검토에서 반려됐어요" | 등록 기준 원문에서 걸린 곳을 찾고 문구를 고쳐 줘요 |
| "요즘 네이버 광고에서 바뀐 게 있어요?" | 최근 1년 공지에서 새 기능 · 종료 · 정책 변경을 날짜와 함께 알려 줘요 |

## 실제로 받은 답

> **작은 카페를 해요. 플레이스 광고를 처음 켜려면 어디서 뭘 눌러야 하나요?**
>
> ads.naver.com에 로그인해 **[대시보드]의 [광고 만들기] → [빠르게 광고 시작하기] → [플레이스검색]** 을 고르면 됩니다.
>
> …
>
> - **하루 예산:** 기본값이 **30,000원**이니 원하는 금액인지 꼭 확인하고 바꾸세요.
> - **키워드:** 따로 등록하지 않습니다. 스마트플레이스의 업체 정보를 바탕으로 노출됩니다.
>
> **가입한 지 60일이 안 됐다면** 광고비를 쓰기 전에 **첫 광고비 지원**부터 신청하세요.
>
> …
>
> 출처 `faq-1391` (수정 2026-11-12) · `faq-1482` (수정 2026-11-06) · `faq-1446` (수정 2026-12-17) …

줄인 답이에요. 전문은 [측정 결과](docs/benchmark.md)에 다른 답 47개와 함께 있어요.

## 설치

**Claude Code** — 터미널에 한 줄이면 돼요.

```bash
claude plugin marketplace add JaceProgramming/naver-ads-expert && claude plugin install naver-ads-expert@naver-ads-expert
```

**Codex · Cursor · Gemini CLI** — [`skills`](https://skills.sh) 로 넣어요.

```bash
npx skills add JaceProgramming/naver-ads-expert -g
```

**Claude 앱 · Gemini 앱** — [스킬 zip](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-skill.zip)을 받아 그대로 올려요. [올리는 곳](docs/install.md#claude-앱)

**ChatGPT · NotebookLM** — [파일 묶음](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-files.zip)을 받아 압축을 풀고 올려요. [올리는 곳](docs/install.md#chatgpt)

설치한 뒤에는 "네이버 파워링크 세팅해 줘"처럼 평소 말로 물어보면 돼요. 스킬 이름을 부르지 않아도 켜져요.

## 왜 만들었나

네이버 광고는 AI 가 기억이나 블로그 글로 답하기에 맞지 않아요.

- **화면이 계속 바뀌어요.** 넉 달 남짓 동안 도움말이 68건 생기고 34건 사라졌고, 남은 1,114건 가운데 718건이 고쳐졌어요
- **상품마다 규칙이 달라요.** 파워링크는 키워드를 직접 등록하지만 쇼핑검색은 등록하지 않아요. 최소 입찰가도 70원과 50원으로 달라요
- **있던 것이 사라져요.** 파워링크의 품질지수는 2026년 7월 29일에 없어졌어요. "품질지수를 올리세요"는 이제 없는 화면 이야기예요

그래서 이 스킬은 답하기 전에 공식 문서를 찾아 읽게 해요.

## 무엇이 들어 있나

| | 이럴 때 써요 |
|---|---|
| **세팅 안내서 9개** | 파워링크 · 쇼핑검색 · 플레이스 · 파워컨텐츠 · 브랜드검색 · ADVoost 쇼핑 · 스마트스토어 광고 · 디스플레이를 처음 만들 때 |
| **도움말 1,188건** | 화면 사용법 · 입찰가 · 과금 · 미노출 진단 |
| **등록 기준 569건** | 내 업종도 광고할 수 있는지, 문구와 이미지 규격, 반려 사유 |
| **공지 310건** | 최근 1년 동안 새로 생기거나 끝난 것 |
| **팁 111건** | 네이버가 쓴 운영 요령 |
| **약관 · 운영정책 38개 조** | 환불 · 이용제한 · 책임 |

원문은 한 글자도 고치지 않았고, 파일 번호가 곧 네이버의 문서 번호예요.

### 믿을 수 있게 해 둔 것

- **날마다 새로 받아요.** 매일 아침 네이버에서 바뀐 문서만 받아 올리고, 무엇이 달라졌는지 [기록](https://github.com/JaceProgramming/naver-ads-expert/commits/main/references)이 남아요. 설치한 스킬에는 일주일에 한 번까지 새 버전으로 가요
- **바뀐 문서에 ⚠ 를 붙여요.** 공지가 도움말보다 먼저 나와서 둘이 어긋날 때가 있어요. 그런 곳을 [따로 정리해](references/UPDATES.md) 두고, 그 문서가 걸리면 바뀐 내용을 함께 보여 줘요
- **안내서는 기계가 대조해요.** 세팅 안내서에 적은 화면 이름 · 인용 · 숫자 288곳을 원문과 맞춰 봐요. 네이버가 문서를 고쳐서 어긋나면 검사가 실패해요
- **오래되면 스스로 말해요.** 원문을 받은 지 7일이 넘으면 답에 "○월 ○일에 받은 문서 기준"이라고 밝혀요

## 스킬이 있을 때와 없을 때

같은 Claude 에게 같은 질문 8개를 세 번씩 물었어요. 두 쪽 모두 웹 검색을 쓸 수 있었어요.

| 답 24개씩 | 스킬 없이 | 스킬과 함께 |
|---|---|---|
| 네이버 공식 문서 주소를 밝힌 답 | 0개 | **24개** |
| 메뉴 · 버튼 이름 가운데 네이버애즈 문서에 있는 것 | 183개 중 163개 | **213개 중 213개** |
| 답에 있어야 할 사실 | 87개 중 74개 | **87개 중 81개** |
| 걸린 시간 (중앙값) | 36초 | **16초** |

2026-12-27, Claude Sonnet 5.6 으로 쟀어요. 질문을 고른 사람과 스킬을 만든 사람이 같고, 이 측정을 보면서 스킬을 고치기도 했어요. 이런 한계와 답 48개 전문을 [측정 결과](docs/benchmark.md)에 모두 적어 두었어요. `node tools/bench.mjs` 로 직접 다시 재 볼 수도 있어요.

## 못 하는 것

- **광고 계정을 보거나 대신 눌러 주지 않아요.** 화면은 직접 열어야 해요
- **평균 클릭 단가나 업종별 클릭률은 몰라요.** 네이버가 문서로 밝히지 않은 숫자는 지어내지 않아요
- **실제 화면과 며칠 어긋날 수 있어요.** 화면 이름은 공식 문서에서 왔고, 네이버가 화면을 먼저 바꾸고 문서를 나중에 고치기도 해요
- **네이버와는 무관해요.** 개인이 만든 비공식 프로젝트예요

## AI 없이 검색만 쓰기

Node.js 18 이상만 있으면 돼요. 따로 설치할 것은 없어요.

```bash
git clone https://github.com/JaceProgramming/naver-ads-expert.git && cd naver-ads-expert

node scripts/search.mjs "파워링크 노출 안 됨"          # 관련 문서 찾기
node scripts/search.mjs --menu "제외 검색어"           # 메뉴 · 버튼이 어디 있는지
node scripts/search.mjs "학원 광고 문구" --adguide     # 등록 기준에서만
node scripts/search.mjs --notices --since 2026-12-01   # 최근 공지
node scripts/search.mjs --show 189                     # 문서 전문
```

## 함께 만들기

- **틀린 답을 받았다면** [알려 주세요](https://github.com/JaceProgramming/naver-ads-expert/issues/new/choose). 질문과 답만 붙여 넣으면 돼요
- **원문을 새로 받거나 안내서를 고치고 싶다면** [CONTRIBUTING.md](CONTRIBUTING.md)를 보세요
- **도움이 됐다면 ⭐ 를 눌러 주세요.** 네이버 광고로 헤매는 다음 사람이 찾기 쉬워져요

네이버 **검색 노출**(사이트 등록 · 웹마스터도구)이 궁금하다면 자매 스킬 [naver-searchadvisor-expert](https://github.com/JaceProgramming/naver-searchadvisor-expert)를 쓰세요.

## 라이선스

코드와 직접 쓴 안내서는 [MIT](LICENSE)예요. `references/` 의 네이버 원문은 저작권이 네이버(주)에 있어요. 자세한 내용과 삭제 요청 방법은 [NOTICE.md](NOTICE.md)에 있어요.
