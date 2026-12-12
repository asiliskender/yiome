<p align="center">
  <img src="docs/logo.svg" alt="yiome" width="216">
</p>

# yiome

<p>
  <a href="https://hub.docker.com/r/onurasiliskender/yiome"><img alt="Docker Hub" src="https://img.shields.io/docker/v/onurasiliskender/yiome?sort=semver&label=Docker%20Hub"></a>
  <a href="https://hub.docker.com/r/onurasiliskender/yiome"><img alt="Image size" src="https://img.shields.io/docker/image-size/onurasiliskender/yiome?sort=semver"></a>
  <a href="https://github.com/asiliskender/yiome/actions/workflows/release.yml"><img alt="Release" src="https://github.com/asiliskender/yiome/actions/workflows/release.yml/badge.svg"></a>
</p>

A read-later and highlighting app that runs on your own computer. Save articles, PDFs, YouTube videos and RSS feeds, highlight and annotate them, and (optionally) have every highlight written to your Obsidian vault. Your library stays on your machine.

## Features

- **Save anything:** web articles (clean reader view), PDFs (upload or link), YouTube videos (player + transcript).
- **Highlight and quote:** select text, pick one of five colors, add a note and tags. Copy any highlight as a formatted quote with its source. Shortcuts: `H` highlight, `N` highlight + note.
- **RSS feeds:** subscribe to blogs, newsletters or YouTube channels (a site address is enough; yiome finds the feed). New posts land in Feed, apart from your library; save the ones worth keeping with one click, or by highlighting them. Feeds refresh every hour, full text is fetched when the feed only has a teaser, and OPML import/export moves subscriptions between readers.
- **Videos:** highlight lines of the transcript; each highlight keeps its timestamp. Click a line to jump there, or add a note at the current moment.
- **PDFs:** rendered with pdf.js; highlights sit on the page and keep the page number.
- **Organize:** Inbox / Archive, favorites, tags on documents and on highlights, reading progress.
- **Search and filter:** full-text search over titles, content, authors, highlights and notes; filter by type, tag, status and highlight color.
- **Obsidian (optional):** one Markdown file per document in a vault folder you choose, updated whenever highlights change.
- **Bookmarklet:** save the page you're on with one click (Settings → Save from the browser).

## Getting started

You don't need to know anything about programming. Follow the steps in order; each one takes a minute or two.

### What you need

**Docker Desktop**, a free app that runs yiome for you.

1. Download it from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) (Mac, Windows and Linux).
2. Install it and open it.
3. Wait until Docker Desktop says it is running. On a Mac, a whale icon appears in the menu bar at the top of the screen.

Docker Desktop has to be open whenever you use yiome.

### Step 1: Start yiome

1. Open a terminal:
   - **Mac:** press `⌘ Space`, type `Terminal`, press Enter.
   - **Windows:** press the Start button, type `PowerShell`, press Enter.
2. Copy this whole line, paste it into the terminal and press Enter:

   ```bash
   docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data onurasiliskender/yiome
   ```

The first time, this downloads yiome, which takes a minute. When the terminal shows a long line of letters and numbers, yiome is running.

<details>
<summary>What does this line do?</summary>

