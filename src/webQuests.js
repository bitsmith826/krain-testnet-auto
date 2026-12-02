import { ethers } from "ethers";
import { getConfig } from "./config.js";
import { c, header } from "./logger.js";

const BASE_URL = "https://app.krain.ai";

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  capture(resp) {
    const setCookies =
      typeof resp.headers.getSetCookie === "function"
        ? resp.headers.getSetCookie()
        : [];
    for (const raw of setCookies) {
      const pair = raw.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (val === "" || raw.toLowerCase().includes("max-age=0")) {
          this.cookies.delete(name);
        } else {
          this.cookies.set(name, val);
        }
      }
    }
  }

  header() {
    return [...this.cookies.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function fetchWithJar(jar, path, options = {}) {
  const headers = {
    Accept: "application/json",
    Origin: BASE_URL,
    Referer: `${BASE_URL}/testnet`,
    ...(options.headers || {}),
  };
  const cookieHeader = jar.header();
  if (cookieHeader) headers.Cookie = cookieHeader;

  const resp = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
    redirect: "manual",
    signal: options.signal || AbortSignal.timeout(15000),
  });
  jar.capture(resp);
  return resp;
}

function buildSiweMessage({ domain, address, statement, uri, version, chainId, nonce, issuedAt }) {
  return [
    `${domain} wants you to sign in with your Ethereum account:`,
    address,
    "",
    statement,
    "",
    `URI: ${uri}`,
    `Version: ${version}`,
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ].join("\n");
}

async function signInWithWallet(wallet) {
  const jar = new CookieJar();
  const address = ethers.getAddress(wallet.address);

  const nonceResp = await fetchWithJar(jar, "/api/airdrop/auth/nonce");
  if (!nonceResp.ok) {
    throw new Error(`Nonce gagal: HTTP ${nonceResp.status}`);
  }
  const { nonce } = await nonceResp.json();

  const csrfResp = await fetchWithJar(jar, "/api/auth/csrf");
  if (!csrfResp.ok) {
    throw new Error(`CSRF gagal: HTTP ${csrfResp.status}`);
  }
  const { csrfToken } = await csrfResp.json();

  const siweObj = {
    domain: "app.krain.ai",
    address,
    statement: "Sign in to app.krain.ai with Ethereum.",
    uri: BASE_URL,
    version: "1",
    chainId: 1,
    nonce,
    issuedAt: new Date().toISOString(),
  };

  const prepared = buildSiweMessage(siweObj);
  const signature = await wallet.signMessage(prepared);

  const form = new URLSearchParams({
    message: JSON.stringify(siweObj),
    signature,
    linkEmailToken: "",
    csrfToken,
    redirect: "false",
    callbackUrl: `${BASE_URL}/testnet`,
    json: "true",
  });

  const authResp = await fetchWithJar(jar, "/api/auth/callback/ethereum", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  const authText = await authResp.text();
  if (authResp.status >= 400) {
    throw new Error(`Login gagal (HTTP ${authResp.status}): ${authText.slice(0, 200)}`);
  }

  const meResp = await fetchWithJar(jar, "/api/me", {
    headers: { "Cache-Control": "no-cache" },
  });
  if (!meResp.ok) {
    throw new Error(`Session /api/me gagal (HTTP ${meResp.status}): ${authText.slice(0, 200)}`);
  }
  const me = await meResp.json();
  return { jar, me };
}

export async function runWebQuests(indices = null) {
  const cfg = getConfig({ requirePrivateKey: true });
  header("KRAIN WEB QUESTS (app.krain.ai/testnet)");

  const targets =
    indices && indices.length > 0
      ? indices.filter((idx) => idx >= 1 && idx <= cfg.privateKeys.length)
      : cfg.privateKeys.map((_, idx) => idx + 1);

  for (let t = 0; t < targets.length; t++) {
    if (t > 0) {
      await new Promise((r) => setTimeout(r, 10000));
    }
    const i = targets[t] - 1;
    const wallet = new ethers.Wallet(cfg.privateKeys[i]);
    console.log(`\n  ${c.cyan(`[${targets[t]}/${cfg.privateKeys.length}]`)} ${c.bold(wallet.address)}`);
    try {
      const { jar, me } = await signInWithWallet(wallet);
      console.log(`    ${c.green("✓ Login      :")} userId=${me.id || "ok"}`);

      const addResp = await fetchWithJar(jar, "/api/quests/testnet-add", {
        method: "POST",
      });
      const addData = await addResp.json().catch(() => ({}));
      if (addResp.ok && addData.success) {
        const msg = addData.alreadyClaimed
          ? c.dim("Already claimed")
          : c.green(`+${addData.pointsAwarded} XP claimed!`);
        console.log(`    ${c.green("✓ testnet-add:")} ${msg}`);
      } else {
        console.log(`    ${c.yellow("! testnet-add:")} HTTP ${addResp.status} ${JSON.stringify(addData)}`);
      }

      const dailyResp = await fetchWithJar(jar, "/api/quests/daily");
      if (dailyResp.ok) {
        const daily = await dailyResp.json();
        console.log(`    ${c.cyan("• flashQuest :")} ${JSON.stringify(daily.flashQuestStatus || {})}`);
      }
    } catch (err) {
      console.error(`    ${c.red("✗ Error      :")} ${err.message || err}`);
    }
  }
  console.log("");
}
