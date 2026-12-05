// =============================================================================
// projects.handler.ts — project management via Telegram
// Callbacks: a:pr:l:{page}  a:pr:v:{id}  a:pr:w:{id}:{page}  a:pr:sh:{id}:{page}
//            a:pr:hold:{id}  a:pr:done:{id}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, fmtDate, duration, money, PROJECT_STATUS,
  workerName, paginationInfo, truncate,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton } from '../utils/keyboards'

// ─── Projects list ────────────────────────────────────────────────────────────

export async function projectsList(ctx: BotContext, page = 0, statusFilter = 'active') {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const statuses = statusFilter === 'all'
    ? ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED']
    : ['PLANNING', 'ACTIVE', 'ON_HOLD']

  const where = { organizationId: ctx.dbOrg.id, status: { in: statuses as any[] }, deletedAt: null as null }
  const [projects, total] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy:  [{ status: 'asc' }, { startDate: 'asc' }],
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include: {
        location: true,
        _count:   { select: { workers: { where: { isActive: true } } } },
      },
    }),
    prisma.project.count({ where }),
  ])

  const filterBtns = [
    Markup.button.callback(`${statusFilter === 'active' ? '✅ ' : ''}Активные`, 'a:pr:l:0:active'),
    Markup.button.callback(`${statusFilter === 'all'    ? '✅ ' : ''}Все`,      'a:pr:l:0:all'),
  ]

  const lines = projects.map(p => {
    const icon = p.status === 'ACTIVE' ? '🟢' : p.status === 'PLANNING' ? '🟡' : p.status === 'ON_HOLD' ? '⏸' : '✅'
    const deadline = p.endDate ? ` · 📅 ${fmtDate(p.endDate)}` : ''
    return `${icon} *${truncate(p.name, 35)}*\n   👥 ${p._count.workers}${deadline}`
  }).join('\n\n')

  const projectBtns = projects.map(p => {
    const icon = p.status === 'ACTIVE' ? '🟢' : p.status === 'ON_HOLD' ? '⏸' : '🟡'
    return [Markup.button.callback(`${icon} ${truncate(p.name, 40)}`, `a:pr:v:${p.id}`)]
  })

  const nav = navRow(page, total, 'a:pr:l', statusFilter)

  await editOrReply(ctx,
    `🏗 *Проекты* — ${paginationInfo(page, total)}\n\n${lines || '_Нет проектов_'}`,
    Markup.inlineKeyboard([
      filterBtns,
      ...projectBtns,
      ...(nav.length ? [nav] : []),
      [BACK_TO_ADMIN],
    ]),
  )
}

// ─── Project detail ───────────────────────────────────────────────────────────

