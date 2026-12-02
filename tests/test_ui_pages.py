from konversiku import jobs, jobs_api


def test_ui_routes(client):
    for path, current in (("/", "Konversi"), ("/riwayat", "Riwayat")):
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert f'aria-current="page">{current}</a>' in response.text
    assert 'id="jobList"' not in client.get("/").text
    assert 'id="jobList"' in client.get("/riwayat").text
    for path in ("/site.css", "/jobs.js"):
        assert client.get(path).status_code == 200


def test_admin_requires_configuration_and_credentials(client, app_module, monkeypatch, tmp_path):
    monkeypatch.delenv("KONVERSIKU_ADMIN_USER", raising=False)
    monkeypatch.delenv("KONVERSIKU_ADMIN_PASSWORD_FILE", raising=False)
    connections = []

    def get_test_conn():
        connections.append(True)
        return object()

    monkeypatch.setitem(app_module.app.dependency_overrides, jobs_api.get_conn, get_test_conn)
    monkeypatch.setattr(jobs, "count_by_status", lambda _: dict.fromkeys(jobs.STATUSES, 2))
    monkeypatch.setattr(jobs, "totals", lambda _: {"success": 42, "failed": 3})
    response = client.get("/admin", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "/admin/"
    assert "www-authenticate" not in response.headers
    assert client.get("/admin/").status_code == 404

    monkeypatch.setenv("KONVERSIKU_ADMIN_USER", "uji-admin")
    password_file = tmp_path / "admin-password"
    monkeypatch.setenv("KONVERSIKU_ADMIN_PASSWORD_FILE", str(password_file))
    assert client.get("/admin/").status_code == 404
    password_file.write_text("khusus-uji\n", encoding="ascii")
    for auth in (None, ("uji-admin", "salah")):
        response = client.get("/admin/", auth=auth)
        assert response.status_code == 401
        assert response.headers["www-authenticate"].startswith("Basic ")
        assert response.headers["cache-control"] == "no-store"
    assert not connections

    response = client.get("/admin/", auth=("uji-admin", "khusus-uji"))
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "42" in response.text and "Ringkasan konversi" in response.text
    assert "khusus-uji" not in response.text and "uji-admin" not in response.text
    assert len(connections) == 1
