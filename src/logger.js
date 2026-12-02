const useColor = process.stdout.isTTY !== false && !process.env.NO_COLOR;

const code = (c) => (useColor ? `\x1b[${c}m` : "");
const RESET = code(0);

export const c = {
  bold: (s) => `${code(1)}${s}${RESET}`,
  dim: (s) => `${code(2)}${s}${RESET}`,
  red: (s) => `${code(31)}${s}${RESET}`,
  green: (s) => `${code(32)}${s}${RESET}`,
  yellow: (s) => `${code(33)}${s}${RESET}`,
  blue: (s) => `${code(34)}${s}${RESET}`,
  magenta: (s) => `${code(35)}${s}${RESET}`,
  cyan: (s) => `${code(36)}${s}${RESET}`,
  white: (s) => `${code(37)}${s}${RESET}`,
};

export function header(title) {
  const line = "─".repeat(62);
  console.log(`\n${c.cyan(line)}`);
  console.log(`  ${c.bold(c.cyan(title))}`);
  console.log(`${c.cyan(line)}`);
}

export function kv(label, value, width = 14) {
  console.log(`  ${c.dim(label.padEnd(width))} : ${value}`);
}

export function shortAddr(addr) {
  if (!addr || addr.length < 12) return addr || "-";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function shortHash(hash) {
  if (!hash || hash.length < 16) return hash || "-";
  return `${hash.slice(0, 10)}...${hash.slice(-6)}`;
}

export function estDays(balanceEth, costPerRun = 0.000294) {
  const bal = Number(balanceEth);
  if (!Number.isFinite(bal) || bal <= 0) return 0;
  return Math.floor(bal / costPerRun);
}
