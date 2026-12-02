# Contributing

Thanks for taking a look. This is a small portfolio demonstration, so the bar for changes is simple:

1. **No dependencies.** Plain JavaScript ES modules on Node.js 20 or newer. No npm packages, bundlers, CDNs, web fonts or analytics.
2. **Keep the guarantees.** Nothing may send, post or upload anything. Drafts stay drafts until a person approves them. Personal data is redacted before it goes into a prompt. Drafts use only facts from the business profile.
3. **Fictional data only.** Phone numbers in the 555-0100 to 555-0199 range, email addresses at example.com, no real people or businesses.
4. **Tests pass.** Run `npm test` before opening a pull request, and add a test for any behavior you change.
5. **Examples stay current.** If your change alters CLI output, run `node scripts/generate-examples.js` and commit the updated files in `examples/`.

To report a security or privacy problem, see [SECURITY.md](SECURITY.md) instead of opening an issue.
