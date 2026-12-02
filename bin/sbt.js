#!/usr/bin/env node
// sbt: command-line interface for the Small Business AI Toolkit.
// Exit codes: 0 success, 1 runtime error, 2 usage or configuration error.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { AiNotConfiguredError, generateAiDraft } from '../src/core/ai.js';
import { PROMPT_TASKS } from '../src/core/prompts.js';
import { REPO_ROOT, UsageError } from '../src/node/data.js';
import {
  COMMANDS, businessesCommand, demoCommand, followupsCommand, inquiriesCommand, marketingCommand, promptCommand,
} from '../src/node/commands.js';
import { renderAiDraft } from '../src/render/markdown.js';

const HELP = `Small Business AI Toolkit (sbt): a demonstration with fictional data.
Nothing is sent anywhere. Every output is a draft for a person to review.

Usage:
  node bin/sbt.js <command> [options]

Commands:
  demo                 Guided end-to-end run for one business
  inquiries            Classify the sample inbox and draft replies
  followups            Follow-up tasks with due dates, and the approval queue
  marketing            Content calendar, post drafts and seasonal ideas
  prompt <task>        Print a copy-ready ChatGPT prompt. Tasks:
                       ${Object.keys(PROMPT_TASKS).join(', ')}
  businesses           List the fictional businesses

Options:
  -b, --business <id>  Business ID or a unique start of one (default: brightline-hair-studio)
  -f, --format <fmt>   md (default) or json
      --now <time>     Demo clock, YYYY-MM-DDTHH:mm (default: 2026-12-01T09:30)
      --weeks <n>      Calendar length for marketing, 1 to 12 (default: 4)
      --start <date>   Calendar start date, YYYY-MM-DD (default: the next Monday)
  -m, --message <text> Customer message for "prompt inquiry-reply"
      --ai             Optional live model call for "prompt" only. Also needs the
                       OPENAI_API_KEY and SBT_MODEL environment variables. Off by default.
  -h, --help           Show this help
  -v, --version        Show the version

Examples:
  node bin/sbt.js demo
  node bin/sbt.js inquiries --business northfield
  node bin/sbt.js prompt inquiry-reply --message "How much is a gel manicure?" --business lantern
`;

const OPTIONS = {
  business: { type: 'string', short: 'b' },
  format: { type: 'string', short: 'f', default: 'md' },
  now: { type: 'string' },
  weeks: { type: 'string' },
  start: { type: 'string' },
  message: { type: 'string', short: 'm' },
  ai: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
};

function version() {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version;
}

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = parsed;
  if (values.version) return `${version()}\n`;
  if (values.help || positionals.length === 0) return HELP;

  const [command, ...rest] = positionals;
  if (!COMMANDS.includes(command)) throw new UsageError(`Unknown command "${command}". Use one of: ${COMMANDS.join(', ')}`);
  if (!['md', 'json'].includes(values.format)) throw new UsageError('--format must be "md" or "json".');
  if (values.ai && command !== 'prompt') throw new UsageError('--ai works only with the prompt command, for example: node bin/sbt.js prompt inquiry-reply --ai');
  if (rest.length > (command === 'prompt' ? 1 : 0)) throw new UsageError(`Unexpected argument "${rest[rest.length - 1]}".`);

  let result;
  switch (command) {
    case 'businesses': result = businessesCommand(); break;
    case 'inquiries': result = inquiriesCommand(values); break;
    case 'followups': result = followupsCommand(values); break;
    case 'marketing': result = marketingCommand(values); break;
    case 'demo': result = demoCommand(values); break;
    case 'prompt': result = promptCommand(rest[0], values); break;
    default: throw new UsageError(`Unknown command "${command}".`);
  }

  if (command === 'prompt' && values.ai) {
    const ai = await generateAiDraft({ prompt: result.prompt.text, business: result.business, aiFlag: true, env: process.env });
    return values.format === 'json' ? `${JSON.stringify(ai, null, 2)}\n` : `${renderAiDraft(ai)}\n`;
  }
  return values.format === 'json' ? `${JSON.stringify(result.data, null, 2)}\n` : `${result.markdown}\n`;
}

main(process.argv.slice(2)).then(
  (output) => {
    process.stdout.write(output);
  },
  (error) => {
    if (error instanceof UsageError || error instanceof AiNotConfiguredError) {
      process.stderr.write(`Error: ${error.message}\nRun "node bin/sbt.js --help" for usage.\n`);
      process.exitCode = 2;
    } else {
      process.stderr.write(`Error: ${error.message}\n`);
      process.exitCode = 1;
    }
  },
);
