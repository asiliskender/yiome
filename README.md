<p align="center">
  <img src="docs/logo.svg" alt="yiome" width="216">
</p>

# yiome

A self-hosted read-later and highlighting app that runs locally in Docker. Save articles, PDFs and YouTube videos, highlight and annotate them, and have every highlight written to your Obsidian vault.

## Features

- **Save anything:** web articles (clean reader view), PDFs (upload or link), YouTube videos (player + transcript).
- **Highlight and quote:** select text, pick one of five colors, add a note and tags. Copy any highlight as a formatted quote with its source. Shortcuts: `H` highlight, `N` highlight + note.
- **RSS feeds:** subscribe to blogs, newsletters or YouTube channels (a site address is enough; yiome finds the feed). New posts land in Feed, apart from your library; save the ones worth keeping with one click, or by highlighting them. Feeds refresh every hour, full text is fetched when the feed only has a teaser, and OPML import/export moves subscriptions between readers.
- **Videos:** highlight lines of the transcript; each highlight keeps its timestamp. Click a line to jump there, or add a note at the current moment.
- **PDFs:** rendered with pdf.js; highlights sit on the page and keep the page number.
- **Organize:** Inbox / Later / Archive, favorites, tags on documents and on highlights, reading progress.
- **Search and filter:** full-text search over titles, content, authors, highlights and notes; filter by type, tag, status and highlight color.
- **Obsidian:** one Markdown file per document in a vault folder you choose, updated whenever highlights change.
- **Bookmarklet:** save the page you're on with one click (Settings → Save from the browser).

## Run

```bash
cp .env.example .env
# edit .env: set OBSIDIAN_VAULT_PATH to your vault's absolute path
docker compose up -d --build
```

Open http://localhost:8787. Data (SQLite database and PDFs) lives in `./data`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `OBSIDIAN_VAULT_PATH` | `./vault` | Absolute path of your Obsidian vault on the host |
| `OBSIDIAN_FOLDER` | `yiome` | Folder inside the vault for highlight files (also editable in Settings) |
| `YIOME_PORT` | `8787` | Port on localhost |
| `TRANSCRIPT_LANGUAGES` | `tr,en` | Preferred YouTube transcript languages, in order |
| `FEED_REFRESH_MINUTES` | `60` | How often feeds are checked for new posts (`0` turns automatic refresh off) |
| `FEED_RETENTION_DAYS` | `30` | Feed items you didn't save are removed after this many days (`0` keeps them) |

The port is bound to `127.0.0.1` only. On Linux, files written into the vault are owned by root unless you add `user: "1000:1000"` (your uid:gid) to the service in `docker-compose.yml`.

## Obsidian output

Each document with highlights becomes `<folder>/<Title>.md`:

```markdown
---
title: "Attention Is All You Need"
source: "https://arxiv.org/abs/1706.03762"
type: pdf
tags: ["yiome", "ml"]
saved: 2026-12-12
yiome_id: 2
---

# Attention Is All You Need

## Highlights

> The dominant sequence transduction models are based on complex recurrent networks
>
> — p. 1

^yiome-h1

**Note:** the starting point of transformers
```

- Article highlights link back to the exact passage (text fragment links), video highlights link to the timestamp, and PDF highlights show the page.
- Every highlight has a block ID (`^yiome-h<id>`), so you can embed it elsewhere: `![[Title#^yiome-h1]]`.
- yiome manages these files and rewrites them on every change. Keep your own thoughts in a separate note and link to them.
- Deleting a document in yiome leaves its vault file in place.

## Development

```bash
# backend (Python 3.12)
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
YIOME_DATA_DIR=../data OBSIDIAN_VAULT_DIR=/path/to/vault uvicorn app.main:app --reload --port 8000

# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev
```

Stack: FastAPI, SQLite with FTS5, readability-lxml, pypdf, youtube-transcript-api; React, Vite, TypeScript and pdf.js.
