# Responsible AI in this toolkit

As of 2 December 2026. This page explains where AI is and is not involved, and the safeguards that are built into the code rather than left to good intentions.

## Three different things

| | What it means here |
| --- | --- |
| **AI-assisted development** | The code was written with AI coding assistance (Claude Code) to Diego's specification, then run and tested. |
| **Rule-based features (not AI)** | Message sorting, priorities, "needs a person" flags, reply drafts, due dates, the content calendar and redaction are deterministic code and templates. Same input, same output, every step traceable. |
| **AI-powered features (optional)** | Copy-ready prompts for an assistant the owner already uses, and an optional CLI mode that calls the OpenAI Responses API. Both produce drafts for review. |

## Safeguards and where they live

| Safeguard | How it works | Where it is enforced |
| --- | --- | --- |
| A person approves everything | Replies, follow-ups and posts are drafts. The approval queue allows only `draft` to `approved` or `rejected`; both are final. | `src/core/followups.js`, `tests/followups.test.js` |
| Nothing can be sent | There is no send function. `SENDING_ENABLED` is `false`. A test checks every exported function name and scans the source for mail, messaging and socket APIs. | `tests/no-send.test.js` |
| Drafts use only known facts | Prices, hours and policies come from the business profile. A guard throws if a draft would show a dollar amount the profile does not contain, and a test checks this across all six businesses. | `src/core/inquiries.js` (`finish`), `tests/inquiries.test.js` |
| Sensitive messages go to a person | Complaints, refunds and billing disputes, emergencies, gas or smoke or carbon monoxide, injury or reactions, allergies, legal or regulatory mentions, card or ID numbers, messages likely in another language, prices the profile does not list, and low-confidence results are flagged with a plain reason. | `src/core/inquiries.js` (`classifyInquiry`) |
| Safety comes before sales | Emergency replies lead with safety guidance from the profile and the emergency phone number. Messages about an injury or reaction get a line pointing to a doctor or 911, and replies to unclear health or allergy messages leave prices out. | `src/core/inquiries.js` (`draftReply`) |
| Transparent sorting | Every rule that fired is returned with the exact text it matched, its weight and its category. | Inquiries tab, CLI `inquiries` output |
| Personal data stays on the device | Prompts replace emails, phone numbers, Luhn-valid card numbers, Social Security numbers and street addresses with placeholders. The business's own public contact details are kept. The report lists kinds of data, never values. | `src/core/privacy.js`, `src/core/prompts.js` |
| Live AI is opt-in | API mode needs the `--ai` flag, `OPENAI_API_KEY` and `SBT_MODEL` together, works only in the CLI, sends text redacted a second time, uses `store: false`, labels the result "AI DRAFT", and never stores or prints the key. No model name is hard-coded, so the owner chooses it. | `src/core/ai.js`, `tests/ai.test.js` |
| Honest numbers | The toolkit does not estimate time saved, revenue or results. The classifier accuracy figure is reported with how it was measured and its weakness. | README, `docs/limitations.md` |

## Risks that remain

| Risk | Mitigation in the toolkit | What the owner still has to do |
| --- | --- | --- |
| A rule misreads a message | Low-confidence results are flagged; signals are visible | Read every message before approving its reply |
| Redaction misses something (names, unusual formats) | Placeholders for common formats; a reminder in every prompt | Read a prompt once before pasting it anywhere |
| An assistant invents facts when improving a prompt | Prompts say to use only the listed facts and to mark gaps with `[CHECK: ...]` | Compare the assistant's version with the profile |
| Policy drafts or replies read as legal or medical advice | Replies avoid diagnosis and point to professionals | Have policies reviewed by your own advisor |
| Marketing that breaks platform rules or consent | Ideas note that reviews must not be paid for and that email needs sign-up consent | Follow each platform's rules and local law |

## If you adapt it for a real business

- Replace the fictional profile with facts you have checked, and keep it current. The drafts are only as good as the profile.
- Keep the approval step. Do not add automatic sending.
- Decide who handles flagged messages and how quickly, especially emergencies.
- If you turn on API mode, use a key with a spending limit and check the provider's data-handling terms for your account.
