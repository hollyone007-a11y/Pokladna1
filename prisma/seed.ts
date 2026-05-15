import { PrismaClient, type Role, type WorkerStatus } from "@prisma/client";
import { computePayroll } from "../src/lib/payroll";

const prisma = new PrismaClient();

interface SeedUser {
  username: string;
  fullName: string;
  role: Role;
  position: string;
  phone: string;
  hourlyRate: number;
  rating: number;
  status: WorkerStatus;
}

const USERS: SeedUser[] = [
  {
    username: "demo_admin",
    fullName: "Алексей Директоров",
    role: "ADMIN",
    position: "Директор",
    phone: "+7 900 000-00-01",
    hourlyRate: 0,
    rating: 5,
    status: "DAY_OFF",
  },
  {
    username: "demo_manager",
    fullName: "Марина Прорабова",
    role: "MANAGER",
    position: "Прораб",
    phone: "+7 900 000-00-02",
    hourlyRate: 600,
    rating: 4.8,
    status: "WORKING",
  },
  {
    username: "demo_worker",
    fullName: "Иван Строителев",
    role: "WORKER",
    position: "Каменщик",
    phone: "+7 900 000-00-03",
    hourlyRate: 450,
    rating: 4.6,
    status: "DAY_OFF",
  },
  {
    username: "worker_petrov",
    fullName: "Пётр Петров",
    role: "WORKER",
    position: "Электрик",
    phone: "+7 900 000-00-04",
    hourlyRate: 500,
    rating: 4.2,
    status: "VACATION",
  },
  {
    username: "worker_sidorov",
    fullName: "Сергей Сидоров",
    role: "WORKER",
    position: "Разнорабочий",
    phone: "+7 900 000-00-05",
    hourlyRate: 350,
    rating: 3.9,
    status: "SICK_LEAVE",
  },
];

const SITES = [
  {
    name: "ЖК «Северный», корпус 3",
    address: "Москва, ул. Дыбенко, 7",
    lat: 55.8731,
    lng: 37.4869,
    radiusM: 200,
  },
  {
    name: "Бизнес-центр «Альфа»",
    address: "Москва, Ленинградский пр-т, 80",
    lat: 55.8045,
    lng: 37.5337,
    radiusM: 150,
  },
  {
    name: "Реконструкция школы №12",
    address: "Москва, ул. Свободы, 44",
    lat: 55.8512,
    lng: 37.4392,
    radiusM: 150,
  },
];

async function main() {
  console.log("Seeding database…");

  const users = [];
  for (const u of USERS) {
    const user = await prisma.user.upsert({
      where: { telegramUsername: u.username },
      update: {
        fullName: u.fullName,
        role: u.role,
        position: u.position,
        phone: u.phone,
        hourlyRate: u.hourlyRate,
        rating: u.rating,
        status: u.status,
      },
      create: {
        telegramUsername: u.username,
        fullName: u.fullName,
        role: u.role,
        position: u.position,
        phone: u.phone,
        hourlyRate: u.hourlyRate,
        rating: u.rating,
        status: u.status,
      },
    });
    users.push(user);
  }
  const manager = users.find((u) => u.role === "MANAGER")!;
  const workers = users.filter((u) => u.role === "WORKER");

  const sites = [];
  for (const s of SITES) {
    const existing = await prisma.site.findFirst({ where: { name: s.name } });
    const site = existing
      ? await prisma.site.update({ where: { id: existing.id }, data: { ...s, managerId: manager.id } })
      : await prisma.site.create({ data: { ...s, managerId: manager.id } });
    sites.push(site);
  }

  // Assign every worker to the first two sites.
  for (const w of workers) {
    for (const site of sites.slice(0, 2)) {
      await prisma.siteAssignment.upsert({
        where: { userId_siteId: { userId: w.id, siteId: site.id } },
        update: {},
        create: { userId: w.id, siteId: site.id },
      });
    }
  }

  // Generate historical closed shifts (idempotent: skip if any exist).
  const shiftCount = await prisma.shift.count();
  if (shiftCount === 0) {
    for (const w of workers) {
      for (let d = 1; d <= 8; d++) {
        const site = sites[d % sites.length]!;
        const start = new Date();
        start.setDate(start.getDate() - d);
        start.setHours(8, 0, 0, 0);
        const end = new Date(start);
        end.setHours(8 + 8 + (d % 3), 30, 0, 0); // 8.5–10.5h
        const pay = computePayroll(start, end, 30, Number(w.hourlyRate));
        await prisma.shift.create({
          data: {
            userId: w.id,
            siteId: site.id,
            status: "CLOSED",
            startAt: start,
            endAt: end,
            breakMinutes: 30,
            totalMinutes: pay.totalMinutes,
            overtimeMinutes: pay.overtimeMinutes,
            earnings: pay.earnings,
            startLat: site.lat,
            startLng: site.lng,
            startAccuracy: 12,
            startAddress: site.address,
            suspicious: d === 3,
            suspicionReason: d === 3 ? "Вне геозоны объекта" : null,
          },
        });
      }
    }

    // Demo payments.
    for (const w of workers) {
      await prisma.payment.createMany({
        data: [
          { userId: w.id, type: "SALARY", amount: 24000, note: "За прошлую неделю", createdById: manager.id },
          { userId: w.id, type: "ADVANCE", amount: 8000, note: "Аванс", createdById: manager.id },
        ],
      });
    }
  }

  // Demo tasks with checklists.
  const taskCount = await prisma.task.count();
  if (taskCount === 0) {
    await prisma.task.create({
      data: {
        title: "Подготовить площадку корпуса 3",
        description: "Очистить территорию и разметить зоны.",
        siteId: sites[0]!.id,
        assigneeId: workers[0]!.id,
        status: "IN_PROGRESS",
        checklist: {
          create: [
            { text: "Вывезти строительный мусор", done: true },
            { text: "Разметить зону складирования" },
            { text: "Установить ограждение" },
          ],
        },
      },
    });
    await prisma.task.create({
      data: {
        title: "Электромонтаж 2 этаж",
        description: "Проложить кабельные трассы.",
        siteId: sites[1]!.id,
        assigneeId: workers[1]!.id,
        status: "TODO",
        checklist: { create: [{ text: "Закупить кабель" }, { text: "Штробление стен" }] },
      },
    });
  }

  // Admin comments.
  const worker0 = workers[0]!;
  const hasComment = await prisma.adminComment.findFirst({
    where: { userId: worker0.id },
  });
  if (!hasComment) {
    await prisma.adminComment.create({
      data: {
        userId: worker0.id,
        authorId: manager.id,
        text: "Ответственный, выходит вовремя. Рекомендую к повышению ставки.",
      },
    });
  }

  console.log(`Seed complete: ${users.length} users, ${sites.length} sites.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
