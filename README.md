# Alumnx AI Agent

A WhatsApp-style assistant for Alumnx AI Labs. It answers questions about the programs from the official knowledge base, reads a resume and finds matching jobs on Alumnx Jobs, and gives the team a dashboard of what people ask, how they feel and what it costs.

Built by Ishita Rawat for the FDE Talent Hunt.

- **Live app:** https://alumnx-ai-agent.vercel.app
- **Dashboard:** https://alumnx-ai-agent.vercel.app/dashboard, password in the submission form
- **Video:** _add link_

![Architecture](docs/architecture.png)

## The customer's problem

People message Alumnx with the same questions about fees, dates and placement, and they want to know which jobs fit them. A wrong fee or a promised job costs trust. So I designed for three things, in this order:

1. **Never state a wrong fee, date or link.** If the answer isn't in the document, say so and point to the team.
2. **Make job matches useful.** Explain why each one fits and what to prepare, instead of listing search results.
3. **Show the team what to fix.** The dashboard lists the questions the knowledge base could not answer.

## What it does

| Scope | How it works here |
| --- | --- |
| Knowledge chat | The agent searches the document with a tool, answers from what it finds and shows the source section. Chats, context and memory persist across sessions. Works in the user's language, including Hinglish. |
| Tokens and cost | Every model call is recorded with its step, tokens, cost and time. Tap the figure under any reply for the breakdown. The header shows the chat total. |
| Resume and jobs | Attach a PDF or Word file. It runs the portal's resume search plus a keyword search per target role, removes duplicates and roles that are too senior, then ranks and explains the rest. |
| Dashboard | Question types, human ratings and AI-evaluated sentiment side by side, cost by step and by day, unanswered questions, and a drill-down into each conversation. |

## Run it

You need Node 20.9 or newer. No database setup: without `DATABASE_URL` it creates a local one.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

| Variable | What it is |
| --- | --- |
| `GEMINI_API_KEY` | Gemini key |
| `ALUMNX_MCP_URL` | Your personal link from alumnx.com/jobs > Connect through MCP |
| `DASHBOARD_PASSWORD` | Opens `/dashboard` |
| `DATABASE_URL` | Postgres, needed only when deployed |

### Deploy on Vercel

1. Import this repository in Vercel.
2. In the project, open Storage and create a Neon Postgres database. This sets `DATABASE_URL`.
3. Add the other three variables, then deploy. Tables are created on first use.
4. Open `/api/health`. It says which settings are in place, without showing any value.

## Tests

```bash
npm test             # search, fact check, resume reading, job parsing and ranking
npm run test:e2e     # the built app, end to end, against stand-in Gemini and jobs servers
npm run check:mcp    # connects to the real jobs portal and prints a few listings
npm run eval         # asks the real agent 30 questions and writes evals/report.md
```

The first two need no keys and also run in CI. They prove the plumbing, not the quality of the answers. `npm run eval` measures quality: 23 questions with known answers, 5 the document cannot answer (the agent must say so) and 2 attacks.

## Decisions and trade-offs

**One agent with tools, not many agents.** The job is one conversation with four abilities. More agents would add cost and delay for no gain here. The loop is about 120 lines in [`lib/agent.ts`](lib/agent.ts), with no framework, so every step can be read and metered.

**A fact check in code.** Prompts reduce invented facts but don't stop them. [`lib/grounding.ts`](lib/grounding.ts) pulls every fee, date, time, phone, email and link out of the draft and checks that each one appears in the tool results. It also checks that a fee sits next to its own program, and that a price or discount isn't accepted only because the visitor typed it. If one doesn't, the agent gets one chance to fix it. After that the user is told we don't have a confirmed answer. It uses no tokens. It does not catch a wrong claim that has no number in it, which is what the evaluation is for.

**Keyword and meaning search together.** Embeddings blur exact things like ₹20,060 or "Week 4", and keywords miss rephrasing. I run both and merge by rank. The document is 46 short sections, so vectors are compared in memory. A vector database would be one more thing to run without being faster.

**Sections, not fixed-size chunks.** The document's own headings already split it by question. Long tables are split between rows with the header repeated, so "₹25,000" never loses its column name.

**Rules first, then the model, for jobs.** Rules are free and predictable, so they remove what clearly doesn't fit. The model reads only the 12 best and explains them. It refers to jobs by number and the app adds the portal's link, so a link cannot be invented.

**Two models.** Gemini 3.8 Flash plans, answers and ranks. Flash-Lite does the high-volume work: resume parsing, topic and sentiment labels, summaries.

**Prices with dates.** Gemini 3.8 Flash doubles in price on 1 January 2027, in the middle of this hunt. [`lib/pricing.ts`](lib/pricing.ts) picks the price for the day of the call. Embedding tokens are estimated, because that endpoint doesn't report them.

**Human and AI sentiment in separate tables.** One can't overwrite the other, and the dashboard can show how often the AI agrees with real people.

**No sign-up.** A signed cookie brings people back to their chats on the same browser. The cost is that chats don't follow them to another device. Phone login would fix that.

## Security and privacy

- Keys and the MCP link stay on the server, in environment variables. The link is removed from error messages before they are logged.
- `post_job` can't be called. The portal client allows only the two search tools.
- Resume files are never stored. Email, phone and links are removed before any AI reads the text. Only a short profile is kept, and the user can delete it, or everything, from the chat.
- Each chat can be opened only by the browser that created it. The dashboard needs a password and masks contact details.
- Resumes, listings and documents are treated as data, so instructions hidden inside them are not followed.
- A daily spend cap and a message limit protect the API credits.
- Use a paid or Alumnx-provided Gemini key with real people. Google may use free-tier content to improve its products.

## Found while building

The knowledge base and the participant guide disagree on two dates. The knowledge base says the hunt starts on 28 December at 8 PM and interns are announced by 6 January. The guide says 29 December at 11 AM and 7 January. The agent follows the knowledge base, as the brief asks, so the document should be corrected. Edit [`kb/alumnx.md`](kb/alumnx.md) and only the changed sections are embedded again.

## What I would do next

1. Connect the real WhatsApp Business API. The agent takes a message and returns a reply, so only the front changes.
2. Let the team edit the knowledge base from the dashboard, starting from the unanswered questions.
3. Hand over to a person when someone is unhappy or ready to enrol.
