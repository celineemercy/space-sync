# space-sync

space-sync is a campus room discovery and reservation app built for Android. Students can find suitable rooms, check schedule-aware availability, reserve a room, and manage their bookings.

## Ringkasan Proyek (12 Pertemuan)

### Deskripsi Masalah

Di lingkungan kampus, mahasiswa sering kesulitan menemukan ruangan kosong yang sesuai kebutuhan (kapasitas, fasilitas, tanggal, dan jam) karena informasi jadwal kelas dan pemakaian ruang tidak terpusat dalam satu sistem yang mudah diakses dari ponsel. Selain itu, proses pengajuan peminjaman ruang yang masih manual menyulitkan pengecekan bentrok jadwal (*booking conflict*), pengumpulan dokumen izin, serta pemantauan status persetujuan dari pengelola ruang.

### Profil Target Pengguna

- **Mahasiswa / Organisasi Mahasiswa (Pemohon):** Pengguna Android di lingkungan kampus yang mencari ruang untuk belajar kelompok, rapat, atau kegiatan kemahasiswaan, mengunggah dokumen izin, serta memantau status reservasi.
- **Admin / Pengelola Ruangan:** Pengelola ruang kampus yang meninjau dokumen izin pada permohonan berstatus `PENDING` dan menyetujui (*approve*) atau menolak (*reject*) reservasi langsung melalui aplikasi.

### Manfaat Aplikasi

- Mempercepat pencarian ruang yang tersedia berdasarkan tanggal, rentang waktu, kapasitas, dan fasilitas.
- Mencegah bentrok jadwal melalui pengecekan ketersediaan berbasis jadwal kelas dan validasi transaksi di database.
- Menyatukan alur peminjaman ruang dalam satu aplikasi Android: pengajuan, unggah dokumen izin, tinjauan admin, pembatalan, pengingat lokal, dan notifikasi keputusan opsional.
- Menyediakan akses baca offline melalui cache SQLite untuk data ruang dan reservasi penting ketika koneksi terputus.

### Daftar Fitur Inti

- Autentikasi pengguna berbasis akun (token JWT di `SecureStore`, pemulihan sesi, serta peran mahasiswa dan admin).
- Pencarian dan filter ruang (tanggal, waktu, kapasitas, fasilitas), detail ruang, serta fitur simpan ruang (*saved rooms*) dengan catatan lokal.
- Pengecekan ketersediaan berbasis jadwal (*schedule-aware availability*) dan pencegahan bentrok reservasi di backend.
- Pengajuan reservasi dengan unggah dokumen izin (PDF, JPG, atau PNG maks. 10 MB) yang menahan ruang pada status `PENDING`.
- Persetujuan atau penolakan reservasi oleh admin dan pembatalan reservasi oleh pemohon.
- Pemindai QR ruangan (`space-sync:room:<kode>`) untuk membuka detail ruang dengan cepat, pengingat lokal 30 menit sebelum jadwal, serta notifikasi keputusan opsional.
- Cache offline lokal menggunakan SQLite untuk membaca daftar ruang dan reservasi saat jaringan tidak tersedia.

### Fitur yang Tidak Dikerjakan

- Check-out kehadiran melalui pemindaian QR (check-in reservasi sudah tersedia).
- Membuka tautan URL eksternal dari hasil pemindaian kode QR.
- Integrasi langsung ke sistem akademik kampus eksternal secara real-time di luar data jadwal pada database aplikasi.
- Fitur pembayaran atau penyewaan ruang komersial untuk pihak luar kampus.
- Pengembangan aplikasi native iOS terpisah di luar target utama Android (dan pratinjau web Expo untuk pengembangan).

### Kriteria Aplikasi Dinyatakan Berhasil

