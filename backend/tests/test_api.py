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
