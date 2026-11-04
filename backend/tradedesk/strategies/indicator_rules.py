"""Strategi `indicator_rules` (T8C-0): masuk bila 1–2 kondisi indikator MT5 terpenuhi bersamaan (AND), pada bar tutup terakhir.

Kondisi dievaluasi pada hasil `mt5ind.compute` di indeks n-1 (bar tutup terakhir) dan n-2 / n-3, sama dengan alert (alerts._mt5_fire).
  kejadian: cross_value, cross_buffer, color_change, direction_change (dir up|down; berubah di n-1 dibanding n-2)
  keadaan : above_value, below_value, above_buffer, below_buffer, color_is
Nilai None → kondisi salah. Murni: tanpa I/O. Keluar lewat SL/TP (ATR atau jarak harga) dan/atau sinyal berlawanan
(`Intent(action="close")`). Rem Tahap 6 dan kunci real Tahap 7 dijalankan BotRunner, bukan di sini.
"""
from __future__ import annotations

import json
import math
from typing import Any

from .. import mt5ind
from . import Context, Intent, Strategy, StrategyError, register
from .sma_cross import atr

MAX_CONDS = 2
MIN_BARS = 300
EVENT_OPS = ("cross_value", "cross_buffer", "color_change", "direction_change")
STATE_OPS = ("above_value", "below_value", "above_buffer", "below_buffer", "color_is")
OPS = EVENT_OPS + STATE_OPS
VALUE_OPS = ("cross_value", "above_value", "below_value")
BUFFER_OPS = ("cross_buffer", "above_buffer", "below_buffer")
COLOR_OPS = ("color_change", "color_is")
SIDES = ("buy", "sell")


def _sid(type_: str, inputs: dict) -> tuple[str, str]:
    return type_, json.dumps(inputs, sort_keys=True, separators=(",", ":"))


def validate_condition(raw: Any) -> dict:
    """Bentuk: {type, inputs, buffer, op, dir?, value?, other?, color?}. Input dinormalisasi; aturan AD/OBV dari alerts."""
    from .. import alerts       # impor malas: hindari siklus saat modul dimuat
    if not isinstance(raw, dict):
        raise StrategyError("Kondisi wajib objek")
    try:
        spec, inputs = alerts._mt5_spec(raw.get("type"), raw.get("inputs"))
        type_, op = raw["type"], raw.get("op")
        if op not in OPS:
            raise StrategyError(f"op harus salah satu dari {', '.join(OPS)}")
        out: dict = {"type": type_, "inputs": inputs, "op": op}
        if op in COLOR_OPS:
            buf = alerts.color_buffer_of(spec, raw.get("buffer")) if isinstance(raw.get("buffer"), str) else None
            if buf is None:
                raise StrategyError("Operasi warna hanya untuk buffer warna")
            color = raw.get("color")
            if not isinstance(color, int) or isinstance(color, bool) or color < 0:
                raise StrategyError("color harus bilangan bulat ≥ 0")
            out.update(buffer=buf, color=color)
        else:
            out["buffer"] = alerts._value_buffer(spec, raw.get("buffer"))
        if op in EVENT_OPS and op != "color_change":
            if raw.get("dir") not in ("up", "down"):
                raise StrategyError("dir harus up atau down")
            out["dir"] = raw["dir"]
        if op in VALUE_OPS:
            if type_ in alerts.ABSOLUTE_LEVEL_TYPES:
                raise StrategyError(alerts.ABSOLUTE_MSG)
            v = raw.get("value")
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
                raise StrategyError("value harus angka")
            out["value"] = float(v)
        elif op in BUFFER_OPS:
            other = raw.get("other")
            if not isinstance(other, dict):
                raise StrategyError("other wajib objek")
            if "type" in other:
                ospec, oinputs = alerts._mt5_spec(other.get("type"), other.get("inputs"))
                obuf = alerts._value_buffer(ospec, other.get("buffer"))
                otype = other["type"]
                same = otype == type_ and oinputs == inputs
                if not same and (type_ in alerts.ABSOLUTE_LEVEL_TYPES or otype in alerts.ABSOLUTE_LEVEL_TYPES):
                    raise StrategyError(alerts.ABSOLUTE_MSG)
                if same and obuf == out["buffer"]:
                    raise StrategyError("Buffer pembanding harus berbeda")
                out["other"] = {"type": otype, "inputs": oinputs, "buffer": obuf}
            else:
                obuf = alerts._value_buffer(spec, other.get("buffer"))
                if obuf == out["buffer"]:
                    raise StrategyError("Buffer pembanding harus berbeda")
                out["other"] = {"buffer": obuf}
        return out
    except alerts.AlertError as e:
        raise StrategyError(str(e)) from None


def _conds(raw: Any, key: str) -> list[dict]:
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_CONDS:
        raise StrategyError(f"{key} harus berisi 1–{MAX_CONDS} kondisi")
    return [validate_condition(c) for c in raw]


def _exit_spec(raw: Any, key: str, optional: bool) -> dict | None:
    if raw is None and optional:
        return None
    if not isinstance(raw, dict):
        raise StrategyError(f"{key} wajib objek")
    kind = raw.get("kind")
    if kind == "atr":
        period, mult = raw.get("period"), raw.get("mult")
        if isinstance(period, bool) or not isinstance(period, int) or not 2 <= period <= 200:
            raise StrategyError(f"{key}.period harus bilangan bulat 2–200")
        if isinstance(mult, bool) or not isinstance(mult, (int, float)) or not 0 < mult <= 40:
            raise StrategyError(f"{key}.mult harus angka >0 sampai 40")
        return {"kind": "atr", "period": period, "mult": float(mult)}
    if kind == "price":
        dist = raw.get("dist")
        if isinstance(dist, bool) or not isinstance(dist, (int, float)) or not math.isfinite(dist) or dist <= 0:
            raise StrategyError(f"{key}.dist harus angka > 0")
        return {"kind": "price", "dist": float(dist)}
    raise StrategyError(f"{key}.kind harus atr atau price")


