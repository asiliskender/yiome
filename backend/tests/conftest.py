"""Every test gets a fresh, empty data folder and vault, and no network."""

import os
import sys
import tempfile
from pathlib import Path

import pytest

# The app reads these at import time, so set them before anything imports it.
_ROOT = Path(tempfile.mkdtemp(prefix="yiome-tests-"))
os.environ["YIOME_DATA_DIR"] = str(_ROOT / "data")
os.environ["OBSIDIAN_VAULT_DIR"] = str(_ROOT / "vault")
os.environ["YIOME_STATIC_DIR"] = str(_ROOT / "static")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import db, extract, feeds, obsidian  # noqa: E402


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    data = tmp_path / "data"
    vault = tmp_path / "vault"
    monkeypatch.setattr(db, "DATA_DIR", data)
    monkeypatch.setattr(db, "DB_PATH", data / "yiome.db", raising=False)
    monkeypatch.setattr(db, "FILES_DIR", data / "files", raising=False)
    monkeypatch.setattr(obsidian, "VAULT_DIR", vault)
    return tmp_path


@pytest.fixture
def no_network(monkeypatch):
    def refuse(url):
        raise extract.ExtractError(f"Network is off in tests ({url}).")

    monkeypatch.setattr(extract, "fetch_url", refuse)
    monkeypatch.setattr(extract, "fetch_youtube_duration", lambda video_id: None)
    return monkeypatch


@pytest.fixture
def client(data_dir, no_network):
    from fastapi.testclient import TestClient

    from app import main

    with TestClient(main.app) as c:
        yield c
