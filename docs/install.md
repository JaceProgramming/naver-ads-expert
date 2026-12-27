# 설치 · 업데이트 · 삭제

쓰는 AI를 골라 그 칸만 따라 하세요.

| 쓰는 AI | 넣는 방법 | 확인한 것 (2026-12-28) |
|---|---|---|
| [Claude Code](#claude-code) | 플러그인 | 설치하고 질문까지 해 봤어요 |
| [Codex · Gemini CLI · Cursor](#codex--gemini-cli--cursor) | `npx skills` | Codex 는 질문까지, Gemini CLI 는 스킬이 켜지는 것까지 확인했어요. Cursor 는 파일이 제자리에 놓이는 것만 봤어요 |
| [Claude 앱](#claude-앱) | 스킬 zip 올리기 | 아직 직접 올려 보지 못했어요. 공식 안내의 조건에는 맞췄어요 |
| [Gemini 앱](#gemini-앱) | 스킬 zip 올리기 | 아직 직접 올려 보지 못했어요. 공식 안내의 조건에는 맞췄어요 |
| [ChatGPT](#chatgpt) | 파일 다섯 개 + 지침 | 아직 직접 올려 보지 못했어요 |
| [NotebookLM](#notebooklm) | 파일 다섯 개 | 아직 직접 올려 보지 못했어요 |

해 보고 안 되면 [이슈](https://github.com/JaceProgramming/naver-ads-expert/issues/new/choose)로 알려 주세요.

## Claude Code

터미널에 한 줄을 붙여 넣으세요.

```bash
claude plugin marketplace add JaceProgramming/naver-ads-expert && claude plugin install naver-ads-expert@naver-ads-expert
```

이미 켜 둔 Claude Code 안에서 하려면 입력창에 한 줄씩 넣으세요.

```
/plugin marketplace add JaceProgramming/naver-ads-expert
```
```
/plugin install naver-ads-expert@naver-ads-expert
```

네이버 광고를 물으면 저절로 켜져요. `/naver-ads-expert` 로 직접 부를 수도 있어요. 목록에 안 보이면 `/reload-plugins` 를 치거나 세션을 다시 시작하세요.

스킬이 켜지면 문서 검색 스크립트(`scripts/search.mjs`) 하나만 허락을 묻지 않고 실행해요. 이 스크립트는 함께 설치된 문서 파일을 읽기만 하고, 인터넷에 연결하거나 파일을 고치지 않아요.

**자동으로 업데이트받기** — 다른 사람이 만든 마켓플레이스는 자동 업데이트가 꺼져 있어요. `/plugin` → **Marketplaces** 탭 → `naver-ads-expert` 를 고르고 자동 업데이트를 켜 두세요. ([Claude Code 문서](https://code.claude.com/docs/en/discover-plugins))

**직접 업데이트하기** — 두 줄을 모두 치세요. 앞 줄만 치면 목록만 새로워지고 스킬은 옛 버전 그대로예요.

```bash
claude plugin marketplace update naver-ads-expert
claude plugin update naver-ads-expert@naver-ads-expert
```

**삭제** — `claude plugin uninstall naver-ads-expert@naver-ads-expert`

## Codex · Gemini CLI · Cursor

[`skills`](https://skills.sh) 는 여러 AI 도구에 같은 스킬을 넣어 주는 설치 도구예요. Node.js 18 이상이 있으면 터미널에 한 줄이면 돼요.

```bash
npx skills add JaceProgramming/naver-ads-expert -g
```

어느 도구에 넣을지 물으면 고르세요. `-g` 는 모든 프로젝트에서 쓴다는 뜻이고, 빼면 지금 폴더에만 설치해요. Claude Code 도 이 방법으로 넣을 수 있어요.

- **업데이트**: `npx skills update -g`
- **삭제**: `npx skills remove naver-ads-expert -g`
- 이 설치 도구는 이름을 밝히지 않는 사용 통계를 보내요. 싫으면 앞에 `DISABLE_TELEMETRY=1` 을 붙이세요. ([skills 문서](https://skills.sh/docs/cli))

## 앱에 올릴 파일 받기

Claude 앱 · Gemini 앱 · ChatGPT · NotebookLM 은 파일을 올리는 방식이에요. 쓰는 앱에 맞는 것 하나만 받으세요. 누르면 늘 가장 새 판이 받아져요.

- [naver-ads-expert-skill.zip](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-skill.zip) — Claude 앱 · Gemini 앱용. 압축을 풀지 말고 그대로 올려요
- [naver-ads-expert-files.zip](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-files.zip) — ChatGPT · NotebookLM용. 압축을 풀면 원문 다섯 개와 `instructions.txt` 가 나와요

저장소를 받아 `node tools/build-packs.mjs` 를 돌리면 같은 파일을 직접 만들 수도 있어요. `tools/out/packs/` 에 생겨요.

## Claude 앱

무료 요금제에서도 돼요. 코드 실행 기능이 켜져 있어야 해요. ([Claude 도움말](https://support.claude.com/en/articles/12512180-use-skills-in-claude))

1. **Customize → Skills** 로 가요
2. **+ → Create skill → Upload a skill** 을 누르고 `naver-ads-expert-skill.zip` 을 골라요
3. 새 대화에서 "네이버 파워링크 세팅해 줘"라고 말해 보세요

업데이트하려면 새 zip 을 다시 올려요.

## Gemini 앱

만 18세 이상 개인 구글 계정의 웹과 Mac 앱에서 올릴 수 있어요. 회사 · 학교 계정은 아직이에요. ([Gemini 도움말](https://support.google.com/gemini/answer/18977944))

1. 왼쪽 메뉴에서 **Customize → Skills** 로 가요 (안 보이면 **More** 를 먼저 눌러요)
2. **Create → Upload** 를 누르고 `naver-ads-expert-skill.zip` 을 골라요
3. 내용을 확인하고 **Create** 를 눌러요

## ChatGPT

무료 요금제는 프로젝트에 파일을 다섯 개까지 올릴 수 있어서 다섯 개로 맞췄어요. ([ChatGPT 도움말](https://help.openai.com/en/articles/10169521-projects-in-chatgpt))

1. `naver-ads-expert-files.zip` 의 압축을 풀어요
2. ChatGPT 에서 새 **프로젝트**를 만들고 `1-start-here.md` ~ `5-notices-tips.md` 다섯 개를 올려요
3. `instructions.txt` 를 열어 전체를 복사한 뒤 프로젝트의 **지침** 칸에 붙여 넣어요
4. 그 프로젝트 안에서 물어보세요

Business · Enterprise · Edu 처럼 스킬 업로드가 되는 요금제라면 `naver-ads-expert-skill.zip` 을 올리는 쪽이 더 정확해요. ([ChatGPT 스킬 도움말](https://help.openai.com/en/articles/20001066-skills-in-chatgpt))

## NotebookLM

1. 새 노트북을 만들고 `1-start-here.md` ~ `5-notices-tips.md` 를 소스로 올려요 (Markdown 을 받아요 — [도움말](https://support.google.com/notebooklm/answer/16215270))
2. 첫 질문을 할 때 `instructions.txt` 의 내용을 앞에 붙여 넣어요

## 플러그인 없이 폴더째 넣기

```bash
git clone https://github.com/JaceProgramming/naver-ads-expert.git ~/.claude/skills/naver-ads-expert
```

업데이트는 그 폴더에서 `git pull` 이에요. 다른 도구라면 그 도구가 스킬을 찾는 폴더에 넣으세요.

## 잘 안 될 때

- **스킬이 안 켜져요** — "네이버 광고"나 상품 이름(파워링크, 쇼핑검색 등)을 넣어 말해 보세요. Claude Code 라면 `/naver-ads-expert` 로 직접 부르세요
- **`node` 를 찾을 수 없대요** — [Node.js](https://nodejs.org) 18 이상을 설치하세요. 없어도 AI 가 파일을 직접 뒤져 답하지만 느리고 덜 정확해요
- **수집일이 오래됐대요** — 네이버는 도움말을 자주 고쳐요. 위의 업데이트 방법으로 새 판을 받으세요
