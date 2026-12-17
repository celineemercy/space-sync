# Perubahan reservasi, saran alternatif, dan laporan fasilitas

## Perilaku aplikasi

Mahasiswa membuka **View booking → Ubah tanggal, jam, atau ruangan**. Pengajuan PENDING diedit langsung dan tetap menunggu persetujuan, dengan masa tunggu yang tidak diperpanjang. Reservasi CONFIRMED menggunakan permintaan perubahan terpisah; jadwal lama tetap berlaku sampai disetujui admin.

Setiap perubahan wajib mengunggah dokumen baru (PDF/JPG/PNG, maksimum 10 MB). Tujuan perubahan CONFIRMED tetap terbuka. Saat persetujuan, server memeriksa ulang jadwal kelas, reservasi aktif, status ruang, kapasitas dan fasilitas yang diminta. Jika bentrok, jadwal lama tetap utuh.

Satu reservasi hanya dapat memiliki satu permintaan aktif. Mahasiswa dapat menariknya. Permintaan ditutup saat reservasi dibatalkan, sudah check-in, tidak lagi CONFIRMED, atau waktu mulai lama maupun usulan baru tercapai. Pemeriksaan dilakukan saat akses permintaan dan oleh maintenance berkala.

Admin membuka **Tinjau perubahan reservasi** untuk membandingkan ruang/waktu lama dan baru, membaca dokumen baru, lalu menyetujui atau menolak dengan alasan. Daftar mendukung halaman berikutnya dan filter menunggu/riwayat.

Tombol **Cari saran ruang / waktu alternatif** tersedia pada hasil pencarian kosong, kegagalan pemesanan dari detail ruang, dan formulir perubahan. Saran mempertahankan durasi, kapasitas dan fasilitas. Aplikasi menawarkan maksimal enam ruang lain pada waktu yang sama serta maksimal enam waktu alternatif terdekat pada hari yang sama. Waktu alternatif seluruhnya berada dalam 08.00–20.00 zona waktu kampus dengan kandidat setiap 15 menit. Pencarian waktu global memeriksa maksimal 200 ruang; memilih saran tidak menahan slot.

Mahasiswa login dapat membuka **Laporkan masalah fasilitas** dari detail ruangan meskipun tidak memiliki reservasi. Deskripsi wajib (3–2000 karakter); satu foto JPG/PNG opsional, maksimum 5 MB. Menu **Laporan Saya** di profil memuat status dan tanggapan admin.

Admin membuka **Laporan masalah fasilitas** dan memproses Baru → Diproses → Selesai atau Ditolak dengan alasan. Riwayat menyimpan pelaku, waktu dan tanggapan. Hanya pelapor dan admin dapat membaca rincian/foto. Laporan tidak otomatis mengubah status ruang atau membatalkan reservasi; admin dapat membuka pengelolaan ruangan setelah verifikasi.

## Data dan API

Migrasi: `server/prisma/migrations/20261216040000_reservation_changes_facility_issues/migration.sql`. Model baru: ReservationChangeRequest, FacilityIssue dan FacilityIssueUpdate. Indeks unik parsial PostgreSQL membatasi satu permintaan PENDING per reservasi.

Semua endpoint mengikuti awalan `/api/v1` dan autentikasi aplikasi yang ada.

| Metode | Endpoint | Perilaku |
| --- | --- | --- |
| POST | `/reservation-changes/reservation/:id` | Multipart document, roomId, startsAt, endsAt, facilityIds (JSON array opsional). Edit PENDING atau ajukan perubahan CONFIRMED. |
| GET | `/reservation-changes/page` | Daftar privat, dengan reservationId, cursor dan status opsional. |
| POST | `/reservation-changes/:id/approve` | Persetujuan admin dan pemeriksaan ulang dalam transaksi. |
| POST | `/reservation-changes/:id/reject` | Penolakan admin dengan reason. |
| POST | `/reservation-changes/:id/withdraw` | Penarikan oleh pemilik reservasi. |
| GET | `/reservation-changes/:id/document` | Dokumen privat permintaan. |
| GET | `/rooms/alternatives` | startsAt, endsAt, minCapacity, facilityIds; roomId dan reservationId opsional. Pengecualian reservasi asal hanya untuk pemiliknya. |
| POST | `/facility-issues` | Multipart roomId, description, photo opsional. |
| GET | `/facility-issues/page` | Daftar privat dengan status dan cursor opsional. |
| GET | `/facility-issues/:id` | Rincian dan riwayat status. |
| PATCH | `/facility-issues/:id` | Admin mengubah status dan note; note wajib untuk REJECTED. |
| GET | `/facility-issues/:id/photo` | Foto privat tanpa cache HTTP. |

## Konsistensi dan offline

