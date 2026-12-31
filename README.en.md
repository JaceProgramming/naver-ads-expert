<img src="docs/assets/banner.png" alt="Naver Ads Expert: an AI skill that walks you through Naver Ads setup one stop at a time. A subway map runs from ad account, business channel and prepaid balance to Powerlink, Shopping Search, Place, Brand Search and Display" width="100%">

# Naver Ads Expert

**An AI skill that sets up Naver Ads with you, from sign-up to your first live ad.**
It carries 2,216 official documents from Naver Ads (N Ads, formerly Naver Advertiser Center). Your assistant looks things up before it answers, uses the real button names, and cites the source page and its last-edit date.

[한국어](README.md) · [Benchmark](docs/benchmark.md) (Korean) · [Changelog](CHANGELOG.md) (Korean)

If you sell to people in Korea, you will probably advertise on Naver. The help pages are only in Korean, menus keep moving, and every ad product has its own rules. Without this skill, Claude did not cite an official Naver page in any of my 24 test answers.

**You can ask in English.** The skill reads the Korean originals and answers in your language. Button names stay in Korean so you can match them on screen.

## Ask things like

| You say | It does |
|---|---|
| "I've never advertised on Naver. How do I set up my first Powerlink ad?" | Walks you through account, site registration, prepaid balance, campaign, keywords and ad copy, one step at a time. New advertisers can apply to get [up to ₩500,000 of ad spend back as coupons](https://ads.naver.com/help/faq/704), and it reminds you to |
| "What is the minimum bid?" | ₩70 per click for Powerlink, ₩50 for Shopping Search, ₩100,000 maximum, with the source |
| "My ad isn't showing" | Goes through the checks for that ad product in order |
| "My ad was rejected" | Finds the matching rule in the ad registration standards and rewrites the copy |
| "What changed recently?" | Lists new features, shutdowns and policy changes from the past year, with dates |

## Install

**Claude Code**

```bash
claude plugin marketplace add JaceProgramming/naver-ads-expert && claude plugin install naver-ads-expert@naver-ads-expert
```

**Codex, Cursor, Gemini CLI**

```bash
npx skills add JaceProgramming/naver-ads-expert -g
```

**Claude app, Gemini app, ChatGPT, NotebookLM.** These take file uploads. Download the one for your app:

- [`naver-ads-expert-skill.zip`](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-skill.zip) is a skill for the Claude app (**Customize → Skills → + → Create skill → Upload a skill**) and the Gemini app (**Customize → Skills → Create → Upload**)
- [`naver-ads-expert-files.zip`](https://github.com/JaceProgramming/naver-ads-expert/releases/latest/download/naver-ads-expert-files.zip) holds five Markdown files and `instructions.txt` for a ChatGPT project or a NotebookLM notebook

I have asked it real questions in Claude Code and Codex. In Gemini CLI I only checked that the skill loads, and in Cursor that the files land in the right place. I have not yet uploaded the packs to the apps myself. If something fails, please [open an issue](https://github.com/JaceProgramming/naver-ads-expert/issues/new/choose).

## What's inside

- **9 setup guides**: getting started, Powerlink, Shopping Search, Place, Power Contents, Brand Search, ADVoost Shopping, Smart Store ads, Display
- **1,188 help articles**: how each screen works, bidding, billing, delivery problems
- **569 ad registration standards**: which businesses can advertise, copy rules, image specs
- **311 notices** from the past year, **110 tips**, and **38 articles of terms and operating policy**

Every morning (Korean time) a workflow fetches only the pages Naver has changed, and the [history](https://github.com/JaceProgramming/naver-ads-expert/commits/main/references) shows what moved. Installed copies get a new version up to once a week.

The originals are unmodified and keep Naver's own document numbers. When a notice overrides a help page, the skill flags the page and shows what changed. A script checks every screen name, quote and number in the setup guides against the originals.

## With and without the skill

The same Claude answered the same 8 questions three times each. Web search was available on both sides.

| 24 answers each | Without | With |
|---|---|---|
| Answers that cite an official Naver page | 0 | **24** |
| Menu and button names found in the Naver Ads documents | 163 of 183 | **213 of 213** |
| Expected facts present | 74 of 87 | **81 of 87** |
| Median time | 36 s | **16 s** |

Measured on 2026-12-27 with Claude Sonnet 5.6. I wrote both the questions and the skill, and I fixed the skill while measuring, so read these as a self-test. The [full report](docs/benchmark.md) lists the limits and all 48 answers, in Korean.

## What it can't do

- It can't see or change your ad account
- It doesn't know average click prices or industry click rates, because Naver doesn't publish them in these documents
- Screen names come from the documents. If Naver changes a screen before its help page, the two can differ for a while
- It is an unofficial project with no connection to Naver

## License

The code and the guides are [MIT](LICENSE). The Naver originals in `references/` belong to NAVER Corporation. See [NOTICE.md](NOTICE.md), which includes how to request removal.

If this saved you some time, a ⭐ helps the next person find it.
