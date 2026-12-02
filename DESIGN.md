# DESIGN.md — FYNCOFFEE POS

Arah desain: gelap hangat "coffee & gold", tema terang opsional. Semua token ada di `:root` pada `style.css`.

## Warna (peran)
| Token | Dark | Peran |
|---|---|---|
| `--bg` | #0b0908 | latar aplikasi |
| `--surface` / `-2` / `-3` | #14110e / #1b1713 / #251f18 | kartu, panel, input |
| `--accent` | #d6b26a | aksi utama, fokus, logo emas |
| `--on-accent` | #1a1208 | teks di atas aksen |
| `--text` / `-2` / `-3` | #f6eddf / #c9bda9 / #8d816f | teks utama / sekunder / redup |
| `--success` `--warning` `--danger` `--info` | hijau / kuning / merah / biru | status (lunas, offline, gagal, sinkron) |

## Tipografi
Display (judul) = Playfair-style serif lewat `--display`; isi = Inter via `--font`. Cadangan sistem selalu ada agar tetap rapi saat offline.

## Bentuk & jarak
`--radius` 12–14px, `--radius-lg`, `--radius-xl` untuk modal; pil (99px) untuk status. Bayangan `--shadow-sm/--shadow/--shadow-lg`.

## Komponen V11 (memakai token yang sama)
- `.pwa-card` — notifikasi pasang/update (kanan atas di bawah topbar).
- `.printer-btn` + `.printer-dot` — status printer (hijau = tersambung).
- `.printer-box` — modal pengaturan printer.
- `.offline-bar` — pil status offline / antrean kirim di bawah layar.

## Responsif
Ponsel (<=900px): keranjang lembar bawah. Tablet portrait 601–900px: panel samping geser. Landscape pendek (<=520px tinggi): dua kolom tetap. >=1600px dan >=2200px: ukuran dinaikkan. Input 16px di layar kecil (cegah zoom iOS), sasaran sentuh 44px di layar sentuh, area aman (notch) dihormati.