| Part | Meaning |
| --- | --- |
| `docker run -d` | Start yiome in the background. |
| `--name yiome` | Call it "yiome", so the commands below can refer to it. |
| `--restart unless-stopped` | Start yiome again automatically whenever Docker Desktop starts. |
| `-p 127.0.0.1:8787:8000` | Make yiome available at `http://localhost:8787`, only on your own computer. |
| `-v yiome-data:/data` | Keep your library (articles, PDFs, highlights) in a storage space called `yiome-data`. It stays even if you delete or update yiome. |
| `onurasiliskender/yiome` | The app to download, from [Docker Hub](https://hub.docker.com/r/onurasiliskender/yiome). This always gets the newest version; to stay on one version, add it after a colon, for example `onurasiliskender/yiome:0.1.0` (all versions are listed on the [Tags page](https://hub.docker.com/r/onurasiliskender/yiome/tags)). |

</details>

### Step 2: Open yiome

Open **http://localhost:8787** in your browser. That's it: you can start saving articles, PDFs, YouTube videos and RSS feeds.

Tip: bookmark this address.

### Optional: send your highlights to Obsidian

Skip this if you don't use [Obsidian](https://obsidian.md). yiome works fine without it.

When this is set up, yiome writes a Markdown file for every document you highlight into a folder of your Obsidian vault (`yiome` by default) and keeps it up to date.

**1. Find your vault's folder.**
In Obsidian, click the vault name at the bottom left, then **Manage vaults**. Click the `…` next to your vault and choose **Reveal in Finder** (Mac) or **Show in system explorer** (Windows).

**2. Copy the folder's full path.**
- **Mac:** in Finder, click the vault folder once, then press `⌥ ⌘ C` (Option + Command + C). The path is now copied, for example `/Users/jane/Documents/My Vault`.
- **Windows:** hold Shift, right-click the vault folder and choose **Copy as path**. For example `"C:\Users\jane\Documents\My Vault"`.

**3. Remove the running yiome.** Your library is not deleted; it is safe in `yiome-data`.

```bash
docker rm -f yiome
```

**4. Start yiome again, this time with your vault.** Copy the line below and replace `PATH-TO-YOUR-VAULT` with the path you copied. The path must stay inside the double quotes. (On Windows, **Copy as path** already adds quotes, so don't add a second pair.)

```bash
docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data -v "PATH-TO-YOUR-VAULT:/vault" onurasiliskender/yiome
```

For example, on a Mac:

```bash
docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data -v "/Users/jane/Documents/My Vault:/vault" onurasiliskender/yiome
```

and on Windows:

```bash
docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data -v "C:\Users\jane\Documents\My Vault:/vault" onurasiliskender/yiome
```

**5. Check it.** Open http://localhost:8787, click **Settings** at the bottom left. The Obsidian section should say **Vault connected**. Here you can also change the folder inside your vault where highlight files go.

If it still says Obsidian isn't set up, the path in step 4 is probably wrong. Repeat steps 3 and 4 with the right path.

### Everyday commands

Type these in the terminal.

| What you want | Command |
| --- | --- |
| Stop yiome | `docker stop yiome` |
| Start yiome again | `docker start yiome` |
| See what yiome is doing (for troubleshooting) | `docker logs yiome` |
| Update to the newest version | `docker pull onurasiliskender/yiome`, then `docker rm -f yiome`, then the `docker run` line you used before |
| Remove yiome but keep your library | `docker rm -f yiome` |
| Delete your library for good (cannot be undone) | `docker volume rm yiome-data` |

You can also start, stop and remove yiome by clicking in Docker Desktop, under **Containers**.

### Settings you can change (optional)

Add these to the `docker run` line, before the last part (`onurasiliskender/yiome`). For example `-e TRANSCRIPT_LANGUAGES=en`.

| Setting | Default | What it does |
| --- | --- | --- |
| `-e TRANSCRIPT_LANGUAGES=en,de` | `tr,en` | Which YouTube subtitle languages to prefer, in order. |
| `-e FEED_REFRESH_MINUTES=30` | `60` | How often RSS feeds are checked for new posts. `0` means only when you press Refresh. |
| `-e FEED_RETENTION_DAYS=14` | `30` | Feed posts you didn't save are removed after this many days. `0` keeps them forever. |
| `-e OBSIDIAN_FOLDER=Sources` | `yiome` | Folder inside your vault for highlight files. You can also change it in Settings. |

To use a different port than 8787, change the first number: `-p 127.0.0.1:9000:8000` makes yiome available at http://localhost:9000.

**Linux only:** files yiome writes into your vault belong to the `root` user unless you add `--user 1000:1000` to the `docker run` line (run `id -u` and `id -g` to see your own numbers).

### For developers: Docker Compose

If you cloned this repository, you can build and run it with Docker Compose instead:

```bash
cp .env.example .env    # optional: set OBSIDIAN_VAULT_PATH and other settings here
docker compose up -d --build
```

Data then lives in `./data` next to the code.

## Obsidian output

Each document with highlights becomes one Markdown file, sorted into a subfolder by type:

```
yiome/                     ← the folder you chose in Settings
├── Articles/
├── PDFs/
├── Videos/
└── Feeds/
    └── <feed name>/       ← posts you saved from an RSS feed
```

A file looks like this:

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
pip install -r requirements-dev.txt
YIOME_DATA_DIR=../data OBSIDIAN_VAULT_DIR=/path/to/vault uvicorn app.main:app --reload --port 8000

# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev
```

Run the tests:

```bash
cd backend && python -m pytest      # API, extraction, feeds, Obsidian
cd frontend && npm test             # frontend helpers
```

### How changes reach Docker Hub

`main` is protected: every change goes through a short-lived branch and a pull request.

1. Make a branch, commit, push, and open a pull request.
2. GitHub runs the checks: backend tests, frontend tests and build, a Docker build that must start and answer, and a check of the PR title.
3. Merge with **Squash and merge**. The PR title becomes the commit on `main` and decides the version:

   | PR title starts with | Example | Version change |
   | --- | --- | --- |
   | `fix:` (or `docs:`, `chore:`, anything else) | `fix: keep scroll position` | 0.4.1 → 0.4.**2** |
   | `feat:` | `feat: add RSS feeds` | 0.4.1 → 0.**5**.0 |
   | `feat!:` or `BREAKING CHANGE` in the description | `feat!: new data format` | 0.4.1 → **1**.0.0 |

4. On `main` the Release workflow runs the checks again, tags the commit (`v0.5.0`), publishes a GitHub release with notes, and pushes the image for Intel and ARM as `0.5.0`, `0.5` and `latest`.

Changes that only touch `*.md`, `docs/` or `LICENSE` don't make a release.

One-time setup in the GitHub repository (Settings → Secrets and variables → Actions):

- `DOCKERHUB_USERNAME`: your Docker Hub user name (a variable or a secret),
- secret `DOCKERHUB_TOKEN`: a Docker Hub access token with Read & Write access (Docker Hub → Account settings → Personal access tokens).

Stack: FastAPI, SQLite with FTS5, readability-lxml, pypdf, youtube-transcript-api; React, Vite, TypeScript and pdf.js.
