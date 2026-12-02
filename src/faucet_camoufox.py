import argparse
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from camoufox.sync_api import Camoufox

DEFAULT_FAUCET_URL = "https://testnet-faucet.krain.ai/"
DEFAULT_RPC_URL = "https://testnet-rpc.krain.ai"
HISTORY_FILE = Path(__file__).resolve().parent.parent / "logs" / "history.json"


def is_valid_evm_address(address: str) -> bool:
    return bool(re.fullmatch(r"0x[a-fA-F0-9]{40}", (address or "").strip()))


def is_valid_http_url(url: str) -> bool:
    return bool(re.match(r"^https?://[^\s]+$", (url or "").strip()))


def get_eth_balance(rpc_url: str, address: str) -> str | None:
    payload = json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "eth_getBalance",
            "params": [address, "latest"],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        rpc_url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            wei = int(data["result"], 16)
            eth = wei / 10**18
            return f"{eth:.6f}".rstrip("0").rstrip(".") or "0"
    except Exception:
        return None


def append_history(entry: dict) -> None:
    HISTORY_FILE.parent.mkdir(parents=True, exist_ok=True)
    history = []
    if HISTORY_FILE.exists():
        try:
            history = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
        except Exception:
            history = []
    history.append(entry)
    HISTORY_FILE.write_text(json.dumps(history, indent=2), encoding="utf-8")


def parse_proxy(proxy_url: str | None) -> dict | None:
    if not proxy_url:
        return None
    return {"server": proxy_url}


def run_faucet(
    address: str,
    faucet_url: str,
    rpc_url: str,
    proxy: str | None,
    timeout_sec: int,
) -> int:
    if not is_valid_evm_address(address):
        print(
            "[ERROR] Alamat EVM tidak valid atau belum diisi. Gunakan --address 0x... atau env FAUCET_ADDRESS.",
            file=sys.stderr,
        )
        return 1
    if not is_valid_http_url(faucet_url) or not is_valid_http_url(rpc_url):
        print("[ERROR] URL faucet atau RPC harus diawali http:// atau https://.", file=sys.stderr)
        return 1
    if timeout_sec <= 0:
        print("[ERROR] --timeout harus lebih besar dari 0 detik.", file=sys.stderr)
        return 1

    print("=== KRAIN Testnet Faucet (Camoufox) ===")
    print(f"Target Wallet : {address}")
    print(f"Faucet URL    : {faucet_url}")
    if proxy:
        print(f"Proxy         : {proxy}")

    balance_before = get_eth_balance(rpc_url, address)
    if balance_before is not None:
        print(f"Saldo Awal    : {balance_before} ETH")

    faucet_response_data: dict = {}

    camoufox_kwargs: dict = {
        "headless": False,
        "humanize": True,
    }
    parsed_proxy = parse_proxy(proxy)
    if parsed_proxy:
        camoufox_kwargs["proxy"] = parsed_proxy

    with Camoufox(**camoufox_kwargs) as browser:
        page = browser.new_page()

        def handle_response(resp) -> None:
            if resp.url.rstrip("/").endswith("/faucet") and resp.request.method == "POST":
                try:
                    faucet_response_data["status"] = resp.status
                    faucet_response_data["body"] = resp.json()
                except Exception:
                    pass

        page.on("response", handle_response)

        print("\n[*] Membuka halaman faucet di Camoufox...")
        try:
            page.goto(faucet_url, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_selector("#address", state="visible", timeout=15000)
            page.fill("#address", address)
            print(f"[*] Alamat wallet {address} sudah diisi otomatis.")
        except Exception as exc:
            print(f"[ERROR] Gagal memuat halaman faucet: {exc}", file=sys.stderr)
            return 1

        # Cek apakah hCaptcha aktif
        captcha_enabled = False
        try:
            page.wait_for_timeout(1200)
            captcha_enabled = page.locator("#captcha .h-captcha").count() > 0
        except Exception:
            captcha_enabled = True

        if captcha_enabled:
            print(
                "\n[!] hCaptcha aktif di halaman faucet.\n"
                "    Silakan selesaikan hCaptcha secara manual di jendela Camoufox,\n"
                '    lalu klik tombol "Request ETH".\n'
                f"    Menunggu hasil hingga {timeout_sec} detik..."
            )
        else:
            print('[*] hCaptcha tidak aktif, mengklik tombol "Request ETH"...')
            page.click("#submit-btn")

        # Tunggu #result terisi (baik sukses maupun error)
        try:
            page.wait_for_function(
                """() => {
                    const el = document.getElementById('result');
                    return el && el.textContent && el.textContent.trim().length > 0;
                }""",
                timeout=timeout_sec * 1000,
            )
        except Exception:
            print(
                f"\n[TIMEOUT] Tidak ada respons faucet dalam {timeout_sec} detik.",
                file=sys.stderr,
            )
            return 1

        result_text = page.locator("#result").inner_text().strip()
        result_class = page.locator("#result").get_attribute("class") or ""

        print("\n=== Hasil Faucet ===")
        print(result_text)

        if "success" in result_class:
            body = faucet_response_data.get("body", {})
            tx_hash = body.get("txHash")
            amount = body.get("amount")
            to_addr = body.get("to", address)

            if not tx_hash:
                m = re.search(r"0x[a-fA-F0-9]{64}", result_text)
                tx_hash = m.group(0) if m else None

            append_history(
                {
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "action": "claim_faucet",
                    "via": "camoufox",
                    "to": to_addr,
                    "amount": amount or "0.1 ETH",
                    "txHash": tx_hash,
                }
            )
            print(f"[*] Riwayat tersimpan ke {HISTORY_FILE}")

            balance_after = get_eth_balance(rpc_url, address)
            if balance_after is not None:
                print(f"Saldo Terbaru : {balance_after} ETH")
            return 0

        return 1


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Buka KRAIN Testnet Faucet dengan Camoufox dan isi alamat wallet otomatis."
    )
    parser.add_argument(
        "--address",
        default=os.environ.get("FAUCET_ADDRESS", ""),
        help="Alamat wallet EVM tujuan (wajib diisi via --address atau env FAUCET_ADDRESS)",
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("FAUCET_URL", DEFAULT_FAUCET_URL),
        help=f"URL faucet (default: {DEFAULT_FAUCET_URL})",
    )
    parser.add_argument(
        "--rpc",
        default=os.environ.get("RPC_URL", DEFAULT_RPC_URL),
        help=f"RPC URL untuk cek saldo (default: {DEFAULT_RPC_URL})",
    )
    parser.add_argument(
        "--proxy",
        default=os.environ.get("FAUCET_PROXY"),
        help="Proxy opsional, misal http://127.0.0.1:8080 atau socks5://127.0.0.1:1080",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=300,
        help="Batas waktu tunggu penyelesaian manual hCaptcha dalam detik (default: 300)",
    )
    args = parser.parse_args()
    return run_faucet(
        address=args.address,
        faucet_url=args.url,
        rpc_url=args.rpc,
        proxy=args.proxy,
        timeout_sec=args.timeout,
    )


if __name__ == "__main__":
    raise SystemExit(main())
