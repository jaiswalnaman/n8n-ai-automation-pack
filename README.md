# n8n AI Automation Pack

Three ready-to-import n8n workflows that put AI to work for a small business:

1. **Website lead -> AI qualify + draft reply -> owner approves -> email.** Every enquiry is scored hot / warm / cold, logged in a Google Sheet, and a draft reply is sent to the owner on Telegram. The email goes out only if the owner taps **Send reply**.
2. **Customer FAQ bot with human handoff.** A Telegram bot answers customer questions from an FAQ kept in a Google Sheet (simple RAG). When it is not sure, it tells the customer a person will reply, alerts the owner and logs the question.
3. **Daily AI brief.** Every morning it reads news feeds and your watchlist sheet (competitors, products, suppliers), writes a short brief with an LLM and sends it to your Telegram and inbox.

**Who it is for:** shop owners, clinics, agencies, coaches and freelancers who already use Google Sheets and Telegram and want AI help without handing customer conversations to a bot they cannot control. Also for n8n builders who want a clean starting point.

**Safety rule built in:** no email is sent to a customer without a human approval step. The validator script fails the build if a Gmail send node has no approval step before it.

---

## What is in the repo

```
workflows/
  01-lead-qualify-and-reply.json     Workflow 1
  02-faq-bot-with-human-handoff.json Workflow 2
  03-daily-ai-brief.json             Workflow 3
samples/                             Sample lead, FAQ sheet, watchlist, RSS items, sheet headers
scripts/
  validate.mjs                       Structure + safety checks for every workflow
  test-code-nodes.mjs                Runs the Code-node JavaScript against the samples
```

Requirements: n8n 1.x (self-hosted or n8n Cloud), Node.js 18+ only if you want to run the scripts.

Tested: all three files import cleanly with `n8n import:workflow` on n8n 1.123.110, and every node type and version used exists in that release. Live runs need your own credentials, so the AI outputs below are examples, not recorded runs.

## How to import

1. In n8n, open **Workflows -> Create workflow**.
2. Click the **...** menu (top right) -> **Import from File...** and pick a file from `workflows/`. You can also copy the JSON and paste it straight onto the canvas.
3. Open each node with a red warning and choose your credential (see the table under each workflow).
4. Replace the placeholders: `YOUR_GOOGLE_SHEET_ID`, `YOUR_TELEGRAM_CHAT_ID`, `you@example.com`, `Your Business Name`.
5. Click **Test workflow** with the sample data, then switch the workflow **Active**.

Self-hosted from the command line:

```bash
n8n import:workflow --separate --input=./workflows
```

**Find your Telegram chat ID:** message your bot, then open `https://api.telegram.org/bot<token>/getUpdates` and read `message.chat.id` (or message `@userinfobot`).

**Google Sheet ID:** the long string in the sheet URL between `/d/` and `/edit`.

## Credentials you need

| Credential (n8n type) | Used by | Notes |
| --- | --- | --- |
| OpenAI API (`openAiApi`) | all 3 | `gpt-4o-mini` by default. Any chat model node works: swap in Anthropic, Gemini, Groq or Ollama. |
| Google Sheets OAuth2 (`googleSheetsOAuth2Api`) | all 3 | One spreadsheet with tabs `Leads`, `FAQ`, `Handoffs`, `Watchlist` is fine. |
| Telegram API (`telegramApi`) | all 3 | Bot token from `@BotFather`. |
| Gmail OAuth2 (`gmailOAuth2`) | 1, 3 | Workflow 1: approved replies only. Workflow 3: your own inbox only. |

No keys are stored in these files. The JSON has no `credentials` blocks; n8n asks you to pick your own after import.

---

## Workflow 1: Website lead -> AI qualify -> owner approves -> reply

```mermaid
flowchart LR
  A[Webhook POST /new-lead] --> B[Clean lead data]
  B --> C[AI qualify lead<br/>score + reason + draft]
  M[(OpenAI Chat Model)] -.-> C
  P[(Lead score format)] -.-> C
  C --> D[Prepare row]
  D --> E[Append to Leads sheet]
  E --> F[Telegram to owner<br/>Send reply / Don't send]
  F --> G{Owner approved?}
  G -- yes --> H[Gmail: send reply] --> I[Sheet: status = reply sent]
  G -- no --> J[Sheet: status = not sent]
```

