"""Telegram Bot API relay for a network that intercepts telegram.org (a school or office filter replaces its
certificate, so every call from the server fails the certificate check). Never turn certificate checks off
instead: that hands the bot token to the filter.

The relay runs on Modal, outside the filtered network. The token stays in a Modal secret; the server proves
itself with a key of your choice.

    modal secret create g2-telegram-relay TELEGRAM_BOT_TOKEN=<token> RELAY_KEY=<at least 16 random characters>
    modal deploy server/tools/telegram-relay.py

Then in server/.env: TELEGRAM_RELAY_URL=<the URL modal prints> and TELEGRAM_RELAY_KEY=<the same key>. Keep
TELEGRAM_BOT_TOKEN set there too: the server reads it to know Telegram is on, and sends it only on the direct path.
The server sends { method, params } with an X-Relay-Key header and gets Telegram's reply unchanged.
"""
import modal

app = modal.App("g2-telegram-relay")
image = modal.Image.debian_slim().pip_install("fastapi[standard]")
# Only what the server calls.
ALLOWED = {"getMe", "getUpdates", "sendMessage"}


@app.function(image=image, secrets=[modal.Secret.from_name("g2-telegram-relay")], timeout=60)
@modal.asgi_app()
def relay():
    import asyncio
    import hmac
    import json
    import os
    import urllib.error
    import urllib.request

    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse

    # An empty key would match an empty header and leave the relay open to anyone: refuse to start.
    key = os.environ.get("RELAY_KEY", "").encode()
    if len(key) < 16:
        raise RuntimeError("RELAY_KEY is missing or shorter than 16 characters")

    web = FastAPI()

    @web.post("/")
    async def call(request: Request):
        if not hmac.compare_digest(request.headers.get("x-relay-key", "").encode(), key):  # bytes: a non-ASCII header is a refusal, not a TypeError
            return JSONResponse({"ok": False, "description": "relay: bad key"}, status_code=403)
        try:
            body = await request.json()
            method, params = body.get("method"), body.get("params") or {}
        except (ValueError, AttributeError):
            return JSONResponse({"ok": False, "description": "relay: send {method, params} as JSON"}, status_code=400)
        if method not in ALLOWED:
            return JSONResponse({"ok": False, "description": "relay: method not allowed"}, status_code=400)
        # Off the event loop, so a long-polling getUpdates does not hold up a sendMessage.
        status, reply = await asyncio.to_thread(telegram, method, params)
        return JSONResponse(reply, status_code=status)

    def telegram(method, params):
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/{method}",
            data=json.dumps(params).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                return 200, json.load(r)
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.load(e)
            except ValueError:
                return e.code, {"ok": False, "description": f"telegram error {e.code}"}
        except (urllib.error.URLError, OSError, ValueError) as e:
            # Always JSON, so the caller reads a reason instead of failing to parse a plain 500.
            return 502, {"ok": False, "description": f"relay: telegram not reachable ({type(e).__name__})"}

    return web