def _at(res: Any, buf: str, i: int) -> float | None:
    arr = None if res is None or isinstance(res, Exception) else res.get(buf)
    if not arr or not 0 <= i < len(arr):
        return None
    v = arr[i]
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def eval_condition(c: dict, results: dict, n: int) -> bool:
    """Apakah kondisi benar pada bar tutup terakhir (indeks n-1)? Tidak membaca elemen horizon."""
    res = results.get(_sid(c["type"], c["inputs"]))
    op, buf = c["op"], c["buffer"]
    if op in COLOR_OPS:
        now = _at(res, buf, n - 1)
        if now is None or now != c["color"]:
            return False
        return True if op == "color_is" else _at(res, buf, n - 2) != c["color"]
    if op == "direction_change":
        v1, v2, v3 = (_at(res, buf, n - k) for k in (1, 2, 3))
        if v1 is None or v2 is None or v3 is None:
            return False
        new, old = v1 - v2, v2 - v3
        return old < 0 < new if c["dir"] == "up" else old > 0 > new

    def level(i: int) -> float | None:
        if op in VALUE_OPS:
            return c["value"]
        o = c["other"]
        src = results.get(_sid(o["type"], o["inputs"]) if "type" in o else _sid(c["type"], c["inputs"]))
        return _at(src, o["buffer"], i)

    a = _at(res, buf, n - 1)
    b = level(n - 1)
    if a is None or b is None:
        return False
    if op in ("above_value", "above_buffer"):
        return a > b
    if op in ("below_value", "below_buffer"):
        return a < b
    pa, pb = _at(res, buf, n - 2), level(n - 2)
    if pa is None or pb is None:
        return False
    return pa <= pb < a if c["dir"] == "up" else pa >= pb > a


def _needed(conds: list[dict]) -> dict[tuple[str, str], tuple[str, dict]]:
    out: dict[tuple[str, str], tuple[str, dict]] = {}
    for c in conds:
        out.setdefault(_sid(c["type"], c["inputs"]), (c["type"], c["inputs"]))
        o = c.get("other")
        if o and "type" in o:
            out.setdefault(_sid(o["type"], o["inputs"]), (o["type"], o["inputs"]))
    return out


@register
class IndicatorRules(Strategy):
    name = "indicator_rules"
    defaults: dict[str, Any] = {"exit_on_opposite": False, "tp": None}

    def __init__(self, params: dict[str, Any] | None = None) -> None:
        super().__init__(params)
        self.last_conflict = False      # diisi on_bar; BotRunner mencatat event "sinyal bertentangan"

    @classmethod
    def validate(cls, params: dict) -> dict:
        allowed = {"entry_buy", "entry_sell", "sl", "tp", "exit_on_opposite"}
        unknown = set(params) - allowed
        if unknown:
            raise StrategyError(f"Parameter tidak dikenal: {sorted(unknown)}")
        out: dict = {}
        if params.get("entry_buy") is not None:
            out["entry_buy"] = _conds(params["entry_buy"], "entry_buy")
        if params.get("entry_sell") is not None:
            out["entry_sell"] = _conds(params["entry_sell"], "entry_sell")
        if not out:
            raise StrategyError("Minimal salah satu entry_buy / entry_sell wajib ada")
        out["sl"] = _exit_spec(params.get("sl"), "sl", False)
        out["tp"] = _exit_spec(params.get("tp"), "tp", True)
        eoo = params.get("exit_on_opposite", False)
        if not isinstance(eoo, bool):
            raise StrategyError("exit_on_opposite harus true/false")
        out["exit_on_opposite"] = eoo
        return out

    def min_bars(self) -> int:
        return MIN_BARS

    def _distance(self, spec: dict, bars: list[dict]) -> float | None:
        if spec["kind"] == "price":
            return spec["dist"]
        a = atr(bars, spec["period"])
        return None if a is None or a <= 0 else spec["mult"] * a

    def on_bar(self, ctx: Context, bars: list[dict]) -> list[Intent]:
        p = self.params
        self.last_conflict = False
        n = len(bars)
        if n < self.min_bars():
            return []
        conds = p.get("entry_buy", []) + p.get("entry_sell", [])
        results: dict = {}
        for sid, (type_, inputs) in _needed(conds).items():
            try:
                results[sid] = mt5ind.compute(type_, bars, inputs)
            except Exception as e:      # satu indikator gagal → kondisinya salah
                results[sid] = e
        buy = "entry_buy" in p and all(eval_condition(c, results, n) for c in p["entry_buy"])
        sell = "entry_sell" in p and all(eval_condition(c, results, n) for c in p["entry_sell"])
        if buy and sell:
            self.last_conflict = True
            return []
        if not buy and not sell:
            return []
        side = "buy" if buy else "sell"
        opposite = "sell" if buy else "buy"
        if p["exit_on_opposite"] and opposite in ctx.open_sides:
            return [Intent(action="close", side=opposite, sl=None)]
        if ctx.open_sides:
            return []                       # satu sisi per bot
        c = bars[-1]["c"]
        sl_d = self._distance(p["sl"], bars)
        if sl_d is None:
            return []
        sign = 1 if side == "buy" else -1
        tp = None
        if p["tp"] is not None:
            tp_d = self._distance(p["tp"], bars)
            if tp_d is None:
                return []
            tp = c + sign * tp_d
        return [Intent(side=side, sl=c - sign * sl_d, tp=tp)]
