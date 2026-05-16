import { Markup } from 'telegraf'
import type { UserRole } from '@prisma/client'

export function mainMenuKeyboard(role: UserRole) {
  const workerButtons = [
    ['🕐 Начать смену', '⏹ Завершить смену'],
    ['💰 Моя зарплата', '📍 Проекты'],
    ['📸 Отчёт фото', '💳 Аванс'],
  ]

  const managerExtra = [
    ['👥 Сотрудники', '📊 Статистика'],
  ]

  const adminExtra = [
    ['⚙️ Администрация'],
  ]

  const rows = [...workerButtons]
  if (['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'].includes(role)) {
    rows.push(...managerExtra)
  }
  if (['OWNER', 'ADMIN'].includes(role)) {
    rows.push(...adminExtra)
  }

  return Markup.keyboard(rows).resize()
}

export const removeKeyboard = Markup.removeKeyboard()

export const cancelKeyboard = Markup.keyboard([['❌ Отмена']]).resize().oneTime()

export const shareContactKeyboard = Markup.keyboard([
  [Markup.button.contactRequest('📱 Поделиться номером телефона')],
  ['❌ Отмена'],
]).resize().oneTime()

export const shareLocationKeyboard = Markup.keyboard([
  [Markup.button.locationRequest('📍 Поделиться геолокацией')],
  ['❌ Отмена'],
]).resize().oneTime()

export function confirmKeyboard(confirmLabel = '✅ Подтвердить') {
  return Markup.keyboard([[confirmLabel, '❌ Отмена']]).resize().oneTime()
}
