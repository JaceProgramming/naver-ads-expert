# 함께 고치기

틀린 답 하나를 알려 주는 것이 가장 큰 도움이 됩니다. 코드를 몰라도 됩니다.

- **답이 틀렸어요 · 화면이 달라요** → [이슈 남기기](https://github.com/JaceProgramming/naver-ads-expert/issues/new/choose). 물은 말, 받은 답, 실제 화면에 보이는 글자를 적어 주세요. 광고 계정 번호나 잔액처럼 남이 보면 안 되는 것은 지워 주세요
- **고쳤어요** → PR 을 보내 주세요. 아래를 지키면 바로 합칠 수 있습니다

## 받는 것과 받지 않는 것

**근거가 네이버 공식 문서에 있는 것만 받습니다.** 문서 번호와 원문 주소를 함께 적어 주세요.
근거 없는 "네이버 광고 꿀팁"은 맞는 말이어도 받지 않습니다. 이 스킬이 있는 이유가 그것이기 때문입니다. 업종별 평균 단가나 순위를 올리는 비법도 마찬가지입니다.

## 고칠 때

```bash
node tools/check-skill.mjs     # 문서 번호 · 인용 · 개수 · 화면 이름이 원문과 맞는지. 설치도 네트워크도 필요 없다
```

- **원문은 손으로 고치지 않습니다** (`references/faq` · `adguide` · `tips` · `notices`). 원문과 다른 현재 사실은 `UPDATES.md`, 사라진 문서는 `REMOVED.md` 에 적습니다
- **세팅 안내서**(`references/setup/`)의 `[화면 이름]` · 「인용」 · 숫자는 바로 아래 `근거:` 줄의 문서에 있어야 합니다. 없으면 `check` 가 멈춥니다. 근거의 날짜는 `--fix` 를 붙이면 채워집니다
- **스킬 본문**(`SKILL.md`)에 새 사실을 적으면 `tools/probes.json` 에 그 원문 문장을 함께 넣습니다. 네이버가 문장을 고치면 `check` 가 알려 줍니다
- `scripts/core.mjs` 와 수집기(`tools/shared.mjs` · `fetch-*.mjs`)는 다른 저장소에 정본이 있는 사본입니다. 고칠 곳을 이슈로 알려 주시면 정본에서 고쳐 옮깁니다

## 원문을 최신으로

날마다 아침 6시쯤(한국 시간) GitHub 이 [바뀐 문서만 받아 올립니다](.github/workflows/daily.yml). 버전은 일주일에 한 번까지 저절로 오릅니다.
한꺼번에 많이 사라지거나 바뀌면 올리지 않고 멈춥니다. 규칙은 [`tools/daily.mjs`](tools/daily.mjs) 에 있습니다.

기계가 못 하는 일은 `needs-review` 이슈 하나에 모입니다.

- **아직 안 본 공지** — 읽고, 도움말이나 안내서와 다른 내용이면 `UPDATES.md` 에 넣습니다. 다 봤으면 `git pull` 뒤에 `node tools/daily.mjs --reviewed` 를 돌리고 `tools/reviewed.json` 을 함께 올립니다
- **어긋난 문장 · 지난 「예정」 · 끝난 ⚠** — 지금 원문에 맞게 고칩니다. 어긋난 문장이 남아 있는 동안에는 원문만 올라가고 버전은 오르지 않습니다

급할 때는 손으로 받습니다. 먼저 `git pull` 을 합니다.

```bash
cd tools
npm install
npm run update       # 바뀐 것만 받는다. 목차 · 개수 · 수집일을 맞추고 check 까지 돈다
```

| 명령 | 하는 일 |
|---|---|
| `npm run update` | 목록을 파일과 견줘 새 문서와 고친 문서만 받습니다. 평소에는 이것으로 충분합니다 |
| `npm run refresh` | 도움말과 등록 기준을 전부 다시 받습니다. 수정일 없이 바뀐 본문까지 찾습니다. 요청이 2천 번을 넘으니 가끔만 돌립니다 |
| `npm run refresh:faq` · `:notices` · `:adguide` · `:tips` | 한 묶음만 |
| `npm run list` · `list:notices` · `list:adguide` · `list:tips` | 받지 않고 목록만 봅니다 |

**동시 요청은 4로 두었습니다. 올리지 말아 주세요.** 남의 서버에서 공개 문서를 읽는 예의입니다.

`check` 가 멈추면 이렇게 봅니다.

- `fact` — 원문의 문장이 바뀌었습니다. 원문을 읽고 `SKILL.md` 나 `UPDATES.md` 의 그 문장을 고칩니다
- `override` — 네이버가 문서를 고쳤습니다. `UPDATES.md` 의 ⚠ 행과 그 probe 를 지웁니다
- 없는 공지 번호 — 1년이 지나 목록에서 빠진 것입니다. 그 항목을 정리합니다
- 세팅 안내서 — 그 단계의 근거 문서를 다시 읽고 화면 이름이나 숫자를 고칩니다

받기에 실패한 문서가 있으면 `build-index.mjs` 가 멈춥니다. 그대로 두면 실패한 문서가 "사라진 문서"로 적히기 때문입니다. 안내대로 다시 받습니다.
새로 사라진 도움말은 `REMOVED.md` 에 「대체 · 비고」가 빈 채로 더해집니다. `search.mjs` 로 같은 주제의 지금 문서를 찾아 채웁니다.

## 얼마나 나아졌는지 재기

```bash
node tools/bench.mjs                      # 스킬이 있을 때와 없을 때를 잰다. Claude Code 사용량을 쓴다
node tools/bench.mjs --report --write     # docs/benchmark.md 를 다시 쓴다
```

질문이나 채점 항목을 바꾸려면 먼저 원문을 읽고 항목 옆에 근거 문서를 적습니다. 답을 보고 채점을 고쳤으면 답을 새로 받습니다.

## 버전

스킬의 내용이 바뀌면 버전을 올립니다. 올리지 않으면 이미 설치한 사람이 새 판을 받지 못합니다.
`.claude-plugin/plugin.json` 한 곳, `.claude-plugin/marketplace.json` 두 곳, `CHANGELOG.md` 맨 위입니다. 원문만 바뀐 판은 위의 자동 갱신이 올립니다.
손으로 올렸으면 앱에 올릴 zip 도 새로 냅니다: `node tools/build-packs.mjs` 뒤에 `gh release create v<버전> tools/out/packs/*.zip`
