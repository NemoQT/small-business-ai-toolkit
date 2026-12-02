# Small Business AI Toolkit

Sorts customer messages, plans follow-ups and drafts marketing posts for a small local business, with every output held as a draft until a person approves it.

**Status:** Demonstration with synthetic data, as of 2 December 2026. This is a new portfolio demonstration built in December 2026, not a system delivered to a client. All businesses, people, messages and numbers are fictional. It was developed with AI coding assistance (Claude Code) to Diego's specification.

## Try it in 60 seconds

**In the browser:** <https://nemoqt.github.io/small-business-ai-toolkit/>. Pick a business, open a message, approve a draft, then copy a ChatGPT prompt. Nothing is sent anywhere.

**On the command line** (Node.js 20 or newer, no `npm install` needed, after cloning the repository):

```sh
node bin/sbt.js demo
node bin/sbt.js inquiries --business northfield
node bin/sbt.js prompt inquiry-reply --business lantern --message "How much is a gel manicure?"
```

To open the browser demo from your own copy, run `npm start` and visit the address it prints (`http://127.0.0.1:4173/app/`). Sample outputs you can read without running anything are in [`examples/`](examples/).

## Who it is for

- **Owners of local service businesses** (salons, barbers, trades, restaurants, shops) who answer customer messages themselves between jobs and want a calm first draft, not an autopilot.
- **People who set up lead follow-up for those businesses**, as an example of keeping a human in the loop by design.
- **Engineers** who want to see small, tested, dependency-free code behind an AI-assisted workflow.

The demo includes six fictional businesses: Brightline Hair Studio, Sharp Corner Barbers, Northfield Heating & Cooling, Casa Lumbre Taqueria, Lantern Nail Lounge and Hartwell Hardware. Each has services, prices, hours, policies, FAQs and tone notes in [`data/businesses/`](data/businesses/), and a sample inbox in [`data/inquiries/`](data/inquiries/).

## What each module does

All logic lives in [`src/core/`](src/core/) as pure functions. The CLI and the browser app import the same files.

| Module | What it does | Key guarantee |
| --- | --- | --- |
| [`inquiries.js`](src/core/inquiries.js) | Sorts a message into booking, pricing, hours or location, complaint, reschedule or cancel, emergency, job application, or spam/other, using readable keyword rules. Sets a priority, flags messages that need a person, and drafts a reply from the business profile. | Every rule that fired is shown. Replies use only profile facts, never show a price the profile does not contain, and always end as a draft awaiting approval. |
| [`followups.js`](src/core/followups.js) | Turns each message into tasks with due times that count only opening hours (24/7 for a business with an emergency line), drafts check-back messages, and keeps an approval queue: `draft` to `approved` or `rejected`. | There is no send function. `SENDING_ENABLED` is `false` and a test scans the code to prove nothing can send. |
| [`marketing.js`](src/core/marketing.js) | Builds a content calendar for 1 to 12 weeks across chosen channels, with post drafts, US seasonal moments that suit the business type, seasonal promotion ideas and ongoing ideas. | Seeded and deterministic. Every post is labeled a draft; ideas never invent discounts or prices. |
| [`privacy.js`](src/core/privacy.js) | Replaces emails, phone numbers, card numbers (Luhn-checked), Social Security numbers and street addresses with placeholders such as `[PHONE_1]`, and reports what kinds of data it removed. | The report never repeats the removed values. |
| [`prompts.js`](src/core/prompts.js) | Builds a copy-ready ChatGPT prompt for every output: business facts, the redacted input, the exact output format, a "check before using" list and a reminder not to paste customer data. | Detected personal data never reaches the prompt text; names are not detected (see limitations). |
| [`ai.js`](src/core/ai.js) | Optional live model call, off by default. CLI only. | Needs `--ai`, `OPENAI_API_KEY` and `SBT_MODEL` together. No model name is hard-coded. Sends redacted text only, with `store: false`. |

`business.js` (profile helpers) and `util.js` (seeded randomness, dates, formatting) support the modules above.

## How AI is used, and what it does not do

Most of the toolkit is ordinary, deterministic code. The sorting, drafts, due dates and calendar come from rules and templates, not from a language model, so the same input always gives the same output and every decision can be traced.

AI comes in at three clearly separated points:

1. **Copy-ready prompts (the default).** Every output has a "Copy ChatGPT prompt" button. The prompt carries the business context and the toolkit's own draft, so an assistant the owner already uses can improve the wording. This needs no API key, and it is the only way the browser demo uses AI.
2. **Optional API mode (CLI only, off by default).** `node bin/sbt.js prompt inquiry-reply --ai` sends the same prompt to the OpenAI Responses API, but only when the `--ai` flag, `OPENAI_API_KEY` and `SBT_MODEL` are all present. The result is labeled "AI DRAFT" and still needs review.
3. **Privacy redaction before anything leaves the device.** Prompts and API requests contain placeholders, not customer contact details. The API request is redacted a second time inside `ai.js` and sent with `store: false`.

Throughout, a person approves. Replies, follow-ups and posts are drafts. Complaints, refunds, emergencies, health or safety concerns, legal mentions, card numbers, messages in another language and anything the rules are unsure about are flagged for a person.

