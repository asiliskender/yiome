# Release notes

What changed in each version of yiome, newest first. The section for a version is also the text of its [GitHub release](https://github.com/asiliskender/yiome/releases).

## 0.3.7

- **The library opens on Inbox.** Library, Articles, PDFs, Books, Videos, tags and Favorites now have two tabs, Inbox and Archive. The All tab is gone.
- When a search, a tag or Favorites also has documents under the other tab, yiome says how many and takes you there with one click.
- The document count is right after you archive something from the list, and holding E no longer archives one document after another.

## 0.3.6

- **Shorter names for the widths** in the text settings: S, M, L, XL and XXL instead of Narrow to XX wide. The widths are the same, and your choice is kept.

## 0.3.5

- **Larger videos and wider text.** The text settings (the **T** button in the reader) have two new widths, **Extra wide** and **XX wide**, for articles and videos.
- **Play and pause with Space** while watching a video.
- **Delete with D.** Deletes the document you are reading, or the selected one in a list. Documents in your library still ask before they are deleted.
- Shortcuts no longer act on the page behind an open dialog.

## 0.3.4

- **Videos resume where you left off.** The position is saved while you watch, and the transcript marks the line it will continue from. Finished videos start over.
- A video's progress bar now shows how much you have watched, not how far you scrolled. Videos you opened before this version may resume at an approximate spot the first time.

## 0.3.3

- The button that brings the sidebar back is visible in the reader again. It was hidden behind the top bar.
- In narrower windows that button no longer covers the page title.

## 0.3.2

- **The transcript scrolls smoothly with the video** instead of jumping line by line.
- Following pauses for a few seconds when you scroll by hand, and while text is selected.
- If your system is set to reduce motion, the transcript moves one line at a time without animation.

## 0.3.1

- The whole video stays visible while the transcript scrolls. Its top edge used to slip under the bar.
- In short windows the video leaves room for the transcript, and the current line no longer ends up behind it.
- `docker compose up -d` now always gets the newest version. This needs the current `docker-compose.yml`.

## 0.3.0

- **Real covers.** PDFs and books show their first page, and articles without a cover image use a picture from the article.
- Documents you already have get their covers the first time this version starts.

## 0.2.0

- **Sort by length.** Longest and Shortest compare articles, PDFs and videos by the minutes they take to read or watch.
- **Video lengths** in the library, also for videos you saved earlier.
- **Books.** A separate shelf for long PDFs. Tick **It's a book** when uploading, or move a PDF there from the list or the reader. Highlights move with it.

## 0.1.0

- **New Highlights page.** Highlights are shown as quote cards in columns, with their color, note, tags and source.
- Filter highlights by source type with one click.
- The highlight panel in the reader uses the same cards.

## 0.0.1

The first public version.

- **Save** articles, PDFs and YouTube videos with their transcripts, from yiome or from any page with the bookmarklet.
- **Highlight** in five colors, with notes and tags.
- **Follow RSS feeds**, with full text and OPML import and export.
- **Search** everything, and organize it with Inbox, Archive, favorites and tags.
- **Obsidian (optional):** highlights are written to your vault as Markdown files and kept up to date.
- Runs on your own computer as a Docker image, for Intel and ARM.
