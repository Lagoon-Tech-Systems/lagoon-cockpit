import importlib
import sys
import time

import jwt
import pytest

SECRET = "s" * 48


@pytest.fixture
def jwt_auth(monkeypatch):
    monkeypatch.setenv("API_KEY", "k" * 32)
    monkeypatch.setenv("JWT_SECRET", SECRET)
    import config
    importlib.reload(config)
    sys.modules.pop("auth.jwt_auth", None)
    from auth import jwt_auth as module
    return module


def test_a_signed_token_verifies(jwt_auth):
    token = jwt_auth.sign_access_token({"sub": "u1", "role": "admin"})
    claims = jwt_auth.verify_access_token(token)
    assert claims["sub"] == "u1"
    assert claims["role"] == "admin"


def test_a_token_signed_with_another_secret_is_refused(jwt_auth):
    forged = jwt.encode({"sub": "u1", "exp": int(time.time()) + 60}, "o" * 48, algorithm="HS256")
    with pytest.raises(jwt.InvalidSignatureError):
        jwt_auth.verify_access_token(forged)


def test_an_unsigned_token_is_refused(jwt_auth):
    unsigned = jwt.encode({"sub": "u1", "exp": int(time.time()) + 60}, None, algorithm="none")
    with pytest.raises(jwt.InvalidAlgorithmError):
        jwt_auth.verify_access_token(unsigned)


def test_an_expired_token_is_refused(jwt_auth):
    expired = jwt.encode({"sub": "u1", "exp": int(time.time()) - 1}, SECRET, algorithm="HS256")
    with pytest.raises(jwt.ExpiredSignatureError):
        jwt_auth.verify_access_token(expired)
