"""Client for the Node pricing companion (`packages/pos-core/bin/pricer.cjs`).

The register's pricing rules live in TypeScript (`@vantor/pos-core`). Instead of porting them to
Python (and risking a one-rupiah difference that would turn every simulated receipt into a
"Perlu dicek" price difference), the simulator talks to one long-running Node process that runs
the very same code.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

PRICER = Path(__file__).resolve().parents[4] / "packages" / "pos-core" / "bin" / "pricer.cjs"


class PricerError(RuntimeError):
    pass


class Pricer:
    def __init__(self) -> None:
        node = shutil.which("node")
        if not node:
            raise PricerError("Node.js tidak ditemukan di PATH (dibutuhkan untuk harga kasir)")
        if not (PRICER.parent.parent / "dist" / "index.js").exists():
            raise PricerError("Bangun pos-core dulu: pnpm --filter @vantor/pos-core build")
        self.proc = subprocess.Popen(
            [node, str(PRICER)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        self.known: set[str] = set()

    def _ask(self, msg: dict) -> dict:
        assert self.proc.stdin and self.proc.stdout
        self.proc.stdin.write(json.dumps(msg, separators=(",", ":")) + "\n")
        self.proc.stdin.flush()
        out = json.loads(self.proc.stdout.readline())
        if not out.get("ok"):
            raise PricerError(out.get("error", "pricer error"))
        return out

    def context(self, pack: dict) -> str:
        """Register an offline pack's catalog, prices, promotions and tax; returns its key."""
        key = pack["id"]
        if key not in self.known:
            self._ask(
                {
                    "op": "context",
                    "key": key,
                    "products": pack["products"],
                    "prices": pack["snapshot"]["prices"],
                    "promos": pack["snapshot"]["promos"],
                    "tax": pack["tax"],
                }
            )
            self.known.add(key)
        return key

    def price(self, key: str, lines: list[dict]) -> dict:
        """{'priced': [...], 'total': '...', 'subtotal': ..., ...} — same as the register."""
        return self._ask({"op": "price", "key": key, "lines": lines})

    def close(self) -> None:
        if self.proc.poll() is None:
            self.proc.terminate()
