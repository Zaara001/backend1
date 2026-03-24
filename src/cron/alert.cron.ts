import cron from "node-cron";
import {
  runDailyAlertChecks,
  generateMonthlyReportAlert,
} from "../services/alert.service.js";

export const startAlertCronJobs = () => {
  // Every day at 6 PM
  cron.schedule("0 18 * * *", async () => {
    console.log("⏰ [CRON] Daily alert check triggered");
    await runDailyAlertChecks();
  });

  // 1st of every month at midnight
  cron.schedule("0 0 1 * *", async () => {
    console.log("⏰ [CRON] Monthly report alert triggered");
    await generateMonthlyReportAlert();
  });

  console.log("✅ Alert cron jobs scheduled.");
};
