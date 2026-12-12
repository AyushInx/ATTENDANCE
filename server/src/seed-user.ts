import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = 'rbpswar1976@gmail.com';
  const name = 'Swarnim';
  const password = 'Swaru@123';

  console.log(`Setting up user ${email}...`);

  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(password, salt);

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      name,
      passwordHash,
    },
    update: {
      name,
      passwordHash,
    },
  });

  console.log(`User created/updated with ID: ${user.id}`);

  // Build the timetable payload matching client schema and guidelines:
  // Subjects:
  // 1: Medicine ("Med", room: "Pharmac Lec Hal", lecture)
  // 2: Pharmacology ("Pharmac", room: "Pharmac Lec Hal", lecture)
  // 3: OBGY ("OBGY", room: "Physiology Lec Hall", lecture)
  // 4: Surgery ("Surgery", room: "Physiology Lec Hall", lecture)
  // 5: Community Medicine ("CM", room: "Pharmac Lec Hal", lecture)
  // 6: Microbiology ("Micro", room: "Microbiology Lee Hall", lecture)
  // 7: Pathology ("Patho", room: "Patho Lec Hall", lecture)
  // 8: Clinical Postings ("Clinical Postings", room: "", tutorial)
  // 9: Micro Practical ("Micro Practical", room: "", lab)
  // 10: Pharma Practical ("Pharma Practical", room: "", lab)
  // 11: FMT Practical ("FMT Practical", room: "", lab)

  const subjects = [
    {
      id: 1,
      name: 'Medicine',
      color: '#8BB8E0',
      colorTint: '#DDEEF7',
      teacher: '',
      room: 'Pharmac Lec Hal',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 2,
      name: 'Pharmacology',
      color: '#B79CED',
      colorTint: '#EDE6FB',
      teacher: '',
      room: 'Pharmac Lec Hal',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 3,
      name: 'OBGY',
      color: '#E8A0B4',
      colorTint: '#FBE4EC',
      teacher: '',
      room: 'Physiology Lec Hall',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 4,
      name: 'Surgery',
      color: '#F0B88A',
      colorTint: '#FBE9D8',
      teacher: '',
      room: 'Physiology Lec Hall',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 5,
      name: 'Community Medicine',
      color: '#8ECFAA',
      colorTint: '#DDF3E6',
      teacher: '',
      room: 'Pharmac Lec Hal',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 6,
      name: 'Microbiology',
      color: '#D4A5D0',
      colorTint: '#F5E8F4',
      teacher: '',
      room: 'Microbiology Lee Hall',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 7,
      name: 'Pathology',
      color: '#E8D57E',
      colorTint: '#FBF4D6',
      teacher: '',
      room: 'Patho Lec Hall',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 8,
      name: 'Clinical Postings',
      color: '#B5ABCA',
      colorTint: '#E9E4F2',
      teacher: '',
      room: '',
      target: 75,
      type: 'tutorial',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 9,
      name: 'Micro Practical',
      color: '#9AD3B0',
      colorTint: '#E5F6EC',
      teacher: '',
      room: '',
      target: 75,
      type: 'lab',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 10,
      name: 'Pharma Practical',
      color: '#C4A5F5',
      colorTint: '#F2EBFC',
      teacher: '',
      room: '',
      target: 75,
      type: 'lab',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
    {
      id: 11,
      name: 'FMT Practical',
      color: '#F4A9A8',
      colorTint: '#FDECEC',
      teacher: '',
      room: '',
      target: 75,
      type: 'lab',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-11-30',
    },
  ];

  // Weekdays: Monday=1, Tuesday=2, Wednesday=3, Thursday=4, Friday=5
  const classSlots = [
    // ── MONDAY (1) ──
    { id: 1, subjectId: 1, weekday: 1, startTime: '08:00', endTime: '09:00' }, // Med (4)
    { id: 2, subjectId: 8, weekday: 1, startTime: '09:00', endTime: '12:00' }, // Clinical postings
    { id: 3, subjectId: 6, weekday: 1, startTime: '12:00', endTime: '13:00' }, // Micro (3)
    { id: 4, subjectId: 7, weekday: 1, startTime: '14:00', endTime: '15:00' }, // Patho (4)
    { id: 5, subjectId: 9, weekday: 1, startTime: '15:00', endTime: '17:00' }, // Micro Practical (3-5pm)

    // ── TUESDAY (2) ──
    { id: 6, subjectId: 2, weekday: 2, startTime: '08:00', endTime: '09:00' }, // Pharmac (4)
    { id: 7, subjectId: 8, weekday: 2, startTime: '09:00', endTime: '12:00' }, // Clinical postings
    { id: 8, subjectId: 6, weekday: 2, startTime: '12:00', endTime: '13:00' }, // Micro (3)
    { id: 9, subjectId: 5, weekday: 2, startTime: '14:00', endTime: '15:00' }, // CM (4)
    { id: 10, subjectId: 9, weekday: 2, startTime: '15:00', endTime: '17:00' }, // Micro Practical (3-5pm)

    // ── WEDNESDAY (3) ──
    { id: 11, subjectId: 3, weekday: 3, startTime: '08:00', endTime: '09:00' }, // OBGY (2)
    { id: 12, subjectId: 8, weekday: 3, startTime: '09:00', endTime: '12:00' }, // Clinical postings
    { id: 13, subjectId: 7, weekday: 3, startTime: '12:00', endTime: '13:00' }, // Patho (4)
    { id: 14, subjectId: 6, weekday: 3, startTime: '14:00', endTime: '15:00' }, // Micro (3)
    { id: 15, subjectId: 10, weekday: 3, startTime: '15:00', endTime: '17:00' }, // Pharma Practical (3-5pm)

    // ── THURSDAY (4) ──
    { id: 16, subjectId: 4, weekday: 4, startTime: '08:00', endTime: '09:00' }, // Surgery (2)
    { id: 17, subjectId: 8, weekday: 4, startTime: '09:00', endTime: '12:00' }, // Clinical postings
    { id: 18, subjectId: 7, weekday: 4, startTime: '12:00', endTime: '13:00' }, // Patho (4)
    { id: 19, subjectId: 6, weekday: 4, startTime: '14:00', endTime: '15:00' }, // Micro (3)
    { id: 20, subjectId: 11, weekday: 4, startTime: '15:00', endTime: '17:00' }, // FMT Practical (3-5pm)

    // ── FRIDAY (5) ──
    { id: 21, subjectId: 2, weekday: 5, startTime: '08:00', endTime: '09:00' }, // Pharmac (4)
    { id: 22, subjectId: 8, weekday: 5, startTime: '09:00', endTime: '12:00' }, // Clinical postings
    { id: 23, subjectId: 7, weekday: 5, startTime: '12:00', endTime: '13:00' }, // Patho (4)
    { id: 24, subjectId: 7, weekday: 5, startTime: '14:00', endTime: '15:00' }, // Patho (4)
    { id: 25, subjectId: 2, weekday: 5, startTime: '15:00', endTime: '16:00' }, // Pharmac (4)
    { id: 26, subjectId: 2, weekday: 5, startTime: '16:00', endTime: '17:00' }, // Pharmac (4)
  ];

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    subjects,
    classSlots,
    attendanceRecords: [],
    holidays: [],
  };

  await prisma.userData.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      payload,
    },
    update: {
      payload,
    },
  });

  console.log('Seeded timetable successfully for user', user.email);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
