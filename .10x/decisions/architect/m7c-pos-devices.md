# Architect — M7c POS perangkat & kontrol (2026-11-14)
- ADR-029: profil perangkat di server, pemasangan alat di browser; ReceiptDoc + renderer HTML/ESC-POS di `pos-core`.
- Layar pelanggan dua jalur: BroadcastChannel (lokal, offline) dan token layar + SSE (perangkat terpisah, online).
- Barcode timbang diurai di `pos-core` agar sama online/offline; void append-only lewat jalur struk/sinkron yang ada.
- Retur tanpa struk = alur retur yang ada dengan `saleId` null; aturan harga/batas/PIN di server.
