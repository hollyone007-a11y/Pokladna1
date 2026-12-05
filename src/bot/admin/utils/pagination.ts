// =============================================================================
// keyboards.ts — shared keyboard builders
// =============================================================================
import { Markup } from 'telegraf'

export const BACK_TO_ADMIN = Markup.button.callback('◀️ Меню', 'a:menu')
export const REFRESH_BTN   = (cb: string) => Markup.button.callback('🔄 Обновить', cb)

export function backButton(cb: string, label = '◀️ Назад'): ReturnType<typeof Markup.button.callback> {
  return Markup.button.callback(label, cb)
}

export function confirmRow(confirmCb: string, cancelCb: string) {
  return [
    Markup.button.callback('✅ Да', confirmCb),
    Markup.button.callback('❌ Нет', cancelCb),
  ]
}

/** Status filter toggle row — each button toggles a filter on/off */
export function filterRow(
  filters: Set<string>,
  options: { label: string; value: string }[],
  cbBase:  string,
  page = 0,
) {
  return options.map(opt => {
    const active  = filters.has(opt.value)
    const newSet  = new Set(filters)
    if (active) newSet.delete(opt.value)
    else        newSet.add(opt.value)
    const encoded = encodeFilters(newSet)
    return Markup.button.callback(
      `${active ? '✅' : '○'} ${opt.label}`,
      `${cbBase}:0:${encoded}`,
    )
  })
}

function encodeFilters(s: Set<string>): string {
  return s.size === 0 ? '0' : [...s].join('-')
}
