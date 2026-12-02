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

    for path in ("/admin", "/admin/"):
        assert client.get(path, follow_redirects=False).status_code == 404
