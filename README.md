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

<p align="center">
  <img src="docs/screenshot-library.png" alt="yiome's library: saved AI papers, a YouTube talk and articles as cards, with RSS feeds in the sidebar">
</p>

## Features

### Save anything

Web articles open in a clean reader view, without ads or menus. PDFs can be uploaded or saved from a link, and YouTube videos come with their player and transcript. Save from the **+** button in yiome, or with one click from any page using the bookmarklet (Settings → Save from the browser).

### Highlight and quote

Select text and pick one of five colors, then add a note and tags. Every highlight is listed next to the text, and you can copy any of them as a formatted quote with its source. Shortcuts: `H` highlight, `N` highlight + note.

<img src="docs/screenshot-reader.png" alt="Reading an article about AI agents: a highlighted passage in the text, and highlights with notes and tags in the panel on the right">

### Videos

Highlight lines of the transcript; each highlight keeps its timestamp. Click a line to jump to that moment, press `Space` to pause or play, or add a note at the current moment. The library shows each video's length. To make the video larger or smaller, open the text settings (the **T** button at the top) and pick a **Width**.

<img src="docs/screenshot-video.png" alt="A YouTube talk on large language models with its transcript below; each highlight shows its timestamp in the panel on the right">

### PDFs

PDFs are rendered page by page; highlights sit on the page and keep the page number.

### Books

