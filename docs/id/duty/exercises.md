<!-- Translated from ../../duty/exercises.md version 433258e28f61 -->

# Latihan

Latihan melatih penanganan krisis gunung api bersama orang-orang yang akan menanganinya. Gempa, tremor, letusan, dan gas
buatan datang seolah-olah dari stasiun. Tim bekerja di konsol biasa: menerima alarm, membuat penilaian, menentukan
tingkat, dan memberi peringatan. Di akhir, sebuah laporan menunjukkan kapan setiap tanda muncul, kapan seseorang
menyadarinya, dan berapa lama setiap keputusan diambil.

Latihan hanya berjalan di **salinan platform yang disediakan untuk itu**, tidak pernah di platform yang memantau gunung
api. Setiap halaman salinan itu bertuliskan LATIHAN, dan tidak ada yang dibuatnya yang sampai ke masyarakat, penerbangan,
atau siapa pun di luar.

Aplikasi konsolnya adalah `console/apps/exercises`. Layanannya adalah `platform/cmd/exercises` dengan kode di
`platform/internal/exercises`, dan kontraknya `contracts/openapi/exercises.yaml`.

[Latihan alarm](alarms.md) lebih kecil: satu alarm uji dikirim melalui platform yang sebenarnya untuk melihat apakah alarm
itu sampai ke petugas jaga.

## Menjalankan latihan

1. **Tentukan orangnya.** Satu atau dua orang memimpin latihan dan memerlukan peran `reviewer` atau `admin`. Yang lain
   ikut dengan peran mereka sehari-hari. Mereka sebaiknya tidak membaca skenarionya: jangan beri orang lain kedua peran
   itu di salinan, karena pemegangnya dapat membuka skenario.
2. **Periksa salinannya.** Buka Latihan. Halaman itu menunjukkan apakah stasiun menerima sinyal dan apakah setiap layanan
   menjawab. Biarkan sinyal berjalan satu jam sebelum latihan pertama, agar detektor mengenal keadaan tenang.
   Halaman itu juga menyebut alarm yang masih ada dari sebelumnya: selama masih ada, tanda baru yang serupa tidak membuat
   alarm baru. Tunggu sampai alarm itu hilang.
3. **Mulai.** Pilih skenario dan gunung api, lalu beri judul yang tidak membocorkan skenarionya. Semuanya berjalan sesuai
   waktu nyata.
4. **Ikuti jalannya.** Halaman latihan menunjukkan setiap langkah. Anda dapat memulai langkah lebih awal, melewatinya,
   atau mengirim pesan tambahan kepada tim. Pesan muncul di bagian atas setiap halaman yang dibuka, dan di kotak masuk.
5. **Tandai yang tidak terlihat oleh platform.** Bila tim membicarakan sebuah tanda sebelum menerima alarmnya, tandai
   bahwa tanda itu sudah disadari. Nilai keputusan yang tidak meninggalkan catatan, misalnya panggilan telepon.
6. **Akhiri dan bicarakan.** Latihan berakhir sendiri saat waktunya habis, atau saat Anda mengakhirinya. Baca laporannya
   bersama, lalu tulis apa yang berjalan baik dan apa yang perlu diperbaiki. Cetak laporan atau unduh sebagai CSV.

Siapa pun dengan peran `contributor` ke atas dapat menulis catatan selama latihan. Hanya satu latihan berjalan pada satu
waktu.

## Cara waktu diukur

| Di laporan | Dari | Sampai |
|---|---|---|
| Alarm setelah | awal tanda | alarm pertama yang dibuat platform untuk tanda itu, sampai 15 menit setelah tanda berakhir |
| Disadari setelah | awal tanda | pertama kali seseorang menerima alarm itu, atau waktu yang Anda tandai |
| Keputusan | langkah yang terkait, atau awal latihan | catatan pertama yang cocok: alarm diterima, penilaian diterbitkan, erupsi dinyatakan, notifikasi penerbangan atau siaran dikirim |

Menerima alarm menunjukkan bahwa seseorang melihatnya, bukan bahwa ia memahaminya. Dua tanda pada waktu yang sama dapat
berbagi satu alarm: alarm kawanan gempa juga dihitung untuk tremor yang mulai selama kawanan itu.

Keputusan yang diambil setelah waktunya tercatat terlambat. Yang tidak pernah diambil tercatat terlewat. Bila latihan
berakhir sebelum waktunya habis, keputusan itu tidak diperlukan. Anda dapat mengubah setiap penilaian; laporan
menunjukkan siapa yang mengubahnya.

## Skenario

Tiga skenario tersedia bersama platform, dalam bahasa Inggris dan Indonesia:

| Skenario | Lama | Yang dilatih |
|---|---|---|
| Peningkatan aktivitas hingga letusan | 90 menit | Menaikkan tingkat selangkah demi selangkah, serta memperingatkan penerbangan dan masyarakat tepat waktu |
| Letusan tanpa tanda awal | 35 menit | Setengah jam pertama: melihat, menyampaikan, dan memperingatkan |
| Peningkatan aktivitas yang mereda | 60 menit | Menjelaskan keadaan yang belum pasti tanpa alarm palsu |

