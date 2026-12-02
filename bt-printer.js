/* ==========================================================================
   BT-PRINTER.JS — FYNCOFFEE POS V11
   Cetak struk langsung ke printer thermal Bluetooth (ESC/POS), 56 mm, 58 mm & 80 mm.

   Jalur cetak (urutan otomatis: Bluetooth BLE -> cetak browser):
     1. ble     Web Bluetooth (Chrome/Edge di Android, Windows, macOS, ChromeOS; wajib HTTPS)
                -> untuk printer BLE (mayoritas printer 58 mm model baru)
     2. rawbt   Aplikasi RawBT (Android) -> untuk printer Bluetooth klasik (SPP)
     3. serial  Web Serial (Chrome/Edge desktop) -> printer Bluetooth yang dipasangkan sbg port COM
     4. browser Dialog cetak bawaan browser/OS (cadangan terakhir, selalu tersedia)
   ========================================================================== */
(function () {
  "use strict";

  const root = typeof window !== "undefined" ? window : globalThis;
  const HAS_DOM = typeof document !== "undefined";
  const CFG_KEY = "fyn_printer_cfg_v1";

  const DEFAULTS = {
    method: "auto", // auto | ble | rawbt | serial | browser
    width: 58, // 58 | 80 (mm)
    autoPrint: false, // cetak otomatis setelah pembayaran
    cut: false, // potong kertas (hanya printer ber-cutter)
    drawer: false, // buka laci kas (printer dgn port RJ11)
    logo: true,
    copies: 1,
    feed: 4, // baris kosong di akhir struk
    deviceId: "",
    deviceName: "",
  };

  /* ======================================================================
     UTIL
     ====================================================================== */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => (HAS_DOM ? document.getElementById(id) : null);

  function toastMsg(msg, type) {
    if (typeof root.toast === "function") root.toast(msg, type || "info");
    else if (typeof console !== "undefined") console.log("[PRINTER]", msg);
  }

  // lebar kertas yang didukung: 56, 58, 80 (mm)
  const normWidth = (w) => ([56, 58, 80].includes(Number(w)) ? Number(w) : 58);

  function loadCfg() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(CFG_KEY);
      const c = raw ? JSON.parse(raw) : {};
      const cfg = Object.assign({}, DEFAULTS, c);
      cfg.width = normWidth(cfg.width);
      cfg.copies = Math.min(3, Math.max(1, parseInt(cfg.copies, 10) || 1));
      cfg.feed = Math.min(10, Math.max(0, parseInt(cfg.feed, 10) || 0));
      return cfg;
    } catch (e) {
      return Object.assign({}, DEFAULTS);
    }
  }
  function saveCfg(patch) {
    const cfg = Object.assign(loadCfg(), patch || {});
    try { root.localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {}
    return cfg;
  }

  const supportsBLE = () => !!(root.navigator && root.navigator.bluetooth);
  const supportsSerial = () => !!(root.navigator && root.navigator.serial);
  const isAndroid = () => /android/i.test((root.navigator && root.navigator.userAgent) || "");
  const secureCtx = () => (typeof root.isSecureContext === "boolean" ? root.isSecureContext : true);

  /* ======================================================================
     ENCODER ESC/POS
     ====================================================================== */
  const ESC = 0x1b;
  const GS = 0x1d;
  const LF = 0x0a;

  const CMD = {
    init: [ESC, 0x40],
    codepage437: [ESC, 0x74, 0x00],
    alignLeft: [ESC, 0x61, 0],
    alignCenter: [ESC, 0x61, 1],
    alignRight: [ESC, 0x61, 2],
    boldOn: [ESC, 0x45, 1],
    boldOff: [ESC, 0x45, 0],
    sizeNormal: [GS, 0x21, 0x00],
    sizeDouble: [GS, 0x21, 0x11],
    sizeTall: [GS, 0x21, 0x01],
    cut: [GS, 0x56, 0x42, 0x00],
    drawer: [ESC, 0x70, 0x00, 0x19, 0xfa],
  };

  // Ubah teks ke ASCII aman (printer murah tidak punya glyph Unicode)
  function ascii(str) {
    const map = {
      "\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-",
      "\u00b7": "-", "\u2022": "-", "\u2026": "...", "\u00d7": "x", "\u2605": "*", "\u2713": "v",
      "\u00a0": " ", "\t": " ",
    };
    let s = String(str == null ? "" : str);
    s = s.replace(/[\u2019\u2018\u201c\u201d\u2013\u2014\u00b7\u2022\u2026\u00d7\u2605\u2713\u00a0\t]/g, (c) => map[c] || "");
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    s = s.replace(/[\r\n]+/g, " ");
    return s.replace(/[^\x20-\x7e]/g, "?"); // buang karakter di luar ASCII tercetak
  }

  function bytesOf(text) {
    const s = ascii(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function concat(parts) {
    let len = 0;
    parts.forEach((p) => (len += p.length));
    const out = new Uint8Array(len);
    let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }

  const u8 = (arr) => Uint8Array.from(arr);

  function rupiahNum(n) {
    const v = Math.round(Number(n) || 0);
    const neg = v < 0;
    const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (neg ? "-" : "") + s;
  }
  const rp = (n) => "Rp " + rupiahNum(n);

  function wrapText(text, width) {
    const words = ascii(text).trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    words.forEach((w) => {
      while (w.length > width) { // kata lebih panjang dari baris
        if (cur) { lines.push(cur); cur = ""; }
        lines.push(w.slice(0, width));
        w = w.slice(width);
      }
      if (!cur) cur = w;
      else if ((cur + " " + w).length <= width) cur += " " + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }

  // kiri ........ kanan dalam lebar `cols`
  function row(left, right, cols) {
    left = ascii(left);
    right = ascii(right);
    const space = cols - left.length - right.length;
    if (space >= 1) return left + " ".repeat(space) + right;
    const maxLeft = Math.max(0, cols - right.length - 1);
    return left.slice(0, maxLeft) + " " + right;
  }

  /* ----- Ambil data toko dari script.js (fallback bila belum ada) ----- */
  function toko() {
    /* eslint-disable no-undef */
    return {
      nama: typeof NAMA_TOKO !== "undefined" ? NAMA_TOKO : "FYNCOFFEE",
      alamat: typeof ALAMAT_TOKO !== "undefined" ? ALAMAT_TOKO : "",
      telp: typeof TELP_TOKO !== "undefined" ? TELP_TOKO : "",
      footer: typeof FOOTER_STRUK !== "undefined" ? FOOTER_STRUK : "Terima kasih atas kunjungan Anda",
      catatan: typeof CATATAN_STRUK !== "undefined" ? CATATAN_STRUK : "",
    };
    /* eslint-enable no-undef */
  }

  /**
   * Bangun isi struk (tanpa logo) -> Uint8Array
   * @param {object} data  transaksi (format script.js / riwayat)
   * @param {object} opt   { width, cut, drawer, feed, store, logoBytes }
   */
  function buildReceipt(data, opt) {
    opt = opt || {};
    const width = normWidth(opt.width);
    const cols = width === 80 ? 48 : 32;
    const st = opt.store || toko();
    const P = [];
    const add = (...x) => x.forEach((b) => P.push(b instanceof Uint8Array ? b : u8(b)));
    const text = (s) => add(bytesOf(s), [LF]);
    const line = (ch) => text((ch || "-").repeat(cols));

    const items = Array.isArray(data.items) ? data.items : [];
    const metode = String(data.metode_pembayaran || data.metode || "").toUpperCase();
    const invoice = data.invoice || data.id || "-";
    const status = String(data.status || "Lunas").toUpperCase();
    const total = Number(data.total) || 0;
    const bayar = Number(data.uang_diterima ?? data.bayar) || 0;
    const kembali = Number(data.kembalian ?? data.kembali) || 0;
    const totalItem = Number(data.total_item) || items.reduce((s, i) => s + (Number(i.qty) || 0), 0);

    add(CMD.init, CMD.codepage437);
    if (opt.drawer) add(CMD.drawer);

    if (opt.logoBytes && opt.logoBytes.length) {
      add(CMD.alignCenter, opt.logoBytes, [LF]);
    }

    // ----- Kepala -----
    add(CMD.alignCenter, CMD.boldOn);
    add(width === 80 ? CMD.sizeDouble : CMD.sizeTall);
    wrapText(st.nama, width === 80 ? 24 : 32).forEach(text);
    add(CMD.sizeNormal, CMD.boldOff);
    if (st.alamat) wrapText(st.alamat, cols).forEach(text);
    if (st.telp) text(st.telp);

    add(CMD.alignLeft);
    line();

    const meta = (label, val) => {
      if (val === undefined || val === null || String(val).trim() === "") return;
      const l = label.padEnd(10, " ");
      const avail = cols - l.length;
      const lines = wrapText(String(val), avail);
      lines.forEach((t, i) => text((i === 0 ? l : " ".repeat(l.length)) + t));
    };
    meta("Invoice", invoice);
    meta("Waktu", data.tanggal || data.waktu || "");
    meta("Kasir", data.kasir || "");
    meta("Tipe", data.tipe_pesanan || "");
    meta("Pelanggan", data.pelanggan || "");

    line();

    // ----- Item -----
    if (!items.length) {
      add(CMD.alignCenter); text("-"); add(CMD.alignLeft);
    }
    items.forEach((it) => {
      const qty = Number(it.qty) || 0;
      const harga = Number(it.harga_jual ?? it.harga) || 0;
      const sub = Number(it.subtotal ?? harga * qty) || 0;
      wrapText(it.nama_produk || it.nama || "-", cols).forEach(text);
      text(row("  " + qty + " x " + rupiahNum(harga), rupiahNum(sub), cols));
    });

    line();

    // ----- Total -----
    text(row("Total Item", String(totalItem), cols));
    add(CMD.boldOn);
    text(row("TOTAL", rp(total), cols));
    add(CMD.boldOff);

    if (metode === "CASH") {
      text(row("Tunai", rp(bayar), cols));
      text(row("Kembali", rp(kembali), cols));
    } else {
      text(row("Metode", metode || "-", cols));
    }
    text(row("Status", status, cols));

    if (data.catatan) {
      line();
      wrapText("Catatan: " + data.catatan, cols).forEach(text);
    }

    line();

    // ----- Kaki -----
    add(CMD.alignCenter);
    if (st.footer) wrapText(st.footer, cols).forEach(text);
    if (st.catatan) wrapText(st.catatan, cols).forEach(text);
    text("");
    text("*** " + invoice + " ***");
    add(CMD.alignLeft);

    const feed = Math.max(0, Number(opt.feed ?? 4));
    add([ESC, 0x64, feed]);
    if (opt.cut) add(CMD.cut);

    return concat(P);
  }

  /* ----- Logo -> raster ESC/POS (GS v 0), dipecah per pita 64 baris ----- */
  async function buildLogoBytes(width) {
    if (!HAS_DOM) return null;
    try {
      const target = width === 80 ? 224 : 160; // kelipatan 8, di bawah lebar cetak
      const img = new Image();
      img.src = "Logo struk.png";
      await Promise.race([
        new Promise((res, rej) => { img.onload = res; img.onerror = rej; }),
        sleep(2000).then(() => { throw new Error("timeout logo"); }),
      ]);
      const ratio = img.naturalHeight / img.naturalWidth;
      const w = target;
      const h = Math.max(8, Math.round(w * ratio));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      return packRaster(px, w, h);
    } catch (e) {
      console.warn("[PRINTER] Logo dilewati:", e && e.message);
      return null; // logo gagal TIDAK boleh menggagalkan cetak
    }
  }

  // RGBA -> hitam/putih 1-bit, dipecah per pita 64 baris (GS v 0)
  function packRaster(px, w, h) {
    const bpr = w / 8;
    const parts = [];
    for (let y0 = 0; y0 < h; y0 += 64) {
      const rows = Math.min(64, h - y0);
      const buf = new Uint8Array(rows * bpr);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < w; x++) {
          const i = ((y0 + y) * w + x) * 4;
          const a = px[i + 3] / 255; // transparan dianggap putih
          const lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * a + 255 * (1 - a);
          if (lum < 150) buf[y * bpr + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
      parts.push(u8([GS, 0x76, 0x30, 0x00, bpr & 255, bpr >> 8, rows & 255, rows >> 8]), buf);
    }
    return concat(parts);
  }

  /* ======================================================================
     TRANSPORT: WEB BLUETOOTH (BLE)
     ====================================================================== */
  const U = (s) => (typeof s === "number" ? "0000" + s.toString(16).padStart(4, "0") + "-0000-1000-8000-00805f9b34fb" : s);
  const PRINTER_SERVICES = [
    0x18f0, 0xff00, 0xffe0, 0xffe5, 0xfff0, 0xfee7, 0xae30, 0xff12,
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
    "49535343-fe7d-4ae5-8fa9-9fafd205e455",
    "000018f0-0000-1000-8000-00805f9b34fb",
  ].map(U);

  const ble = { device: null, char: null, connecting: null };

  function bleListeners() {
    if (!ble.device || ble.device._fynBound) return;
    ble.device._fynBound = true;
    ble.device.addEventListener("gattserverdisconnected", () => {
      ble.char = null;
      refreshStatus();
    });
  }

  async function pickWritableCharacteristic(server) {
    const services = await server.getPrimaryServices();
    const rank = (s) => {
      const i = PRINTER_SERVICES.indexOf(String(s.uuid).toLowerCase());
      return i === -1 ? 999 : i;
    };
    services.sort((a, b) => rank(a) - rank(b));
    for (const svc of services) {
      let chars = [];
      try { chars = await svc.getCharacteristics(); } catch (e) { continue; }
      // utamakan yang bisa tulis tanpa respons / dengan respons
      const ok = chars.find((c) => c.properties && (c.properties.writeWithoutResponse || c.properties.write));
      if (ok) return ok;
    }
    return null;
  }

  async function bleEnsureConnected(allowPicker) {
    if (!supportsBLE()) throw new Error("Browser ini tidak mendukung Web Bluetooth (pakai Chrome/Edge, bukan Safari iPhone/Firefox).");
    if (!secureCtx()) throw new Error("Web Bluetooth hanya jalan di HTTPS.");

    if (ble.device && ble.device.gatt && ble.device.gatt.connected && ble.char) return ble.char;
    if (ble.connecting) return ble.connecting;

    ble.connecting = (async () => {
      try {
        const cfg = loadCfg();

        // 1) perangkat yang sudah pernah diizinkan
        if (!ble.device && typeof root.navigator.bluetooth.getDevices === "function" && cfg.deviceId) {
          try {
            const known = await root.navigator.bluetooth.getDevices();
            ble.device = known.find((d) => d.id === cfg.deviceId) || null;
          } catch (e) { ble.device = null; }
        }

        // 2) perangkat belum ada -> pemilih perangkat (wajib dipicu sentuhan pengguna)
        if (!ble.device) {
          if (!allowPicker) throw new Error("Printer belum dipasangkan. Buka menu Printer lalu tekan “Hubungkan”.");
          ble.device = await root.navigator.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: PRINTER_SERVICES,
          });
        }
        bleListeners();

        // 3) sambung (coba 3x, printer kadang lambat bangun)
        let server = null, lastErr = null;
        for (let i = 0; i < 3 && !server; i++) {
          try { server = await ble.device.gatt.connect(); }
          catch (e) { lastErr = e; await sleep(400 * (i + 1)); }
        }
        if (!server) throw lastErr || new Error("Gagal tersambung ke printer.");

        const ch = await pickWritableCharacteristic(server);
        if (!ch) throw new Error("Perangkat ini tidak punya jalur tulis printer. Bukan printer BLE? Coba metode RawBT.");
        ble.char = ch;

        saveCfg({ deviceId: ble.device.id || "", deviceName: ble.device.name || "Printer BLE" });
        refreshStatus();
        return ch;
      } finally {
        ble.connecting = null;
      }
    })();
    return ble.connecting;
  }

  async function bleWrite(ch, bytes) {
    const noResp = !!(ch.properties.writeWithoutResponse && typeof ch.writeValueWithoutResponse === "function");
    let chunk = 100;
    let i = 0;
    let fails = 0;
    while (i < bytes.length) {
      const part = bytes.slice(i, i + chunk);
      try {
        if (noResp) await ch.writeValueWithoutResponse(part);
        else if (typeof ch.writeValueWithResponse === "function") await ch.writeValueWithResponse(part);
        else await ch.writeValue(part);
        i += part.length;
        fails = 0;
        await sleep(noResp ? 18 : 6);
      } catch (e) {
        // paket terlalu besar / buffer printer penuh -> perkecil lalu ulangi bagian yang sama
        fails++;
        if (chunk > 20) { chunk = 20; await sleep(60); continue; }
        if (fails <= 3) { await sleep(150 * fails); continue; }
        throw e;
      }
    }
    await sleep(120);
  }

  async function printBLE(bytes, opts) {
    let ch = await bleEnsureConnected(!(opts && opts.silent));
    try {
      await bleWrite(ch, bytes);
    } catch (e) {
      // koneksi mungkin putus di tengah jalan -> sambung ulang & coba sekali lagi
      ble.char = null;
      try { if (ble.device && ble.device.gatt.connected) ble.device.gatt.disconnect(); } catch (e2) {}
      await sleep(300);
      ch = await bleEnsureConnected(false);
      await bleWrite(ch, bytes);
    }
  }

  /* ======================================================================
     TRANSPORT: RAWBT (Android, printer Bluetooth klasik)
     ====================================================================== */
  function toBase64(bytes) {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function printRawBT(bytes) {
    if (!isAndroid()) throw new Error("RawBT hanya untuk Android.");
    const b64 = toBase64(bytes);
    const url = "intent:base64," + b64 + "#Intent;scheme=rawbt;launchFlags=0x10000000;package=ru.a402d.rawbtprinter;end;";
    root.location.href = url;
    await sleep(500);
  }

  /* ======================================================================
     TRANSPORT: WEB SERIAL
     ====================================================================== */
  const serial = { port: null };

  async function serialEnsure(allowPicker) {
    if (!supportsSerial()) throw new Error("Browser ini tidak mendukung Web Serial.");
    if (!serial.port) {
      const known = await root.navigator.serial.getPorts();
      serial.port = known[0] || null;
    }
    if (!serial.port) {
      if (!allowPicker) throw new Error("Port printer belum dipilih.");
      serial.port = await root.navigator.serial.requestPort();
    }
    if (!serial.port.readable) await serial.port.open({ baudRate: 9600 });
    return serial.port;
  }

  async function printSerial(bytes, opts) {
    const port = await serialEnsure(!(opts && opts.silent));
    const writer = port.writable.getWriter();
    try {
      const chunk = 512;
      for (let i = 0; i < bytes.length; i += chunk) await writer.write(bytes.slice(i, i + chunk));
    } finally {
      writer.releaseLock();
    }
    await sleep(100);
  }

  /* ======================================================================
     TRANSPORT: BROWSER (dialog cetak)
     ====================================================================== */
  const bawaan = { cetakStruk: null };
  function setLebarHalaman(mm) {
    let st = document.getElementById("fynPageStyle");
    if (!st) { st = document.createElement("style"); st.id = "fynPageStyle"; document.head.appendChild(st); }
    st.textContent = "@page{size:" + mm + "mm auto;margin:0}@media print{.r-paper{width:" + mm + "mm !important}}";
  }
  function printBrowser(data) {
    if (typeof bawaan.cetakStruk !== "function") throw new Error("Cetak browser tidak tersedia.");
    if (HAS_DOM) setLebarHalaman(loadCfg().width);
    bawaan.cetakStruk(data);
  }

  /* ======================================================================
     ORKESTRASI
     ====================================================================== */
  const NAMA_METODE = { ble: "Bluetooth", rawbt: "RawBT", serial: "USB/Serial", browser: "cetak browser" };
  let sedangCetak = false;

  function urutanMetode(cfg) {
    const m = cfg.method;
    if (m === "auto") return (supportsBLE() && secureCtx() ? ["ble"] : []).concat(["browser"]);
    if (m === "browser") return ["browser"];
    return [m, "browser"];
  }

  async function print(data, opts) {
    opts = opts || {};
    if (!data) { toastMsg("Belum ada transaksi untuk dicetak", "error"); return { ok: false, message: "no data" }; }
    if (sedangCetak) { toastMsg("Printer masih mencetak, tunggu sebentar…", "info"); return { ok: false, message: "busy" }; }

    const cfg = loadCfg();
    const order = urutanMetode(cfg);
    sedangCetak = true;
    setBusy(true);

    try {
      // Langsung ke cetak browser: tidak perlu membangun byte ESC/POS
      let bytes = null;
      const butuhBytes = order.some((m) => m !== "browser");
      if (butuhBytes) {
        const logoBytes = cfg.logo ? await buildLogoBytes(cfg.width) : null;
        const one = buildReceipt(data, { width: cfg.width, cut: cfg.cut, drawer: cfg.drawer, feed: cfg.feed, logoBytes });
        bytes = cfg.copies > 1 ? concat(Array.from({ length: cfg.copies }, () => one)) : one;
      }

      const galat = [];
      for (const m of order) {
        if (m === "browser" && opts.silent && order.length > 1) break; // auto-cetak: jangan buka dialog tiba-tiba
        try {
          if (m === "ble") await printBLE(bytes, opts);
          else if (m === "rawbt") await printRawBT(bytes);
          else if (m === "serial") await printSerial(bytes, opts);
          else printBrowser(data);

          if (galat.length) toastMsg(`Struk dicetak lewat ${NAMA_METODE[m]} (cadangan).`, "success");
          else if (m !== "browser") toastMsg("Struk dikirim ke printer", "success");
          return { ok: true, method: m };
        } catch (e) {
          if (e && e.name === "NotFoundError") { // pengguna menutup pemilih perangkat
            galat.push(`${NAMA_METODE[m]}: dibatalkan`);
          } else {
            galat.push(`${NAMA_METODE[m]}: ${(e && e.message) || e}`);
          }
          console.warn("[PRINTER]", m, e);
        }
      }

      const pesan = galat.length ? galat[0] : "Printer tidak tersedia";
      toastMsg(
        opts.silent
          ? "Cetak otomatis gagal — " + pesan + ". Tekan tombol Cetak."
          : "Cetak gagal — " + pesan,
        "error",
      );
      return { ok: false, message: pesan };
    } finally {
      sedangCetak = false;
      setBusy(false);
      refreshStatus();
    }
  }

  async function connect() {
    const cfg = loadCfg();
    try {
      if (cfg.method === "serial") {
        await serialEnsure(true);
        toastMsg("Port printer terhubung", "success");
      } else {
        await bleEnsureConnected(true);
        toastMsg("Printer terhubung: " + (ble.device.name || "Bluetooth"), "success");
      }
    } catch (e) {
      if (e && e.name === "NotFoundError") toastMsg("Pemilihan printer dibatalkan", "info");
      else toastMsg("Gagal menghubungkan: " + ((e && e.message) || e), "error");
    }
    refreshStatus();
  }

  function disconnect() {
    try { if (ble.device && ble.device.gatt && ble.device.gatt.connected) ble.device.gatt.disconnect(); } catch (e) {}
    ble.char = null;
    try { if (serial.port && serial.port.readable) serial.port.close(); } catch (e) {}
    refreshStatus();
  }

  function lupakanPrinter() {
    disconnect();
    try { if (ble.device && typeof ble.device.forget === "function") ble.device.forget(); } catch (e) {}
    ble.device = null;
    saveCfg({ deviceId: "", deviceName: "" });
    refreshStatus();
  }

  function dataContoh() {
    const now = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return {
      invoice: "TEST-" + now.getFullYear() + p(now.getMonth() + 1) + p(now.getDate()),
      tanggal: `${p(now.getDate())}/${p(now.getMonth() + 1)}/${now.getFullYear()} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`,
      kasir: "Admin",
      tipe_pesanan: "Dine In",
      items: [
        { nama_produk: "Es Kopi Susu Aren", qty: 2, harga_jual: 18000, subtotal: 36000 },
        { nama_produk: "Croissant Cokelat Almond Panjang", qty: 1, harga_jual: 22000, subtotal: 22000 },
      ],
      total_item: 3,
      total: 58000,
      metode: "CASH",
      uang_diterima: 60000,
      kembalian: 2000,
      status: "Lunas",
      catatan: "Struk percobaan",
    };
  }

  const cetakTes = () => print(dataContoh(), {});

  /* ======================================================================
     UI: tombol topbar + modal pengaturan
     ====================================================================== */
  function statusTeks() {
    const cfg = loadCfg();
    const m = cfg.method;
    const bleOn = !!(ble.device && ble.device.gatt && ble.device.gatt.connected && ble.char);
    if (m === "browser") return { on: true, text: "Cetak lewat dialog browser" };
    if (m === "rawbt") return { on: isAndroid(), text: isAndroid() ? "RawBT (Android)" : "RawBT hanya untuk Android" };
    if (m === "serial") return { on: !!(serial.port && serial.port.readable), text: serial.port ? "Port serial dipilih" : "Port belum dipilih" };
    if (bleOn) return { on: true, text: "Terhubung: " + (ble.device.name || "Printer BLE") };
    if (cfg.deviceName) return { on: false, text: "Tersimpan: " + cfg.deviceName + " (belum tersambung)" };
    return { on: false, text: supportsBLE() ? "Belum ada printer" : "Bluetooth tidak didukung browser ini" };
  }

  function refreshStatus() {
    if (!HAS_DOM) return;
    const s = statusTeks();
    const dot = $("printerDot");
    if (dot) dot.classList.toggle("on", s.on);
    const btn = $("btnPrinter");
    if (btn) btn.title = "Printer: " + s.text;
    const el = $("printerStatusText");
    if (el) el.textContent = s.text;
    const st = $("printerStatus");
    if (st) st.classList.toggle("on", s.on);
  }

  function setBusy(b) {
    if (!HAS_DOM) return;
    ["printerTestBtn", "printerConnectBtn", "btnCetak", "dBtnCetak"].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !!b;
    });
  }

  function bantuanTeks() {
    const out = [];
    if (!secureCtx()) out.push("Halaman ini tidak memakai HTTPS, jadi Bluetooth dari browser tidak bisa dipakai.");
    if (!supportsBLE()) out.push("Browser ini tidak mendukung Web Bluetooth (iPhone/iPad Safari dan Firefox tidak didukung). Pakai Chrome atau Edge, atau pilih RawBT / cetak browser.");
    out.push("Printer BLE: pilih “Otomatis”, tekan Hubungkan, pilih printer. Printer Bluetooth klasik (SPP): pasang aplikasi RawBT dari Play Store, pasangkan printer di sana, lalu pilih metode RawBT.");
    return out;
  }

  function isiForm() {
    const cfg = loadCfg();
    const set = (id, v) => { const el = $(id); if (el) { if (el.type === "checkbox") el.checked = !!v; else el.value = String(v); } };
    set("printerMethod", cfg.method);
    set("printerWidth", cfg.width);
    set("printerCopies", cfg.copies);
    set("printerAuto", cfg.autoPrint);
    set("printerCut", cfg.cut);
    set("printerDrawer", cfg.drawer);
    set("printerLogo", cfg.logo);
    const help = $("printerHelp");
    if (help) {
      help.textContent = "";
      bantuanTeks().forEach((t) => {
        const p = document.createElement("p");
        p.textContent = t;
        help.appendChild(p);
      });
    }
    refreshStatus();
  }

  function bukaModal() {
    const m = $("printerModal");
    if (!m) return;
    isiForm();
    m.classList.add("active");
  }
  function tutupModal() {
    const m = $("printerModal");
    if (m) m.classList.remove("active");
  }

  function pasangUI() {
    if (!HAS_DOM) return;
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };

    on("btnPrinter", "click", bukaModal);
    on("printerClose", "click", tutupModal);
    const modal = $("printerModal");
    if (modal) modal.addEventListener("mousedown", (e) => { if (e.target === modal) tutupModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") tutupModal(); });

    on("printerConnectBtn", "click", connect);
    on("printerDisconnectBtn", "click", () => { disconnect(); toastMsg("Printer diputuskan", "info"); });
    on("printerForgetBtn", "click", () => { lupakanPrinter(); toastMsg("Printer dilupakan", "info"); isiForm(); });
    on("printerTestBtn", "click", cetakTes);

    const baca = () => {
      const g = (id) => $(id);
      saveCfg({
        method: g("printerMethod").value,
        width: normWidth(g("printerWidth").value),
        copies: parseInt(g("printerCopies").value, 10) || 1,
        autoPrint: g("printerAuto").checked,
        cut: g("printerCut").checked,
        drawer: g("printerDrawer").checked,
        logo: g("printerLogo").checked,
      });
      refreshStatus();
    };
    ["printerMethod", "printerWidth", "printerCopies", "printerAuto", "printerCut", "printerDrawer", "printerLogo"].forEach((id) => on(id, "change", baca));

    refreshStatus();
  }

  /* ======================================================================
     PASANG KE POS (menggantikan cetakStruk bawaan)
     ====================================================================== */
  function pasangKePOS() {
    if (typeof root.cetakStruk === "function" && !root.cetakStruk._fyn) {
      bawaan.cetakStruk = root.cetakStruk;
      const baru = function (data) { return print(data, {}); };
      baru._fyn = true;
      root.cetakStruk = baru;
      root.cetakStrukBrowser = bawaan.cetakStruk;
    }

    // Cetak otomatis setelah pembayaran
    if (typeof root.tampilReceipt === "function" && !root.tampilReceipt._fyn) {
      const asli = root.tampilReceipt;
      const bungkus = function (data) {
        const r = asli.apply(this, arguments);
        try { if (loadCfg().autoPrint && data) print(data, { silent: true }); } catch (e) {}
        return r;
      };
      bungkus._fyn = true;
      root.tampilReceipt = bungkus;
    }
  }

  root.FynPrinter = {
    print, connect, disconnect, cetakTes, buka: bukaModal, tutup: tutupModal,
    getConfig: loadCfg, setConfig: saveCfg,
    _buildReceipt: buildReceipt, _pack: packRaster, _ascii: ascii, _wrap: wrapText, _row: row, _logo: buildLogoBytes, _dataContoh: dataContoh,
  };

  if (HAS_DOM) {
    pasangKePOS();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pasangUI);
    else pasangUI();
  }
})();
