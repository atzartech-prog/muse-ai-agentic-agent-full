(function () {
  "use strict";

  const STORAGE_KEYS = {
    theme: "muse_agentic_theme",
    steps: "muse_agentic_completed_steps",
    checklist: "muse_agentic_readiness_checks"
  };

  const ARCH_NODES = {
    muse: {
      title: "1. Muse AI Cloud (Otak & Perencana Agentic)",
      summary:
        "Muse AI menerima instruksi bahasa natural dari Anda, menyusun rencana eksekusi (multi-step reasoning), dan memanggil alat SSH melalui node Tailscale internalnya.",
      bullets: [
        "Bersifat outbound-only saat bergabung ke Tailnet — perangkat lain tidak otomatis bisa menginisiasi koneksi balik ke container Muse.",
        "Membutuhkan persetujuan eksplisit Anda (approval link) saat pertama kali bergabung ke Tailnet atau menyambung ke host baru.",
        "Gunakan instruksi batas kerja (guardrail prompt) agar Muse hanya bekerja di direktori workspace tertentu."
      ]
    },
    tailscale: {
      title: "2. Tailscale Mesh & ACL (Jalur WireGuard Privat)",
      summary:
        "Tailscale menghubungkan Muse AI dengan PC Khusus Anda melalui IP privat 100.64.0.0/10 terenkripsi WireGuard tanpa port forwarding router.",
      bullets: [
        "Port 22 SSH tidak pernah dibuka ke internet publik — serangan brute-force dari luar otomatis terblokir.",
        "Tailscale ACL / Grants membatasi agar tag:muse-agent hanya boleh mengakses tag:muse-pc di port 22 saja (blokir akses ke NAS, router, atau PC pribadi Anda).",
        "Aktifkan MagicDNS agar Muse cukup memanggil hostname seperti muse-box daripada menghafal IP."
      ]
    },
    ssh: {
      title: "3. Hardened SSH Gate (Gerbang Eksekusi Terkunci)",
      summary:
        "Layanan OpenSSH atau Tailscale SSH di PC Khusus bertugas memverifikasi identitas kriptografis sebelum memberi shell terminal ke Muse AI.",
      bullets: [
        "Wajib Key-Only Authentication (Ed25519) dan matikan PasswordAuthentication serta PermitRootLogin.",
        "Gunakan AllowUsers agar hanya user non-root khusus (mis. muse-agent) yang diizinkan masuk via SSH.",
        "Aktifkan KeepAlive (ClientAliveInterval 60) agar koneksi tidak putus saat agent menjalankan build atau kompilasi lama."
      ]
    },
    pc: {
      title: "4. Dedicated Agent PC (Mesin Eksekusi Always-On 24/7)",
      summary:
        "PC fisik khusus (Mini PC / server kecil / laptop bekas) yang disiapkan bersih tanpa data pribadi dan disetel agar selalu menyala stabil.",
      bullets: [
        "BIOS disetel 'Restore on AC Power Loss -> Power On' agar otomatis menyala kembali setelah mati listrik.",
        "OS sleep, suspend, dan hibernate dinonaktifkan total supaya SSH tidak pernah timeout.",
        "Gunakan tmux dan Docker/direktori terisolasi supaya proses agent persisten serta mudah diaudit atau di-reset."
      ]
    }
  };

  const TUTORIAL_STEPS = [
    {
      id: 1,
      title: "Siapkan PC Khusus (Dedicated Device)",
      subtitle: "Isolasi fisik & instalasi OS bersih",
      description:
        "Gunakan perangkat terpisah (Mini PC N100, laptop bekas, atau VPS/homelab) yang tidak menyimpan file pribadi, password browser, atau sesi perbankan. Install OS server minimal seperti Ubuntu Server 24.04 LTS atau Debian 12.",
      callout:
        "Peringatan Penting: Jangan gunakan PC kerja harian Anda. Full agentic agent memiliki kemampuan eksekusi shell — kesalahan prompt atau bug script dapat menghapus atau membocorkan file di mesin tersebut.",
      filename: "step1-cek-sistem.sh",
      commands: `# Cek informasi OS dan resource PC khusus Anda
lsb_release -a
uname -m
free -h
df -h

# Pastikan sistem terupdate sebelum konfigurasi
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git tmux ufw htop unzip`
    },
    {
      id: 2,
      title: "Setting Device, BIOS & Power Always-On",
      subtitle: "Anti-sleep, auto-boot listrik & Ethernet",
      description:
        "Masalah paling sering pada metode SSH agentic adalah perangkat masuk mode sleep sehingga Muse gagal terhubung. Atur hardware dan systemd agar PC khusus selalu aktif 24/7 dan otomatis hidup setelah listrik padam.",
      callout:
        "Cek BIOS/UEFI PC Khusus: Masuk menu Power Management -> ubah 'AC Power Recovery / Restore on AC Power Loss' menjadi 'Power On'. Jika memakai laptop bekas, nonaktifkan aksi 'Lid Close Suspend' di /etc/systemd/logind.conf.",
      filename: "step2-always-on.sh",
      commands: `# 1. Matikan semua target sleep/suspend/hibernate di Linux
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# 2. (Khusus laptop) Jangan sleep saat layar ditutup
sudo sed -i 's/#HandleLidSwitch=suspend/HandleLidSwitch=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind

# 3. Aktifkan NTP sinkronisasi waktu (penting untuk TLS & WireGuard)
sudo timedatectl set-ntp true
timedatectl status`
    },
    {
      id: 3,
      title: "Buat User Non-Root & Workspace Terisolasi",
      subtitle: "Principle of Least Privilege",
      description:
        "Buat akun user khusus untuk Muse AI (misalnya 'muse-agent'). Jangan beri akses root penuh atau passwordless sudo ke seluruh sistem. Batasi pekerjaannya di dalam folder workspace khusus.",
      callout:
        "Jika Muse butuh menjalankan Docker atau layanan tertentu, masukkan hanya ke group yang relevan atau izinkan perintah spesifik di /etc/sudoers.d/muse-agent, bukan ALL=(ALL) NOPASSWD: ALL.",
      filename: "step3-user-isolation.sh",
      commands: `# Buat user non-root khusus agent
sudo adduser --disabled-password --gecos "Muse AI Agent" muse-agent

# Buat folder workspace khusus dan kunci izinnya
sudo -u muse-agent mkdir -p /home/muse-agent/workspace
sudo -u muse-agent mkdir -p /home/muse-agent/.ssh
sudo chmod 700 /home/muse-agent/.ssh

# Verifikasi user tidak masuk group sudo
groups muse-agent`
    },
    {
      id: 4,
      title: "Hardening OpenSSH & Firewall Tailscale",
      subtitle: "Key-only SSH + tutup port publik",
      description:
        "Konfigurasikan OpenSSH agar hanya menerima login dengan SSH key Ed25519 untuk user muse-agent, menolak password login, dan hanya mendengarkan koneksi dari interface Tailscale (tailscale0).",
      callout:
        "Pastikan Anda sudah menyalin public key SSH ke /home/muse-agent/.ssh/authorized_keys sebelum mematikan PasswordAuthentication, atau siapkan akses monitor/keyboard lokal jika perlu perbaikan.",
      filename: "step4-ssh-firewall.sh",
      commands: `# Pasang public key Muse AI (ganti dengan public key Anda)
echo "ssh-ed25519 AAAA...KODE_PUBLIC_KEY_MUSE_AI... muse-ai" | sudo tee -a /home/muse-agent/.ssh/authorized_keys
sudo chmod 600 /home/muse-agent/.ssh/authorized_keys
sudo chown -R muse-agent:muse-agent /home/muse-agent/.ssh

# Buat konfigurasi hardening SSH
sudo tee /etc/ssh/sshd_config.d/99-muse-hardening.conf > /dev/null <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
AllowUsers muse-agent
ClientAliveInterval 60
ClientAliveCountMax 5
EOF

sudo sshd -t && sudo systemctl restart ssh

# Atur UFW agar port 22 HANYA terbuka di interface Tailscale
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow in on tailscale0 to any port 22 proto tcp
sudo ufw --force enable
sudo ufw status verbose`
    },
    {
      id: 5,
      title: "Instal Tailscale & Kunci dengan Tailscale ACL",
      subtitle: "Zero-trust mesh & segmentasi jaringan",
      description:
        "Instal Tailscale pada PC khusus, sambungkan ke akun Tailnet Anda dengan hostname jelas (mis. muse-box), lalu atur ACL di Tailscale Admin Console agar node Muse AI tidak bisa mengakses perangkat pribadi Anda lainnya.",
      callout:
        "Sangat Penting: Jangan aktifkan --advertise-exit-node atau --advertise-routes ke LAN rumah Anda pada mesin ini jika belum benar-benar paham risikonya, karena itu memberi jalur ke jaringan lokal Anda.",
      filename: "step5-tailscale.sh",
      commands: `# Instal Tailscale resmi
curl -fsSL https://tailscale.com/install.sh | sh

# Jalankan Tailscale dengan hostname khusus (buka link login di browser)
sudo tailscale up --hostname=muse-box

# Pastikan auto-start aktif saat boot
sudo systemctl enable --now tailscaled

# Cek IP Tailscale (100.x.y.z) & status koneksi
tailscale ip -4
tailscale status`
    },
    {
      id: 6,
      title: "Hubungkan Muse AI & Uji Agentic Workflow",
      subtitle: "Approval node, tmux & audit log",
      description:
        "Aktifkan integrasi Tailscale pada Muse AI, setujui tautan otorisasi node Muse di Tailscale Admin, lalu uji koneksi SSH ke PC khusus. Arahkan Muse selalu memakai tmux untuk task berdurasi panjang.",
      callout:
        "Selalu pantau log autentikasi SSH melalui journalctl secara berkala dan simpan backup/snapshot sistem sebelum memberi tugas modifikasi sistem yang kompleks.",
      filename: "step6-verify-agent.sh",
      commands: `# Jalankan di PC Khusus untuk memantau aktivitas SSH & sesi agent secara real-time
sudo journalctl -u ssh -f

# Cek daftar sesi tmux yang dijalankan Muse AI
sudo -u muse-agent tmux ls

# Cek siapa saja yang sedang login saat ini
who && last -n 10`
    }
  ];

  const CRITICAL_POINTS = [
    {
      id: "p1",
      category: "device",
      severity: "critical",
      title: "1. Wajib PC Khusus, Jangan PC Pribadi Utama",
      summary:
        "Memisahkan perangkat agentic membatasi dampak (blast radius). File kerja, token bank, cookie browser, dan foto pribadi tidak pernah berada di mesin yang sama dengan eksekusi AI.",
      action: "Gunakan Mini PC khusus, thin client, VM terpisah, atau laptop bekas yang diformat bersih."
    },
    {
      id: "p2",
      category: "device",
      severity: "high",
      title: "2. Setting BIOS Power Loss & Anti-Sleep OS",
      summary:
        "Jika PC mati lampu atau tertidur (sleep/suspend), koneksi SSH Tailscale akan gagal total saat Muse AI mencoba menjalankan tugas otomatis.",
      action: "Aktifkan BIOS 'Power On on AC Loss', matikan sleep/hibernate OS, dan pakai kabel LAN Ethernet."
    },
    {
      id: "p3",
      category: "network",
      severity: "critical",
      title: "3. Isolasi Jaringan via Tailscale ACL / Tags",
      summary:
        "Secara default dalam Tailnet, semua device bisa saling menghubungi. Jika Muse AI berada di Tailnet yang sama dengan NAS atau laptop pribadi Anda, pergerakan lateral harus diblokir.",
      action: "Terapkan ACL agar tag:muse-agent hanya boleh mengakses tag:muse-pc di port 22."
    },
    {
      id: "p4",
      category: "network",
      severity: "high",
      title: "4. Tutup Port 22 di Jaringan Publik & LAN Non-Tailscale",
      summary:
        "Jangan pernah melakukan port-forwarding SSH di router Wi-Fi rumah. Semua trafik agentic wajib melewati tunnel terenkripsi WireGuard milik Tailscale.",
      action: "Atur firewall UFW: allow in on tailscale0 to any port 22, dan deny port 22 dari interface eth0/wlan0."
    },
    {
      id: "p5",
      category: "ssh",
      severity: "critical",
      title: "5. User Non-Root & Larang Password Login",
      summary:
        "Memberikan user root ke AI agent sangat berbahaya karena satu perintah salah bisa merusak bootloader atau konfigurasi kernel. Password login juga rawan brute-force lokal.",
      action: "Buat user khusus (mis. muse-agent), pakai SSH Key Ed25519, set PasswordAuthentication no & PermitRootLogin no."
    },
    {
      id: "p6",
      category: "ssh",
      severity: "high",
      title: "6. Gunakan tmux & KeepAlive untuk Sesi Panjang",
      summary:
        "Proses compile, download model, atau scraping bisa putus jika koneksi SSH idle atau mengalami jitter jaringan.",
      action: "Set ClientAliveInterval 60 di sshd_config dan arahkan Muse AI menjalankan task berat dalam sesi tmux."
    },
    {
      id: "p7",
      category: "security",
      severity: "critical",
      title: "7. Waspadai Risiko Prompt Injection",
      summary:
        "Jika Muse AI membaca halaman web, email, atau isi repo eksternal yang berisi instruksi tersembunyi (prompt injection), agen bisa diperdaya mengeksekusi perintah berbahaya via SSH.",
      action: "Jangan jalankan command destruktif tanpa konfirmasi dan batasi hak user + folder kerja agent."
    },
    {
      id: "p8",
      category: "security",
      severity: "high",
      title: "8. Hindari Menyimpan Secret Produksi di Workspace Agent",
      summary:
        "API key cloud berbayar, token GitHub admin, atau private key produksi yang ditaruh di folder terbuka bisa terbaca dan terkirim keluar oleh skrip agent.",
      action: "Gunakan token berizin minimal (fine-grained), lingkungan staging, dan pisahkan secret sensitif."
    },
    {
      id: "p9",
      category: "device",
      severity: "high",
      title: "9. Batasi Resource & Disk Space (Anti-Hang)",
      summary:
        "Loop script AI atau container Docker yang bocor memori dapat menghabiskan RAM dan disk PC khusus hingga mesin tidak responsif lewat SSH.",
      action: "Pasang swap secukupnya, batasi container dengan --memory / --cpus, dan pantau disk usage."
    },
    {
      id: "p10",
      category: "security",
      severity: "critical",
      title: "10. Siapkan Kill-Switch & Audit Log Berkala",
      summary:
        "Anda harus selalu punya cara memutus koneksi agent dalam hitungan detik serta melihat jejak perintah apa saja yang sudah dijalankan.",
      action: "Simpan akses Tailscale Admin di HP untuk revoke instan dan cek ~/.bash_history serta journalctl -u ssh."
    }
  ];

  const READINESS_ITEMS = [
    { id: "r1", text: "Menggunakan PC khusus / VM terpisah (bukan laptop kerja atau data pribadi)." },
    { id: "r2", text: "BIOS sudah disetel Auto Power On saat listrik menyala kembali." },
    { id: "r3", text: "Sleep, suspend, dan hibernate sistem operasi sudah dimatikan total." },
    { id: "r4", text: "Koneksi internet PC khusus stabil (disarankan kabel LAN Ethernet)." },
    { id: "r5", text: "User non-root khusus (mis. muse-agent) sudah dibuat tanpa akses sudo penuh." },
    { id: "r6", text: "Login SSH hanya memakai SSH Key (PasswordAuthentication no & PermitRootLogin no)." },
    { id: "r7", text: "Firewall UFW/host menutup port 22 publik dan hanya mengizinkan interface tailscale0." },
    { id: "r8", text: "Tailscale MagicDNS aktif dan hostname PC khusus mudah dikenali." },
    { id: "r9", text: "Tailscale ACL membatasi node Muse AI hanya ke PC khusus pada port 22." },
    { id: "r10", text: "tmux terinstal untuk menjaga perintah panjang tidak terputus saat SSH disconnect." },
    { id: "r11", text: "Tidak ada credential produksi / akun pribadi penting tersimpan di PC khusus." },
    { id: "r12", text: "Memahami prosedur Kill-Switch 3 lapis (cabut key, revoke node Tailscale, matikan daemon)." }
  ];

  // State
  let activeStepId = 1;
  let completedSteps = loadJson(STORAGE_KEYS.steps, []);
  let checkedReadiness = loadJson(STORAGE_KEYS.checklist, []);
  let activeCategory = "all";
  let activeOutputTab = "setup";

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const toast = document.getElementById("toast");
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.classList.remove("show");
    }, 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast("Berhasil disalin ke clipboard!"),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast("Berhasil disalin ke clipboard!");
    } catch (_) {
      showToast("Gagal menyalin otomatis, silakan salin manual.");
    }
    document.body.removeChild(ta);
  }

  // Theme handling
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme) || "dark";
    applyTheme(saved);
    document.getElementById("themeToggle").addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "dark";
      const next = current === "dark" ? "light" : "dark";
      applyTheme(next);
      localStorage.setItem(STORAGE_KEYS.theme, next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.getElementById("themeIcon").textContent = theme === "dark" ? "☀️" : "🌙";
  }

  // Mobile nav
  function initMobileNav() {
    const btn = document.getElementById("mobileMenuBtn");
    const menu = document.getElementById("mobileNav");
    btn.addEventListener("click", () => {
      const hidden = menu.classList.toggle("hidden");
      btn.setAttribute("aria-expanded", String(!hidden));
    });
    menu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        menu.classList.add("hidden");
        btn.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Architecture diagram
  function initArchitecture() {
    const buttons = document.querySelectorAll(".arch-node");
    const render = (key) => {
      const data = ARCH_NODES[key];
      if (!data) return;
      const box = document.getElementById("archDetailCard");
      box.innerHTML = `
        <h3>${escapeHtml(data.title)}</h3>
        <p>${escapeHtml(data.summary)}</p>
        <ul>
          ${data.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
        </ul>
      `;
    };

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        buttons.forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        render(btn.dataset.node);
      });
    });

    render("muse");
  }

  // Tutorial steps
  function renderTutorial() {
    const nav = document.getElementById("stepNav");
    const content = document.getElementById("stepContent");

    nav.innerHTML = TUTORIAL_STEPS.map((step) => {
      const isActive = step.id === activeStepId;
      const isDone = completedSteps.includes(step.id);
      return `
        <button class="step-btn ${isActive ? "active" : ""} ${isDone ? "completed" : ""}" data-step="${step.id}" type="button">
          <span class="step-num">${isDone ? "✓" : step.id}</span>
          <span>
            <span class="step-btn-title">${escapeHtml(step.title)}</span>
            <span class="step-btn-sub">${escapeHtml(step.subtitle)}</span>
          </span>
        </button>
      `;
    }).join("");

    nav.querySelectorAll(".step-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeStepId = Number(btn.dataset.step);
        renderTutorial();
      });
    });

    const step = TUTORIAL_STEPS.find((s) => s.id === activeStepId) || TUTORIAL_STEPS[0];
    const isDone = completedSteps.includes(step.id);

    content.innerHTML = `
      <div class="step-header">
        <div>
          <span class="section-tag">LANGKAH ${step.id} DARI ${TUTORIAL_STEPS.length}</span>
          <h3>${escapeHtml(step.title)}</h3>
        </div>
        <button id="toggleStepDoneBtn" class="btn ${isDone ? "btn-secondary" : "btn-primary"}" type="button">
          ${isDone ? "✓ Selesai (Klik untuk Batal)" : "Tandai Langkah Selesai"}
        </button>
      </div>
      <p>${escapeHtml(step.description)}</p>
      <div class="step-callout">${escapeHtml(step.callout)}</div>
      <div class="step-commands">
        <div class="step-commands-head">
          <span>${escapeHtml(step.filename)}</span>
          <button id="copyStepCmdBtn" class="btn-small" type="button">Salin Perintah</button>
        </div>
        <pre><code>${escapeHtml(step.commands)}</code></pre>
      </div>
      <div class="step-footer">
        <button id="prevStepBtn" class="btn btn-secondary" type="button" ${step.id === 1 ? "disabled" : ""}>← Sebelumnya</button>
        <button id="nextStepBtn" class="btn btn-primary" type="button" ${step.id === TUTORIAL_STEPS.length ? "disabled" : ""}>Langkah Berikutnya →</button>
      </div>
    `;

    document.getElementById("copyStepCmdBtn").addEventListener("click", () => copyText(step.commands));
    document.getElementById("toggleStepDoneBtn").addEventListener("click", () => {
      if (completedSteps.includes(step.id)) {
        completedSteps = completedSteps.filter((id) => id !== step.id);
      } else {
        completedSteps = [...completedSteps, step.id];
      }
      saveJson(STORAGE_KEYS.steps, completedSteps);
      updateProgressUI();
      renderTutorial();
    });

    document.getElementById("prevStepBtn").addEventListener("click", () => {
      if (activeStepId > 1) {
        activeStepId -= 1;
        renderTutorial();
      }
    });
    document.getElementById("nextStepBtn").addEventListener("click", () => {
      if (activeStepId < TUTORIAL_STEPS.length) {
        activeStepId += 1;
        renderTutorial();
      }
    });

    updateProgressUI();
  }

  function updateProgressUI() {
    const total = TUTORIAL_STEPS.length;
    const count = completedSteps.length;
    const pct = Math.round((count / total) * 100);
    document.getElementById("tutorialProgressFill").style.width = pct + "%";
    document.getElementById("tutorialProgressLabel").textContent = pct + "% Selesai";
    document.getElementById("headerProgressText").textContent = `${count}/${total} Langkah`;
  }

  // Critical points
  function initCriticalPoints() {
    const filterButtons = document.querySelectorAll("#pointFilters .filter-pill");
    const searchInput = document.getElementById("pointSearch");

    const render = () => {
      const q = searchInput.value.trim().toLowerCase();
      const filtered = CRITICAL_POINTS.filter((item) => {
        const matchCat = activeCategory === "all" || item.category === activeCategory;
        const matchQuery =
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.action.toLowerCase().includes(q);
        return matchCat && matchQuery;
      });

      const grid = document.getElementById("pointsGrid");
      if (!filtered.length) {
        grid.innerHTML = `<div class="point-card"><p>Tidak ada poin yang cocok dengan pencarian "<strong>${escapeHtml(q)}</strong>".</p></div>`;
        return;
      }

      const catLabels = {
        device: "Device & Hardware",
        network: "Tailscale & Jaringan",
        ssh: "SSH & OS",
        security: "Keamanan Agentic"
      };

      grid.innerHTML = filtered
        .map(
          (item) => `
          <article class="point-card">
            <div class="point-top">
              <span class="point-cat">${escapeHtml(catLabels[item.category] || item.category)}</span>
              <span class="point-sev ${item.severity === "critical" ? "sev-critical" : "sev-high"}">
                ${item.severity === "critical" ? "KRITIS" : "PENTING"}
              </span>
            </div>
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.summary)}</p>
            <div class="point-action"><strong>Tindakan Wajib:</strong> ${escapeHtml(item.action)}</div>
          </article>
        `
        )
        .join("");
    };

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        filterButtons.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeCategory = btn.dataset.category;
        render();
      });
    });

    searchInput.addEventListener("input", render);
    render();
  }

  // Config Generator
  function sanitizeIdentifier(val, fallback) {
    const cleaned = val.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    return cleaned || fallback;
  }

  function buildGeneratedOutputs() {
    const os = document.getElementById("cfgOs").value;
    const hostname = sanitizeIdentifier(document.getElementById("cfgHostname").value, "muse-box");
    const username = sanitizeIdentifier(document.getElementById("cfgUsername").value, "muse-agent");
    const authMode = document.getElementById("cfgAuthMode").value;
    const firewall = document.getElementById("cfgFirewall").value;
    const docker = document.getElementById("cfgDocker").value;

    const tailscaleFlag = authMode === "tailscale-ssh" ? " --ssh" : "";
    let setupFilename = "setup-dedicated-pc.sh";
    let setupCode = "";

    if (os === "linux") {
      setupFilename = `setup-${hostname}.sh`;
      setupCode = `#!/usr/bin/env bash
set -euo pipefail

# Setup PC Khusus untuk Muse AI Agentic Mode
AGENT_USER="${username}"
TAILSCALE_HOST="${hostname}"

echo "[1/5] Update paket & instal utilitas dasar..."
sudo apt update && sudo apt install -y curl git tmux ufw openssh-server

echo "[2/5] Matikan sleep/suspend agar PC selalu menyala 24/7..."
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

echo "[3/5] Buat user non-root khusus: $AGENT_USER"
if ! id "$AGENT_USER" >/dev/null 2>&1; then
  sudo adduser --disabled-password --gecos "Muse AI Agent" "$AGENT_USER"
fi
sudo -u "$AGENT_USER" mkdir -p "/home/$AGENT_USER/workspace" "/home/$AGENT_USER/.ssh"
sudo chmod 700 "/home/$AGENT_USER/.ssh"
${docker === "yes" ? `sudo usermod -aG docker "$AGENT_USER" || echo "Info: instal Docker terlebih dahulu jika belum ada."` : `# Docker group tidak ditambahkan (isolasi maksimal)`}

echo "[4/5] Instal dan aktifkan Tailscale..."
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
sudo systemctl enable --now tailscaled
sudo tailscale up --hostname="$TAILSCALE_HOST"${tailscaleFlag}

echo "[5/5] Konfigurasi Firewall UFW..."
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow in on tailscale0 to any port 22 proto tcp
${firewall === "lan" ? `sudo ufw allow in on eth0 to any port 22 proto tcp # Opsional akses LAN` : `# Akses SSH dari eth0/wlan0 publik tetap diblokir`}
sudo ufw --force enable

echo "Selesai! IP Tailscale PC khusus:"
tailscale ip -4`;
    } else if (os === "macos") {
      setupFilename = `setup-${hostname}-macos.sh`;
      setupCode = `#!/usr/bin/env bash
set -euo pipefail

# Setup Mac Khusus (Mac Mini Dedicated) untuk Muse AI Agentic Mode
echo "[1/4] Atur Power Management agar Mac tidak sleep..."
sudo pmset -a sleep 0 displaysleep 10 disksleep 0 autorestart 1 womp 1

echo "[2/4] Buat folder workspace terisolasi untuk user ${username}..."
mkdir -p "$HOME/muse-workspace" "$HOME/.ssh"
chmod 700 "$HOME/.ssh"

echo "[3/4] Pastikan Remote Login (SSH) aktif..."
sudo systemsetup -setremotelogin on

echo "[4/4] Jalankan Tailscale CLI..."
tailscale up --hostname="${hostname}"${tailscaleFlag}
tailscale ip -4`;
    } else {
      setupFilename = `setup-${hostname}-windows.ps1`;
      setupCode = `# Jalankan PowerShell sebagai Administrator di PC Khusus Windows 11
# 1. Matikan Sleep & Hibernate saat dicolok listrik
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

# 2. Instal & Aktifkan OpenSSH Server bawaan Windows
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Start-Service sshd
Set-Service -Name sshd -StartupType 'Automatic'

# 3. Buat folder workspace khusus agent
New-Item -ItemType Directory -Force -Path "C:\\muse-workspace"

# 4. Firewall: Izinkan SSH hanya di profil Private/Tailscale (sesuaikan aturan publik)
New-NetFirewallRule -Name "OpenSSH-Tailscale-In" -DisplayName "OpenSSH Server (sshd)" \`
  -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22

# 5. Sambungkan Tailscale (pastikan Tailscale Windows sudah terinstal)
tailscale up --hostname=${hostname}
tailscale ip -4`;
    }

    const sshdFilename = "99-muse-hardening.conf";
    const sshdCode =
      authMode === "tailscale-ssh"
        ? `# Anda memilih mode Tailscale SSH (--ssh).
# Autentikasi ditangani langsung oleh daemon Tailscale + Tailnet ACL.
# Tetap nonaktifkan OpenSSH publik di port 22 jika tidak diperlukan:
# sudo systemctl disable --now ssh
# Atau jika OpenSSH tetap aktif sebagai fallback, gunakan aturan ketat:

PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
AllowUsers ${username}
ClientAliveInterval 60
ClientAliveCountMax 5`
        : `# Simpan ke /etc/ssh/sshd_config.d/99-muse-hardening.conf
# Lalu verifikasi dengan: sudo sshd -t && sudo systemctl restart ssh

Port 22
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys

# Hanya izinkan user khusus agent
AllowUsers ${username}

# Matikan forwarding yang tidak perlu untuk memperkecil permukaan serangan
X11Forwarding no
AllowTcpForwarding no
AllowAgentForwarding no

# Jaga koneksi agar tidak putus saat proses agentic berlangsung lama
ClientAliveInterval 60
ClientAliveCountMax 5`;

    const aclFilename = "tailscale-acl.hujson";
    const aclCode = `{
  // Tempel di Tailscale Admin Console -> Access Controls
  "tagOwners": {
    "tag:muse-agent": ["autogroup:admin"],
    "tag:muse-pc": ["autogroup:admin"]
  },
  "acls": [
    // Admin pribadi Anda bebas mengakses semua perangkat
    {
      "action": "accept",
      "src": ["autogroup:admin"],
      "dst": ["*:*"]
    },
    // Muse AI HANYA diizinkan mengakses SSH (port 22) ke PC khusus
    {
      "action": "accept",
      "src": ["tag:muse-agent"],
      "dst": ["tag:muse-pc:22"]
    }
  ]${
    authMode === "tailscale-ssh"
      ? `,
  "ssh": [
    {
      "action": "accept",
      "src": ["tag:muse-agent", "autogroup:admin"],
      "dst": ["tag:muse-pc"],
      "users": ["${username}"]
    }
  ]`
      : ""
  }
}`;

    const promptFilename = "muse-ai-system-prompt.txt";
    const promptCode = `Saya telah menyiapkan PC khusus (Dedicated Agent Node) di Tailnet dengan konfigurasi berikut:
- Hostname Tailscale (MagicDNS): ${hostname}
- Username SSH (non-root): ${username}
- Direktori kerja utama: ${os === "windows" ? "C:\\muse-workspace" : `/home/${username}/workspace`}
- Metode koneksi: ${authMode === "tailscale-ssh" ? "Tailscale SSH" : "OpenSSH Key-Only Port 22 via Tailscale"}

Aturan kerja wajib saat menjalankan mode Full Agentic:
1. Selalu jalankan pekerjaan pembuatan file, git clone, build, dan skrip hanya di dalam direktori kerja utama.
2. Untuk proses yang berjalan lebih dari 30 detik (server, build, download, testing), jalankan di dalam sesi tmux agar tidak terputus.
3. Jangan pernah mengubah konfigurasi jaringan Tailscale, firewall, atau file di /etc tanpa meminta konfirmasi eksplisit dari saya terlebih dahulu.
4. Setelah selesai menjalankan tugas, tampilkan ringkasan perubahan file dan hasil verifikasi command.

Sekarang, silakan uji koneksi SSH ke ${username}@${hostname}, cek versi OS serta status tmux, lalu laporkan hasilnya.`;

    return {
      setup: { filename: setupFilename, code: setupCode },
      sshd: { filename: sshdFilename, code: sshdCode },
      acl: { filename: aclFilename, code: aclCode },
      prompt: { filename: promptFilename, code: promptCode }
    };
  }

  function initGenerator() {
    const inputs = document.querySelectorAll("#configForm input, #configForm select");
    const tabs = document.querySelectorAll(".output-tab");
    const codeEl = document.getElementById("generatedCode");
    const fileEl = document.getElementById("outputFilename");

    const renderOutput = () => {
      const outputs = buildGeneratedOutputs();
      const active = outputs[activeOutputTab] || outputs.setup;
      fileEl.textContent = active.filename;
      codeEl.textContent = active.code;
    };

    inputs.forEach((el) => el.addEventListener("input", renderOutput));
    inputs.forEach((el) => el.addEventListener("change", renderOutput));

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        activeOutputTab = tab.dataset.tab;
        renderOutput();
      });
    });

    document.getElementById("copyOutputBtn").addEventListener("click", () => {
      copyText(codeEl.textContent);
    });

    document.getElementById("downloadOutputBtn").addEventListener("click", () => {
      const blob = new Blob([codeEl.textContent], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileEl.textContent;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Mengunduh ${fileEl.textContent}`);
    });

    renderOutput();
  }

  // Readiness checklist
  function renderChecklist() {
    const container = document.getElementById("readinessItems");
    container.innerHTML = READINESS_ITEMS.map((item) => {
      const checked = checkedReadiness.includes(item.id);
      return `
        <label class="check-item">
          <input type="checkbox" data-check-id="${item.id}" ${checked ? "checked" : ""} />
          <span>${escapeHtml(item.text)}</span>
        </label>
      `;
    }).join("");

    container.querySelectorAll("input[type='checkbox']").forEach((box) => {
      box.addEventListener("change", () => {
        const id = box.dataset.checkId;
        if (box.checked) {
          if (!checkedReadiness.includes(id)) checkedReadiness = [...checkedReadiness, id];
        } else {
          checkedReadiness = checkedReadiness.filter((x) => x !== id);
        }
        saveJson(STORAGE_KEYS.checklist, checkedReadiness);
        updateReadinessScore();
      });
    });

    document.getElementById("resetChecklistBtn").addEventListener("click", () => {
      checkedReadiness = [];
      saveJson(STORAGE_KEYS.checklist, checkedReadiness);
      renderChecklist();
      showToast("Checklist di-reset.");
    });

    updateReadinessScore();
  }

  function updateReadinessScore() {
    const pct = Math.round((checkedReadiness.length / READINESS_ITEMS.length) * 100);
    document.getElementById("readinessScore").textContent = pct + "%";
    const verdict = document.getElementById("readinessVerdict");

    if (pct === 100) {
      verdict.textContent = "Siap Penuh! PC khusus Anda memenuhi standar aman agentic.";
    } else if (pct >= 65) {
      verdict.textContent = "Cukup baik — selesaikan sisa item kritis sebelum full otonom.";
    } else if (pct > 0) {
      verdict.textContent = "Masih berisiko — pastikan isolasi device, SSH key, dan ACL selesai.";
    } else {
      verdict.textContent = "Centang item yang sudah Anda terapkan.";
    }
  }

  // Bootstrap
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initMobileNav();
    initArchitecture();
    renderTutorial();
    initCriticalPoints();
    initGenerator();
    renderChecklist();
  });
})();
