# Security

## Reporting a problem

If you find a security or privacy issue, please email **hello@nemogrowth.com** with a short description and the steps to reproduce it. Please do not open a public issue for anything that could put someone's data at risk. You can expect a reply within a few business days.

Useful things to include:

- What you found and where (file and line, or the page in the demo).
- How to reproduce it.
- What you think the impact is.

## What this project handles

- It is a demonstration. Every business, person, message and number in the repository is fictional.
- The browser demo runs entirely in the page. It reads only its own bundled data files, sets no cookies, uses no analytics and uploads nothing. A Content Security Policy limits the page to its own origin.
- The local server (`scripts/serve.js`) binds to `127.0.0.1` only, serves files from the repository folder, refuses paths outside it, and answers only `GET` and `HEAD`.
- There is no code that sends email, text messages or posts. A test proves it.

## Secrets

- No API keys, tokens or passwords are stored in this repository. Please never commit one.
- The optional live AI mode reads `OPENAI_API_KEY` from the environment when you run the CLI with `--ai`. The key goes into one request header and is never written to disk, printed or included in results. Error messages from the API are scrubbed of anything that looks like a key.
- If you use the optional AI mode, use a key with a spending limit and rotate it if you think it was exposed.

## Supported versions

Only the latest commit on the default branch is maintained.
