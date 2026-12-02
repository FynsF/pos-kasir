# FYNCOFFEE POS V11

## Yang baru
1. **Notifikasi pasang aplikasi** saat web dibuka (Android/Windows/Mac/ChromeOS; panduan khusus iPhone). Tombol pasang juga ada di topbar.
2. **Bisa dipakai offline**: aplikasi disimpan di perangkat (service worker). Menu terakhir di-cache. Transaksi saat offline masuk antrean, struk tetap tercetak (status "Menunggu sinkron"), otomatis terkirim saat online memakai `request_id` yang sama (server menolak dobel).
3. **Cetak struk Bluetooth** (ESC/POS, 58 mm & 80 mm): menu ikon printer di topbar -> Hubungkan -> Cetak tes.
4. **Responsif penuh**: ponsel kecil, ponsel landscape, tablet, desktop, TV/monitor besar.

## Wajib dibaca
- Harus dibuka lewat **HTTPS** (GitHub Pages / Netlify / Vercel / hosting sendiri) atau `localhost`. Tanpa itu, mode offline dan Bluetooth browser TIDAK aktif. Membuka file langsung (`file://`) tidak cukup.
- Buka sekali saat online agar aplikasi tersimpan untuk offline.
- Setiap mengubah file aplikasi, naikkan `VERSION` di `sw.js` agar perangkat mengambil versi baru.

## Jenis printer
| Printer | Cara |
|---|---|
| Bluetooth BLE (banyak 58 mm model baru) | Chrome/Edge, metode Otomatis/BLE, tekan Hubungkan |
| Bluetooth klasik (SPP) | Android: pasang RawBT, pasangkan printer di RawBT, pilih metode RawBT |
| Windows/Mac via port COM Bluetooth | metode USB/Serial |
| iPhone/iPad | Web Bluetooth tidak didukung Safari -> pakai dialog cetak browser |
Jika printer gagal, struk otomatis dialihkan ke dialog cetak browser (kecuali cetak otomatis setelah bayar).

## File baru
`manifest.webmanifest`, `sw.js`, `pwa.js`, `offline.js`, `bt-printer.js`, `icons/`, `DESIGN.md`. File diubah: `index.html`, `style.css`, `history.js` (+`riwayatHapus`), `customer.html`/`struk.html` (manifest & ikon), `script.js` (komentar).
