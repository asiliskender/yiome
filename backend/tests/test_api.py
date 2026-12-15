import json

from app import db, extract, obsidian


def fake_article(url="https://example.com/post", title="A post"):
    text = "Some words worth keeping. " * 50
    return extract.Extracted(
        kind="article", url=url, title=title, site_name="example.com",
        content_html=f"<p>{text}</p>", content_text=text,
    )


def save(client, monkeypatch, url="https://example.com/post", **kw):
    monkeypatch.setattr(extract, "fetch_url", lambda u: fake_article(url, **kw))
    r = client.post("/api/documents/url", json={"url": url, "tags": ["reading"]})
    assert r.status_code == 201, r.text
    return r.json()


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["version"]


def test_save_list_and_search(client, monkeypatch):
    doc = save(client, monkeypatch)
    assert doc["existing"] is False
    items = client.get("/api/documents").json()["items"]
    assert [d["title"] for d in items] == ["A post"]
    assert items[0]["status"] == "inbox"
    assert items[0]["tags"] == ["reading"]
    assert client.get("/api/documents", params={"q": "worth"}).json()["items"]
    assert not client.get("/api/documents", params={"q": "nothingmatches"}).json()["items"]


def test_saving_the_same_url_twice_returns_the_first_document(client, monkeypatch):
    first = save(client, monkeypatch)
    second = save(client, monkeypatch)
    assert second == {"id": first["id"], "existing": True}


def test_unreachable_page_gives_a_clear_error(client):
    r = client.post("/api/documents/url", json={"url": "https://example.com/missing"})
    assert r.status_code == 422
    assert "Network is off" in r.json()["detail"]


def test_status_is_inbox_or_archive(client, monkeypatch):
    doc_id = save(client, monkeypatch)["id"]
    assert client.patch(f"/api/documents/{doc_id}", json={"status": "archive"}).status_code == 200
    assert client.get("/api/documents", params={"status": "archive"}).json()["items"]
    assert client.patch(f"/api/documents/{doc_id}", json={"status": "later"}).status_code == 422


def test_highlights_with_notes_and_tags(client, monkeypatch):
    doc_id = save(client, monkeypatch)["id"]
    r = client.post(
        f"/api/documents/{doc_id}/highlights",
        json={"text": "worth keeping", "note": "good line", "color": "blue", "tags": ["quote"]},
    )
    assert r.status_code == 201, r.text
    hl = r.json()
    assert hl["color"] == "blue" and hl["tags"] == ["quote"]
    listed = client.get("/api/highlights").json()["items"]
    assert [h["note"] for h in listed] == ["good line"]
    assert client.delete(f"/api/highlights/{hl['id']}").status_code == 204
    assert client.get("/api/highlights").json()["items"] == []


def test_delete_document(client, monkeypatch):
    doc_id = save(client, monkeypatch)["id"]
    assert client.delete(f"/api/documents/{doc_id}").status_code == 204
    assert client.get(f"/api/documents/{doc_id}").status_code == 404


def test_bookmarklet_needs_the_secret_token(client, monkeypatch):
    monkeypatch.setattr(extract, "fetch_url", lambda u: fake_article(u))
    token = client.get("/api/settings").json()["bookmarklet_token"]
    assert token
    bad = client.post("/api/bookmarklet", content=json.dumps({"url": "https://example.com/p", "token": "nope"}))
    assert bad.status_code == 403
    assert bad.headers["access-control-allow-origin"] == "*"
    ok = client.post("/api/bookmarklet", content=json.dumps({"url": "https://example.com/p", "token": token}))
    assert ok.status_code == 201
    assert ok.json() == {"ok": True, "existing": False}  # no title: other sites can read this answer


def test_obsidian_is_off_without_a_vault(client):
    s = client.get("/api/settings").json()
    assert s["vault_available"] is False
    assert s["obsidian_enabled"] is False