**Setup**
1. Create a `Leads` tab with the headers in `samples/leads-sheet-headers.csv`.
2. In **Clean lead data**, set `business_name`, `what_we_sell` (the AI only promises what is written here) and `owner_telegram_chat_id`.
3. Point your website form at the webhook **Production URL** (`https://<your-n8n>/webhook/new-lead`), method POST, JSON body. Fields: `name, email, phone, company, message, source`.
4. Pick credentials on: OpenAI Chat Model, the three Google Sheets nodes, Ask owner on Telegram, Email approved reply.

**Sample input** (`samples/lead.json`)

```bash
curl -X POST https://<your-n8n>/webhook-test/new-lead \
  -H "Content-Type: application/json" \
  -d @samples/lead.json
```

**Sample output.** This is an example of what the AI returns. Exact wording varies by model.

```json
{
  "score": "hot",
  "reason": "Needs a bakery website with order form before 15 January, budget about 20k, wants a call this week.",
  "reply_subject": "Re: Website for Priya's Bakery",
  "reply_body": "Hi Priya, thanks for reaching out! A simple website with an order form and WhatsApp button before 15 January is very doable. Could we do a 15-minute call on Thursday or Friday to go over your menu and pages? Best regards, Team Your Business Name"
}
```

Owner's Telegram message: `🔥 HOT lead: Priya Sharma (priya@example.com) / Why: ... / --- Draft reply --- ...` with **Send reply** and **Don't send** buttons. Leads sheet row: all lead fields + `score`, `reason`, draft, `status = waiting for owner`, later `reply sent 18 Dec 2026 10:42` or `owner declined / no email sent`.

**Notes**
- The approval step uses n8n's Telegram **Send and Wait for Response** operation (approval type: approve + decline). Want approval by email instead? Change that node to Gmail **Send and Wait for Response**; the rest of the flow stays the same (it reads `data.approved`).
- The email is also skipped if the draft is empty (spam) or the lead gave no valid email.

---

## Workflow 2: Customer FAQ bot with human handoff

```mermaid
flowchart LR
  A[Telegram Trigger<br/>customer message] --> B[Read FAQ sheet]
  B --> C[Find matching FAQs<br/>top 3 by word overlap]
  C --> D[Answer from FAQ<br/>answer + confident + reason]
  M[(OpenAI Chat Model)] -.-> D
  P[(Answer format)] -.-> D
  D --> E{Confident and good match?}
  E -- yes --> F[Telegram reply to customer]
  E -- no --> G[Tell customer a person will reply] --> H[Alert owner on Telegram] --> I[Append to Handoffs sheet]
```

**How the RAG part works.** The FAQ lives in a Google Sheet (`question, answer, keywords`). The **Find matching FAQs** Code node scores each row by how many of the customer's words it contains and passes the best 3 to the LLM. The LLM must answer only from those rows. The bot hands off to a human when:
- no FAQ covers at least about a third of the question's words (`MIN_MATCH = 0.34`), or
- the LLM says it is not confident (missing info, refunds, complaints, custom prices, "talk to a human"), or
- the message has no text (photo, sticker, voice).

This keeps the setup to one sheet and works well up to a few hundred FAQs. For bigger knowledge bases, replace the Code node with a vector store node (for example Simple Vector Store, Supabase or Qdrant) plus an embeddings node.

**Setup**
1. Create an `FAQ` tab like `samples/faq-sheet.csv` and a `Handoffs` tab with `samples/handoffs-sheet-headers.csv`.
2. Create a bot with `@BotFather`, add the Telegram credential, and set your own chat ID in the `OWNER_CHAT_ID` line of **Find matching FAQs**.
3. Telegram triggers need a public HTTPS URL. n8n Cloud has one; self-hosted needs `WEBHOOK_URL` set (or a tunnel while testing).
4. Activate the workflow. Only one workflow can listen to a given bot.

**WhatsApp instead of Telegram:** swap the trigger for **WhatsApp Trigger** and the three Telegram send nodes for **WhatsApp Business Cloud -> Send message**. That needs a Meta WhatsApp Business account. The logic in the middle does not change.

**Sample input / output** (real output of `node scripts/test-code-nodes.mjs` for the retrieval step, plus an example LLM answer)

