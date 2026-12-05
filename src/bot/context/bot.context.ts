import { type Context, type Scenes } from 'telegraf'
import type { User, Organization } from '@prisma/client'

export interface SessionData extends Scenes.WizardSessionData {
  // Wizard scene management
  cursor: number

  // Auth state persisted between messages
  pendingContactUserId?: string

  // Shift scene state
  shiftData?: {
    locationId?: string
    notes?: string
    photoFileId?: string
  }

  // Advance request state
  advanceData?: {
    amount?: number
    reason?: string
  }

  // Admin: pending message target (set by messageWorker)
  pendingMsgUserId?: string

  // Pagination state
  pagination?: {
    offset: number
    resource: string
  }
}

export type BotSession = Scenes.WizardSession<SessionData>

export interface BotContext extends Context {
  // Telegraf scene and session
  scene: Scenes.SceneContextScene<BotContext, Scenes.WizardSessionData>
  wizard: Scenes.WizardContextWizard<BotContext>
  session: BotSession

  // Resolved from DB after AuthMiddleware
  dbUser:   User | null
  dbOrg:    Organization | null
  userRole: string | null

  // Request correlation
  requestId: string
}
