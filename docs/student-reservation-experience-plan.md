# Rencana pengalaman reservasi mahasiswa Space Sync

Mahasiswa bisa melihat tindakan berikutnya setelah mengajukan reservasi dan memahami petunjuknya dalam bahasa pilihan mereka. Tim Space Sync bisa melihat kegagalan yang menghambat alur tersebut setelah rilis.

## Cakupan

- **Reservasi Saya.** Perjelas batas waktu pengajuan, alasan penolakan, dan waktu buka check-in di web dan Android. Data reservasi sudah memuat `pendingExpiresAt` dan `rejectionReason`. Gunakan aturan check-in dari server untuk menentukan kapan tindakan tersedia.
- **Terjemahan mahasiswa.** Rapikan label, validasi, pesan error, dan konfirmasi di alur booking. Pertahankan enam pilihan bahasa mahasiswa serta Indonesia dan English untuk admin dan layar login.
- **Pemantauan setelah rilis.** Mulai dari kegagalan pengiriman OTP, refresh sesi yang berakhir dengan login ulang, dan pengajuan reservasi yang gagal. API sudah mencatat status dan durasi permintaan. Tentukan cara membedakan kegagalan sistem dari penolakan yang memang diharapkan.

## Keputusan

- **Pengajuan yang ditolak membuka formulir pengajuan baru dengan ruang terpilih.** Tampilkan alasan penolakan dan tautkan ke formulir pemesanan ruang yang sudah ada dengan ID ruang saja. Mahasiswa memilih waktu, mengisi formulir, dan melampirkan dokumen baru. Status pengajuan lama tetap tercatat di riwayat. Jika ruang tidak bisa dipesan, arahkan mahasiswa kembali ke pencarian ruang.
- **Terjemahan dirilis dalam dua tahap.** Lengkapi Indonesia dan English di alur mahasiswa terlebih dahulu. Jepang, Mandarin, Korea, dan Thai menyusul. Pilihan bahasa yang sudah ada tetap tersedia. Untuk teks baru yang belum diterjemahkan, pakai fallback English yang sudah digunakan aplikasi.
- **Rilis pertama memakai ringkasan dari log server.** Tim bisa membaca hasilnya dari ekspor log yang tersedia. Notifikasi otomatis dan pengukuran pengguna yang benar-benar kembali ke layar login berada di luar rilis pertama.

## Temuan pemantauan

- Respons OTP `202` juga bisa muncul saat pengiriman gagal atau dibatasi. Gunakan hasil percobaan SMTP untuk membedakan pengiriman yang diterima penyedia dan kegagalan pengiriman.
- Log server mengukur kegagalan `/auth/refresh`. Angka pengguna Android yang benar-benar kembali ke login memerlukan pencatatan tambahan di klien. Web memakai sesi cookie dan perlu dibaca terpisah.
- `POST /reservations` dipakai web dan Android. Pisahkan konflik slot, batas permintaan, dan kesalahan validasi dari gangguan layanan. Log server tidak mencakup kegagalan yang terjadi sebelum permintaan tiba.

## Urutan implementasi dan verifikasi

### 1. Tampilkan tindakan berikutnya di Reservasi Saya

- Gunakan aturan tampilan yang sama untuk kartu dan detail. Pengajuan menunggu persetujuan menampilkan tenggat dari `pendingExpiresAt`. Jika tenggat terlewati, minta pengguna memuat ulang status. Tampilkan pengajuan sebagai kedaluwarsa setelah server mengonfirmasi statusnya. Untuk penolakan, tampilkan alasan atau pesan pengganti jika kosong, lalu buka formulir baru dengan ruang terpilih.
- Tambahkan rentang check-in opsional `checkInWindow: { opensAt, closesAt }` pada respons reservasi mahasiswa. Turunkan waktu dari aturan yang juga dipakai endpoint check-in. Pada reservasi terkonfirmasi, tampilkan kapan check-in dibuka dan aktifkan tombol QR saat rentangnya berlaku, data masih segar, dan pengguna belum check-in. Jika rentang belum tersedia pada data lama, tampilkan ajakan memuat ulang. Server tetap memvalidasi pemilik reservasi, status, dan kode QR.
- Format tenggat dan rentang check-in dengan zona kampus yang tersedia dari API. Saat data dari cache, tampilkan penanda offline. Jika zona waktu belum tersedia, tampilkan ajakan memuat ulang dan hindari menampilkan jam dengan zona dugaan.
- **Bukti selesai.** Uji status menunggu, tenggat terlewati, penolakan dengan dan tanpa alasan, ruang tidak tersedia, serta check-in sebelum, tepat pada, dan sesudah batas. Uji data offline dan pastikan formulir baru hanya menerima ID ruang meski waktu pengajuan sebelumnya sudah lewat atau slotnya terisi.

### 2. Rapikan terjemahan dan kirim dalam dua tahap

- Gunakan kamus terjemahan yang sudah ada untuk pencarian ruang, formulir dan konfirmasi pengajuan, serta daftar dan detail reservasi mahasiswa. Cakup label, validasi, pesan error, status, petunjuk check-in, dan label aksesibilitas. Petakan kode error API yang dikenal ke teks terjemahan agar kontrak API tetap stabil. Gunakan pesan lokal umum untuk kode yang belum dipetakan dan tampilkan alasan penolakan sebagaimana ditulis admin.
- Lengkapi Indonesia dan English bersama perubahan status. Untuk empat bahasa lain, pertahankan terjemahan yang tersedia dan fallback English bila teks baru belum tersedia. Lanjutkan bahasa Jepang, Mandarin, Korea, dan Thai setelah rilis pertama.
- **Bukti selesai.** Jalankan alur web dan Android dengan Indonesia serta English, termasuk validasi dan respons gagal. Pastikan tombol dan label terbaca di layar kecil, pilihan bahasa tersimpan saat aplikasi dibuka ulang, dan admin serta layar login hanya menampilkan dua pilihan bahasa. Ulangi pengujian alur yang sama saat empat terjemahan tambahan siap.

### 3. Siapkan ringkasan log setelah rilis

- Buat perintah lokal yang membaca ekspor log backend untuk periode yang dipilih dan menampilkan ringkasan hitungan. Hitung percobaan SMTP berhasil dan gagal, respons `/auth/refresh` Android menurut kategori, dan hasil `POST /reservations` dari web serta Android. Untuk reservasi, pisahkan validasi, konflik, pembatasan permintaan, dan kesalahan layanan. Laporkan hasil refresh sebagai metrik server.
- Gunakan penanda hasil yang konsisten di log. Tambahkan informasi agregat yang diperlukan melalui nama event, kode error stabil, status, dan waktu. Ringkasan tidak memerlukan alamat email, token, kode OTP, isi dokumen, atau isi permintaan. Sertakan petunjuk mengambil dan membaca ringkasan dari log lingkungan yang dipakai tim.
- **Bukti selesai.** Di staging, jalankan satu kasus berhasil dan satu kasus gagal untuk tiap alur. Cocokkan hasil ringkas dengan log, termasuk OTP gagal meski HTTP `202` dan konflik slot yang tercatat terpisah dari `5xx`. Rilis ringkasan bersama perubahan reservasi dan terjemahan tahap pertama.