Books are PDFs on their own shelf, so long reads don't get lost among papers and handouts. Tick **It's a book** when you upload one, or move any PDF you already have with the book button on it in the list (or **Move to Books** in the reader's **⋯** menu). Its highlights come with it, and you can move it back to PDFs the same way.

<img src="docs/screenshot-pdf.png" alt="The Attention Is All You Need paper open as a PDF, with highlighted phrases in the abstract and their page numbers in the panel on the right">

### RSS feeds

Subscribe to blogs and newsletters; a site address is enough, yiome finds the feed. New posts land in **Feed**, apart from your library. Save the ones worth keeping with one click, or by highlighting them. Feeds refresh every hour, the full text is fetched when a feed only has a teaser, and OPML import/export moves your subscriptions between readers.

<img src="docs/screenshot-feed.png" alt="The Feed page: new posts from subscribed AI blogs as cards, with New, Seen and All tabs">

### Search, filter and organize

Full-text search over titles, content, authors, highlights and notes. Filter by type, tag, status and highlight color. Sort by date, title or length: **Longest** and **Shortest** put articles, PDFs and videos on one scale, minutes to read or to watch. Your library opens on the **Inbox**; move what you have finished to the **Archive**, star favorites, tag documents and highlights, and pick up where you stopped reading. All your highlights from every source are on one page.

<img src="docs/screenshot-highlights.png" alt="The Highlights page: highlights as quote cards in columns, each with its color, note, tags and source, with filters for source type, tag and color">

### Obsidian (optional)

yiome can write one Markdown file per document into a folder of your Obsidian vault and update it whenever highlights change. See [Obsidian output](#obsidian-output) for what the files look like.

## Getting started

You don't need to know anything about programming. Follow the steps in order; each one takes a minute or two.

### What you need

**Docker Desktop**, a free app that runs yiome for you.

1. Download it from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) (Mac, Windows and Linux).
2. Install it and open it.
3. Wait until Docker Desktop says it is running. On a Mac, a whale icon appears in the menu bar at the top of the screen.

Docker Desktop has to be open whenever you use yiome. (On Linux, Docker Engine with the Compose plugin works too.)

### Step 1: Make a folder for yiome

1. Open a terminal:
   - **Mac:** press `⌘ Space`, type `Terminal`, press Enter.
   - **Windows:** press the Start button, type `PowerShell`, press Enter.
2. Copy these two lines, paste them into the terminal and press Enter. They make a folder called `yiome` in your home folder and download yiome's settings file into it.

   **Mac and Linux:**

   ```bash
   mkdir -p ~/yiome && cd ~/yiome
   curl -fsSLO https://raw.githubusercontent.com/asiliskender/yiome/main/docker-compose.yml
   ```

   **Windows:**

   ```powershell
   mkdir $HOME\yiome -Force; cd $HOME\yiome
   curl.exe -fsSLO https://raw.githubusercontent.com/asiliskender/yiome/main/docker-compose.yml
   ```

Everything yiome keeps (articles, PDFs, highlights) will live in this folder, in a subfolder called `data`.

### Step 2: Start yiome

In the same terminal, run:

```bash
docker compose up -d
```

The first time, this downloads yiome, which takes a minute. When it says `Started`, yiome is running. It starts again by itself whenever Docker Desktop starts.

### Step 3: Open yiome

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

**3. Tell yiome where the vault is.** In the terminal, inside the `yiome` folder (`cd ~/yiome`, or `cd $HOME\yiome` on Windows), run the line for your computer, with your own path in place of the example:

**Mac and Linux:**

```bash
echo 'OBSIDIAN_VAULT_PATH=/Users/jane/Documents/My Vault' >> .env
```

**Windows** (the double quotes from **Copy as path** can stay):

```powershell
Add-Content .env 'OBSIDIAN_VAULT_PATH="C:\Users\jane\Documents\My Vault"'
```

This writes the path into a settings file called `.env` next to `docker-compose.yml`.

**4. Restart yiome** so it picks up the vault:

```bash
docker compose up -d
```

**5. Check it.** Open http://localhost:8787, click **Settings** at the bottom left. The Obsidian section should say **Vault connected**. Here you can also turn syncing off and on, and change the folder inside your vault where highlight files go.

If it still says Obsidian isn't set up, the path is probably wrong. Open `.env` in a text editor (`open -e .env` on Mac, `notepad .env` on Windows), fix the path, save, and run `docker compose up -d` again.

### Everyday commands

Run these in the terminal, inside the `yiome` folder (`cd ~/yiome`, or `cd $HOME\yiome` on Windows).

| What you want | Command |
| --- | --- |
| Update to the newest version | `docker compose up -d` (it downloads the newest version first) |
| Stop yiome | `docker compose stop` |
| Start yiome again | `docker compose start` |
| See what yiome is doing (for troubleshooting) | `docker compose logs` |
| Remove yiome but keep your library | `docker compose down` |
| Delete your library for good (cannot be undone) | `docker compose down`, then delete the `data` folder |

You can also start and stop yiome by clicking in Docker Desktop, under **Containers**.

### Back up your library

Your whole library is the `data` folder inside the `yiome` folder.

1. Stop yiome: `docker compose stop`
2. Copy the `data` folder somewhere safe (another disk, a cloud folder).
3. Start yiome again: `docker compose start`

To restore, or to move yiome to another computer, copy the whole `yiome` folder (with `docker-compose.yml`, `.env` and `data`) there and run `docker compose up -d`.

### Settings you can change (optional)

Add any of these as a line in `.env` (open it with `open -e .env` on Mac or `notepad .env` on Windows; create it if it doesn't exist), then run `docker compose up -d`.

| Line in `.env` | Default | What it does |
| --- | --- | --- |
| `YIOME_PORT=9000` | `8787` | Use another address: http://localhost:9000. |
| `YIOME_VERSION=0.1.0` | `latest` | Stay on one version instead of the newest. All versions are on the [Tags page](https://hub.docker.com/r/onurasiliskender/yiome/tags). |
| `TRANSCRIPT_LANGUAGES=en,de` | `en` | Which YouTube subtitle languages to prefer, in order. |
| `FEED_REFRESH_MINUTES=30` | `60` | How often RSS feeds are checked for new posts. `0` means only when you press Refresh. |
| `FEED_RETENTION_DAYS=14` | `30` | Feed posts you didn't save are removed after this many days. `0` keeps them forever. |
| `OBSIDIAN_FOLDER=Sources` | `yiome` | Folder inside your vault for highlight files. You can also change it in Settings. |

> **yiome has no password.** It is only reachable from your own computer, and it should stay that way: anyone who can open it can read and delete your library. Don't edit `docker-compose.yml` to make it reachable from other devices unless they are all yours and on a network you trust.

**Linux only:** files yiome writes belong to `root` unless it runs as your own user. Before the first start, run this inside the `yiome` folder:

```bash
mkdir -p data && echo "YIOME_USER=$(id -u):$(id -g)" >> .env
```

If yiome already ran as root, give the files to yourself first: `sudo chown -R $(id -u):$(id -g) data`.

<details>
<summary>Without Docker Compose: a single <code>docker run</code> line</summary>

```bash
docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data onurasiliskender/yiome
```

With an Obsidian vault, add `-v "PATH-TO-YOUR-VAULT:/vault"` before the last part. Settings from the table above go in the same place as `-e NAME=value`, for example `-e TRANSCRIPT_LANGUAGES=en,de`. On Linux, add `--user $(id -u):$(id -g)`.

The library is kept in a Docker volume called `yiome-data`. To update: `docker pull onurasiliskender/yiome`, `docker rm -f yiome`, then the same `docker run` line again. To back it up into the current folder:

```bash
docker stop yiome
docker run --rm -v yiome-data:/data -v "$PWD:/backup" alpine tar czf /backup/yiome-backup.tar.gz -C /data .
docker start yiome
```

</details>

## Obsidian output

Turn it on in **Settings** once a vault is connected (see [Optional: send your highlights to Obsidian](#optional-send-your-highlights-to-obsidian)):

<img src="docs/screenshot-obsidian.png" alt="The Obsidian sync settings: vault connected, the folder for highlight files, automatic writing and a Sync everything now button" width="560">

Each document with highlights becomes one Markdown file, sorted into a subfolder by type:

```
yiome/                     ← the folder you chose in Settings
├── Articles/
├── PDFs/
├── Books/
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

Run it from the code with Docker, building the image from this repository:

```bash
cp .env.example .env    # optional
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

Or without Docker:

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
3. Merge with **Squash and merge**. The PR title becomes the commit on `main` and decides whether a new version comes out:

   | PR title starts with | Example | Version change |
   | --- | --- | --- |
   | `fix:` | `fix: keep scroll position` | 0.4.1 → 0.4.**2** |
   | `feat:` | `feat: add RSS feeds` | 0.4.1 → 0.**5**.0 |
   | `feat!:` or `BREAKING CHANGE` in the description | `feat!: new data format` | 0.4.1 → **1**.0.0 |
   | `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `perf:`, `build:` | `docs: new screenshots` | none |

4. On `main` the Release workflow runs the checks again. For a new version it tags the commit (`v0.5.0`), publishes a GitHub release with that version's notes from [`CHANGELOG.md`](CHANGELOG.md), and pushes the image for Intel and ARM as `0.5.0`, `0.5` and `latest`.

The Docker Hub page shows [`DOCKERHUB.md`](DOCKERHUB.md), a short version of this README; it is updated whenever that file changes.

One-time setup in the GitHub repository (Settings → Secrets and variables → Actions):

- `DOCKERHUB_USERNAME`: your Docker Hub user name (a variable or a secret),
- secret `DOCKERHUB_TOKEN`: a Docker Hub access token (Docker Hub → Account settings → Personal access tokens). Read & Write is enough to push images; to also update the Docker Hub page from `DOCKERHUB.md`, it needs Read, Write & Delete.

Stack: FastAPI, SQLite with FTS5, readability-lxml, pypdf, youtube-transcript-api; React, Vite, TypeScript and pdf.js.