def test_obsidian_writes_highlights_into_a_folder_per_type(client, monkeypatch):
    obsidian.VAULT_DIR.mkdir(parents=True)
    (obsidian.VAULT_DIR / ".obsidian").mkdir()
    assert client.put("/api/settings", json={"obsidian_enabled": True}).status_code == 200
    doc_id = save(client, monkeypatch)["id"]
    client.post(f"/api/documents/{doc_id}/highlights", json={"text": "worth keeping"})
    files = list((obsidian.VAULT_DIR / "yiome" / "Articles").glob("*.md"))
    assert [f.name for f in files] == ["A post.md"]
    assert "worth keeping" in files[0].read_text()

    # Turned off: nothing more is written.
    client.put("/api/settings", json={"obsidian_enabled": False})
    other = save(client, monkeypatch, url="https://example.com/other", title="Other")["id"]
    client.post(f"/api/documents/{other}/highlights", json={"text": "worth keeping"})
    assert not (obsidian.VAULT_DIR / "yiome" / "Articles" / "Other.md").exists()


def test_old_later_items_move_to_the_inbox(data_dir, no_network):
    from fastapi.testclient import TestClient

    from app import main

    db.init_db()
    with db.tx() as conn:
        db.insert_document(conn, fake_article(), [])
        conn.execute("UPDATE documents SET status = 'later'")
    with TestClient(main.app) as c:
        assert [d["status"] for d in c.get("/api/documents").json()["items"]] == ["inbox"]


def fake_video(video_id="abcdefghijk", title="A video", duration=600):
    return extract.Extracted(
        kind="video", url=f"https://www.youtube.com/watch?v={video_id}", title=title, site_name="YouTube",
        video_id=video_id, transcript=[], duration=duration,
    )


def test_sort_by_length_puts_articles_and_videos_on_one_scale(client, monkeypatch):
    long_text = "word " * 2200  # 10 minutes of reading
    short = fake_article("https://example.com/short", "Short")
    long = fake_article("https://example.com/long", "Long")
    long.content_text = long_text
    clip = fake_video("aaaaaaaaaaa", "Clip", duration=120)  # 2 minutes
    talk = fake_video("bbbbbbbbbbb", "Talk", duration=3600)  # an hour
    for ex in (short, long, clip, talk):
        monkeypatch.setattr(extract, "fetch_url", lambda u, ex=ex: ex)
        assert client.post("/api/documents/url", json={"url": ex.url}).status_code == 201

    titles = lambda **p: [d["title"] for d in client.get("/api/documents", params=p).json()["items"]]
    # "Short" has 200 words: under a minute.
    assert titles(sort="longest") == ["Talk", "Long", "Clip", "Short"]
    assert titles(sort="shortest") == ["Short", "Clip", "Long", "Talk"]
    assert titles(sort="longest", kind="video") == ["Talk", "Clip"]
    videos = client.get("/api/documents", params={"kind": "video"}).json()["items"]
    assert {d["title"]: d["duration"] for d in videos} == {"Clip": 120, "Talk": 3600}


def test_videos_saved_before_durations_get_one_at_startup(data_dir, no_network):
    from fastapi.testclient import TestClient

    from app import main

    db.init_db()
    transcript = [{"start": 0, "dur": 5, "text": "hi"}, {"start": 290, "dur": 10, "text": "bye"}]
    with db.tx() as conn:
        asked = db.insert_document(conn, fake_video("aaaaaaaaaaa", duration=None), [])
        offline = db.insert_document(conn, fake_video("bbbbbbbbbbb", duration=None), [])
        conn.execute("UPDATE documents SET transcript = ? WHERE id = ?", (json.dumps(transcript), offline))
    no_network.setattr(extract, "fetch_youtube_duration", lambda vid: 754 if vid == "aaaaaaaaaaa" else None)

    assert main.backfill_durations() == 2
    with db.tx() as conn:
        got = dict(conn.execute("SELECT id, duration FROM documents").fetchall())
    # YouTube's own answer wins; without it, the end of the transcript is close enough.
    assert got == {asked: 754, offline: 300}
    with TestClient(main.app) as c:
        assert c.get("/api/health").status_code == 200


def fake_pdf(title="A paper"):
    return extract.Extracted(kind="pdf", title=title, content_text="Some pages of text. " * 40, page_count=3)


