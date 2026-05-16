import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG } from '../guards/role.guard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function projectsCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  const projects = await prisma.project.findMany({
    where: {
      organizationId: ctx.dbOrg!.id,
      status:         { in: ['ACTIVE', 'PLANNING'] },
      deletedAt:      null,
      workers: {
        some: { userId: ctx.dbUser.id, isActive: true },
      },
    },
    include: {
      location: true,
      _count:   { select: { workers: { where: { isActive: true } } } },
    },
    orderBy: { startDate: 'asc' },
    take:    10,
  })

  if (projects.length === 0) {
    await ctx.reply('📋 Вы не назначены ни на один активный проект.')
    return
  }

  let text = `🏗 *Ваши проекты* (${projects.length}):\n\n`

  for (const p of projects) {
    const statusIcon = p.status === 'ACTIVE' ? '🟢' : '🟡'
    text += `${statusIcon} *${p.name}*\n`
    if (p.location) text += `   📍 ${p.location.name}\n`
    if (p.endDate)  text += `   📅 Срок: ${p.endDate.toLocaleDateString('ru')}\n`
    text += `   👥 Сотрудников: ${p._count.workers}\n\n`
  }

  const buttons = projects.slice(0, 5).map(p => [
    Markup.button.callback(`📋 ${p.name}`, `project:detail:${p.id}`),
  ])

  await ctx.reply(text, {
    parse_mode:   'Markdown',
    reply_markup: Markup.inlineKeyboard(buttons).reply_markup,
  })
}

export async function projectDetailCallback(ctx: BotContext, projectId: string): Promise<void> {
  if (!ctx.dbUser) return

  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: ctx.dbOrg!.id, deletedAt: null },
    include: {
      location: true,
      manager:  true,
      tasks: {
        where:   { status: { not: 'CANCELLED' } },
        orderBy: { priority: 'desc' },
        take:    5,
      },
    },
  })

  if (!project) {
    await ctx.answerCbQuery('Проект не найден')
    return
  }

  let text = `🏗 *${project.name}*\n\n`
  if (project.code)     text += `Код: \`${project.code}\`\n`
  if (project.location) text += `📍 ${project.location.address ?? project.location.name}\n`
  if (project.manager)  text += `👤 Менеджер: ${project.manager.firstName} ${project.manager.lastName ?? ''}\n`
  if (project.endDate)  text += `📅 Срок: ${project.endDate.toLocaleDateString('ru')}\n`
  if (project.description) text += `\n${project.description}\n`

  if (project.tasks.length > 0) {
    text += `\n📋 Задачи:\n`
    for (const t of project.tasks) {
      const icon = t.status === 'DONE' ? '✅' : t.status === 'IN_PROGRESS' ? '🔄' : t.status === 'BLOCKED' ? '🚫' : '📌'
      text += `  ${icon} ${t.title}\n`
    }
  }

  await ctx.editMessageText(text, {
    parse_mode:   'Markdown',
    reply_markup: Markup.inlineKeyboard([
      [Markup.button.callback('◀️ Назад', 'project:list')],
    ]).reply_markup,
  })
}
