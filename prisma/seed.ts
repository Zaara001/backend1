import {
  PrismaClient,
  AttendanceStatus,
  Status,
  BranchLocation,
} from "@prisma/client";

// Inline holiday list — same as src/config/holidays.ts
const HOLIDAYS: Record<string, string> = {
  "2026-03-19": "Yugadi",
  "2026-04-14": "Sri Ramanavami / Ambedkar Jayanthi",
  "2026-05-01": "May Day / Labour Day",
  "2026-08-26": "Ganesh Chaturthi",
  "2026-10-02": "Gandhi Jayanthi",
  "2026-10-20": "Mahanavami / Ayudha Pooja",
  "2026-10-21": "Vijayadashami",
  "2026-12-25": "Christmas",
};
const isHoliday = (dateStr: string): boolean => dateStr in HOLIDAYS;

const prisma = new PrismaClient();

// ── Sample designations per department ──
const designationMap: Record<string, string[]> = {
  HR: ["HR Manager", "HR Executive", "Recruiter", "Payroll Specialist"],
  Development: [
    "Software Engineer",
    "Senior Developer",
    "Tech Lead",
    "Frontend Developer",
    "Backend Developer",
  ],
  Sales: ["Sales Executive", "Account Manager", "Business Development Manager"],
  Marketing: [
    "Marketing Executive",
    "Content Strategist",
    "SEO Specialist",
    "Brand Manager",
  ],
  Finance: ["Finance Analyst", "Accountant", "Finance Manager", "Auditor"],
  Support: [
    "Support Engineer",
    "Customer Success Manager",
    "Technical Support Analyst",
  ],
  Operations: ["Operations Manager", "Operations Analyst", "Process Engineer"],
};

