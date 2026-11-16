"""Simulator setup (spec m8 D2): accounts that may move the business clock, then master data and
opening stock dated the day before the simulation starts — so prices are valid and goods exist
from the first simulated day.

Runs only against a dev/demo database (the API must have SIMULATION_ENABLED). The `simulator`
account gets ADMIN + SIMULATOR; every demo account gets SIMULATOR too, so cashiers, salesmen,
drivers and approvers act on the simulated date. The simulator's password is reset to a random
value on every run and never written anywhere.
"""

from __future__ import annotations

import secrets
import sys
from datetime import date, timedelta

import httpx

from vantor_data.inventory.generate import generate_stock
from vantor_data.master.generate import generate
from vantor_data.master.load import OUT, Api, write_xlsx
from vantor_data.purchasing.load import Client
from vantor_data.sim import clock as sim_clock

SIM_USER = "simulator"


def accounts(api: str, admin_user: str, admin_pw: str) -> tuple[Client, str]:
    """Create/refresh the simulator account and give every demo account the SIMULATOR role."""
    admin = Client(api, admin_user, admin_pw)
    roles = {r["code"]: r["id"] for r in admin.get("/roles")}
    if "SIMULATOR" not in roles:
        sys.exit(
            "Peran SIMULATOR belum ada — jalankan seed API terbaru (pnpm db:seed) di database ini"
        )
    branches = [b["id"] for b in admin.get("/branches")]
    users = admin.get("/users", pageSize=200)
    users = users["data"] if isinstance(users, dict) else users
    pw = secrets.token_urlsafe(18) + "Aa1!"
    me = next((u for u in users if u["username"] == SIM_USER), None)
    if not me:
        admin.post(
            "/users",
            {
                "username": SIM_USER,
                "fullName": "Simulator",
                "password": pw,
                "roleIds": [roles["ADMIN"], roles["SIMULATOR"]],
                "branchIds": branches,
            },
        )
    else:
        admin.post(
            f"/users/{me['id']}",
            {"roleIds": [roles["ADMIN"], roles["SIMULATOR"]], "branchIds": branches},
            method="PATCH",
        )
        r = admin.http.post(
            f"/api/v1/users/{me['id']}/reset-password",
            json={"password": pw},
            headers={"x-csrf-token": admin.csrf},
        )
        r.raise_for_status()
    for u in users:
        if u["username"] in (SIM_USER, admin_user) or not u["isActive"]:
            continue
        ids = [r["id"] for r in u["roles"]]
        if roles["SIMULATOR"] not in ids:
            admin.post(f"/users/{u['id']}", {"roleIds": [*ids, roles["SIMULATOR"]]}, method="PATCH")
    return Client(api, SIM_USER, pw), pw


def master_and_stock(
    api: str, user: str, pw: str, start: date, products: int, customers: int, seed: int
) -> None:
    """Master data (prices valid from the eve of the simulation) and opening stock + min/max."""
    eve = start - timedelta(days=1)
    probe = httpx.get(f"{api}/api/v1/health", timeout=30)
    probe.raise_for_status()
    sim_clock.set_today(eve)
    try:
        ds = generate(products, customers, 12, seed, today=eve)
        retail = {
            x["kode_produk"]: int(x["harga"])
            for x in ds.prices
            if x["daftar_harga"] == "RETAIL" and x["satuan"] == "PCS"
        }
        stock = generate_stock(ds.products, retail, seed, today=eve)
        OUT.mkdir(exist_ok=True)
        a = Api(api)
        a.login(user, pw)
        for entity in ["products", "partners", "addresses", "prices"]:
            path = OUT / f"sim-{entity}.xlsx"
            write_xlsx(path, getattr(ds, entity))
            a.import_file(entity, path, False)
        for entity in ["stocks", "reorder"]:
            path = OUT / f"sim-{entity}.xlsx"
            write_xlsx(path, getattr(stock, entity))
            a.import_file(entity, path, False)
    finally:
        sim_clock.set_today(None)
