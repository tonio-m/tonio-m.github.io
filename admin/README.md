# Admin mode

Paste the admin token anywhere on mtonio.com (outside a text field) and an admin bar appears:
edit Home, About or any essay (raw Markdown or preview), create and delete essays, paste or drop
images into the editor, and add or remove confidence levels (kept in `src/confidence.json`). Lock forgets the token in that browser.

Publishing writes `src/**/*.md` (and `essays/img/`) in `/var/www/mtonio.com` and rebuilds the
HTML there, so changes are live at once. It never commits: run `git status` there and commit by hand.

Setup on the server (already done once):

    uv venv /opt/mtonio-admin/venv && uv pip install --python /opt/mtonio-admin/venv markdown-it-py
    echo "ADMIN_TOKEN=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')" > /etc/mtonio-admin.env
    chmod 600 /etc/mtonio-admin.env
    cp admin/mtonio-admin.service /etc/systemd/system/ && systemctl enable --now mtonio-admin
    # add admin/nginx.conf to the mtonio.com 443 server block, then: nginx -t && systemctl reload nginx

The token is in `/etc/mtonio-admin.env`. To change it, edit that file and `systemctl restart mtonio-admin`.
