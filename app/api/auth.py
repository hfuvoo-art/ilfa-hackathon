"""Вход и права доступа для React-интерфейса."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

ROLES = {
    "rukovoditel": {
        "title": "Руководитель",
        "pages": ["calls", "patient", "results", "visit", "segments", "analytics", "plan", "upload", "about"],
    },
    "marketolog": {
        "title": "Маркетолог",
        "pages": ["calls", "patient", "results", "segments", "analytics", "plan", "about"],
    },
    "vrach": {"title": "Врач", "pages": ["visit", "patient", "analytics", "about"]},
}
COOKIE = "ilfa_auth"
COOKIE_TTL = 12 * 3600
router = APIRouter(prefix="/auth", tags=["Вход"])


def passwords() -> dict[str, str]:
    configured = {role: os.getenv(f"APP_PASSWORD_{role.upper()}", "") for role in ROLES}
    configured["rukovoditel"] = configured["rukovoditel"] or os.getenv("APP_PASSWORD", "")
    return {role: password for role, password in configured.items() if password}


def signature(body: str, configured: dict[str, str]) -> str:
    key = hashlib.sha256(json.dumps(configured, sort_keys=True).encode()).digest()
    return hmac.digest(key, body.encode(), "sha256").hex()


def role_for(request: Request, configured: dict[str, str]) -> str | None:
    if not configured:
        return "rukovoditel"
    body, _, signed = request.cookies.get(COOKIE, "").rpartition(".")
    expiry, _, role = body.partition(".")
    if role in configured and expiry.isascii() and expiry.isdecimal() and len(expiry) <= 12:
        if int(expiry) > time.time() and hmac.compare_digest(signed.encode(), signature(body, configured).encode()):
            return role
    return None


def require_access(*pages: str):
    def check(request: Request):
        role = role_for(request, passwords())
        if role is None:
            raise HTTPException(401, "Войдите в сервис")
        if pages and not set(pages).intersection(ROLES[role]["pages"]):
            raise HTTPException(403, "У вашей роли нет доступа к этому действию")
        if request.method not in ("GET", "HEAD"):
            check_origin(request)

    return check


def check_origin(request: Request):
    # Браузер передаёт Origin для POST, а прокси сохраняет внешний Host.
    origin = request.headers.get("origin")
    if origin and origin not in {f"http://{request.headers.get('host')}", f"https://{request.headers.get('host')}"}:
        raise HTTPException(403, "Запрос должен быть отправлен из интерфейса Ильфы")


def secure_cookie(request: Request) -> bool:
    return (request.url.scheme == "https"
            or request.headers.get("x-forwarded-proto") == "https"
            or request.headers.get("origin", "").startswith("https://"))


def session(role: str | None, configured: dict[str, str]) -> dict:
    return {"required": bool(configured), "role": role, **(ROLES[role] if role else {})}


class LoginIn(BaseModel):
    login: str = Field(max_length=100)
    password: str = Field(max_length=1000)


@router.get("/session")
def get_session(request: Request, response: Response):
    configured = passwords()
    response.headers["Cache-Control"] = "no-store"
    return session(role_for(request, configured), configured)


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response):
    check_origin(request)
    configured = passwords()
    if not configured:
        return session("rukovoditel", configured)
    role = body.login.strip().lower()
    expected = configured.get(role)
    if not expected or not hmac.compare_digest(body.password.encode(), expected.encode()):
        raise HTTPException(401, "Неверный логин или пароль")
    payload = f"{int(time.time()) + COOKIE_TTL}.{role}"
    response.set_cookie(COOKIE, f"{payload}.{signature(payload, configured)}", max_age=COOKIE_TTL,
                        httponly=True, secure=secure_cookie(request), samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return session(role, configured)


@router.post("/logout")
def logout(request: Request, response: Response):
    check_origin(request)
    response.delete_cookie(COOKIE, httponly=True, secure=secure_cookie(request), samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return session(None, passwords())