Salin salah satu untuk mengubahnya, atau tulis sendiri. Setiap langkah adalah salah satu dari ini:

| Langkah | Yang terjadi |
|---|---|
| Gempa, tremor, letusan | Ada dalam sinyal setiap stasiun, dengan jeda dan kekuatan yang sesuai jaraknya |
| Gas | Alat gas gunung api itu melaporkan fluks yang naik sampai nilai yang ditentukan |
| Pengamatan | Entri di log pengamatan dan, bila tinggi awan diisi, pengamatan di Penerbangan |
| Pesan | Tim membacanya di setiap halaman |

Skenario juga dapat **memutar sinyal rekaman**: stasiun mengulang arsip salinan itu mulai waktu yang dipilih. Untuk
melatih krisis masa lalu, muat dahulu gelombangnya ke arsip salinan.

## Yang tidak dapat dilakukan latihan

- Kemiringan tanah, GNSS, dan gambar kamera tidak dibuat. Sampaikan kepada tim lewat pesan.
- Gempanya berbentuk sederhana. Bentuk itu cukup untuk detektor dan untuk orang, tetapi bukan model gunung api yang
  sebenarnya, dan lokasi serta magnitudonya kasar.
- Data yang dibuat latihan tetap ada di arsip, katalog, dan log salinan. Latihan berikutnya melihatnya sebagai masa lalu.

## Salinannya

Salinan adalah instalasi terpisah: kluster, basis data, dan alamatnya sendiri. Empat hal menjadikannya salinan untuk
latihan:

- `KALDERA_EXERCISE=true` pada layanan yang mengirim sesuatu keluar. Dengan itu siaran hanya disimulasikan, peringatan ke
  percakapan dan webhook dibuang, setiap notifikasi penerbangan ditandai `EXER`, dan konsol menampilkan spanduk. Tanpa
  variabel itu, layanan `exercises` menolak berjalan.
- Stasiunnya. Masukkan gunung api, stasiun, dan kanal yang sama seperti di platform yang sebenarnya, agar halamannya
  terasa akrab. Layanan membuat sinyal untuk setiap kanal gelombang dengan 20 sampel per detik atau lebih.
- Aturan alarmnya. Salin pengaturan platform yang sebenarnya, terutama kriteria alarm dan daftar petugas jaga: latihan juga
  menguji keduanya. Satu letusan hanya membuat alarm bila ada aturan yang melihat kuatnya getaran, seperti aturan contoh
  "Strong shaking" di `deploy/local/config/alarms-criteria.json`, atau bila larik infrasonik mendengarnya. Detektor
  melaporkan letusan setelah getarannya mereda, sering kali beberapa menit kemudian.
- Tidak ada data nyata. Tidak boleh ada stasiun, gateway, atau wilayah lain yang mengirim ke salinan: sinyal nyata dan
  sinyal buatan dari satu kanal akan bercampur.

### Di Kubernetes

`deploy/k8s/overlays/exercise` adalah instalasi seperti itu. Overlay ini memakai komponen
`deploy/k8s/components/exercise`, yang menambahkan layanannya, mengisi variabelnya, dan menghapus kebijakan jaringan yang
mengizinkan Siaran dan webhook mencapai internet. Jangan pernah menambahkan komponen itu ke overlay platform yang
sebenarnya.

1. Aktifkan `postgres/exercise` di `deploy/data/kustomization.yaml` untuk basis data layanan ini.
2. Isi `postgres/exercises` (`password`) dan `platform/exercises-service-token` (`token`) di OpenBao. IAM menerbitkan
   token untuk layanan `exercises` ([secrets.md](../operations/secrets.md)).
3. Ubah nama host di overlay, lalu terapkan seperti overlay lain ([deployment.md](../operations/deployment.md)).
4. Jalankan `iam authz bootstrap` setelah penerapan pertama, agar layanan mendapat izinnya.

Layanan ini berjalan sebagai satu replika: dua replika akan mengirim setiap sinyal dua kali.

### Secara lokal

`scripts/local/demo.sh exercise` menjalankan demo sebagai salinan untuk latihan, tanpa stasiun, kamera, dan gas
simulasi. Kembali ke demo biasa dengan `scripts/local/demo.sh up`. Keduanya memakai basis data yang sama, sehingga gempa
dari latihan tetap ada di katalog demo.

`make e2e-exercises` menjalankan latihan singkat di sana.

## Izin

| Izin | Peran | Mengizinkan |
|---|---|---|
| `exercises.runs.read` | viewer | Melihat latihan. Selama berjalan, hanya pesan dan catatannya |
| `exercises.runs.note` | contributor | Menulis catatan |
| `exercises.scenarios.read`, `exercises.scenarios.update` | reviewer | Membaca dan menulis skenario |
| `exercises.runs.control` | reviewer | Memulai, mengatur, dan mengakhiri latihan, menilainya, serta menulis evaluasi |