- Alur utama berjalan end-to-end di Android: masuk akun, cari ruang dengan filter, unggah dokumen izin, buat reservasi, tinjauan admin (setuju/tolak), dan pembatalan reservasi.
- Sistem API dan database menolak pengajuan yang bentrok dengan jadwal kelas maupun reservasi lain.
- Fitur perangkat (izin kamera untuk QR scanner, pengingat lokal, notifikasi keputusan opsional, serta baca cache offline) berfungsi dan menangani penolakan izin dengan jelas.
- Pemeriksaan kualitas (`typecheck`, `lint`, `test`, dan `build`/`expo export`) pada `mobile/` dan `server/` lulus.
- Build APK kandidat dapat dipasang dan diuji pada perangkat Android nyata oleh penguji di luar tim pengembang untuk menyelesaikan reservasi secara mandiri tanpa cacat kritis.

## Features

- Student self-registration and user authentication
- Room listing, details, and saved rooms
- Date, time, capacity, and facility filters
- Schedule-aware availability checks
- Permission document upload, admin approval or rejection, and cancellation
- Booking conflict prevention
- Reservation changes with fresh permission documents and admin review for confirmed bookings
- Same-day room/time alternatives, with alternative times within 08:00–20:00 campus time
- Private facility issue reports with optional photos and admin status tracking
- QR room scanning, reservation check-in, no-show release, and local reminders
- Offline caching for important data

## Tech Stack

- **Mobile:** React Native, Expo, TypeScript, SQLite
- **API:** NestJS, TypeScript, Prisma
- **Database:** PostgreSQL
- **Development:** Docker Compose, Jest, Vitest

## Project Structure

```text
space-sync/
├── mobile/    # Expo mobile app and web preview
├── server/    # NestJS API, Prisma schema, and migrations
├── deploy/    # VPS deployment configuration
├── docs/      # Architecture, testing, and deployment guides
└── docker-compose.yml
```

## Quick Start

1. Copy the environment template and replace its placeholder values:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Start PostgreSQL, the API, and the web preview:

   ```bash
   docker compose --profile full up -d --build
   docker compose --profile full exec server npm run db:seed
   ```

3. Open the web preview at `http://localhost:8081`.

To preview current frontend edits without rebuilding the Docker image, run
`npx expo export --platform web` in `mobile/`, then start the preview with
`docker compose -f docker-compose.yml -f docker-compose.preview.yml --profile full up -d --no-build`.
The exported frontend is served at `http://localhost:8081`; the API URL is
embedded at export time from `EXPO_PUBLIC_API_URL`.

For Android development, start the services above, then run:

```bash
cd mobile
npm ci
npm start
```

## Quality Checks

Run these commands in both `mobile/` and `server/`:

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

The server also supports `npm run build` and `npm run test:smoke`.

Student reservation requests require one PDF, JPG, or PNG permission file up to 10 MB. Requests hold a room while `PENDING`; an admin account reviews the file and approves or rejects the request in the same app. Provision admin accounts from the server with `npm run build` followed by `ADMIN_EMAIL` and `ADMIN_PASSWORD` set for `npm run admin:provision`. The server stores files in a private directory set by `DOCUMENT_STORAGE_DIR`; the VPS Compose setup mounts and backs up a dedicated volume.

## Documentation

- [Reservation changes, alternatives, and facility reports](docs/booking-tools.md)
- [Testing and APK readiness](docs/testing-guide.md)
- [Architecture](docs/architecture-plan.md)
- [State management](docs/state-management.md)
- [Local data persistence](docs/local-data-persistence.md)
- [VPS deployment](docs/vps-deployment.md)
- [CI/CD setup](docs/ci-cd.md)
- [Course release record](docs/course-release-readiness.md)
- [Final presentation](docs/presentasi-proyek-akhir.md)
- [Implementation plan](docs/implementation-plan.md)

## Status

The MVP is under active development. The mobile app, API, database migrations, automated checks, local Docker environment, and deployment configuration are implemented. Expo has signed APK builds from an earlier commit; a current release candidate still needs a real HTTPS API URL, a new EAS build, and physical-device acceptance testing. See the [course release record](docs/course-release-readiness.md).
