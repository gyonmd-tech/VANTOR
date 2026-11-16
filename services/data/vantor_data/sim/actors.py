"""All simulated roles for one day (spec m8 D2). Order inside a day follows the real flow:
goods arrive, purchasing orders, wholesale sells and delivers, stores sell, finance settles."""

from __future__ import annotations

import random
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from vantor_data.purchasing.load import Client
from vantor_data.sim import calendar
from vantor_data.sim.cashier import Cashiers
from vantor_data.sim.finance import Finance
from vantor_data.sim.purchasing import Purchasing
from vantor_data.sim.setup import SIM_USER
from vantor_data.sim.wholesale import Wholesale


class Actors:
    def __init__(self, ctx) -> None:  # noqa: ANN001
        self.ctx = ctx
        self.admin = Client(ctx.api, SIM_USER, ctx.sim_pw)
        self.purchasing = Purchasing(ctx, self.admin)
        self.wholesale = Wholesale(ctx, self.admin)
        self.finance = Finance(ctx, self.admin)
        self.cashiers = Cashiers(ctx, self.admin)
        self.today: dict[str, int] = {}
        self.pool = ThreadPoolExecutor(max_workers=1)

    def _add(self, stats: dict[str, int]) -> None:
        for k, v in stats.items():
            self.today[k] = self.today.get(k, 0) + v
            self.ctx.count(k, v)

    def day(self, d: date, rng: random.Random) -> None:
        self.today = {}
        self._add(self.purchasing.day(d, rng))
        # Wholesale and the stores work at the same time (as in real life); finance settles after.
        w_rng, c_rng = random.Random(rng.random()), random.Random(rng.random())
        wholesale = self.pool.submit(self.wholesale.day, d, w_rng)
        self._add(self.cashiers.day(d, c_rng))
        self._add(wholesale.result())
        self._add(self.finance.day(d, first=d == self.ctx.start))
        if calendar.month_end(d):
            self._add(self.finance.close_month(d))

    def close(self) -> None:
        self.pool.shutdown()
        self.cashiers.close()
