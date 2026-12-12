<p align="center">
  <img src="https://raw.githubusercontent.com/asiliskender/yiome/main/docs/logo.svg" alt="yiome" width="216">
</p>

# yiome

A read-later and highlighting app that runs on your own computer. Save articles, PDFs, YouTube videos and RSS feeds, highlight and annotate them, and (optionally) have every highlight written to your Obsidian vault. Your library stays on your machine.

![yiome's library](https://raw.githubusercontent.com/asiliskender/yiome/main/docs/screenshot-library.png)

- **Save anything:** web articles in a clean reader view, PDFs, YouTube videos with their transcript, and a bookmarklet to save the page you're on.
- **Highlight and quote:** five colors, notes and tags; copy any highlight as a quote with its source.
- **RSS feeds:** subscribe to blogs and newsletters; save the posts worth keeping.
- **Search and organize:** full-text search over everything, Inbox / Archive, favorites and tags.
- **Obsidian (optional):** one Markdown file per document in your vault, updated whenever highlights change.

## Quick start

With [Docker Desktop](https://www.docker.com/products/docker-desktop/) running, in a terminal:

```bash
mkdir -p ~/yiome && cd ~/yiome
curl -fsSLO https://raw.githubusercontent.com/asiliskender/yiome/main/docker-compose.yml
docker compose up -d
```

Then open **http://localhost:8787**. Your library is kept in the `data` folder next to `docker-compose.yml`.

To connect an Obsidian vault, add its path to a `.env` file in the same folder and start again:

```bash
echo 'OBSIDIAN_VAULT_PATH=/Users/jane/Documents/My Vault' >> .env
docker compose up -d
```

Update with `docker compose pull && docker compose up -d`.

Without Compose:

```bash
docker run -d --name yiome --restart unless-stopped -p 127.0.0.1:8787:8000 -v yiome-data:/data onurasiliskender/yiome
```

Add `-v "/path/to/your/vault:/vault"` to connect a vault.

## Tags

| Tag | What it is |
| --- | --- |
| `latest` | The newest release. |
| `0.1.2` | One exact release; stays the same forever. |
| `0.1` | The newest `0.1.x` release: fixes only. |

Images are built for `linux/amd64` (Intel) and `linux/arm64` (Apple Silicon, ARM servers).

## Settings

Set in `.env` (Compose) or with `-e NAME=value` (`docker run`). All optional.

| Variable | Default | What it does |
| --- | --- | --- |
| `OBSIDIAN_VAULT_PATH` | | Your Obsidian vault on this computer (Compose only; with `docker run`, mount it at `/vault`). |
| `OBSIDIAN_FOLDER` | `yiome` | Folder inside the vault for highlight files. |
| `YIOME_PORT` | `8787` | Port on this computer (Compose only). |
| `TRANSCRIPT_LANGUAGES` | `en` | Preferred YouTube transcript languages, in order. |
| `FEED_REFRESH_MINUTES` | `60` | How often feeds are checked; `0` for only manually. |
| `FEED_RETENTION_DAYS` | `30` | Unsaved feed posts are removed after this many days; `0` keeps them. |

yiome has no password: keep it reachable only from your own computer (`127.0.0.1`), as above.

**Full guide, step by step for Mac, Windows and Linux, plus backups and troubleshooting:** [github.com/asiliskender/yiome](https://github.com/asiliskender/yiome#getting-started)
