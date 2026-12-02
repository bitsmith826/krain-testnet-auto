import fs from "fs";
import path from "path";
import { ethers } from "ethers";
import { getConfig } from "./config.js";
import { compileTestContract } from "./compiler.js";
import { c, header, kv, shortAddr, shortHash, estDays } from "./logger.js";

const HISTORY_FILE = path.resolve("logs/history.json");

export function createProvider(network) {
  const staticNet = ethers.Network.from({
    name: network.name,
    chainId: network.chainId,
  });
  return new ethers.JsonRpcProvider(network.rpcUrl, staticNet, {
    staticNetwork: staticNet,
  });
}

function appendHistory(entry) {
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
  let history = [];
  if (fs.existsSync(HISTORY_FILE)) {
    try {
      history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
    } catch {
      history = [];
    }
  }
  history.push(entry);
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
}

function resolveRecipient(walletAddress, configuredTarget) {
  if (configuredTarget) {
    if (!ethers.isAddress(configuredTarget)) {
      throw new Error(`TARGET_ADDRESS tidak valid: ${configuredTarget}`);
    }
    if (configuredTarget.toLowerCase() === walletAddress.toLowerCase()) {
      console.warn(
        c.yellow("  [!] TARGET_ADDRESS sama dengan alamat pengirim; quest meminta alamat lain.")
      );
    }
    return configuredTarget;
  }
  return ethers.Wallet.createRandom().address;
}

export async function checkStatus() {
  const cfg = getConfig({ requirePrivateKey: false });
  const provider = createProvider(cfg.network);

  const [net, blockNumber, feeData] = await Promise.all([
    provider.getNetwork(),
    provider.getBlockNumber(),
    provider.getFeeData(),
  ]);

  header("KRAIN TESTNET — NETWORK STATUS");
  kv("RPC URL", c.cyan(cfg.network.rpcUrl));
  kv("Chain ID", `${c.bold(net.chainId.toString())} ${c.dim(`(0x${net.chainId.toString(16)})`)}`);
  kv("Block", c.green(`#${blockNumber}`));
  kv(
    "Gas Price",
    feeData.gasPrice ? `${ethers.formatUnits(feeData.gasPrice, "gwei")} gwei` : "N/A"
  );

  if (cfg.privateKeys.length === 0) {
    console.log(`\n  ${c.yellow("[!] Belum ada wallet di pkey.txt")}\n`);
    return { blockNumber, chainId: Number(net.chainId), wallets: [] };
  }

  header(`WALLETS (${cfg.privateKeys.length})`);
  const wallets = [];
  for (let i = 0; i < cfg.privateKeys.length; i++) {
    const wallet = new ethers.Wallet(cfg.privateKeys[i], provider);
    const [balanceWei, nonce] = await Promise.all([
      provider.getBalance(wallet.address),
      provider.getTransactionCount(wallet.address),
    ]);
    const balanceEth = ethers.formatEther(balanceWei);
    const days = estDays(balanceEth);
    const balStr = Number(balanceEth).toFixed(6).padStart(10);
    const balColored =
      balanceWei === 0n
        ? c.red(`${balStr} ETH`)
        : days < 10
          ? c.yellow(`${balStr} ETH`)
          : c.green(`${balStr} ETH`);

    console.log(
      `  ${c.dim(`[${String(i + 1).padStart(2, "0")}]`)} ${c.bold(wallet.address)}  ${balColored}  ${c.dim("Nonce:")} ${String(nonce).padEnd(3)}  ${c.cyan(`~${days} hari`)}`
    );
    wallets.push({ address: wallet.address, balanceWei, balanceEth, nonce, days });
  }

  if (wallets.every((w) => w.balanceWei === 0n)) {
    console.log(
      `\n  ${c.yellow("[!]")} Semua wallet saldo 0 ETH. Claim faucet di: ${c.cyan(cfg.network.faucetUrl)}`
    );
  }
  console.log("");

  return { blockNumber, chainId: Number(net.chainId), wallets };
}

