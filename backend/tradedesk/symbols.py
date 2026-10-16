"""Usulan nama simbol kanonik agar simbol yang sama di broker berbeda bisa dipasangkan.

Contoh: Exness `XAUUSDm`, broker lain `XAUUSD.raw` -> kanonik `XAUUSD`.
Usulan selalu dikonfirmasi pengguna. Angka untuk hitungan order TIDAK diambil dari peta ini.
"""
from __future__ import annotations

import re
from collections import defaultdict

# Mata uang dan logam yang membuat currency_base + currency_profit bermakna sebagai nama pasangan.
FX = {
    "USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "SGD", "HKD", "NOK", "SEK", "DKK", "PLN", "CZK",
    "HUF", "TRY", "ZAR", "MXN", "CNH", "THB", "IDR", "INR", "ILS", "RUB", "BRL", "KRW", "TWD",
    "XAU", "XAG", "XPT", "XPD",
}
# Akhiran/awalan umum yang ditambahkan broker pada nama simbol.
_DECOR = re.compile(r"^[#.]?(?P<core>[A-Za-z0-9]+?)(?:\.raw|_raw|\.pro|pro|_i|\.i|\.a|\.m|m|#|\.)?$")


def core_name(name: str) -> str:
    m = _DECOR.match(name)
    return (m.group("core") if m else name).upper()


def canonical_for(row: dict) -> str:
    base, profit = (row.get("currency_base") or "").upper(), (row.get("currency_profit") or "").upper()
    name = row["name"]
    if base in FX and profit in FX and base != profit:
        cand = base + profit
        # hanya bila nama broker memang diawali pasangan itu (XAUUSDm, EURUSD.raw), bukan simbol turunan aneh
        if name.upper().startswith(cand):
            return cand
    return core_name(name)


def propose(rows: list[dict]) -> tuple[list[dict], list[str]]:
    """Kembalikan (usulan, kanonik_ambigu).

    Satu kanonik hanya diusulkan untuk satu simbol broker. Bila ada simbol yang namanya persis sama dengan
    kanoniknya, itu yang dipilih; bila tidak dan ada beberapa kandidat, kanonik itu dianggap ambigu.
    """
    groups: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        groups[canonical_for(r)].append(r["name"])
    proposals, ambiguous = [], []
    for canon, names in sorted(groups.items()):
        exact = [n for n in names if n.upper() == canon]
        if len(names) == 1:
            pick = names[0]
        elif len(exact) == 1:
            pick = exact[0]
        else:
            ambiguous.append(canon)
            continue
        proposals.append({"broker_symbol": pick, "canonical": canon, "status": "proposed"})
    return proposals, ambiguous
