import cron from "node-cron";
import { prisma } from "../config/prisma.js";
import { AttendanceStatus } from "@prisma/client";
import { isNonWorkingDay } from "../config/holidays.js";

// ─── Utility: Get today's midnight in IST expressed as UTC ───────────────────
const getISTMidnight = (): Date => {
  const now = new Date();
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  istNow.setUTCHours(0, 0, 0, 0);
  return new Date(istNow.getTime() - IST_OFFSET_MS);
};

// ─── Main CRON Job ────────────────────────────────────────────────────────────
// Runs at 12:00 AM IST (midnight) every day
// - Employees with checkIn but no checkOut → auto checkout = checkIn + 9 hours
// - Employees with no attendance record at all → marked ABSENT
// - Employees with a record but no checkIn → marked ABSENT
// - Weekends (Sat/Sun) and holidays → skipped entirely, no absent records created
export const startAttendanceCron = () => {
  cron.schedule(
    "0 0 * * *", // 12:00 AM IST (midnight)
    async () => {
      console.log("⏳ Running attendance CRON (12:00 AM IST)...");

      try {
        // "Today" here means the day that just ended (yesterday from midnight's perspective)
        // We go back 1ms to target the previous calendar day
        const now = new Date();
        const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
        const istNow = new Date(now.getTime() + IST_OFFSET_MS);

        // Build the date for the day that just ended
        const targetISTDay = new Date(istNow);
        targetISTDay.setUTCDate(targetISTDay.getUTCDate() - 1); // previous day in IST
        targetISTDay.setUTCHours(0, 0, 0, 0);
        const todayStart = new Date(targetISTDay.getTime() - IST_OFFSET_MS);
        const todayEnd = new Date(
          todayStart.getTime() + 24 * 60 * 60 * 1000 - 1,
        );

        // ── Skip weekends and holidays ──────────────────────────────────────
        // Build YYYY-MM-DD string in IST for the target day
        const targetDateStr = `${targetISTDay.getUTCFullYear()}-${String(targetISTDay.getUTCMonth() + 1).padStart(2, "0")}-${String(targetISTDay.getUTCDate()).padStart(2, "0")}`;

        if (isNonWorkingDay(targetDateStr)) {
          console.log(
            `⏭️  Skipping CRON for ${targetDateStr} — it is a non-working day (weekend or holiday). No absent records created.`,
          );
          return;
        }
        // ────────────────────────────────────────────────────────────────────

        // 1️⃣ Get all active users
        const users = await prisma.user.findMany({
          where: { status: "ACTIVE" },
          select: { id: true },
        });

        if (users.length === 0) {
          console.log("ℹ️ No active users found.");
          return;
        }

        // 2️⃣ Get attendance records for the target day
        const attendanceToday = await prisma.attendance.findMany({
          where: {
            date: {
              gte: todayStart,
              lte: todayEnd,
            },
          },
        });

        console.log(`📋 Attendance records found: ${attendanceToday.length}`);

        const attendanceMap = new Map(
          attendanceToday.map((a) => [a.userId, a]),
        );

        const absentUserIds: string[] = [];
        const updateToAbsentIds: string[] = [];
        const autoCloseRecords: { id: string; checkIn: Date }[] = [];

        for (const user of users) {
          const record = attendanceMap.get(user.id);

          if (!record) {
            // No record at all → ABSENT
            absentUserIds.push(user.id);
          } else if (!record.checkIn) {
            // Record exists but no checkIn → ABSENT
            updateToAbsentIds.push(record.id);
          } else if (record.checkIn && !record.checkOut) {
            // Has checkIn but no checkOut → auto close at checkIn + 9h
            if (!record.isAutoClosed) {
              autoCloseRecords.push({ id: record.id, checkIn: record.checkIn });
            }
          }
          // checkOut already present → leave untouched
        }

        // 3️⃣ Create ABSENT records for users with no attendance
        if (absentUserIds.length > 0) {
          await prisma.attendance.createMany({
            data: absentUserIds.map((userId) => ({
              userId,
              date: todayStart,
              status: AttendanceStatus.ABSENT,
            })),
            skipDuplicates: true,
          });
          console.log(`📌 Marked ${absentUserIds.length} users as ABSENT.`);
        }

        // 4️⃣ Update records with no checkIn to ABSENT
        if (updateToAbsentIds.length > 0) {
          await prisma.attendance.updateMany({
            where: { id: { in: updateToAbsentIds } },
            data: { status: AttendanceStatus.ABSENT },
          });
          console.log(
            `📌 Updated ${updateToAbsentIds.length} no-checkIn records to ABSENT.`,
          );
        }

        // 5️⃣ Auto-close open check-ins: checkOut = checkIn + 9 hours
        if (autoCloseRecords.length > 0) {
          await Promise.all(
            autoCloseRecords.map(({ id, checkIn }) => {
              const checkInTime = new Date(checkIn);
              const autoCheckoutTime = new Date(
                checkInTime.getTime() + 9 * 60 * 60 * 1000, // checkIn + 9 hours exactly
              );
              const workingHours = 9; // always exactly 9h since checkout = checkIn + 9h

              return prisma.attendance.update({
                where: { id },
                data: {
                  checkOut: autoCheckoutTime,
                  workingHours,
                  status: AttendanceStatus.PRESENT,
                  isAutoClosed: true,
                },
              });
            }),
          );
          console.log(
            `🔒 Auto-closed ${autoCloseRecords.length} records (checkIn + 9h each).`,
          );
        }

        // 6️⃣ Apply APPROVED future requests whose date has now arrived
        // When admin approves a future request, attendance is NOT created immediately.
        // On midnight of that date, this step creates the PRESENT record.
        const approvedFutureRequests = await prisma.attendanceRequest.findMany({
          where: {
            status: "APPROVED",
            date: { gte: todayStart, lte: todayEnd },
          },
        });

        if (approvedFutureRequests.length > 0) {
          await Promise.all(
            approvedFutureRequests.map((req) =>
              prisma.attendance.upsert({
                where: {
                  userId_date: { userId: req.userId, date: req.date },
                },
                update: {
                  status: AttendanceStatus.PRESENT,
                  workingHours: 9,
                },
                create: {
                  userId: req.userId,
                  date: req.date,
                  status: AttendanceStatus.PRESENT,
                  workingHours: 9,
                },
              }),
            ),
          );
          console.log(
            `✅ Applied ${approvedFutureRequests.length} pre-approved attendance request(s) for today.`,
          );
        }

        console.log("✅ Attendance CRON finished successfully.");
      } catch (error) {
        console.error("❌ CRON ERROR:", error);
      }
    },
    {
      timezone: "Asia/Kolkata",
    },
  );

  console.log("🚀 Attendance CRON scheduled at 12:00 AM IST (midnight) daily.");
};
