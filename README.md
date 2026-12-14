# Muse AI Full Agentic Agent Playbook (SSH + Tailscale + Dedicated PC)

Aplikasi web interaktif berbasis **HTML, CSS, dan Vanilla JavaScript** yang berisi panduan lengkap untuk menjadikan **Muse AI** sebagai **Full Agentic Agent** melalui koneksi **SSH terenkripsi di atas jaringan Tailscale** dengan fokus utama pada **penggunaan PC khusus (Dedicated Device)**, pengaturan perangkat keras/OS, dan keamanan jaringan.

---

## Fitur Aplikasi

1. **Diagram Arsitektur Interaktif**
   - Visualisasi alur kerja: `Muse AI Cloud` &rarr; `Tailscale WireGuard Mesh & ACL` &rarr; `Hardened SSH Gate` &rarr; `Dedicated Agent PC`.
   - Klik setiap node untuk melihat peran dan kontrol keamanan yang wajib diterapkan.
2. **Perbandingan PC Pribadi vs PC Khusus (Dedicated Agent PC)**
   - Penjelasan mengapa metode ini **sangat disarankan memakai PC terpisah** (Mini PC, thin client, laptop bekas, atau VM khusus) untuk mengisolasi *blast radius* dan menjaga stabilitas 24/7.
   - Rekomendasi spesifikasi hardware, OS, koneksi Ethernet, serta UPS.
3. **Tutorial Step-by-Step (6 Langkah Terpandu)**
   - Dari persiapan PC khusus, setting BIOS & anti-sleep, pembuatan user non-root, hardening OpenSSH & UFW, konfigurasi Tailscale & ACL, hingga integrasi Muse AI + `tmux` + audit log.
   - Dilengkapi pelacakan progres otomatis (`localStorage`) dan tombol salin perintah cepat.
4. **10 Poin Kritis yang Wajib Diperhatikan**
   - Filter berdasarkan kategori (*Device & Hardware*, *Tailscale & Jaringan*, *SSH & OS*, *Keamanan Agentic*) serta kolom pencarian cepat.
5. **Generator Konfigurasi & Prompt Dinamis**
   - Mendukung target OS **Ubuntu/Debian Linux**, **macOS**, dan **Windows + OpenSSH**.
   - Menghasilkan secara otomatis:
     - Script setup perangkat (`setup-*.sh` / `.ps1`)
     - File hardening SSH (`99-muse-hardening.conf`)
     - Policy `tailscale-acl.hujson`
     - Prompt awal siap pakai untuk Muse AI
   - Dilengkapi tombol **Salin Kode** dan **Unduh File**.
6. **Audit Checklist Kesiapan & Prosedur Kill-Switch 3 Lapis**
   - Kalkulator kesiapan perangkat sebelum mengaktifkan mode full agentic.
   - Panduan darurat memutus akses agent secara instan + troubleshooting masalah umum.

---

## Poin-Poin Penting Metode Ini

- **Gunakan PC Khusus (Dedicated Device):** Jangan gabungkan dengan laptop kerja/pribadi yang menyimpan akun perbankan, cookie browser, atau file sensitif.
- **Setting BIOS & Power Always-On:** Aktifkan *Restore on AC Power Loss -> Power On* di BIOS dan matikan mode *Sleep/Hibernate* di OS agar SSH tidak putus.
- **Jangan Buka Port 22 ke Internet Publik:** Tutup port SSH di router dan batasi UFW hanya pada interface `tailscale0`.
- **User Non-Root & Key-Only SSH:** Buat user khusus (mis. `muse-agent`), matikan `PasswordAuthentication` serta `PermitRootLogin`.
- **Terapkan Tailscale ACL:** Batasi agar node Muse AI (`tag:muse-agent`) hanya bisa mengakses PC khusus (`tag:muse-pc`) di port `22`, bukan ke perangkat LAN/NAS Anda lainnya.
- **Waspadai Prompt Injection & Gunakan `tmux`:** Jalankan job panjang di dalam `tmux`, pisahkan secret produksi, dan pantau log lewat `journalctl -u ssh`.

---

## Struktur Proyek

```text
muse-ai-agentic-agent-full/
├── index.html    # Struktur halaman dan seluruh bagian tutorial interaktif
├── styles.css    # Desain responsif dengan dukungan tema Gelap/Terang
├── app.js        # Logika interaktif, generator config, checklist & localStorage
└── README.md     # Dokumentasi repositori
```

---

## Cara Menjalankan

Aplikasi ini sepenuhnya statis (tanpa build tool atau backend):

1. **Langsung di Browser:**
   Buka file `index.html` langsung di browser Anda.
2. **Melalui Local Server (Direkomendasikan):**
   ```bash
   python3 -m http.server 8080
   ```
   Lalu buka `http://localhost:8080`.
3. **Deploy ke GitHub Pages:**
   Aktifkan **Settings &rarr; Pages &rarr; Deploy from a branch (`main` / root)**.

---

## Disclaimer Keamanan

Memberikan kemampuan eksekusi shell kepada AI agent memberikan fleksibilitas otomasi tinggi, namun membawa risiko operasional jika terjadi kesalahan instruksi atau *prompt injection*. Pastikan seluruh langkah isolasi perangkat, user non-root, dan Tailscale ACL diterapkan sebelum menjalankan tugas secara otonom.
