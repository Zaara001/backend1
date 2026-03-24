import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";

import authRoutes from "./routes/auth.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import userRoutes from "./routes/user.routes.js";
import holidayRoutes from "./routes/holiday.routes.js";

import { startAttendanceCron } from "./cron/attendance.cron.js";
import { prisma } from "./config/prisma.js";
import { isNonWorkingDay } from "./config/holidays.js";

dotenv.config();

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  }),
);

app.use(express.json());
app.use(cookieParser());

startAttendanceCron();

// ── Startup recovery: apply any APPROVED requests missed while server was down
(async () => {
  try {
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    const todayUTC = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
    );

    const missedRequests = await prisma.attendanceRequest.findMany({
      where: { status: "APPROVED", date: { lte: todayUTC } },
    });

    let recovered = 0;
    for (const req of missedRequests) {
      const dateStr = req.date.toISOString().split("T")[0];
      if (isNonWorkingDay(dateStr)) continue;
      await prisma.attendance.upsert({
        where: { userId_date: { userId: req.userId, date: req.date } },
        update: { status: "PRESENT", workingHours: 9 },
        create: {
          userId: req.userId,
          date: req.date,
          status: "PRESENT",
          workingHours: 9,
        },
      });
      recovered++;
    }

    if (recovered > 0)
      console.log(
        "✅ Startup recovery: applied " +
          recovered +
          " missed approved request(s).",
      );
  } catch (err) {
    console.error("❌ Startup recovery error:", err);
  }
})();

app.use("/api/auth", authRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/user", userRoutes);
app.use("/api/holidays", holidayRoutes);

app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error("🔥 Error:", err.message);
  res.status(500).json({ success: false, message: "Internal Server Error" });
});

const PORT = Number(process.env.PORT) || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});
