# Presentasi Proyek Akhir — space-sync

Dokumen ini merangkum 5 bagian materi presentasi proyek akhir **space-sync** berdasarkan implementasi terkini pada branch `dev`.

---

## 1. Masalah dan Pengguna Sasaran

- **Masalah Nyata:** Mahasiswa sering kesulitan mencari ruang kampus yang kosong dan sesuai kebutuhan (tanggal, jam, kapasitas, dan fasilitas) karena jadwal kelas dan peminjaman ruang tidak terpusat di ponsel. Pengajuan manual juga menyulitkan pengecekan bentrok jadwal (*booking conflict*), pengumpulan dokumen izin, dan pemantauan status persetujuan.
- **Pengguna Sasaran:**
  - **Mahasiswa / Organisasi Mahasiswa:** Mencari ruang, mengunggah dokumen izin (PDF/JPG/PNG maks. 10 MB), memantau status reservasi, dan menerima pengingat/notifikasi keputusan.
  - **Admin / Pengelola Ruangan:** Meninjau dokumen izin pada permohonan berstatus `PENDING` serta menyetujui (*approve*) atau menolak (*reject*) reservasi langsung di aplikasi yang sama.
- **Bagaimana Aplikasi Membantu:** Menyediakan pencarian ketersediaan berbasis jadwal kelas (*schedule-aware availability*), validasi bentrok transaksi di PostgreSQL, alur persetujuan terpusat, akses baca offline via SQLite, pemindai QR ruangan, pengingat lokal, serta notifikasi keputusan opsional.

---

## 2. Fitur yang Selesai vs. Target Proyek Awal

| Aspek | Target Awal (12 Pertemuan) | Hasil Akhir di `dev` | Status |
| --- | --- | --- | --- |
| Autentikasi & Peran | Login akun + JWT di `SecureStore` | Login `STUDENT` & `ADMIN`, pemulihan sesi, auto-logout pada `401` | Selesai |
| Pencarian & Filter Ruang | Filter tanggal, jam, kapasitas, fasilitas | Pencarian ketersediaan berbasis jadwal + cache offline | Selesai |
| Reservasi & Dokumen Izin | Ajukan & batalkan reservasi | Upload dokumen izin (PDF/JPG/PNG ≤ 10 MB), status `PENDING` → `CONFIRMED`/`REJECTED`/`CANCELLED`, pencegahan bentrok transaksi | Selesai |
| Panel Admin | Tinjau & putuskan permohonan | Daftar antrean admin, pratinjau/unduh dokumen, approve/reject dengan alasan penolakan, statistik admin | Selesai |
| Fitur Perangkat | QR scanner, pengingat lokal, cache offline | QR scanner (`space-sync:room:<kode>`), pengingat lokal 30 menit, SQLite + `localStorage` Saved Rooms, serta tambahan push notification keputusan | Selesai (melampaui target awal) |
| Kualitas & CI/CD | Typecheck, lint, unit test, Docker | `mobile/` (118 tests), `server/` (51 tests + live smoke), CI GitHub Actions hijau | Selesai |
| Rilis APK & UAT Fisik | Build APK terpasang & uji 2 penguji luar | Workflow EAS & matriks UAT siap; build APK kandidat terbaru & uji 2 penguji eksternal menunggu konfigurasi `EXPO_TOKEN` & URL API HTTPS | Pending (Owner/UAT) |

---

## 3. Arsitektur Aplikasi

```mermaid
flowchart LR
    User[Mahasiswa / Admin]
    App[Expo React Native App]
    Local[(SQLite Cache & SecureStore)]
    API[NestJS REST API /api/v1]
    DB[(PostgreSQL + Prisma)]
    Files[(Private Document Storage)]
    Push[Expo Push Service]

    User -->|Interaksi UI| App
    App <-->|Cache baca & JWT| Local
    App -->|HTTPS + JSON| API
    API -->|Transaksi & query| DB
    API -->|Simpan PDF/JPG/PNG| Files
    API -.->|Notifikasi keputusan| Push
```

- **Alur Data:** UI Expo Router (`mobile/src/app/`) memanggil TanStack Query hooks (`queries.ts`) → Use Cases (`use-cases.ts`) → Repository (`repository.ts`) → NestJS REST API `/api/v1` (`server/src/`) → Prisma ORM → PostgreSQL.
- **Detail lengkap:** Lihat [Architecture.md](../Architecture.md).

---

## 4. Demo Langsung (Alur Utama & Kondisi Gagal)

### Alur Utama (Happy Path)
1. **Login:** Masuk sebagai akun demo mahasiswa di halaman Login.
2. **Cari Ruang:** Buka tab **Search**, pilih tanggal/jam mendatang, kapasitas, dan fasilitas, lalu tekan pencarian ketersediaan.
3. **Ajukan Reservasi:** Buka detail ruang yang tersedia, lampirkan dokumen izin (PDF/JPG/PNG ≤ 10 MB), lalu kirim reservasi (`PENDING`).
4. **Tinjauan Admin & Hasil:** Masuk sebagai Admin (atau via panel Admin), tinjau dokumen izin, setujui (*Approve*) permohonan, lalu lihat status berubah menjadi `CONFIRMED` pada daftar reservasi mahasiswa.

### Respons Terhadap Kondisi Gagal (Contoh yang Didemonstrasikan)
- **Input Tidak Valid:** Pada form pencarian ketersediaan, masukkan waktu selesai lebih awal/sama dengan waktu mulai atau kapasitas bukan bilangan bulat positif → aplikasi langsung menampilkan pesan validasi dan tidak mengirim request ke API.
- **Contoh Tambahan (opsional saat demo):** Unggah file selain PDF/JPG/PNG (ditolak validasi client/server), ajukan jadwal bentrok (ditolak transaksi backend), atau putuskan jaringan (tampilan beralih ke mode baca cache offline dengan penanda data lama).

---

## 5. Pengujian dan UAT

- **Pengujian Otomatis (Sudah Berjalan & Lulus):**
  - `mobile/`: `npm run typecheck`, `npm run lint`, dan `npm test` (27 test suites, 118 tests — mencakup unit test model/repository, persistence test SQLite/`localStorage`, dan widget test 6 state UI).
  - `server/`: `npm run typecheck`, `npm run lint`, `npm test` (12 test files, 51 tests), `npm run build`, serta live API smoke test di CI (`46810838683`).
- **UAT & Temuan Penting:**
  - **Temuan yang sudah ditindaklanjuti (Closed):** Sebelumnya, efek *sign-in* mahasiswa langsung memicu prompt izin notifikasi perangkat (`registerDecisionPush`) padahal pengguna belum memilih fitur notifikasi ([docs/security-review.md](security-review.md)). Tindak lanjut: permintaan izin dipindahkan khusus ke tombol **Enable decision alerts** di **My Reservations**, disertai penghapusan token saat *logout* dan automated guard test (`auth-provider.test.tsx`, `decision-push.test.ts`).
  - **Temuan yang masih terbuka (Pending UAT fisik):** Matriks penerimaan Android dan uji coba mandiri oleh **2 penguji di luar tim pengembang** pada [docs/course-release-readiness.md](course-release-readiness.md) masih berstatus `Pending` sampai build APK kandidat terbaru dibangun dengan URL API HTTPS produksi dan diuji pada perangkat Android nyata. Dampaknya: sebelum uji perangkat fisik selesai, perilaku native khusus perangkat (seperti izin kamera/notifikasi end-to-end dan tata letak TalkBack/200% text pada APK rilis terbaru) belum terverifikasi langsung di luar emulator/web preview dan automated tests.
