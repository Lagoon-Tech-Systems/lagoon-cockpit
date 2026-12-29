import importlib
import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]


@pytest.fixture
def config(monkeypatch):
    monkeypatch.setenv("API_KEY", "k" * 32)
    monkeypatch.setenv("JWT_SECRET", "s" * 48)
    monkeypatch.delenv("BIND_ADDRESS", raising=False)

    def load():
        import config as module
        return importlib.reload(module)

    return load


def test_the_agent_listens_on_every_interface_when_no_address_is_set(config):
    assert config().BIND_ADDRESS == "0.0.0.0"


def test_the_agent_listens_on_the_address_that_is_set(config, monkeypatch):
    monkeypatch.setenv("BIND_ADDRESS", "127.0.0.1")
    assert config().BIND_ADDRESS == "127.0.0.1"


def test_both_ways_of_starting_the_agent_use_the_setting():
    for name in ("agent.py", "service_wrapper.py"):
        source = (ROOT / name).read_text()
        assert not re.search(r'host\W+0\.0\.0\.0', source), name
        assert "BIND_ADDRESS" in source, name