| Customer message | Retrieval | Bot does |
| --- | --- | --- |
| "What time are you open on Sunday?" | `top_score 1, good_match true` | Replies: "On Sunday we are open 11 am to 5 pm." |
| "Do you deliver to Gachibowli?" | `good_match true` | Replies with the delivery FAQ answer. |
| "Can I get a refund for my broken order?" | `top_score 0.25, good_match false` | Tells the customer a person will reply, alerts owner, logs to Handoffs. |
| (photo or sticker) | `good_match false` | Same handoff. |

---

## Workflow 3: Daily AI brief

```mermaid
flowchart LR
  A[Schedule 8 am] --> B[Brief settings<br/>feeds, topic, chat ID, email]
  B --> C[One item per feed] --> D[Read RSS feed]
  D --> E[Pick fresh headlines<br/>last 24 h, de-duplicated]
  E --> F[Read Watchlist sheet] --> G[Build brief input<br/>flag watchlist mentions]
  G --> H[Write daily brief]
  M[(OpenAI Chat Model)] -.-> H
  H --> I[Telegram]
  H --> J[Gmail to owner]
```

**Setup**
1. Create a `Watchlist` tab like `samples/watchlist-sheet.csv` (`name, type, note`): competitors, products, suppliers, anything you want flagged.
2. In **Brief settings**, set the RSS feeds (one per line; Google News search feeds work well), topic, Telegram chat ID and your email.
3. Change the time in the trigger. The workflow time zone is set to `Asia/Kolkata` in workflow settings; change it to yours.
4. Pick credentials on the Google Sheets, OpenAI, Telegram and Gmail nodes. Delete the Gmail node if Telegram is enough.

**Sample input:** `samples/rss-items.json` (6 items: 1 duplicate, 1 older than 24 hours) and `samples/watchlist-sheet.csv`. The test script shows 4 fresh headlines kept and `QuickBite` flagged as mentioned.

**Sample output.** This is an example of the brief. Exact wording varies by model.

```
DAILY BRIEF - 18 Dec 2026

Top 3 things to know:
1. QuickBite cut its delivery fee for small restaurants in Hyderabad from next week. (https://news.example/1)
2. UPI payments hit a new monthly record, driven by small merchants. (https://news.example/2)
3. New, simpler quarterly GST form for small businesses. (https://news.example/3)

Watchlist: QuickBite - lower delivery fee may pull orders from direct channels.

One thing to do today: check your own delivery charge against QuickBite's new fee.
```

---

## Checking the workflows

```bash
node scripts/validate.mjs          # structure + safety checks for every workflow
node scripts/test-code-nodes.mjs   # runs the Code-node logic on the sample data
```

`validate.mjs` checks that each file parses, has nodes and connections, that every connection points to a node that exists, that every node except triggers is reachable, that AI chains have a model (and an output parser when they expect one), that no API keys or credential IDs are in the file, and that no Gmail send node can run without a human approval step before it (mail to the owner's own inbox is marked `owner-only`).

## Screenshots (to add)

Save them in `docs/screenshots/` and link them here.

- [ ] `01-lead-canvas.png` - workflow 1 on the n8n canvas
- [ ] `01-telegram-approval.png` - owner's Telegram message with Send reply / Don't send
- [ ] `01-leads-sheet.png` - Leads sheet with scores and statuses
- [ ] `02-faq-canvas.png` - workflow 2 on the canvas
- [ ] `02-bot-answer.png` - bot answering an FAQ in Telegram
- [ ] `02-handoff-alert.png` - owner's handoff alert + Handoffs sheet row
- [ ] `03-brief-canvas.png` - workflow 3 on the canvas
- [ ] `03-brief-telegram.png` - the morning brief in Telegram

## Customising

- **Another LLM:** delete the OpenAI Chat Model node and connect any other chat model node to the same input.
- **Another language:** the prompts ask the model to reply in the customer's language (for example Hindi or Telugu). Test with a few real messages first, and write the FAQ answers in the languages your customers use.
- **CRM instead of Sheets:** swap the Google Sheets nodes for HubSpot, Airtable, Notion or a Postgres node.

## Licence

MIT. See [LICENSE](LICENSE).

## Author

Naman Jaiswal, AI Engineer, Hyderabad. I build AI agents and n8n automations for small businesses. Contact: add your email or LinkedIn here.
