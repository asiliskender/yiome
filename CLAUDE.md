# yiome

A self-hosted read-later and highlighting app, similar to Readwise Reader. It saves articles, PDFs, YouTube videos and RSS posts, supports highlights with notes and tags, and can optionally write highlights to an Obsidian vault. It is published as a Docker image (`onurasiliskender/yiome` on Docker Hub) for people to run on their own computers.

## How we work

- **Talk to the owner in Turkish.** They write in Turkish, often without Turkish characters. Everything in the product is in English: UI text, code, comments, commit messages, README.
- **Trunk-based development. Never push to `main`.** `main` is protected by a ruleset: changes land only through a pull request with passing checks, squash merge only, linear history. Work on a short-lived branch, push it, open a PR with `gh pr create`.
- **The PR title decides the version**, because it becomes the squash commit on `main` (Conventional Commits, checked by `pr-title.yml`):
  - `fix:` → patch release
  - `feat:` → minor release
  - `feat!:` or `BREAKING CHANGE` → major release
  - `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `perf:`, `build:` → no release

  If the owner says a change must not bump the version, use one of the no-release types.
- **Merging is outward-facing.** A `fix:`/`feat:` merge publishes a public image to Docker Hub. Merge only when the owner asks for it.
- **Check your work before reporting it done:**
  - Run the tests.
  - For UI changes, run the app and look at it in a browser (Playwright).
  - Say plainly what you could not verify.
- **The owner reviews the UI visually and cares about polish.** They reject heavy styles. Ask before changing the visual direction.
- **Keep this file up to date.** After every change and every decision the owner makes, update CLAUDE.md in the same pull request: new behavior, settings and shortcuts, product decisions, things that will bite the next person, and a line in History. Correct or remove what is no longer true. A pull request isn't finished until this is done.
- **Every release has release notes** (from 0.3.5 on). A `fix:` or `feat:` pull request adds a `## X.Y.Z` section at the top of `CHANGELOG.md`, for the version its title will produce. `release.yml` puts that section on the GitHub release, above the generated list of pull requests; without a matching heading only that list is published. If the version changes before the merge, change the heading too. Write for the people who use yiome: what they can do now or what works again, in plain words, no code details.
- **Keep user data in migrations.** Never delete documents, highlights or vault files the user did not ask to delete. Startup migrations convert old data in place (for example, Later moved to Inbox).

## Layout

- `backend/app/`: FastAPI and SQLite (WAL, FTS5).
  - `main.py`: API, startup migrations and serving the static frontend.
  - `db.py`: schema and helpers.
  - `extract.py`: readability-lxml, nh3, pypdf, youtube-transcript-api.
  - `feeds.py`: feedparser, discovery, refresh loop, OPML.
  - `obsidian.py`: Markdown rendering and vault sync.
- `backend/tests/`: pytest. Network is stubbed (`no_network` fixture). Each test gets a fresh data folder and vault (`data_dir`), and `client` is a FastAPI TestClient.
- `frontend/src/`: React 19, Vite, TypeScript, react-router, lucide-react, pdf.js.
  - `api.ts`: types, API client and formatting helpers (tested in `api.test.ts` with Vitest).
  - `reader/`: the article, PDF and video readers.
    `VideoBody.tsx` runs the YouTube player and the transcript; `followScroll.ts` has its tested helpers.
  - `views/`: Library, Feeds, Highlights, Settings, SaveUrl.
- `Dockerfile`: node build stage, then python:3.12-slim. The node stage runs on the build machine's own platform (`--platform=$BUILDPLATFORM`). The `VERSION` build arg becomes `YIOME_VERSION`, shown in `/api/health` and Settings.
- `docker-compose.yml`: for users. It pulls the published image and keeps data in `./data`. Settings come from `.env`, see `.env.example`.
- `docker-compose.dev.yml`: override that builds from source.
- `.github/workflows/`:
  - `ci.yml`: backend tests, frontend tests and build, Docker build plus a health check.
  - `pr-title.yml`
  - `release.yml`: on `main`, CI again, then tag, GitHub release (notes from `CHANGELOG.md`) and multi-arch push as `X.Y.Z` and `latest`. No `X.Y` tags: the owner wants only exact versions plus `latest`.
  - `dockerhub-description.yml`: pushes `DOCKERHUB.md` to the Docker Hub overview.
- `CHANGELOG.md`: release notes for every version, newest first.
- `README.md`: the full guide, written for non-technical users step by step. Keep it that clear.
- `DOCKERHUB.md`: the short version shown on Docker Hub. Images in it need absolute URLs. Its library picture is `docs/screenshot-library.png` on `main`, the same file the README uses, so one new file updates both. Retake it when the library page changes (1280×800 at 2x, grid view, AI-themed sample documents).

