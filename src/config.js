import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { ethers } from "ethers";

dotenv.config();

export const NETWORK = {
  name: "KRAIN Testnet",
  chainId: Number.isInteger(Number(process.env.CHAIN_ID || 412346)) && Number(process.env.CHAIN_ID || 412346) > 0
    ? Number(process.env.CHAIN_ID || 412346)
    : (() => { throw new Error("CHAIN_ID di .env harus berupa angka bulat positif."); })(),
  rpcUrl: (process.env.RPC_URL || "https://testnet-rpc.krain.ai").trim(),
  explorerUrl: (process.env.EXPLORER_URL || "https://testnet-explorer.krain.ai").trim(),
  faucetUrl: "https://testnet-faucet.krain.ai/",
};

function parseKeyOrMnemonic(raw) {
  const line = raw.trim();
  if (!line || line.startsWith("#") || line.includes("YOUR_PRIVATE_KEY_HERE")) {
    return null;
  }

  // Mnemonic phrase (12 / 15 / 18 / 21 / 24 words)
  const words = line.split(/\s+/);
  if (words.length >= 12) {
    return ethers.Wallet.fromPhrase(words.join(" ")).privateKey;
  }

  // Hex private key
  const hex = line.startsWith("0x") ? line : `0x${line}`;
  if (/^0x[0-9a-fA-F]{64}$/.test(hex)) {
    return hex;
  }

  throw new Error(`Format baris di pkey.txt tidak dikenali: "${line.slice(0, 12)}..."`);
}

function loadKeysFromFile(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) return [];
  const lines = fs.readFileSync(resolved, "utf8").split(/\r?\n/);
  const keys = [];
  for (const line of lines) {
    const parsed = parseKeyOrMnemonic(line);
    if (parsed) keys.push(parsed);
  }
  return keys;
}

export function getConfig({ requirePrivateKey = true } = {}) {
  const pkeyFile = (process.env.PKEY_FILE || "pkey.txt").trim();
  let privateKeys = loadKeysFromFile(pkeyFile);

  if (privateKeys.length === 0) {
    const multiRaw = (process.env.PRIVATE_KEYS || "")
      .split(/[,\s]+/)
      .map(parseKeyOrMnemonic)
      .filter(Boolean);
    const single = parseKeyOrMnemonic(process.env.PRIVATE_KEY || "");
    privateKeys = multiRaw.length > 0 ? multiRaw : single ? [single] : [];
  }

  // Deduplicate while preserving order
  privateKeys = [...new Set(privateKeys.map((k) => k.toLowerCase()))];

  if (requirePrivateKey && privateKeys.length === 0) {
    throw new Error(
      `Tidak ada wallet ditemukan di ${pkeyFile}. Isi 1 private key atau mnemonic per baris di ${pkeyFile}.`
    );
  }

  const sendAmountEth = (process.env.SEND_AMOUNT_ETH || "0.0001").trim();
  try {
    const parsed = ethers.parseEther(sendAmountEth);
    if (parsed <= 0n) throw new Error("harus > 0");
  } catch {
    throw new Error(`SEND_AMOUNT_ETH tidak valid: "${sendAmountEth}"`);
  }

  return {
    network: NETWORK,
    pkeyFile,
    privateKeys,
    privateKey: privateKeys[0] || null,
    targetAddress: (process.env.TARGET_ADDRESS || "").trim() || null,
    sendAmountEth,
    dailyCron: (process.env.DAILY_CRON || "0 9 * * *").trim(),
    weeklyCron: (process.env.WEEKLY_CRON || "0 9 * * 1").trim(),
  };
}
