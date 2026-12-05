import type { BotContext } from '../context/bot.context'
import { mainMenuKeyboard, shareContactKeyboard } from '../keyboards/main.keyboard'
import { prisma } from '@/lib/prisma'

export async function startCommand(ctx: BotContext): Promise<void> {
  const tgUser = ctx.from!

  // Already registered — show menu
  if (ctx.dbUser) {
    await ctx.reply(
      `👋 С возвращением, ${ctx.dbUser.firstName}!\n\nВыберите действие:`,
      mainMenuKeyboard(ctx.dbUser.role),
    )
    return
  }

  // Check if user exists but is from a different org / suspended
  const existing = await prisma.user.findUnique({
    where: { telegramId: BigInt(tgUser.id) },
  })

  if (existing?.status === 'SUSPENDED') {
    await ctx.reply('🚫 Ваш аккаунт заблокирован. Обратитесь к администратору.')
    return
  }

  if (existing?.status === 'TERMINATED') {
    await ctx.reply('ℹ️ Ваш аккаунт деактивирован. Обратитесь к HR.')
    return
  }

  // New user — request phone for verification
  await ctx.reply(
    `👋 Добро пожаловать в систему управления персоналом!\n\n` +
    `Для регистрации поделитесь номером телефона — он нужен для привязки вашего аккаунта.`,
    shareContactKeyboard,
  )
}

export async function handleContactMessage(ctx: BotContext): Promise<void> {
  if (!('message' in ctx.update)) return
  const msg = ctx.update.message
  if (!('contact' in msg)) return

  const contact = msg.contact
  const tgUser  = ctx.from!

  // Security: ensure contact belongs to the sender
  if (contact.user_id && contact.user_id !== tgUser.id) {
    await ctx.reply('⚠️ Пожалуйста, поделитесь своим номером телефона, а не чужим.')
    return
  }

  // Try to find a pre-created user record matching this phone
  const phone = contact.phone_number.replace(/\D/g, '')

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { telegramId: BigInt(tgUser.id) },
        { phone: { contains: phone } },
      ],
      deletedAt: null,
    },
    include: { organization: true },
  })

  if (!user) {
    await ctx.reply(
      '⚠️ Ваш номер не найден в системе.\n\n' +
      'Обратитесь к администратору компании для добавления в систему.',
    )
    return
  }

  // Link Telegram account
  await prisma.user.update({
    where: { id: user.id },
    data: {
      telegramId:       BigInt(tgUser.id),
      telegramUsername: tgUser.username,
      status:           'ACTIVE',
    },
  })

  await ctx.reply(
    `✅ Добро пожаловать, ${user.firstName}!\n\nВаш аккаунт подтверждён.`,
    mainMenuKeyboard(user.role),
  )
}
