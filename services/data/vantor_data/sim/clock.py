"""The simulated "today" sent to the API as `x-sim-date` (ADR-030).

Every httpx client the simulator (and the seed helpers it reuses) creates gets `attach(client)`:
a request hook adds the header while a simulated day is running. The API honours it only for
accounts holding `core.sim.clock`, only with SIMULATION_ENABLED and never in production.
"""

from __future__ import annotations

import uuid
from datetime import date

import httpx

_current: str | None = None
NAMESPACE = uuid.UUID("0b6c6f1e-7a59-4a5f-9a1c-5f4e0d8b2a10")


def set_today(d: date | None) -> None:
    global _current
    _current = d.isoformat() if d else None


def today() -> str | None:
    return _current


def _hook(request: httpx.Request) -> None:
    if _current and "x-sim-date" not in request.headers:  # an explicit date wins (recovery)
        request.headers["x-sim-date"] = _current


def attach(client: httpx.Client) -> httpx.Client:
    hooks = client.event_hooks
    if _hook not in hooks.get("request", []):
        hooks.setdefault("request", []).append(_hook)
        client.event_hooks = hooks
    return client


def client_id(*parts: object) -> str:
    """Deterministic id for a simulated action: re-running a day sends the same ids (DUPLICATE)."""
    return str(uuid.uuid5(NAMESPACE, "|".join(str(p) for p in parts)))