export async function projectDetail(ctx: BotContext, projectId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const project = await prisma.project.findFirst({
    where:   { id: projectId, organizationId: ctx.dbOrg.id, deletedAt: null },
    include: {
      location: true,
      manager:  true,
      _count: {
        select: {
          workers: { where: { isActive: true } },
          shifts:  { where: { status: 'COMPLETED' } },
          tasks:   { where: { status: { not: 'CANCELLED' } } },
        },
      },
    },
  })

  if (!project) { await ctx.answerCbQuery('Проект не найден'); return }

  // Month earnings
  const since = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const earnings = await prisma.shift.aggregate({
    where: { projectId, status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
    _sum:  { earnings: true, totalMinutes: true },
  })

  const currency = ctx.dbOrg.currency
  const isActive = project.status === 'ACTIVE'

  const text = [
    `🏗 *${project.name}*`,
    project.code ? `Код: \`${project.code}\`` : null,
    `${PROJECT_STATUS[project.status] ?? project.status}`,
    '',
    project.location  ? `📍 ${project.location.name}` : null,
    project.manager   ? `👤 Менеджер: ${workerName(project.manager)}` : null,
    project.startDate ? `🗓 Начало: ${fmtDate(project.startDate)}` : null,
    project.endDate   ? `📅 Дедлайн: ${fmtDate(project.endDate)}` : null,
    project.budget    ? `💼 Бюджет: ${money(Number(project.budget), currency)}` : null,
    '',
    `👥 Работников: ${project._count.workers}`,
    `✅ Смен выполнено: ${project._count.shifts}`,
    `📋 Задач: ${project._count.tasks}`,
    earnings._sum.totalMinutes ? `\n⏱ Часов (месяц): ${duration(earnings._sum.totalMinutes)}` : null,
    earnings._sum.earnings     ? `💰 Начислено (месяц): ${money(Number(earnings._sum.earnings), currency)}` : null,
    project.description        ? `\n_${truncate(project.description, 150)}_` : null,
  ].filter(Boolean).join('\n')

  const statusBtns: ReturnType<typeof Markup.button.callback>[][] = []
  if (isActive) {
    statusBtns.push([Markup.button.callback('⏸ На паузу', `a:pr:hold:${projectId}`)])
  } else if (project.status === 'ON_HOLD') {
    statusBtns.push([Markup.button.callback('▶️ Возобновить', `a:pr:resume:${projectId}`)])
  }
  if (['ACTIVE', 'ON_HOLD'].includes(project.status)) {
    statusBtns.push([Markup.button.callback('✅ Завершить проект', `a:pr:done:${projectId}`)])
  }

  await editOrReply(ctx, text,
    Markup.inlineKeyboard([
      [Markup.button.callback('👥 Команда', `a:pr:w:${projectId}:0`),
       Markup.button.callback('📋 Смены',   `a:pr:sh:${projectId}:0`)],
      ...statusBtns,
      [backButton('a:pr:l:0:active')],
    ]),
  )
}

// ─── Project workers list ─────────────────────────────────────────────────────

export async function projectWorkers(ctx: BotContext, projectId: string, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const [workers, total] = await Promise.all([
    prisma.projectWorker.findMany({
      where:   { projectId, isActive: true },
      orderBy: [{ role: 'asc' }, { user: { lastName: 'asc' } }],
      skip:    page * PAGE_SIZE,
      take:    PAGE_SIZE,
      include: { user: true },
    }),
    prisma.projectWorker.count({ where: { projectId, isActive: true } }),
  ])

  const roleIcon: Record<string, string> = {
    LEAD: '⭐', MEMBER: '👷', OBSERVER: '👁', SUBCONTRACTOR: '🔧',
  }

  const lines = workers.map(w =>
    `${roleIcon[w.role] ?? '👷'} *${workerName(w.user)}*${w.hourlyRate ? ` · ${money(Number(w.hourlyRate), ctx.dbOrg!.currency)}/ч` : ''}`
  ).join('\n')

  const nav = navRow(page, total, 'a:pr:w', projectId)

  await editOrReply(ctx,
    `👥 *Команда проекта* — ${paginationInfo(page, total)}\n\n${lines || '_Нет назначенных_'}`,
    Markup.inlineKeyboard([
      ...(nav.length ? [nav] : []),
      [backButton(`a:pr:v:${projectId}`)],
    ]),
  )
}

// ─── Project shifts ───────────────────────────────────────────────────────────

export async function projectShifts(ctx: BotContext, projectId: string, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const [shifts, total] = await Promise.all([
    prisma.shift.findMany({
      where:   { projectId, deletedAt: null },
      orderBy: { scheduledStart: 'desc' },
      skip:    page * PAGE_SIZE,
      take:    PAGE_SIZE,
      include: { worker: true },
    }),
    prisma.shift.count({ where: { projectId, deletedAt: null } }),
  ])

  const lines = shifts.map(s => {
    const icon = s.status === 'COMPLETED' ? '✅' : s.status === 'IN_PROGRESS' ? '🔵' : '📋'
    const date = fmtDate(s.scheduledStart)
    return `${icon} ${date} *${workerName(s.worker)}* · ${duration(s.totalMinutes)}`
  }).join('\n')

  const nav = navRow(page, total, 'a:pr:sh', projectId)

  await editOrReply(ctx,
    `📋 *Смены проекта* — ${paginationInfo(page, total)}\n\n${lines || '_Нет смен_'}`,
    Markup.inlineKeyboard([
      ...(nav.length ? [nav] : []),
      [backButton(`a:pr:v:${projectId}`)],
    ]),
  )
}

// ─── Status changes ───────────────────────────────────────────────────────────

export async function setProjectStatus(
  ctx:       BotContext,
  projectId: string,
  status:    'ON_HOLD' | 'ACTIVE' | 'COMPLETED',
) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  await prisma.project.update({ where: { id: projectId }, data: { status } })
  await ctx.answerCbQuery(`Статус обновлён`)
  return projectDetail(ctx, projectId)
}

// ─── Helper ───────────────────────────────────────────────────────────────────

async function editOrReply(
  ctx:      BotContext,
  text:     string,
  keyboard: ReturnType<typeof Markup.inlineKeyboard>,
) {
  const opts = { parse_mode: 'Markdown' as const, reply_markup: keyboard.reply_markup }
  try { await ctx.editMessageText(text, opts) }
  catch { await ctx.reply(text, opts) }
}
