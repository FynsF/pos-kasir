/* ==========================================================================
   PWA.JS — FYNCOFFEE POS V11
   - Daftarkan service worker (aplikasi bisa dibuka offline)
   - Notifikasi "Pasang aplikasi" saat web dibuka (Android/Windows/Mac/ChromeOS + panduan iOS)
   - Notifikasi versi baru + minta penyimpanan permanen (agar data offline tidak dihapus browser)
   ========================================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const DISMISS_KEY = "fyn_install_dismissed";
  const DISMISS_MS = 3 * 24 * 60 * 60 * 1000; // sembunyikan 3 hari setelah "Nanti"
  const say = (m, t) => { if (typeof window.toast === "function") window.toast(m, t || "info"); };

  let deferredPrompt = null;
  let card = null;

  /* ---------- Deteksi lingkungan ---------- */
  const isStandalone = () =>
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    (window.matchMedia && window.matchMedia("(display-mode: window-controls-overlay)").matches) ||
    window.navigator.standalone === true;

  const ua = navigator.userAgent || "";
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);

  /* ---------- Kartu notifikasi ---------- */
  function hapusKartu() {
    if (card) { card.classList.remove("show"); const c = card; setTimeout(() => c.remove(), 300); card = null; }
  }

  function buatKartu({ judul, isi, aksi }) {
    hapusKartu();
    const el = document.createElement("div");
    el.className = "pwa-card";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", judul);
    el.innerHTML =
      '<div class="pwa-card-icon"><img src="icons/icon-96.png" alt="" width="44" height="44" /></div>' +
      '<div class="pwa-card-body"><strong></strong><p></p><div class="pwa-card-actions"></div></div>';
    el.querySelector("strong").textContent = judul;
    const para = el.querySelector("p");
    if (Array.isArray(isi)) {
      const ul = document.createElement("ul");
      ul.className = "pwa-card-list";
      isi.forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); });
      para.replaceWith(ul);
    } else {
      para.textContent = isi;
    }
    const wadah = el.querySelector(".pwa-card-actions");
    aksi.forEach((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + (a.primer ? "btn-primary" : "btn-ghost");
      b.textContent = a.label;
      b.addEventListener("click", a.onClick);
      wadah.appendChild(b);
    });
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    card = el;
  }

  function tundaPemasangan() {
    LS.set(DISMISS_KEY, String(Date.now()));
    hapusKartu();
  }

  function sudahDitunda() {
    const t = Number(LS.get(DISMISS_KEY) || 0);
    return t && Date.now() - t < DISMISS_MS;
  }

  /* ---------- Pasang ---------- */
  async function pasang() {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const hasil = await deferredPrompt.userChoice;
        if (hasil && hasil.outcome === "accepted") say("Memasang aplikasi…", "success");
      } catch (e) { /* diabaikan */ }
      deferredPrompt = null;
      hapusKartu();
      tampilkanTombolTopbar();
      return;
    }
    if (isIOS) tampilkanPanduan();
    else tampilkanDiagnosa();
  }

  /* ---------- Diagnosa: kenapa belum bisa dipasang ---------- */
  async function diagnosa() {
    const out = [];
    const ok = (b, t) => out.push((b ? "\u2713 " : "\u2717 ") + t);

    const aman = location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    ok(aman, aman ? "Alamat aman (HTTPS)" : "Alamat BUKAN HTTPS. Wajib HTTPS (mis. GitHub Pages)");

    const webview = /; wv\)|FBAN|FBAV|Instagram|\bLine\//i.test(ua);
    ok(!webview, webview ? "Dibuka di dalam aplikasi lain (WhatsApp/Instagram dll). Buka lewat Chrome" : "Dibuka di browser biasa");

    let reg = null;
    try { reg = await navigator.serviceWorker.getRegistration(); } catch (e) { /* abaikan */ }
    ok(!!(reg && (reg.active || reg.installing || reg.waiting)), reg ? "Service worker aktif" : "Service worker BELUM terdaftar. Pastikan sw.js ada di folder yang sama dengan index.html");

    try {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link) throw new Error("tidak ada link manifest");
      const r = await fetch(link.href, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const m = await r.json();
      ok(true, "Manifest terbaca");
      const base = new URL(link.href, location.href);
      for (const n of [192, 512]) {
        const ic = (m.icons || []).find((i) => String(i.sizes || "").split(" ").includes(n + "x" + n));
        if (!ic) { ok(false, "Ikon " + n + "px tidak ada di manifest"); continue; }
        try {
          const ri = await fetch(new URL(ic.src, base), { cache: "no-store" });
          ok(ri.ok, ri.ok ? "Ikon " + n + "px terbaca" : "Ikon " + n + "px TIDAK ditemukan (" + ic.src + "). Upload folder icons");
        } catch (e) { ok(false, "Ikon " + n + "px gagal dimuat (" + ic.src + ")"); }
      }
    } catch (e) {
      ok(false, "Manifest tidak terbaca (" + (e.message || e) + "). Upload manifest.webmanifest");
    }

    if (isStandalone()) out.push("\u2713 Sudah berjalan sebagai aplikasi terpasang");
    else ok(!!deferredPrompt, deferredPrompt ? "Browser siap memasang. Tekan Pasang" : "Browser belum menawarkan pemasangan (normal jika sudah pernah dipasang / bukan Chrome)");
    return out;
  }

  async function tampilkanDiagnosa() {
    buatKartu({ judul: "Memeriksa pemasangan…", isi: "Sebentar…", aksi: [] });
    const hasil = await diagnosa();
    hasil.push("Manual: menu \u22ee di Chrome \u2192 \u201cInstal aplikasi\u201d atau \u201cTambahkan ke layar utama\u201d. Jika sudah pernah dipasang, cari ikon FYN POS di layar utama / laci aplikasi.");
    buatKartu({
      judul: "Cek pemasangan aplikasi",
      isi: hasil,
      aksi: [
        deferredPrompt ? { label: "Pasang", primer: true, onClick: pasang } : { label: "Cek ulang", primer: true, onClick: tampilkanDiagnosa },
        { label: "Tutup", primer: false, onClick: hapusKartu },
      ],
    });
  }

  function tampilkanPanduan() {
    let isi;
    if (isIOS) {
      isi = "Di Safari: ketuk ikon Bagikan (kotak dengan panah ke atas), pilih “Tambah ke Layar Utama”, lalu ketuk Tambah.";
    } else if (isAndroid) {
      isi = "Di Chrome: ketuk menu ⋮ di kanan atas, lalu pilih “Instal aplikasi” atau “Tambahkan ke layar utama”.";
    } else {
      isi = "Di Chrome/Edge: klik ikon instal di kolom alamat (kanan), atau menu ⋮ lalu “Instal FYNCOFFEE POS”.";
    }
    buatKartu({
      judul: "Cara memasang aplikasi",
      isi: isi + " Setelah terpasang, aplikasi bisa dibuka dari layar utama dan tetap jalan saat offline.",
      aksi: [{ label: "Mengerti", primer: true, onClick: hapusKartu }],
    });
  }

  function tawarkanPasang() {
    if (isStandalone() || sudahDitunda() || card) return;
    buatKartu({
      judul: "Pasang FYNCOFFEE POS",
      isi: isIOS
        ? "Simpan ke layar utama supaya terbuka seperti aplikasi dan tetap bisa dipakai saat offline."
        : "Pasang sebagai aplikasi agar terbuka cepat, layar penuh, dan tetap bisa dipakai saat offline.",
      aksi: [
        { label: isIOS ? "Lihat caranya" : "Pasang", primer: true, onClick: pasang },
        { label: "Nanti", primer: false, onClick: tundaPemasangan },
      ],
    });
  }

  /* ---------- Tombol di topbar ---------- */
  function tampilkanTombolTopbar() {
    const btn = $("btnInstall");
    if (!btn) return;
    btn.hidden = isStandalone();
  }

  /* ---------- Event instalasi ---------- */
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    tampilkanTombolTopbar();
    setTimeout(tawarkanPasang, 1500);
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    hapusKartu();
    tampilkanTombolTopbar();
    say("Aplikasi berhasil dipasang. Buka dari layar utama.", "success");
  });

  /* ---------- Service worker + pembaruan ---------- */
  function pantauPembaruan(reg) {
    const tampilkanUpdate = (worker) => {
      buatKartu({
        judul: "Versi baru tersedia",
        isi: "Muat ulang untuk memakai versi terbaru. Keranjang yang sedang dibuat tidak hilang.",
        aksi: [
          { label: "Muat ulang", primer: true, onClick: () => worker.postMessage({ type: "SKIP_WAITING" }) },
          { label: "Nanti", primer: false, onClick: hapusKartu },
        ],
      });
    };

    if (reg.waiting && navigator.serviceWorker.controller) tampilkanUpdate(reg.waiting);

    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener("statechange", () => {
        if (w.state === "installed") {
          if (navigator.serviceWorker.controller) tampilkanUpdate(w);
          else say("Aplikasi siap dipakai offline.", "success");
        }
      });
    });
  }

  function daftarkanSW() {
    if (!("serviceWorker" in navigator)) return;
    const aman = location.protocol === "https:" || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (!aman) {
      console.warn("[PWA] Service worker butuh HTTPS (atau localhost). Mode offline tidak aktif.");
      return;
    }

    let sudahReload = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (sudahReload) return;
      sudahReload = true;
      location.reload();
    });

    navigator.serviceWorker
      .register("sw.js", { scope: "./", updateViaCache: "none" })
      .then((reg) => {
        pantauPembaruan(reg);
        // cek versi baru tiap kali aplikasi dibuka kembali / tiap 30 menit
        const cek = () => { try { reg.update(); } catch (e) {} };
        setInterval(cek, 30 * 60 * 1000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) cek(); });
      })
      .catch((err) => console.warn("[PWA] Gagal mendaftarkan service worker:", err));
  }

  /* ---------- Penyimpanan permanen (lindungi antrean offline) ---------- */
  function mintaPenyimpananPermanen() {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (e) {}
  }

  /* ---------- Pintasan manifest: ?view=riwayat ---------- */
  function bukaViewDariUrl() {
    try {
      const v = new URLSearchParams(location.search).get("view");
      if ((v === "riwayat" || v === "kasir") && typeof window.setView === "function") window.setView(v);
    } catch (e) {}
  }

  function init() {
    tampilkanTombolTopbar();
    const btn = $("btnInstall");
    if (btn) btn.addEventListener("click", pasang);
    daftarkanSW();
    mintaPenyimpananPermanen();
    bukaViewDariUrl();

    // Jika browser tidak memicu prompt dalam 5 dtk -> tetap tawarkan (membuka pengecekan)
    if (!isIOS) setTimeout(() => { if (!deferredPrompt && !isStandalone()) tawarkanPasang(); }, 5000);
    try { if (new URLSearchParams(location.search).get("cek") === "1") setTimeout(tampilkanDiagnosa, 1200); } catch (e) {}

    // iOS tidak punya beforeinstallprompt -> tawarkan manual
    if (isIOS && !isStandalone()) setTimeout(tawarkanPasang, 2500);

    window.matchMedia && window.matchMedia("(display-mode: standalone)").addEventListener &&
      window.matchMedia("(display-mode: standalone)").addEventListener("change", tampilkanTombolTopbar);
  }

  window.FynPWA = { pasang, tawarkanPasang, isStandalone, diagnosa };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
