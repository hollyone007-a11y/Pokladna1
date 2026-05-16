// =============================================================================
// admin/index.ts — main admin menu + callback router
//
// Routing table (all callbacks start with 'a:'):
//   a:menu              main admin menu
//   a:w:l:{p}:{f}       workers list
//   a:w:v:{id}          worker detail
//   a:w:sh:{id}:{p}     worker shifts
//   a:w:pay:{id}        worker payroll summary
//   a:w:msg:{id}        message worker
//   a:w:sus:{id}        suspend worker
//   a:w:act:{id}        activate worker
//   a:s:l:{p}           active shifts
//   a:s:h:{p}           shift history
//   a:s:v:{id}          shift detail
//   a:s:fc:{id}         confirm force-close
//   a:s:fcy:{id}        execute force-close
//   a:g:l:{p}           GPS list
//   a:g:v:{id}          GPS worker detail
//   a:g:map:{id}        send location message
//   a:g:shift:{id}      shift start location
//   a:py:l:{p}:{ym}     payroll list
//   a:py:v:{id}         payroll detail
//   a:py:ap:{id}        approve payroll
//   a:py:pay:{id}       mark payroll paid
//   a:py:pdf:{id}       send payslip
//   a:adv:l:{p}         advances list
//   a:adv:ap:{id}       approve advance
//   a:adv:rj:{id}       reject advance
//   a:st:m              stats dashboard
//   a:st:d:{days}       stats by period
//   a:st:top            top workers
//   a:st:p:{id|all}     stats by project
//   a:pr:l:{p}:{f}      projects list
//   a:pr:v:{id}         project detail
//   a:pr:w:{id}:{p}     project workers
//   a:pr:sh:{id}:{p}    project shifts
//   a:pr:hold:{id}      set on-hold
//   a:pr:resume:{id}    set active
//   a:pr:done:{id}      set completed
//   a:ph:l:{p}:{f}      photos list
//   a:ph:v:{id}         photo detail
//   a:ph:ok:{id}        verify photo
//   a:ph:rj:{id}        reject photo
//   a:ph:flag:{id}      flag photo
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../context/bot.context'
import { hasRole, FORBIDDEN_MSG, UNREGISTERED_MSG } from '../guards/role.guard'
import { prisma } from '@/lib/prisma'

// ─── Feature handlers ────────────────────────────────────────────────────────
import { workersList, workerDetail, workerShifts, workerPayrollSummary, suspendWorker, activateWorker, messageWorker } from './handlers/workers.handler'
import { activeShiftsList, shiftsHistory, shiftDetail, confirmForceClose, forceCloseShift } from './handlers/shifts.handler'
import { gpsList, gpsWorkerDetail, sendWorkerLocationMsg, sendShiftStartLocation } from './handlers/gps.handler'
import { payrollList, payrollDetail, approvePayroll, markPayrollPaid, sendPayslip, advancesList, approveAdvance, rejectAdvance } from './handlers/payments.handler'
import { statsMain, statsByPeriod, statsTopWorkers, statsByProject } from './handlers/stats.handler'
import { projectsList, projectDetail, projectWorkers, projectShifts, setProjectStatus } from './handlers/projects.handler'
import { photosList, photoDetail, verifyPhoto, rejectPhoto, flagPhoto } from './handlers/photos.handler'

// ─── Admin main menu ──────────────────────────────────────────────────────────

export async function adminMenu(ctx: BotContext) {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }
  if (!hasRole(ctx, 'MANAGER')) {
    await ctx.reply(FORBIDDEN_MSG)
    return
  }

  const orgId = ctx.dbOrg!.id

  // Quick alert counts
  const [activeShifts, pendingPhotos, pendingAdvances] = await Promise.all([
    prisma.shift.count({ where: { organizationId: orgId, status: 'IN_PROGRESS', deletedAt: null } }),
    prisma.photo.count({ where: { user: { organizationId: orgId }, status: 'PENDING', deletedAt: null } }),
    prisma.advance.count({ where: { organizationId: orgId, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
  ])

  const alerts = [
    activeShifts   ? `🔵 ${activeShifts} на смене` : null,
    pendingPhotos  ? `📸 ${pendingPhotos} фото ждут` : null,
    pendingAdvances ? `💳 ${pendingAdvances} авансов` : null,
  ].filter(Boolean)

  const text =
    `⚙️ *Административная панель*\n` +
    (alerts.length ? `\n🔔 ${alerts.join('  ·  ')}\n` : '\n✅ Нет срочных уведомлений\n')

  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback(`👥 Сотрудники`,           'a:w:l:0:all'),
      Markup.button.callback(`🔵 Смены (${activeShifts})`, 'a:s:l:0'),
    ],
    [
      Markup.button.callback('📍 GPS мониторинг',       'a:g:l:0'),
      Markup.button.callback('📊 Статистика',           'a:st:m'),
    ],
    [
      Markup.button.callback(`💰 Зарплата`,             `a:py:l:0:${currentYM()}`),
      Markup.button.callback(`💳 Авансы${pendingAdvances ? ` (${pendingAdvances})` : ''}`, 'a:adv:l:0'),
    ],
    [
      Markup.button.callback('🏗 Проекты',              'a:pr:l:0:active'),
      Markup.button.callback(`📸 Фото${pendingPhotos ? ` (${pendingPhotos})` : ''}`, 'a:ph:l:0:pending'),
    ],
  ])

  try {
    await ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: keyboard.reply_markup })
  } catch {
    await ctx.reply(text, { parse_mode: 'Markdown', reply_markup: keyboard.reply_markup })
  }
}