**What it deliberately does not do:** send email or text messages, post to social media, store customer data, make decisions on the owner's behalf, give legal or medical advice, quote prices that are not in the profile, or contact any outside service unless you turn on API mode yourself. It does not estimate time saved or revenue.

More detail: [docs/responsible-ai.md](docs/responsible-ai.md).

## Screenshots

<!-- TODO: replace these local captures with screenshots of the published GitHub Pages site once it is live. -->

Captured from the browser demo running locally (headless Chrome, 2 December 2026).

| Inquiries | Follow-ups |
| --- | --- |
| ![Inquiries tab: sorted inbox with an emergency message, its matched signals and a draft reply](docs/screenshots/inquiries.png) | ![Follow-ups tab: tasks with due times and one approved draft, showing 0 sent](docs/screenshots/follow-ups.png) |

| Marketing | Dark mode and phone width |
| --- | --- |
| ![Marketing tab: four-week content calendar with seasonal moments](docs/screenshots/marketing.png) | ![Inquiries tab in dark mode](docs/screenshots/inquiries-dark.png) |

More: [overview](docs/screenshots/overview.png), [phone width](docs/screenshots/mobile.png).

## Architecture

```mermaid
flowchart LR
  data["data/<br/>fictional profiles and inboxes"] --> core

  subgraph core["src/core (pure functions, no I/O)"]
    inquiries["inquiries.js<br/>sort, flag, draft"] --> followups["followups.js<br/>tasks, approval queue"]
    marketing["marketing.js<br/>calendar, posts, ideas"]
    privacy["privacy.js<br/>redaction"] --> prompts["prompts.js<br/>copy-ready prompts"]
    inquiries --> prompts
    followups --> prompts
    marketing --> prompts
  end

  core --> cli["bin/sbt.js<br/>CLI"]
  core --> app["app/<br/>browser demo"]
  prompts --> owner(["Owner copies the prompt<br/>into their own assistant"])
  cli -- "--ai, OPENAI_API_KEY and SBT_MODEL<br/>(off by default)" --> ai["ai.js"]
  privacy --> ai
  ai --> api[("OpenAI Responses API")]
```

The core never touches the file system or the network. The CLI reads data through [`src/node/data.js`](src/node/data.js); the browser app reads the same JSON files from its own origin. [`scripts/serve.js`](scripts/serve.js) is a small static server for local viewing, and GitHub Pages serves the repository root, where [`index.html`](index.html) forwards to [`app/`](app/).

## Tests and CI

```sh
npm test
```

The suite uses only `node:test` and `node:assert/strict`: 74 tests, all passing on Node.js 24 on 2 December 2026. They cover:

- **Classification accuracy** on 84 hand-labeled fictional messages in [`tests/fixtures/`](tests/fixtures/labeled-inquiries.json): 83 of 84 correct (98.8%). The test requires at least 90%. The fixture was written by the author alongside the rules and the rules were adjusted using it (accuracy was 75 of 84, 89.3%, before that), so treat this as a check that the rules behave as designed, not as real-world accuracy.
- "Needs a person" rules, priorities, and replies never showing a price that is missing from the profile (checked across all six businesses).
- Business-hours due dates, the approval state machine, and the no-send guarantee (exported names and a scan of the source tree).
- Calendar determinism and seasonal dates, redaction including the Luhn check, prompts without raw personal data, the optional AI module with a stubbed `fetch` (the tests never touch the network), CLI commands and exit codes, the local server, and that [`examples/`](examples/) matches the current code.

GitHub Actions runs `npm test` on Node.js 20 and 22 ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) with read-only permissions.

## Limitations

- The classifier is a set of English keyword rules. It misses phrasing it was not written for, and the accuracy figure above comes from a small fixture written by the same author.
- Redaction is best effort. It does not detect names, and it can miss unusual formats.
- Approvals live in memory: reloading the page resets them. There is no database, account system or integration with email, booking or social tools.
- Times are a fixed local wall clock with no time zones; holiday closures are not modeled.
- The optional API mode is tested only against a stubbed `fetch`, not against the live API.

Full list: [docs/limitations.md](docs/limitations.md).

## Privacy and security

The browser demo runs entirely in the page, reads only its bundled fictional data, sets no cookies, has no analytics and uploads nothing; a Content Security Policy restricts it to its own origin. The CLI makes no network calls unless API mode is turned on. No secrets are stored in the repository. To report a problem, see [SECURITY.md](SECURITY.md).

## Learn to do this yourself in ChatGPT

The toolkit shows the habits; the companion workshop teaches them. [Practical AI for Small Business Owners](https://github.com/NemoQT/ai-workshop-resources) is a 75-minute guide for owners and staff with no technical background, with a [prompt library](https://github.com/NemoQT/ai-workshop-resources/blob/main/prompt-library.md) of 45 templates for customer replies, follow-ups, social posts and more, and a [privacy checklist](https://github.com/NemoQT/ai-workshop-resources/blob/main/checklists.md) of what never to paste.

## License

[MIT](LICENSE). Copyright (c) 2026 Diego Jimenez Hueso.

## Author

Diego Jimenez Hueso, Founder, NEMO Growth LLC (Central New Jersey).
AI solutions, software development and business automation.

- Email: [hello@nemogrowth.com](mailto:hello@nemogrowth.com)
- Website: <https://nemogrowth.com>
- GitHub: [NemoQT](https://github.com/NemoQT)
