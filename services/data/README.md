# services/data — Platform Data (Python)

Lihat [docs/foundation/10-platform-data-python.md](../../docs/foundation/10-platform-data-python.md) dan ADR-007.

```bash
uv sync            # pasang dependensi (Python 3.12 diunduh otomatis oleh uv)
uv run check-db    # cek koneksi role analytics_ro (read-only)
uv run pytest
uv run ruff check .
```

M0 hanya berisi pemeriksaan koneksi. Simulator, dbt, dan forecast dibangun di M8.