// ─── Main callback router ─────────────────────────────────────────────────────

export async function routeAdminCallback(ctx: BotContext, data: string): Promise<boolean> {
  if (!data.startsWith('a:')) return false

  // Auth check for every admin callback
  if (!ctx.dbUser || !hasRole(ctx, 'MANAGER')) {
    await ctx.answerCbQuery('🚫 Нет доступа')
    return true
  }

  const parts = data.split(':')  // ['a', module, action, ...params]
  const mod   = parts[1]
  const action = parts[2]

  try {
    await dispatch(ctx, mod, action, parts.slice(3))
  } catch (err) {
    console.error('[admin router] error:', err)
    await ctx.answerCbQuery('❌ Ошибка. Попробуйте снова.')
  }

  return true
}

async function dispatch(ctx: BotContext, mod: string, action: string, params: string[]) {
  // ── Main menu ──────────────────────────────────────────────────────────────
  if (mod === 'menu') return adminMenu(ctx)

  // ── Workers ────────────────────────────────────────────────────────────────
  if (mod === 'w') {
    if (action === 'l')   return workersList(ctx, +params[0], params[1] as any ?? 'all')
    if (action === 'v')   return workerDetail(ctx, params[0])
    if (action === 'sh')  return workerShifts(ctx, params[0], +(params[1] ?? 0))
    if (action === 'pay') return workerPayrollSummary(ctx, params[0])
    if (action === 'msg') return messageWorker(ctx, params[0])
    if (action === 'sus') return suspendWorker(ctx, params[0])
    if (action === 'act') return activateWorker(ctx, params[0])
  }

  // ── Shifts ─────────────────────────────────────────────────────────────────
  if (mod === 's') {
    if (action === 'l')   return activeShiftsList(ctx, +(params[0] ?? 0))
    if (action === 'h')   return shiftsHistory(ctx, +(params[0] ?? 0))
    if (action === 'v')   return shiftDetail(ctx, params[0])
    if (action === 'fc')  return confirmForceClose(ctx, params[0])
    if (action === 'fcy') return forceCloseShift(ctx, params[0])
  }

  // ── GPS ────────────────────────────────────────────────────────────────────
  if (mod === 'g') {
    if (action === 'l')     return gpsList(ctx, +(params[0] ?? 0))
    if (action === 'v')     return gpsWorkerDetail(ctx, params[0])
    if (action === 'map')   return sendWorkerLocationMsg(ctx, params[0])
    if (action === 'shift') return sendShiftStartLocation(ctx, params[0])
  }

  // ── Payroll ────────────────────────────────────────────────────────────────
  if (mod === 'py') {
    if (action === 'l')   return payrollList(ctx, +(params[0] ?? 0), params[1])
    if (action === 'v')   return payrollDetail(ctx, params[0])
    if (action === 'ap')  return approvePayroll(ctx, params[0])
    if (action === 'pay') return markPayrollPaid(ctx, params[0])
    if (action === 'pdf') return sendPayslip(ctx, params[0])
  }

  // ── Advances ───────────────────────────────────────────────────────────────
  if (mod === 'adv') {
    if (action === 'l')  return advancesList(ctx, +(params[0] ?? 0))
    if (action === 'ap') return approveAdvance(ctx, params[0])
    if (action === 'rj') return rejectAdvance(ctx, params[0])
  }

  // ── Stats ──────────────────────────────────────────────────────────────────
  if (mod === 'st') {
    if (action === 'm')   return statsMain(ctx)
    if (action === 'd')   return statsByPeriod(ctx, +params[0])
    if (action === 'top') return statsTopWorkers(ctx)
    if (action === 'p')   return statsByProject(ctx, params[0])
  }

  // ── Projects ───────────────────────────────────────────────────────────────
  if (mod === 'pr') {
    if (action === 'l')      return projectsList(ctx, +(params[0] ?? 0), params[1] ?? 'active')
    if (action === 'v')      return projectDetail(ctx, params[0])
    if (action === 'w')      return projectWorkers(ctx, params[0], +(params[1] ?? 0))
    if (action === 'sh')     return projectShifts(ctx, params[0], +(params[1] ?? 0))
    if (action === 'hold')   return setProjectStatus(ctx, params[0], 'ON_HOLD')
    if (action === 'resume') return setProjectStatus(ctx, params[0], 'ACTIVE')
    if (action === 'done')   return setProjectStatus(ctx, params[0], 'COMPLETED')
  }

  // ── Photos ─────────────────────────────────────────────────────────────────
  if (mod === 'ph') {
    if (action === 'l')    return photosList(ctx, +(params[0] ?? 0), params[1] as any ?? 'pending')
    if (action === 'v')    return photoDetail(ctx, params[0])
    if (action === 'ok')   return verifyPhoto(ctx, params[0])
    if (action === 'rj')   return rejectPhoto(ctx, params[0])
    if (action === 'flag') return flagPhoto(ctx, params[0])
  }

  await ctx.answerCbQuery()
}

function currentYM(): string {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`
}
