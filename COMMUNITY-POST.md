# Draft post for the n8n community forum

Category: **Built with n8n**
Title: **3 free AI workflows for small businesses: lead qualifier with approval, FAQ bot with human handoff, daily AI brief**

---

Hi everyone,

I put together a small open-source pack of three AI workflows I keep building for small businesses, and wanted to share them in case they help someone.

**1. Website lead -> AI qualify -> owner approves -> reply**
A webhook takes the website form. An LLM scores the lead hot / warm / cold with a one-line reason and drafts a reply. The lead goes into Google Sheets, and the owner gets the draft on Telegram with *Send reply / Don't send* buttons (Telegram *Send and Wait for Response*). The email only goes out after approval.

**2. FAQ bot with human handoff**
A Telegram bot answers from an FAQ kept in a Google Sheet. A Code node picks the 3 closest FAQ rows, and the LLM must answer only from them and return a `confident` flag. If the match is weak or the model is unsure (refunds, complaints, custom prices), the customer is told a person will reply, the owner gets an alert, and the question is logged.

**3. Daily AI brief**
On a schedule, it reads RSS feeds plus a watchlist sheet (competitors, products), flags watchlist names that appear in the news and writes a short 3-point brief to Telegram and email.

Each workflow comes with a README section (diagram, setup, credentials, sample input/output) and sample data. A small Node script checks the JSON: every connection points to a real node, AI chains have a model attached, no keys are left in the file, and no Gmail send can run without an approval step before it.

GitHub: <add link>

Screenshots: <add 2-3 images: lead approval in Telegram, FAQ bot handoff, morning brief>

I'd love feedback, especially on:
- whether you would use a vector store for the FAQ bot from the start, or keep the sheet-based retrieval for small FAQs
- better ways to handle approval timeouts on *Send and Wait*

Thanks!
Naman