async function main() {
  console.log("🌱 Seeding started...");

  const departmentNames = [
    "HR",
    "Development",
    "Sales",
    "Marketing",
    "Finance",
    "Support",
    "Operations",
  ];

  const departments: any[] = [];

  for (const name of departmentNames) {
    const dept = await prisma.department.create({ data: { name } });
    departments.push(dept);
  }

  console.log("✅ Departments created");

  const hrDept = departments.find((d) => d.name === "HR");

  // ── Real employees from the biometric Excel (Daily Performance Report) ──
  const realEmployees = [
    { employeeId: "0013", name: "Mohammed Shan M" },
    { employeeId: "0016", name: "Karthik M K" },
    { employeeId: "0027", name: "Adharsh M P" },
    { employeeId: "0029", name: "Vaisakh R" },
    { employeeId: "0032", name: "Vivek V T" },
    { employeeId: "0043", name: "C K Shibudas" },
    { employeeId: "0073", name: "Nikhila M P" },
    { employeeId: "E001", name: "Rakesh Mishra" },
    { employeeId: "E002", name: "Shreya Mishra" },
    { employeeId: "E006", name: "Jomin Thomas N J" },
    { employeeId: "E008", name: "Tijo Thomas" },
    { employeeId: "E014", name: "Keshavamurthy" },
    { employeeId: "E018", name: "Tejas A R" },
    { employeeId: "E021", name: "Kaki Sai Nikhil Goud" },
    { employeeId: "E022", name: "Dinu Wilson" },
    { employeeId: "E024", name: "Hari Prasath G" },
    { employeeId: "E031", name: "Premlal A S" },
    { employeeId: "E041", name: "John A R" },
    { employeeId: "E044", name: "Rakshan Chandrashekhar G" },
    { employeeId: "E045", name: "Umesh Kumar Maurya" },
    { employeeId: "E046", name: "Mohan Krishna" },
    { employeeId: "E047", name: "Sandesh Gopalkrishna Nalini" },
    { employeeId: "E049", name: "Priyanka U R" },
    { employeeId: "E051", name: "Manojikumar SM" },
    { employeeId: "E052", name: "Rahul Reghunath" },
    { employeeId: "E055", name: "Jayakrishnan K" },
    { employeeId: "E056", name: "Aparna Issac" },
    { employeeId: "E058", name: "Jaysheel Shanker Diggi" },
    { employeeId: "E059", name: "Akash S Nair" },
    { employeeId: "E061", name: "Deepak A" },
    { employeeId: "E063", name: "Ann Elizabeth Babu" },
    { employeeId: "E067", name: "Ravi Patgar" },
    { employeeId: "E069", name: "Valavala Raghu" },
    { employeeId: "E071", name: "Saurabh Bhaskar" },
    { employeeId: "E072", name: "Yugan Raj J" },
    { employeeId: "E074", name: "Shailendra Kumar Gupta" },
    { employeeId: "E076", name: "D Suresh Kumar" },
    { employeeId: "E079", name: "Shamrose Xavier" },
    { employeeId: "E081", name: "Manoj C" },
    { employeeId: "E083", name: "Preeti MU" },
    { employeeId: "E084", name: "Asif khan" },
    { employeeId: "E085", name: "Arjun Dalal" },
    { employeeId: "E086", name: "Nivethetha E" },
  ];

  const usersData: any[] = [];

  // ── 2 admin users ──
  for (let i = 1; i <= 2; i++) {
    usersData.push({
      employeeId: `ADMIN00${i}`,
      name: `HR Admin ${i}`,
      email: `admin${i}@company.com`,
      status: Status.ACTIVE,
      departmentId: hrDept.id,
      lastLogin: new Date(),
      designation: "HR Manager",
      joinedDate: new Date(Date.UTC(2023, 0, 15)),
      fingerprintRegistered: true,
      location: BranchLocation.BANGALORE,
    });
  }

  // ── Real employees ──
  const half = Math.ceil(realEmployees.length / 2);
  for (let idx = 0; idx < realEmployees.length; idx++) {
    const emp = realEmployees[idx];
    const randomDept =
      departments[Math.floor(Math.random() * departments.length)];
    const deptDesignations = designationMap[randomDept.name] ?? ["Employee"];
    const designation =
      deptDesignations[Math.floor(Math.random() * deptDesignations.length)];
    const joinedDate = new Date(
      Date.UTC(
        2022 + Math.floor(Math.random() * 3),
        Math.floor(Math.random() * 12),
        1 + Math.floor(Math.random() * 28),
      ),
    );

    const location =
      idx < half ? BranchLocation.BANGALORE : BranchLocation.TRIVANDRUM;

    usersData.push({
      employeeId: emp.employeeId,
      name: emp.name,
      email: `${emp.employeeId.toLowerCase()}@company.com`,
      status: Status.ACTIVE,
      departmentId: randomDept.id,
      lastLogin: new Date(
        Date.now() - Math.random() * 30 * 24 * 60 * 60 * 1000,
      ),
      designation,
      joinedDate,
      fingerprintRegistered: Math.random() < 0.7,
      location,
    });
  }

  await prisma.user.createMany({ data: usersData });
  console.log(
    `✅ ${usersData.length} Users created (2 admins + ${realEmployees.length} real employees)`,
  );

  const users = await prisma.user.findMany();
  const attendanceData = [];

  const now = new Date();

  const today = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
  );

  const startDate = new Date(
    Date.UTC(now.getFullYear(), now.getMonth() - 4, now.getDate()),
  );

  for (const user of users) {
    let currentDate = new Date(startDate);

    while (currentDate < today) {
      const date = new Date(
        Date.UTC(
          currentDate.getUTCFullYear(),
          currentDate.getUTCMonth(),
          currentDate.getUTCDate(),
        ),
      );

      const day = date.getUTCDay();

      // Skip weekends
      if (day === 0 || day === 6) {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        continue;
      }

      // Skip public holidays
      const dateStr = date.toISOString().split("T")[0];
      if (isHoliday(dateStr)) {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        continue;
      }

      // Skip today
      const isToday =
        date.getUTCFullYear() === today.getUTCFullYear() &&
        date.getUTCMonth() === today.getUTCMonth() &&
        date.getUTCDate() === today.getUTCDate();
      if (isToday) {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        continue;
      }

      // Find last working day (skip weekends + holidays) — always seed as PRESENT
      const yesterday = new Date(today);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      while (
        yesterday.getUTCDay() === 0 ||
        yesterday.getUTCDay() === 6 ||
        isHoliday(yesterday.toISOString().split("T")[0])
      ) {
        yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      }
      const isYesterday = date.getTime() === yesterday.getTime();

      let status: AttendanceStatus;
      let checkIn: Date | null = null;
      let checkOut: Date | null = null;
      let workingHours: number | null = null;

      const random = Math.random();

      if (isYesterday) {
        // Last working day — always PRESENT to avoid false absent notifications on first login
        status = AttendanceStatus.PRESENT;
        const arrivalMinuteIST = 8 * 60 + 30 + Math.floor(Math.random() * 60);
        checkIn = new Date(
          date.getTime() + (arrivalMinuteIST - 330) * 60 * 1000,
        );
        const hoursWorked = 9 + Math.random() * 0.25;
        checkOut = new Date(checkIn.getTime() + hoursWorked * 60 * 60 * 1000);
        workingHours = Number(
          ((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60)).toFixed(
            2,
          ),
        );
      } else if (random < 0.05) {
        // 5% — Absent
        status = AttendanceStatus.ABSENT;
      } else if (random < 0.2) {
        // 15% — Short day
        status = AttendanceStatus.PRESENT;
        const arrivalMinuteIST = 8 * 60 + Math.floor(Math.random() * 90);
        checkIn = new Date(
          date.getTime() + (arrivalMinuteIST - 330) * 60 * 1000,
        );
        const hoursWorked = 7.5 + Math.random() * 1.4;
        checkOut = new Date(checkIn.getTime() + hoursWorked * 60 * 60 * 1000);
        workingHours = Number(
          ((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60)).toFixed(
            2,
          ),
        );
      } else {
        // 80% — Full day
        status = AttendanceStatus.PRESENT;
        const arrivalMinuteIST = 8 * 60 + 30 + Math.floor(Math.random() * 60);
        checkIn = new Date(
          date.getTime() + (arrivalMinuteIST - 330) * 60 * 1000,
        );
        const hoursWorked = 9 + Math.random() * 0.25;
        checkOut = new Date(checkIn.getTime() + hoursWorked * 60 * 60 * 1000);
        workingHours = Number(
          ((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60)).toFixed(
            2,
          ),
        );
      }

      attendanceData.push({
        userId: user.id,
        date,
        status,
        checkIn,
        checkOut,
        workingHours,
      });

      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }
  }

  await prisma.attendance.createMany({
    data: attendanceData,
    skipDuplicates: true,
  });
  console.log("✅ Attendance created");

  console.log("\n🔑 ADMIN LOGIN:");
  console.log("Email: admin1@company.com | Password: Admin@123");
  console.log("Email: admin2@company.com | Password: Admin@123");
  console.log("\n🎉 Seeding completed!");
}

// ── Seed AlertSetting and ThresholdConfig ──
await prisma.alertSetting.deleteMany();
await prisma.thresholdConfig.deleteMany();

await prisma.alertSetting.create({
  data: {
    deptBelowThresholdEnabled: true,
    employeeAbsentEnabled: true,
    newUserEnabled: true,
    monthlyReportEnabled: true,
  },
});

await prisma.thresholdConfig.create({
  data: {
    minAttendanceRate: 99,
    weeklyHoursTarget: 45,
    consecutiveAbsenceDays: 1,
    minDailyHours: 9,
  },
});

console.log("✅ AlertSetting and ThresholdConfig seeded");

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
