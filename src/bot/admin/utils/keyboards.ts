// =============================================================================
// keyboards.ts — pagination + shared keyboard builders
// =============================================================================
import { Markup } from 'telegraf'
import { PAGE_SIZE } from './format'

export const BACK_TO_ADMIN = Markup.button.callback('◀️ Меню', 'a:menu')

export function navRow(
  page:     number,
  total:    number,
  cbBase:   string,         // e.g. 'a:w:l' — page appended as `{cbBase}:{page}`
  suffix = '',              // extra suffix after page (e.g. filter string)
): ReturnType<typeof Markup.button.callback>[] {
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)
  const row: ReturnType<typeof Markup.button.callback>[] = []

  if (page > 0) {
    row.push(Markup.button.callback('⬅️', suffix ? `${cbBase}:${page - 1}:${suffix}` : `${cbBase}:${page - 1}`))
  }
  if (page < maxPage) {
    row.push(Markup.button.callback('➡️', suffix ? `${cbBase}:${page + 1}:${suffix}` : `${cbBase}:${page + 1}`))
  }

  return row
}

export function refreshButton(cb: string) {
  return Markup.button.callback('🔄', cb)
}

export function backButton(cb: string, label = '◀️ Назад') {
  return Markup.button.callback(label, cb)
}

export function confirmRow(confirmCb: string, cancelCb: string) {
  return [
    Markup.button.callback('✅ Да', confirmCb),
    Markup.button.callback('❌ Нет', cancelCb),
  ]
}
