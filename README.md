# KRAIN Testnet Phase 1 — Educational Automation Tooling

> **Disclaimer / Tujuan Edukasi**
> Repositori ini dibuat semata-mata **untuk tujuan edukasi dan pembelajaran** seputar interaksi EVM JSON-RPC (`ethers.js`), kompilasi serta deployment smart contract Solidity (`solc`), autentikasi SIWE (Sign-In with Ethereum), dan otomasi CLI yang aman.
> Tidak mengandung referral link, private key, maupun data pribadi apa pun. Gunakan hanya pada jaringan testnet dengan wallet khusus pengujian.

---

## Informasi Jaringan KRAIN Testnet

| Parameter | Nilai |
| --- | --- |
| **Network Name** | `KRAIN Testnet` |
| **Chain ID** | `412346` (`0x64aba`) |
| **Currency Symbol** | `ETH` |
| **RPC URL** | `https://testnet-rpc.krain.ai` |
| **Explorer** | `https://testnet-explorer.krain.ai` |
| **Faucet** | `https://testnet-faucet.krain.ai/` |

---

## Setup

1. Install dependensi:
   ```powershell
   npm install
   ```
2. Salin `.env.example` menjadi `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Salin `pkey.txt.example` menjadi `pkey.txt`, lalu isi dengan daftar private key (`0x...`) atau mnemonic (12/24 kata), **1 wallet per baris**:
   ```powershell
   Copy-Item pkey.txt.example pkey.txt
   ```
   > **Keamanan:** File `.env`, `pkey.txt`, dan folder `logs/` sudah masuk `.gitignore`. **Jangan pernah** mengunggah atau membagikan file tersebut ke repositori publik.
4. (Opsional) Isi `TARGET_ADDRESS` di `.env` jika ingin mengirim transaksi ke alamat tertentu. Jika dikosongkan, skrip akan membuat alamat acak baru di setiap transaksi.

---

## Catatan Manual (Faucet)

- Halaman faucet (`https://testnet-faucet.krain.ai/`) menggunakan **hCaptcha**, sehingga klaim faucet dilakukan secara manual di browser (tidak dibypass).
- Helper opsional `npm run faucet:camoufox -- --address 0xYourAddress` hanya membuka browser dan mengisi alamat otomatis agar kamu bisa menyelesaikan hCaptcha secara manual.

---

## Perintah CLI

- **Jalankan quest on-chain (kirim ETH + deploy `KrainTestCounter.sol` untuk semua wallet di `pkey.txt`):**
  ```powershell
  npm start
  ```
- **Cek status RPC, saldo wallet, nonce, dan estimasi daya tahan hari:**
  ```powershell
  npm run status
  ```
- **Login SIWE & klaim quest web `Add KRAIN Testnet` (`app.krain.ai/testnet`):**
  ```powershell
  npm run web
  ```
- **Bagi saldo gas dari Wallet 1 ke Wallet 2–N (opsional):**
  ```powershell
  npm run distribute
  ```
- **Kirim transaksi ETH saja / Deploy contract saja:**
  ```powershell
  npm run send
  npm run deploy
  ```
- **Penjadwalan otomatis opsional (jika PC menyala terus):**
  ```powershell
  npm run schedule:daily
  npm run schedule:weekly
  ```

Riwayat transaksi lokal disimpan ke `logs/history.json` (otomatis di-ignore oleh git).
