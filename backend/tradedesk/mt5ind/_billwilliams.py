"""Alligator. Port dari billwilliams.ts."""
from __future__ import annotations

from ._common import applied_price, horizon_of, ma, shift_series


def alligator(bars, i):
    px = applied_price(bars, i["price"])
    m = i["method"]
    h = horizon_of(i["jawShift"], i["teethShift"], i["lipsShift"])
    return {
        "JAW": shift_series(ma(px, i["jawPeriod"], m), i["jawShift"], h),
        "TEETH": shift_series(ma(px, i["teethPeriod"], m), i["teethShift"], h),
        "LIPS": shift_series(ma(px, i["lipsPeriod"], m), i["lipsShift"], h),
    }
