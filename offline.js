/* ==========================================================================
   OFFLINE.JS — FYNCOFFEE POS V11
   1) Menu/produk terakhir disimpan di perangkat -> tetap tampil saat internet mati.
   2) Transaksi saat offline masuk ANTREAN lokal (struk tetap bisa dicetak),
      lalu otomatis dikirim ke Google Spreadsheet begitu internet kembali.
      Pengiriman memakai request_id yang sama -> server menolak dobel-simpan.
   Dimuat SETELAH script.js dan history.js.
   ========================================================================== */
(function () {
  "use strict";

  const QUEUE_KEY = "fyn_offline_queue_v1";
  const PRODUK_KEY = "fyn_cache_produk_v1";
  const $ = (id) => document.getElementById(id);
  const say = (m, t) => { if (typeof toast === "function") toast(m, t || "info"); };

  /* ---------------- penyimpanan ---------------- */
  function baca(key, def) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function tulis(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  const antrean = () => { const q = baca(QUEUE_KEY, []); return Array.isArray(q) ? q : []; };
  const simpanAntrean = (q) => tulis(QUEUE_KEY, q);

  /* ---------------- 1. cache produk ---------------- */
  const apiGetAsli = window.apiGet;
  if (typeof apiGetAsli === "function") {
    window.apiGet = async function (params) {
      const produk = params && params.action === "produk";
      try {
        const hasil = await apiGetAsli.apply(this, arguments);
        if (produk && hasil && Array.isArray(hasil.data) && hasil.data.length) {
          tulis(PRODUK_KEY, { at: Date.now(), result: hasil });
        }
        return hasil;
      } catch (err) {
        if (produk) {
          const c = baca(PRODUK_KEY, null);
          if (c && c.result && Array.isArray(c.result.data)) {
            const jam = new Date(c.at).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
            say("Offline: memakai menu tersimpan (" + jam + ")", "info");
            return c.result;
          }
        }
        throw err;
      }
    };
  }

  /* ---------------- 2. antrean transaksi ---------------- */
  const pad = (n) => String(n).padStart(2, "0");
  function invoiceLokal() {
    const d = new Date();
    return "OFF-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + "-" + Math.floor(Math.random() * 900 + 100);
  }

  function antrekanTransaksi(metode, uangDiterima) {
    if (sedangMemproses) return;
    if (!keranjang.length) { say("Keranjang masih kosong", "error"); return; }

    const metodeFinal = String(metode || "").trim().toUpperCase();
    if (!["CASH", "QRIS", "TRANSFER", "DEBIT", "E-WALLET"].includes(metodeFinal)) {
      say("Metode pembayaran tidak valid: " + metodeFinal, "error");
      return;
    }
    const total = hitungTotal();
    if (metodeFinal === "CASH" && Number(uangDiterima) < total) {
      say("Uang diterima kurang dari total", "error");
      return;
    }

    sedangMemproses = true;
    try {
      const items = keranjang.map((i) => ({
        id_produk: i.id_produk,
        nama_produk: i.nama_produk,
        harga_modal: Number(i.harga_modal) || 0,
        harga_jual: Number(i.harga_jual) || 0,
        qty: Number(i.qty) || 0,
        subtotal: (Number(i.harga_jual) || 0) * (Number(i.qty) || 0),
      }));
      const uang = metodeFinal === "CASH" ? Number(uangDiterima) || 0 : total;
      const meta = ambilMetaPesanan();
      const inv = invoiceLokal();
      const requestId = typeof buatRequestId === "function" ? buatRequestId() : "off-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
      const sekarang = new Date();

      const payload = {
        action: "simpan",
        request_id: requestId,
        kasir: namaKasir,
        metode_pembayaran: metodeFinal,
        status: "Lunas",
        uang_diterima: metodeFinal === "CASH" ? uang : 0,
        catatan: meta.catatan,
        items: items.map((i) => ({ id_produk: i.id_produk, qty: i.qty })),
      };

      const rec = {
        id: inv, invoice: inv,
        tanggal: formatTanggalLengkap(),
        tanggal_iso: sekarang.toISOString(),
        kasir: namaKasir,
        items,
        total_item: items.reduce((s, i) => s + i.qty, 0),
        subtotal: total, diskon: 0, pajak: 0, total,
        metode: metodeFinal, metode_pembayaran: metodeFinal,
        bayar: uang, uang_diterima: uang,
        kembali: metodeFinal === "CASH" ? Math.max(0, uang - total) : 0,
        kembalian: metodeFinal === "CASH" ? Math.max(0, uang - total) : 0,
        status: "Menunggu sinkron",
        tipe_pesanan: meta.tipe, pelanggan: meta.pelanggan, catatan: meta.catatanUser,
        offline: true,
      };

      const q = antrean();
      q.push({ inv, payload, record: rec, ts: Date.now() });
      if (!simpanAntrean(q)) {
        say("Penyimpanan perangkat penuh. Transaksi TIDAK disimpan — sambungkan internet.", "error");
        return;
      }

      // kurangi stok tampilan agar tidak terjual berlebih
      try {
        items.forEach((it) => {
          const p = produk.find((x) => x.id === String(it.id_produk));
          if (p) p.stok = Math.max(0, (Number(p.stok) || 0) - it.qty);
        });
        if (typeof renderProduk === "function") renderProduk();
      } catch (e) { /* tampilan saja */ }

      percobaanBayar = null;
      lastTransaksi = rec;
      try { localStorage.setItem("transaksi", JSON.stringify(rec)); } catch (e) {}
      if (typeof riwayatSimpan === "function") riwayatSimpan(rec);
      if (window.FynSound) FynSound.play("success");
      tampilReceipt(rec);
      keranjang = [];
      renderCart();
      tutupCashModal();
      say("Offline: transaksi disimpan & akan dikirim otomatis saat online", "success");
      perbaruiBar();
    } catch (e) {
      console.error("[OFFLINE] gagal antre:", e);
      say("Gagal menyimpan transaksi offline: " + (e.message || e), "error");
    } finally {
      sedangMemproses = false;
    }
  }

  const prosesAsli = window.prosesPembayaran;
  if (typeof prosesAsli === "function") {
    window.prosesPembayaran = function (metode, uang) {
      if (!navigator.onLine) return antrekanTransaksi(metode, uang);
      return prosesAsli.apply(this, arguments);
    };
  }

  /* ---------------- sinkronisasi ---------------- */
  let sinkron = false;
  const galatJaringan = (m) => /terhubung|terlalu lama|offline|HTTP 5|HTTP 0|tidak valid|Failed to fetch|network/i.test(String(m || ""));

  async function sinkronkan() {
    if (sinkron || !navigator.onLine) return;
    let q = antrean();
    if (!q.some((x) => !x.gagal)) return;

    sinkron = true;
    perbaruiBar();
    let berhasil = 0;
    try {
      for (const item of q.slice()) {
        if (item.gagal) continue;
        try {
          const res = await apiPost(item.payload);
          if (!res || res.status !== "success") throw new Error((res && res.message) || "Ditolak server");

          const invBaru = res.invoice || res.id || item.inv;
          const baru = Object.assign({}, item.record, {
            id: invBaru, invoice: invBaru,
            status: res.status_transaksi || "Lunas",
            total: Number(res.total ?? item.record.total),
            subtotal: Number(res.total ?? item.record.total),
            offline: false,
          });
          if (typeof riwayatHapus === "function") riwayatHapus(item.inv);
          if (typeof riwayatSimpan === "function") riwayatSimpan(baru);
          if (lastTransaksi && lastTransaksi.invoice === item.inv) lastTransaksi = baru;

          q = antrean().filter((x) => x.inv !== item.inv);
          simpanAntrean(q);
          berhasil++;
        } catch (e) {
          if (galatJaringan(e.message)) break; // internet belum stabil -> coba lagi nanti
          // ditolak server (stok kurang, produk nonaktif, dll) -> tandai, jangan hilang
          q = antrean().map((x) => (x.inv === item.inv ? Object.assign({}, x, { gagal: String(e.message || e) }) : x));
          simpanAntrean(q);
          say("Transaksi " + item.inv + " ditolak server: " + (e.message || e), "error");
        }
      }
    } finally {
      sinkron = false;
      perbaruiBar();
    }
    if (berhasil) {
      say(berhasil + " transaksi offline berhasil dikirim", "success");
      if (typeof ambilProduk === "function") ambilProduk();
    }
  }

  /* ---------------- indikator ---------------- */
  let bar = null;
  function pastikanBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.className = "offline-bar";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    bar.innerHTML = '<span class="offline-bar-dot"></span><span class="offline-bar-text"></span><button type="button" class="offline-bar-btn" hidden></button>';
    document.body.appendChild(bar);
    bar.querySelector("button").addEventListener("click", kelolaGagal);
    return bar;
  }

  function perbaruiBar() {
    const q = antrean();
    const gagal = q.filter((x) => x.gagal);
    const menunggu = q.length - gagal.length;
    const b = pastikanBar();
    const teks = b.querySelector(".offline-bar-text");
    const tombol = b.querySelector("button");
    let tampil = true;
    tombol.hidden = true;

    if (gagal.length) {
      b.dataset.state = "error";
      teks.textContent = gagal.length + " transaksi offline ditolak server";
      tombol.hidden = false;
      tombol.textContent = "Lihat";
    } else if (!navigator.onLine) {
      b.dataset.state = "offline";
      teks.textContent = "Mode offline" + (menunggu ? " · " + menunggu + " transaksi menunggu kirim" : " · transaksi disimpan di perangkat");
    } else if (menunggu) {
      b.dataset.state = "sync";
      teks.textContent = sinkron ? "Mengirim " + menunggu + " transaksi…" : menunggu + " transaksi menunggu kirim";
      tombol.hidden = sinkron;
      tombol.textContent = "Kirim";
      tombol.onclick = sinkronkan;
    } else {
      tampil = false;
    }
    b.classList.toggle("show", tampil);
  }

  function kelolaGagal() {
    const q = antrean();
    const gagal = q.filter((x) => x.gagal);
    if (!gagal.length) { sinkronkan(); return; }
    const daftar = gagal.map((x) => "• " + x.inv + " — Rp " + (x.record.total || 0).toLocaleString("id-ID") + "\n   " + x.gagal).join("\n");
    const hapus = confirm(
      "Transaksi ini ditolak server dan belum tercatat di spreadsheet:\n\n" + daftar +
      "\n\nOK = hapus dari antrean (catat manual bila perlu)\nBatal = simpan & coba kirim ulang",
    );
    if (hapus) {
      gagal.forEach((x) => { if (typeof riwayatHapus === "function") riwayatHapus(x.inv); });
      simpanAntrean(q.filter((x) => !x.gagal));
    } else {
      simpanAntrean(q.map((x) => { const { gagal: _g, ...sisa } = x; return sisa; }));
      sinkronkan();
    }
    perbaruiBar();
  }

  /* ---------------- pasang ---------------- */
  window.addEventListener("online", () => { perbaruiBar(); setTimeout(sinkronkan, 800); });
  window.addEventListener("offline", perbaruiBar);
  setInterval(() => { if (navigator.onLine) sinkronkan(); }, 30000);

  window.FynOffline = { sinkronkan, antrean, perbaruiBar };

  const mulai = () => { perbaruiBar(); if (navigator.onLine) setTimeout(sinkronkan, 1500); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mulai);
  else mulai();
})();
