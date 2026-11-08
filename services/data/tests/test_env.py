import os
from pathlib import Path

from sinergi_data.env import load_env


def test_load_env_parses_and_does_not_override(tmp_path: Path, monkeypatch) -> None:
    env = tmp_path / ".env"
    env.write_text("# comment\nFOO_TEST=bar\nURL_TEST=postgresql://u:p=x@h/db\nKEEP_TEST=new\n")
    monkeypatch.setenv("KEEP_TEST", "old")
    monkeypatch.delenv("FOO_TEST", raising=False)
    load_env(env)
    assert os.environ["FOO_TEST"] == "bar"
    assert os.environ["URL_TEST"] == "postgresql://u:p=x@h/db"
    assert os.environ["KEEP_TEST"] == "old"