## Commands

```bash
# tests (local Python may be 3.9; the app needs 3.12, so use Docker if needed)
docker run --rm -v "$PWD/backend:/b" -w /b python:3.12-slim sh -c "pip install -q -r requirements-dev.txt && python -m pytest -q"
cd frontend && npm ci && npm test && npx tsc -b

# run from source
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build

# lint workflows
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest
```

## Things that will bite you

- **The repository uses SHA-256 git objects.** `actions/checkout` cannot fetch these repositories (actions/checkout#1843), so every workflow checks out by hand with `git init --object-format=sha256` plus `git fetch`. Steps that need a checkout must keep that block.
- **Highlight positions depend on the stored HTML.** Highlight positions in articles are offsets into the stored `content_html`. Never rewrite `content_html` of saved documents. Migrations may only change `content_text`, titles and descriptions.
- **Obsidian is optional.** It is on only when a non-empty vault is mounted at `/vault` and `obsidian_enabled` is set. An empty `/vault` counts as no vault, because Compose creates an empty `./vault`.
  - Files go under `<folder>/Articles|PDFs|Books|Videos|Feeds/<feed>/`.
  - yiome only removes folders it created.
  - The vault path can't be picked from the UI: a container can't reach unmounted folders. The owner accepted mounting at `/vault`.
- **Books are PDFs with `is_book = 1`**, not a separate kind: the `kind` CHECK constraint can't change without rebuilding the table. List filters treat `kind=book` and `kind=pdf` as two shelves (`_kind_clause` in `main.py`).
- **Video length is `duration` in seconds.** It comes from the YouTube watch page, with the end of the transcript as a fallback. Videos saved before 0.2.0 get it at startup (`backfill_durations`).
- **`progress` means two things.** For articles and PDFs it is the scroll position. For videos it is the share of the video watched, saved by `VideoBody` while playing, and the player resumes from it. Scrolling never changes a video's progress. Videos last opened before 0.3.4 still hold a scroll-based value until they are played.
- **The transcript follows the video in a `requestAnimationFrame` loop.** It writes `scrollTop` on every frame, so anything else that scrolls the reader must pause it through `holdUntil`. Saving the position uses a timer instead, because animation frames stop in background tabs.
- **The reader bar covers the top 52px of the reader** (`--reader-bar-h`). Anything sticky or fixed there must sit below it or above its `z-index`. The video player and the show-sidebar button were both hidden behind it once.
- **Page shortcuts go through `useHotkeys`.** It ignores keys pressed while typing, with Cmd/Ctrl/Alt, or while a dialog (`aria-modal`) is open. Destructive shortcuts must also ignore `e.repeat`, so holding a key doesn't delete one item after another. New shortcuts belong in `ShortcutsHelp.tsx` too. `Space` (play and pause, in `VideoBody`) leaves buttons reached with the keyboard alone; when the YouTube player has focus, the key goes to YouTube, not to us.
- **Covers:** a PDF's cover is its first page, rendered with pypdfium2 to `files/thumbs/<file>.jpg` when the file is saved and served at `/api/documents/{id}/thumb`; the list API puts that URL in `image_url`. Articles without `og:image` use the first real picture in the body (`first_content_image` skips icons, logos and spacers). Older documents get both at startup (`backfill_covers`), which only sets `image_url`, never `content_html`.
- **Feed items are documents with `in_library = 0`.** Saving, tagging or highlighting one sets `in_library = 1`.
- **YouTube channel feeds return 503 for every client.** This is outside our control, so the README doesn't advertise them.
- **The bookmarklet posts in the background.** It uses `fetch` with a `text/plain` body to `/api/bookmarklet`. That endpoint allows any origin but requires the secret `bookmarklet_token`, and deliberately returns no page content. Chrome asks once per site for Local Network Access. The fallback is a self-closing popup at `/save?close=1`.
- **Caching:** `index.html` is served with `no-cache` and hashed assets as immutable. Without that, browsers kept showing old versions after updates.
- **Docker Hub token:** the token in `DOCKERHUB_TOKEN` has Read & Write access. Updating the Docker Hub description needs Read, Write & Delete, otherwise that workflow fails with "Forbidden".
- **The owner's local Docker login has been stale before.** Pulls then fail with "incorrect username or password", even for public images. The fix is `docker login` or `docker logout`.
- **The owner's own yiome runs from `~/yiome`, not from this repository.** `docker compose up` in the repository folder starts an empty library in `./data`, which looks like lost data. Always give update commands as `cd ~/yiome && docker compose up -d`.
- **Releases hung in `npm ci` under arm64 emulation** (0.3.1, probably 0.3.0 too). The frontend is now built without emulation, and the push job times out after 30 minutes. If it still hangs, cancel the run and use `gh run rerun <id> --failed`; the tag already exists, so the version stays the same.

## Product decisions (keep them unless the owner changes them)

- **Look:** flat, calm, Readwise/Karakeep-like UI.
  - Neumorphism was tried and rejected.
  - The logo is a pixel-art "yiome" wordmark with no icon. The favicon is a pixel "y".
  - Icons are Lucide. Favorites use the same plain icon as the rest of the menu.
- **Sidebar:**
  - Library (Articles / PDFs / Books / Videos / Tags), Feed (feeds plus Manage feeds), Highlights, and a Pinned group with Favorites.
  - A hide toggle, also on the `[` key.
- **Statuses:** only Inbox and Archive. Later was removed: the inbox is already "to read".
- **Library tabs:** Inbox and Archive, on every library page, always opening on Inbox (`libraryStatus` in `api.ts`). The owner had the All tab removed in 0.3.7; don't bring it back. So that nothing seems lost, a search, tag or Favorites page says how many documents match under the other tab ("2 more in Archive"). The Feed page keeps its own tabs: New, Seen, All.
- **Width:** one setting for articles and videos, in the text settings menu (T): S, M, L, XL, XXL (`WIDTHS` in `TextSettings.tsx`). The owner picked these names over Narrow … XX wide in 0.3.6; the saved keys are still `narrow` … `xxwide`. For 0.3.5 the owner rejected a separate video width and a column that grows with the window: more choices in the existing setting were enough.
- **Deleting:** `D` deletes the open document, or the selected one in a list, the way `E` archives. It does exactly what the trash button does: library documents ask for confirmation because deleting is permanent, unsaved feed items don't.
- **Notes:** users can't create standalone notes any more. Old ones stay readable.
- **Defaults:** transcript language `en`. The port is bound to `127.0.0.1`, because yiome has no login.

## History

All of this happened on 2026-12-12 unless noted.

1. First version: articles, PDFs and YouTube with highlights, notes, tags, search, Obsidian export and a bookmarklet. The UI was translated to English.
2. Visual iterations: pixel logo, then neumorphism (rejected), then a flat Readwise/Karakeep-style UI with Lucide icons. Content cleanup followed: better titles, PDF titles and abstracts, generated covers. Relative dates, reader settings, focus mode and keyboard shortcuts were added.
3. Notes removed. RSS feeds and the tree sidebar added.
4. Obsidian made optional. A Settings vault picker was built and then reverted, back to the `/vault` mount. A sync on/off switch and per-type folders were added. The bookmarklet now saves in the background.
5. The Later status was removed and cache headers fixed.
6. CI/CD, tests and Docker Hub releases landed in PR #1. `main` became protected. The first release came out as `v0.0.1` instead of `v0.1.0`, because no tag existed and the version action analysed 0 commits.
7. Install made easy:
   - The user-facing `docker-compose.yml` now pulls the image.
   - A backup guide, a no-password warning and screenshots were added.
   - Running with `--user` / `YIOME_USER` works.
8. Detailed screenshots under each README feature, `DOCKERHUB.md` for the Docker Hub overview, this file. Releases now happen only for `fix:` and `feat:` commits.
9. On 2026-12-14, for 0.2.0: sort by length (Longest / Shortest, in minutes to read or watch), video lengths in the library, and Books as a shelf for PDFs.
10. On 2026-12-15, for 0.3.0: real covers. PDFs and books show their first page; articles without an og:image use a picture from the article.
11. On 2026-12-28, 0.3.1 to 0.3.4, mostly the video page: the player stays fully visible below the reader bar, the transcript scrolls smoothly with the speech, the sidebar can be reopened from the reader, and videos resume where they were left. The release build no longer runs the frontend under emulation.
12. On 2026-12-28, for 0.3.5: Extra wide and XX wide in the Width setting, so videos can be larger on wide screens, deleting with `D`, `Space` to play and pause, and the rule to keep this file up to date. Release notes started in `CHANGELOG.md`, which also covers the older versions.
13. On 2026-12-28, for 0.3.6: the Width choices are named S, M, L, XL and XXL.
14. On 2026-12-28, for 0.3.7: the All tab was removed from the library pages; they open on Inbox.
