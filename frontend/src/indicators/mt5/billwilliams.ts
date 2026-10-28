import type { IndicatorSpec } from './types'
import { appliedPrice, horizonOf, intIn, ma, methodIn, num, priceIn, shiftIn, shiftSeries, str, type MaMethod, type PriceKind } from './common'

export const MT5_ALLIGATOR: IndicatorSpec = {
  type: 'MT5_ALLIGATOR', label: 'Alligator', group: 'billwilliams', pane: 'main',
  inputs: [
    intIn('jawPeriod', 'Jaw periode', 13), shiftIn('jawShift', 'Jaw shift', 8),
    intIn('teethPeriod', 'Teeth periode', 8), shiftIn('teethShift', 'Teeth shift', 5),
    intIn('lipsPeriod', 'Lips periode', 5), shiftIn('lipsShift', 'Lips shift', 3),
    methodIn('SMMA'), priceIn('MEDIAN'),
  ],
  buffers: [
    { key: 'JAW', label: 'Jaw', color: '#2962ff', width: 1, style: 'line' },
    { key: 'TEETH', label: 'Teeth', color: '#ef5350', width: 1, style: 'line' },
    { key: 'LIPS', label: 'Lips', color: '#00e676', width: 1, style: 'line' },
  ],
  horizon: (i) => horizonOf(num(i, 'jawShift'), num(i, 'teethShift'), num(i, 'lipsShift')),
  compute(bars, i) {
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const m = str(i, 'method') as MaMethod
    const h = horizonOf(num(i, 'jawShift'), num(i, 'teethShift'), num(i, 'lipsShift'))
    return {
      JAW: shiftSeries(ma(px, num(i, 'jawPeriod'), m), num(i, 'jawShift'), h),
      TEETH: shiftSeries(ma(px, num(i, 'teethPeriod'), m), num(i, 'teethShift'), h),
      LIPS: shiftSeries(ma(px, num(i, 'lipsPeriod'), m), num(i, 'lipsShift'), h),
    }
  },
}