def test_pdfs_can_move_to_books_and_back(client, monkeypatch):
    with db.tx() as conn:
        paper = db.insert_document(conn, fake_pdf("A paper"), [])
        novel = db.insert_document(conn, fake_pdf("A novel"), [])
    article = save(client, monkeypatch)["id"]
    client.post(f"/api/documents/{novel}/highlights", json={"text": "Some pages", "position": {"page": 1}})
    (obsidian.VAULT_DIR / ".obsidian").mkdir(parents=True)
    assert client.put("/api/settings", json={"obsidian_enabled": True}).status_code == 200
    vault = obsidian.VAULT_DIR / "yiome"
    client.post("/api/obsidian/sync")
    assert (vault / "PDFs" / "A novel.md").exists()

    titles = lambda kind: [d["title"] for d in client.get("/api/documents", params={"kind": kind}).json()["items"]]
    r = client.patch(f"/api/documents/{novel}", json={"is_book": True})
    assert r.status_code == 200 and r.json()["is_book"] is True
    assert titles("book") == ["A novel"]
    assert titles("pdf") == ["A paper"]
    assert len(client.get("/api/documents").json()["items"]) == 3
    # Its highlights stay, and its vault file moves to the Books folder.
    hl = client.get("/api/highlights", params={"kind": "book"}).json()["items"]
    assert [h["text"] for h in hl] == ["Some pages"]
    assert not client.get("/api/highlights", params={"kind": "pdf"}).json()["items"]
    assert (vault / "Books" / "A novel.md").exists()
    assert not (vault / "PDFs" / "A novel.md").exists()

    client.patch(f"/api/documents/{novel}", json={"is_book": False})
    assert titles("book") == []
    assert sorted(titles("pdf")) == ["A novel", "A paper"]
    assert client.patch(f"/api/documents/{article}", json={"is_book": True}).status_code == 400


def test_a_pdf_can_be_uploaded_straight_to_books(client):
    from io import BytesIO

    from pypdf import PdfWriter

    w = PdfWriter()
    w.add_blank_page(width=200, height=200)
    buf = BytesIO()
    w.write(buf)
    r = client.post("/api/documents/pdf", files={"file": ("book.pdf", buf.getvalue(), "application/pdf")}, data={"book": "true"})
    assert r.status_code == 201, r.text
    assert [d["id"] for d in client.get("/api/documents", params={"kind": "book"}).json()["items"]] == [r.json()["id"]]


def test_uploaded_pdfs_get_a_first_page_thumbnail(client, data_dir):
    from io import BytesIO

    from pypdf import PdfWriter

    w = PdfWriter()
    w.add_blank_page(width=300, height=400)
    buf = BytesIO()
    w.write(buf)
    doc_id = client.post("/api/documents/pdf", files={"file": ("p.pdf", buf.getvalue(), "application/pdf")}).json()["id"]
    item = client.get("/api/documents").json()["items"][0]
    assert item["image_url"] == f"/api/documents/{doc_id}/thumb"
    assert "file_name" not in item
    r = client.get(item["image_url"])
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"

    thumbs = list((db.FILES_DIR / "thumbs").iterdir())
    assert len(thumbs) == 1
    client.delete(f"/api/documents/{doc_id}")
    assert not thumbs[0].exists()


def test_backfill_gives_old_documents_a_cover(client):
    from io import BytesIO

    from pypdf import PdfWriter

    from app import main

    w = PdfWriter()
    w.add_blank_page(width=300, height=400)
    buf = BytesIO()
    w.write(buf)
    name = "old.pdf"
    (db.FILES_DIR / name).write_bytes(buf.getvalue())
    html = '<p>Text</p><img src="https://example.com/photo.jpg"><p>More</p>'
    with db.tx() as conn:
        pdf = db.insert_document(conn, fake_pdf("Old paper"), [], file_name=name)
        article = db.insert_document(
            conn, extract.Extracted(kind="article", title="Old post", content_html=html, content_text="Text More"), []
        )

    assert main.backfill_covers() == 2
    with db.tx() as conn:
        row = conn.execute("SELECT image_url, content_html FROM documents WHERE id = ?", (article,)).fetchone()
    assert row["image_url"] == "https://example.com/photo.jpg"
    assert row["content_html"] == html  # highlight positions depend on it
    assert client.get(f"/api/documents/{pdf}/thumb").status_code == 200
    assert main.backfill_covers() == 0
