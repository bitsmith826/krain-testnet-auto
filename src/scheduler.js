import cron from "node-cron";
import { getConfig } from "./config.js";
import { runDailyQuest } from "./krainClient.js";

const mode = (process.argv[2] || "daily").toLowerCase();
const cfg = getConfig({ requirePrivateKey: true });

const cronExpr = mode === "weekly" ? cfg.weeklyCron : cfg.dailyCron;

if (!cron.validate(cronExpr)) {
  console.error(`[ERROR] Cron expression tidak valid: "${cronExpr}"`);
  process.exit(1);
}

let isRunning = false;

async function safeRun() {
  if (isRunning) {
    console.log("[SKIP] Run sebelumnya masih berjalan.");
    return;
  }
  isRunning = true;
  try {
    await runDailyQuest();
  } catch (err) {
    console.error("[ERROR] Quest run gagal:", err.message || err);
  } finally {
    isRunning = false;
  }
}

console.log(`=== KRAIN Testnet Scheduler (${mode.toUpperCase()}) ===`);
console.log(`Cron schedule : ${cronExpr}`);
console.log("Menjalankan eksekusi pertama sekarang...\n");

await safeRun();

cron.schedule(cronExpr, () => {
  console.log(`\n[CRON] Triggered at ${new Date().toISOString()}`);
  safeRun();
});

console.log(`\nScheduler aktif (${mode}). Tekan Ctrl+C untuk berhenti.`);