Perubahan mengunci pengguna, ruang dalam urutan ID yang konsisten, lalu reservasi dan permintaan. Persetujuan pengajuan lama serta check-in memakai kondisi data yang telah dibaca agar tidak menerapkan keputusan terhadap jadwal yang sudah berubah. Kegagalan transaksi membersihkan unggahan baru; dokumen lama tetap direferensikan sampai transaksi berhasil.

Pembersihan file orphan mengenali referensi dokumen perubahan dan foto laporan. Foto berada dalam penyimpanan privat, bukan galeri ruang publik. Dokumen permintaan disimpan selama record permintaan masih ada; kebijakan retensi tambahan dapat diterapkan kemudian.

Reservasi tersimpan pada cache yang ada. Halaman pertama laporan memiliki cache terenkripsi di SQLite Android selama maksimal 30 hari, dipisah per akun dan filter; web menyimpannya hanya dalam memori. Logout menghapus cache privat. Data offline diberi label dan tindakan admin/foto dinonaktifkan. Pengajuan/perubahan/saran terbaru membutuhkan koneksi.

Pengingat yang sudah diaktifkan disesuaikan saat reservasi terbaru dimuat dari server. Aplikasi tidak mengaktifkan pengingat baru tanpa pilihan pengguna. Perangkat yang belum tersambung atau belum membuka aplikasi dapat masih memiliki pengingat lama sampai sinkronisasi berikutnya.

## Penerapan dan verifikasi

Pada database aplikasi yang kredensialnya valid, jalankan `npm run db:migrate:deploy` dan `npm run db:generate` dari server, lalu build/restart API dan build aplikasi. Migrasi bersifat menambah tabel dan indeks; reservasi lama tetap dipertahankan.

Pengujian lokal menggunakan PostgreSQL sementara pada port 55439 dengan database terpisah. Seluruh migrasi berhasil diterapkan. Kredensial DATABASE_URL proyek saat pemeriksaan ditolak server lokal, sehingga migrasi belum diterapkan ke database aplikasi yang dikonfigurasi di `.env`.

Untuk mengulang pengujian transaksi, berikan DATABASE_URL ke PostgreSQL lokal khusus pengujian dan jalankan `node scripts/verify-feature-database.mjs` dari server. Skrip membuat database `space_sync_features_20261216`, menerapkan migrasi dan menjalankan suite e2e. Suite mencakup bentrok, persetujuan bersamaan, satu permintaan aktif, penarikan, pembatalan/check-in, jadwal kelas, batas saran, akses lintas akun dan riwayat laporan.

`server/scripts/smoke-booking-tools.mjs` menguji endpoint HTTP asli, termasuk multipart dokumen/foto, edit PENDING, perubahan CONFIRMED, otorisasi admin, saran dan siklus laporan. Jalankan hanya terhadap server uji dengan database lokal yang namanya mengandung `features`. Selalu set DOCUMENT_STORAGE_DIR ke folder sementara khusus server uji sebelum menyalakannya; jangan memakai folder dokumen aplikasi.

Pemeriksaan mencakup typecheck/lint/test mobile dan server, build API, ekspor web, pengujian PostgreSQL dan smoke HTTP. Uji penerimaan pada perangkat Android nyata belum dilakukan.

## QR check-in dinamis

Isi `CHECK_IN_QR_SECRET` dengan kunci acak khusus minimal 32 karakter. Biarkan `CHECK_IN_QR_REQUIRED=false` ketika merilis server dan aplikasi. Petugas membuka **Room settings** lalu **Display check-in QR** dari perangkat di ruangan. Layar meminta QR baru setiap 30 detik dan server menerima setiap token selama 60 detik.

Setelah aplikasi baru terpasang dan uji percontohan berhasil, aktifkan `CHECK_IN_QR_REQUIRED=true` dan mulai ulang server untuk mewajibkan QR dinamis pada kedua alur check-in. QR statis tetap membuka detail ruang. Pantau kegagalan check-in melalui kode respons seperti `CHECK_IN_QR_INVALID` tanpa merekam token.

## Blokir ruang, daftar tunggu, check-out, dan inbox

Terapkan migrasi database dan rilis API sebelum merilis aplikasi baru. Setelah pengguna memiliki layar Waitlist dan Notifications, atur `WAITLIST_ENABLED=true` pada server. Aplikasi lama tetap dapat mengirim permohonan reguler. Pantau jumlah entri yang memiliki `offerExpiresAt` dan jumlah entri yang memiliki `reservationId` untuk melihat tawaran yang diterbitkan dan diklaim.

Admin mengelola blokir sementara melalui **Room settings**. Blokir yang bertabrakan akan ditolak. Mahasiswa bisa masuk daftar tunggu untuk slot reservasi yang terisi. Saat tawaran terbit, kirim pengajuan beserta lampiran dalam 10 menit atau sebelum jam mulai, mana yang lebih dulu. Tombol **Finish using room** tersedia untuk reservasi yang sudah check-in dan belum mencapai jam selesai.
