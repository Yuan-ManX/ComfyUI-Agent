"""Host the bundled editor and inference queue inside the studio process tree."""

import os
from pathlib import Path

from aiohttp import web


def attach(server, extensions, version):
    """Register studio-owned routes before the editor assembles its route table."""
    extensions["agent_bridge"] = str(Path(__file__).resolve().parent / "js")

    @server.routes.get("/studio/ready")
    async def ready(request):
        return web.json_response({"engine": "embedded", "version": version})


async def serve(server, endpoint):
    if not endpoint:
        raise RuntimeError("Missing studio transport")

    await server.setup()
    runner = web.AppRunner(server.app, access_log=None)
    try:
        await runner.setup()
        site = web.NamedPipeSite if os.name == "nt" else web.UnixSite
        await site(runner, endpoint).start()
        await server.publish_loop()
    finally:
        await runner.cleanup()
        await server.client_session.close()
