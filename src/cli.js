import {
  checkStatus,
  claimFaucet,
  distributeGas,
  sendTransaction,
  deployTestContract,
  runDailyQuest,
} from "./krainClient.js";
import { runWebQuests } from "./webQuests.js";

const cmd = process.argv[2] || "status";

async function main() {
  switch (cmd) {
    case "status":
      await checkStatus();
      break;
    case "faucet":
      await claimFaucet();
      break;
    case "distribute":
      await distributeGas();
      break;
    case "send":
      await sendTransaction();
      break;
    case "deploy":
      await deployTestContract();
      break;
    case "web": {
      const indices = process.argv.slice(3).map(Number).filter(Boolean);
      await runWebQuests(indices);
      break;
    }
    case "run-once":
      await runDailyQuest();
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      console.error("Usage: node src/cli.js <status|faucet|send|deploy|web|run-once>");
      process.exit(1);
  }
}

main().catch((err) => {
  console.error("\n[ERROR]", err.message || err);
  process.exit(1);
});
