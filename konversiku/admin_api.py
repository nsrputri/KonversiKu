"""Dasbor hanya-baca dengan autentikasi HTTP Basic."""
from __future__ import annotations

import os
from pathlib import Path
from secrets import compare_digest
from string import Template

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials

from . import jobs
from .jobs_api import get_conn
from .web import PAGE_HEADERS

router = APIRouter()
basic = HTTPBasic(auto_error=False, realm="KonversiKu Admin")
PAGE = Path(__file__).resolve().parent.parent / "admin.html"


def require_admin(credentials: HTTPBasicCredentials | None = Depends(basic)) -> None:
    username = os.environ.get("KONVERSIKU_ADMIN_USER", "")
    password_path = os.environ.get("KONVERSIKU_ADMIN_PASSWORD_FILE")
    password = b""
    if username and password_path:
        try:
            password = Path(password_path).read_bytes().rstrip(b"\r\n")
        except OSError:
            pass
    if not password:
        raise HTTPException(404, "Halaman admin belum diaktifkan.")
    if credentials is not None:
        user_ok = compare_digest(credentials.username.encode("ascii"), username.encode("utf-8"))
        password_ok = compare_digest(credentials.password.encode("ascii"), password)
        if user_ok and password_ok:
            return
    raise HTTPException(401, "Masukkan kredensial admin.",
                        headers={"WWW-Authenticate": 'Basic realm="KonversiKu Admin"'})


@router.get("/admin", response_class=RedirectResponse)
def admin_redirect():
    return RedirectResponse("/admin/", headers=PAGE_HEADERS)


# Garis miring terakhir membatasi pengiriman kredensial browser ke jalur /admin/.
@router.get("/admin/", response_class=HTMLResponse, dependencies=[Depends(require_admin)])
def dashboard(conn=Depends(get_conn)):
    counts = jobs.count_by_status(conn)
    totals = jobs.totals(conn)
    template = Template(PAGE.read_text(encoding="utf-8"))
    return HTMLResponse(template.substitute(counts, total_success=totals["success"],
                                            total_failed=totals["failed"]), headers=PAGE_HEADERS)
