// =============================================================================
// format.ts — shared formatters for admin messages
// =============================================================================

export const PAGE_SIZE = 8   // rows per paginated list

// ─── Money ────────────────────────────────────────────────────────────────────
export function money(amount: number | string | null | undefined, currency = 'CZK'): string {
  const n = Number(amount ?? 0)
  return `${n.toLocaleString('ru', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
}

// ─── Duration ─────────────────────────────────────────────────────────────────
export function duration(minutes: number | null | undefined): string {
  const m = Math.abs(Number(minutes ?? 0))
  return `${Math.floor(m / 60)}ч ${String(m % 60).padStart(2, '0')}м`
}

export function elapsed(from: Date | null | undefined): string {
  if (!from) return '—'
  const min = Math.round((Date.now() - new Date(from).getTime()) / 60_000)
  if (min < 60)  return `${min}м`
  if (min < 1440) return `${Math.floor(min / 60)}ч ${min % 60}м`
  return `${Math.floor(min / 1440)}д ${Math.floor((min % 1440) / 60)}ч`
}

// ─── Date / Time ──────────────────────────────────────────────────────────────
export function fmtDate(d: Date | null | undefined): string {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('ru', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

export function fmtTime(d: Date | null | undefined): string {
  if (!d) return '—'
  return new Date(d).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDateTime(d: Date | null | undefined): string {
  if (!d) return '—'
  return `${fmtDate(d)} ${fmtTime(d)}`
}

// ─── Status labels ────────────────────────────────────────────────────────────
export const USER_STATUS: Record<string, string> = {
  ACTIVE:                '🟢 Активен',
  INACTIVE:              '⚫ Неактивен',
  SUSPENDED:             '🔴 Заблокирован',
  PENDING_VERIFICATION:  '🟡 Ожидает',
  TERMINATED:            '⚫ Уволен',
}

export const SHIFT_STATUS: Record<string, string> = {
  DRAFT:       '📝 Черновик',
  PUBLISHED:   '📋 Опубликована',
  IN_PROGRESS: '🟢 В работе',
  COMPLETED:   '✅ Завершена',
  AUTO_CLOSED: '🔒 Авто-закрыта',
  CANCELLED:   '❌ Отменена',
  NO_SHOW:     '🚫 Неявка',
}

export const PAYROLL_STATUS: Record<string, string> = {
  DRAFT:        '📝 Черновик',
  CALCULATED:   '🔢 Рассчитана',
  UNDER_REVIEW: '👁 На проверке',
  APPROVED:     '✅ Одобрена',
  PAID:         '💰 Выплачена',
  DISPUTED:     '⚠️ Оспорена',
  CANCELLED:    '❌ Отменена',
}

export const ADVANCE_STATUS: Record<string, string> = {
  REQUESTED:        '🕐 Запрошен',
  UNDER_REVIEW:     '🔍 Проверяется',
  APPROVED:         '✅ Одобрен',
  REJECTED:         '❌ Отказан',
  DISBURSED:        '💰 Выдан',
  PARTIALLY_REPAID: '💳 Частично погашен',
  FULLY_REPAID:     '✅ Погашен',
  WRITTEN_OFF:      '📋 Списан',
}

export const PHOTO_STATUS: Record<string, string> = {
  PENDING:  '🕐 Ожидает',
  VERIFIED: '✅ Проверено',
  REJECTED: '❌ Отклонено',
  FLAGGED:  '⚠️ Помечено',
}

export const PROJECT_STATUS: Record<string, string> = {
  PLANNING:  '🗓 Планирование',
  ACTIVE:    '🟢 Активен',
  ON_HOLD:   '⏸ На паузе',
  COMPLETED: '✅ Завершён',
  CANCELLED: '❌ Отменён',
  ARCHIVED:  '📦 Архив',
}

// ─── Role labels ──────────────────────────────────────────────────────────────
export const ROLE_LABEL: Record<string, string> = {
  OWNER:       '👑 Владелец',
  ADMIN:       '⚙️ Администратор',
  MANAGER:     '📋 Менеджер',
  SUPERVISOR:  '👁 Супервизор',
  ACCOUNTANT:  '💼 Бухгалтер',
  WORKER:      '👷 Работник',
}

// ─── Misc ──────────────────────────────────────────────────────────────────────
export function truncate(s: string, max = 40): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

export function workerName(u: { firstName: string; lastName?: string | null }): string {
  return `${u.firstName}${u.lastName ? ' ' + u.lastName : ''}`
}

export function paginationInfo(page: number, total: number, pageSize = PAGE_SIZE): string {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return `Стр. ${page + 1}/${pages} (${total})`
}
