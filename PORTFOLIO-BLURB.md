# n8n AI Automation Pack - portfolio blurb

Three open-source n8n workflows that let a small business use AI on leads, customer questions and daily market news, with a human approving anything that goes to a customer by email.
Built as ready-to-import JSON with setup guides, sample data, a validator that checks structure and the human-approval rule, and tests for the custom code.
Shows how I design practical LLM automations: structured AI output, simple retrieval, human-in-the-loop approval and handoff.

- **Lead qualifier:** webhook -> LLM scores each lead hot/warm/cold with a reason and drafts a reply -> Google Sheet -> owner approves on Telegram -> Gmail sends. No approval, no email.
- **FAQ bot with handoff:** Telegram bot answers only from an FAQ sheet (top-3 retrieval + grounded answer with a confidence flag); anything unsure goes to a human with an alert and a log row.
- **Daily AI brief:** scheduled; reads RSS feeds and a watchlist sheet, flags watchlist mentions, LLM writes a 3-point brief and sends it to Telegram and email.
- **Quality checks:** `validate.mjs` checks every connection, AI model/parser wiring, leaked keys and the approval-before-email rule; `test-code-nodes.mjs` runs the custom JavaScript on sample data (7 checks).

**Stack:** n8n 1.x, n8n AI nodes (Basic LLM Chain, OpenAI Chat Model, Structured Output Parser), Webhook, Telegram (incl. Send and Wait for approval), Google Sheets, Gmail, RSS, JavaScript Code nodes, Node.js scripts.

**Repo:** add the GitHub link here
