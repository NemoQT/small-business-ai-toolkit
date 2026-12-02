# Limitations

As of 2 December 2026. This is a portfolio demonstration with fictional data, not a production system. These are the known limits.

## Message sorting

- **English keyword rules.** The classifier matches phrases such as "how much" or "reschedule". It handles common wording well and unfamiliar wording poorly. Messages in other languages are flagged for a person rather than understood.
- **Accuracy is measured on a small, friendly test set.** The labeled fixture has 84 fictional messages written by the same author as the rules, and the rules were adjusted using it: 75 of 84 (89.3%) before adjustment, 83 of 84 (98.8%) after. Real inboxes would score lower. A fair measure would need a larger set of real, consented, anonymized messages labeled by someone else.
- **One category per message.** A message that asks two things gets one category (the second is kept as `secondary`), and ties are resolved by a fixed order, with low confidence flagged.
- **Name detection is simple.** It reads "this is Avery" or "Thanks, Jordan" and little else.

## Drafts

- **Templates, not writing.** Replies and posts are assembled from fixed sentences and profile facts. They are correct and plain, but repetitive. The copy-ready prompt is the intended way to polish them.
- **No availability.** The toolkit does not connect to a calendar, so drafts never confirm a time; they say a person will confirm.
- **Holiday hours are not modeled.** Drafts say a person will confirm holiday hours.

## Follow-ups

- **In-memory approvals.** The approval queue lives in memory. Reloading the browser page or rerunning the CLI resets it. There is no database, audit log or user account.
- **Naive local time.** Times are the business's wall clock with no time zones or daylight-saving adjustments. The demo clock is fixed at Tue 1 Dec 2026, 9:30 AM so results repeat.
- **Simple rules.** Due times use fixed per-category rules (configurable in code), not workload or staff schedules.

## Marketing

- **A short list of US moments.** Holidays and seasons are a fixed list; some dates (first day of each season) are approximate, and many cultural and religious observances are not included.
- **Generic tips.** Tips are general advice written for each business type, not checked by an expert in that trade.

## Privacy redaction

- **Best effort.** It catches common US formats for emails, phone numbers, card numbers (with the Luhn check), Social Security numbers and street addresses that start with a capitalized street name. It does not detect names, dates of birth, license plates, international numbers or lowercase addresses.

## Optional AI mode

- **Not tested against the live API.** The tests stub `fetch`; no live request was made while building this project. Response parsing follows the documented Responses API shape.
- **The model choice is yours.** No model is hard-coded, and output quality depends on the model you set in `SBT_MODEL`.

## Platform

- **Modern browsers only.** The app uses ES modules and regular-expression lookbehind (Safari 16.4 or newer, current Chrome, Edge and Firefox). It must be served over HTTP (`npm start` or GitHub Pages); opening the file directly from disk will not load the modules.
- **Checked, not audited.** The browser demo was checked in headless Chrome for console errors, keyboard tab navigation, labeled controls and layout at 360 pixels wide, in light and dark mode. It has not been tested with screen-reader users or audited by an accessibility specialist.
- **Node.js 20 or newer** for the CLI and tests. CI runs Node.js 20 and 22; development used Node.js 24.
