import { z } from "zod";

const coord = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
  mocked: z.boolean().optional(),
});

export const startShiftSchema = z.object({
  siteId: z.string().min(1).optional(),
  selfieUrl: z.string().url().optional(),
  geo: coord,
});

export const stopShiftSchema = z.object({
  breakMinutes: z.number().int().min(0).max(600).default(0),
  geo: coord.optional(),
});

export const telegramLoginSchema = z.object({
  id: z.number(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  photo_url: z.string().url().optional(),
  auth_date: z.number(),
  hash: z.string(),
});

export const devLoginSchema = z.object({
  username: z.string().min(1),
});

export const createSiteSchema = z.object({
  name: z.string().min(2),
  address: z.string().min(2),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(20).max(5000).default(150),
  managerId: z.string().optional(),
  deadline: z.string().datetime().optional(),
});

export const createWorkerSchema = z.object({
  fullName: z.string().min(2),
  telegramUsername: z.string().optional(),
  phone: z.string().optional(),
  position: z.string().optional(),
  hourlyRate: z.number().min(0).default(0),
  role: z.enum(["ADMIN", "MANAGER", "WORKER"]).default("WORKER"),
});

export const createPaymentSchema = z.object({
  userId: z.string().min(1),
  type: z.enum(["SALARY", "ADVANCE", "DEBT", "BONUS"]),
  amount: z.number(),
  note: z.string().optional(),
});

export const createTaskSchema = z.object({
  title: z.string().min(2),
  description: z.string().optional(),
  siteId: z.string().optional(),
  assigneeId: z.string().optional(),
  checklist: z.array(z.string()).optional(),
});

export const createCommentSchema = z.object({
  userId: z.string().min(1),
  text: z.string().min(1).max(2000),
});