export async function claimFaucet() {
  const cfg = getConfig({ requirePrivateKey: true });
  const provider = createProvider(cfg.network);

  const configResp = await fetch(`${cfg.network.faucetUrl}config`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!configResp.ok) {
    throw new Error(`Gagal cek /config faucet: HTTP ${configResp.status}`);
  }
  const faucetConfig = await configResp.json();

  if (faucetConfig.captchaEnabled) {
    const addresses = cfg.privateKeys.map(
      (k) => new ethers.Wallet(k, provider).address
    );
    throw new Error(
      `Faucet mengaktifkan hCaptcha (captchaEnabled: true). Claim manual di ${cfg.network.faucetUrl} untuk:\n  - ${addresses.join("\n  - ")}`
    );
  }

  header("KRAIN FAUCET CLAIM");
  const results = [];
  for (let i = 0; i < cfg.privateKeys.length; i++) {
    const wallet = new ethers.Wallet(cfg.privateKeys[i], provider);
    console.log(`  ${c.cyan(`[${i + 1}/${cfg.privateKeys.length}]`)} ${wallet.address}`);
    const resp = await fetch(`${cfg.network.faucetUrl}faucet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: wallet.address }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await resp.json();
    if (!resp.ok) {
      console.error(`    ${c.red("✗")} ${data.error || `HTTP ${resp.status}`}`);
      continue;
    }
    console.log(`    ${c.green("✓")} ${data.amount} -> ${shortAddr(data.to)} (${shortHash(data.txHash)})`);
    appendHistory({
      timestamp: new Date().toISOString(),
      action: "claim_faucet",
      to: data.to,
      amount: data.amount,
      txHash: data.txHash,
    });
    results.push(data);
  }
  return results;
}

async function sendForWallet(wallet, cfg) {
  const balanceWei = await wallet.provider.getBalance(wallet.address);
  const valueWei = ethers.parseEther(cfg.sendAmountEth);

  if (balanceWei <= valueWei) {
    console.log(`    ${c.yellow("• Send   :")} ${c.yellow("SKIP")} (saldo ${ethers.formatEther(balanceWei)} ETH)`);
    return null;
  }

  const to = resolveRecipient(wallet.address, cfg.targetAddress);
  const tx = await wallet.sendTransaction({ to, value: valueWei });
  const receipt = await tx.wait();
  console.log(
    `    ${c.green("✓ Send   :")} ${cfg.sendAmountEth} ETH -> ${shortAddr(to)}  ${c.dim(`#${receipt.blockNumber}`)}  ${c.cyan(shortHash(tx.hash))}`
  );

  appendHistory({
    timestamp: new Date().toISOString(),
    action: "send_transaction",
    from: wallet.address,
    to,
    amountEth: cfg.sendAmountEth,
    txHash: tx.hash,
    blockNumber: receipt.blockNumber,
  });

  return receipt;
}

async function deployForWallet(wallet, cfg) {
  const balanceWei = await wallet.provider.getBalance(wallet.address);
  if (balanceWei === 0n) {
    console.log(`    ${c.yellow("• Deploy :")} ${c.yellow("SKIP")} (saldo 0 ETH)`);
    return null;
  }

  const { abi, bytecode } = compileTestContract();
  const factory = new ethers.ContractFactory(abi, bytecode, wallet);
  const contract = await factory.deploy();
  const deployTx = contract.deploymentTransaction();

  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();
  const receipt = await deployTx.wait();

  console.log(
    `    ${c.green("✓ Deploy :")} ${c.bold(contractAddress)}  ${c.dim(`#${receipt.blockNumber}`)}  ${c.cyan(shortHash(deployTx.hash))}`
  );

  appendHistory({
    timestamp: new Date().toISOString(),
    action: "deploy_contract",
    from: wallet.address,
    contractAddress,
    txHash: deployTx.hash,
    blockNumber: receipt.blockNumber,
  });

  return { contractAddress, txHash: deployTx.hash, blockNumber: receipt.blockNumber };
}

export async function sendTransaction() {
  const cfg = getConfig({ requirePrivateKey: true });
  const provider = createProvider(cfg.network);
  header("KRAIN TESTNET — SEND TRANSACTION");
  const results = [];
  for (let i = 0; i < cfg.privateKeys.length; i++) {
    const wallet = new ethers.Wallet(cfg.privateKeys[i], provider);
    console.log(`\n  ${c.cyan(`[${i + 1}/${cfg.privateKeys.length}]`)} ${c.bold(wallet.address)}`);
    try {
      const r = await sendForWallet(wallet, cfg);
      if (r) results.push(r);
    } catch (err) {
      console.error(`    ${c.red("✗ Error  :")} ${err.message || err}`);
    }
  }
  console.log("");
  return results;
}

export async function deployTestContract() {
  const cfg = getConfig({ requirePrivateKey: true });
  const provider = createProvider(cfg.network);
  compileTestContract();
  header("KRAIN TESTNET — DEPLOY CONTRACT");
  const results = [];
  for (let i = 0; i < cfg.privateKeys.length; i++) {
    const wallet = new ethers.Wallet(cfg.privateKeys[i], provider);
    console.log(`\n  ${c.cyan(`[${i + 1}/${cfg.privateKeys.length}]`)} ${c.bold(wallet.address)}`);
    try {
      const r = await deployForWallet(wallet, cfg);
      if (r) results.push(r);
    } catch (err) {
      console.error(`    ${c.red("✗ Error  :")} ${err.message || err}`);
    }
  }
  console.log("");
  return results;
}

export async function runDailyQuest() {
  const cfg = getConfig({ requirePrivateKey: true });
  const provider = createProvider(cfg.network);
  header(`KRAIN TESTNET QUEST — ${new Date().toLocaleString("id-ID")}`);
  compileTestContract();

  const summary = [];
  for (let i = 0; i < cfg.privateKeys.length; i++) {
    const wallet = new ethers.Wallet(cfg.privateKeys[i], provider);
    console.log(`\n  ${c.cyan(`[${i + 1}/${cfg.privateKeys.length}]`)} ${c.bold(wallet.address)}`);
    let sendOk = false;
    let deployOk = false;
    try {
      const s = await sendForWallet(wallet, cfg);
      sendOk = Boolean(s);
      const d = await deployForWallet(wallet, cfg);
      deployOk = Boolean(d);
    } catch (err) {
      console.error(`    ${c.red("✗ Error  :")} ${err.message || err}`);
    }
    let balEth = "0.000000";
    try {
      const balWei = await provider.getBalance(wallet.address);
      balEth = Number(ethers.formatEther(balWei)).toFixed(6);
    } catch {
      balEth = "N/A";
    }
    summary.push({
      index: i + 1,
      address: wallet.address,
      sendOk,
      deployOk,
      balEth,
      days: balEth === "N/A" ? 0 : estDays(balEth),
    });
  }

  header("RINGKASAN EKSEKUSI");
  for (const row of summary) {
    const sBadge = row.sendOk ? c.green("SEND ✓") : c.red("SEND ✗");
    const dBadge = row.deployOk ? c.green("DEPLOY ✓") : c.red("DEPLOY ✗");
    console.log(
      `  ${c.dim(`[${String(row.index).padStart(2, "0")}]`)} ${shortAddr(row.address)}  ${sBadge}  ${dBadge}  ${c.dim("Sisa:")} ${c.bold(row.balEth)} ETH ${c.cyan(`(~${row.days} hari)`)}`
    );
  }
  console.log("");
}

export async function distributeGas(amountEth = process.env.DISTRIBUTE_AMOUNT_ETH || "0.01") {
  const cfg = getConfig({ requirePrivateKey: true });
  if (cfg.privateKeys.length < 2) {
    console.log(c.yellow("Butuh minimal 2 wallet untuk distribusi gas."));
    return [];
  }

  const provider = createProvider(cfg.network);
  const funder = new ethers.Wallet(cfg.privateKeys[0], provider);
  let targetWei;
  try {
    targetWei = ethers.parseEther(amountEth);
    if (targetWei <= 0n) throw new Error("harus > 0");
  } catch {
    throw new Error(`DISTRIBUTE_AMOUNT_ETH tidak valid: "${amountEth}"`);
  }

  header(`DISTRIBUSI GAS (${amountEth} ETH / WALLET)`);
  kv("Sumber", c.bold(funder.address));

  const results = [];
  for (let i = 1; i < cfg.privateKeys.length; i++) {
    const recipient = new ethers.Wallet(cfg.privateKeys[i], provider);
    const bal = await provider.getBalance(recipient.address);
    if (bal >= targetWei) {
      console.log(
        `  ${c.dim(`[${i + 1}/${cfg.privateKeys.length}]`)} ${shortAddr(recipient.address)}  ${c.yellow("SKIP")} (${ethers.formatEther(bal)} ETH)`
      );
      continue;
    }

    const funderBal = await provider.getBalance(funder.address);
    if (funderBal <= targetWei) {
      throw new Error(`Saldo sumber tidak cukup (${ethers.formatEther(funderBal)} ETH).`);
    }

    const tx = await funder.sendTransaction({ to: recipient.address, value: targetWei });
    const receipt = await tx.wait();
    console.log(
      `  ${c.green("✓")} ${c.dim(`[${i + 1}/${cfg.privateKeys.length}]`)} ${shortAddr(recipient.address)}  +${amountEth} ETH  ${c.dim(`#${receipt.blockNumber}`)}  ${c.cyan(shortHash(tx.hash))}`
    );
    appendHistory({
      timestamp: new Date().toISOString(),
      action: "distribute_gas",
      from: funder.address,
      to: recipient.address,
      amountEth,
      txHash: tx.hash,
      blockNumber: receipt.blockNumber,
    });
    results.push({ to: recipient.address, txHash: tx.hash, blockNumber: receipt.blockNumber });
  }
  console.log("");
  return results;
}
