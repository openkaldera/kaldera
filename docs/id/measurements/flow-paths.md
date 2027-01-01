<!-- Translated from ../../measurements/flow-paths.md version 0755a018a0e7 -->

# Jalur aliran

Jalur aliran menunjukkan ke mana awan panas atau lahar dengan ukuran tertentu akan mengalir: lembah yang dimasukinya,
seberapa jauh jangkauannya, dan peluangnya mencapai setiap tempat. Aplikasi konsolnya adalah `console/apps/terrain`
("Aliran & kubah"). Layanannya adalah `services/terrain` (port 8131), dan kontraknya adalah
`contracts/openapi/terrain.yaml`. Aplikasi yang sama mengukur [pertumbuhan kubah](dome-growth.md).

**Ini panduan, bukan peringatan.** Tidak ada yang dikirim kepada siapa pun, dan hasilnya tidak pernah digabungkan ke peta
bahaya. Sebelum seorang ahli membandingkannya dengan aliran gunung api itu di masa lalu, setiap halaman dan berkas
menyebut bahwa hasilnya belum divalidasi untuk gunung api ini.

## Membaca hasil

Sebuah skenario menyebutkan seberapa besar aliran dan dari mana mulainya. Alirannya dihitung 50 kali secara bawaan, setiap
kali dengan volume, arah, ketinggian tanah, dan kedua hubungan ukuran yang sedikit diubah. 60% berarti 30 dari 50 aliran
datang dalam jarak 150 m. Peluang ini hanya berlaku bila aliran seperti itu terjadi; bukan peluang bahwa aliran akan
terjadi.

| Pada halaman | Artinya |
|---|---|
| Peluang aliran lewat | Persen dari variasi, pada peta, per tempat, dan per lembah |
| Jarak tempuh | Nilai tengah. 8 dari 10 variasi berada dalam rentang di bawahnya |
| Awan abu | Untuk awan panas: peluang awan di atas aliran lewat, yang juga dapat melintasi punggungan |
| Tiba setelah | Jarak sepanjang jalur pada kecepatan tercepat dan terlambat di Pengaturan. Bukan simulasi waktu |

Bila sebagian aliran keluar dari peta, halaman menyebutkannya. Perluas daerahnya di Pengaturan.

## Menyiapkan skenario

1. Unggah peta elevasi terbaik yang Anda miliki di **Peta elevasi**, sebagai "Jalur aliran". Tanpa itu, perhitungan
   memakai ubin elevasi tampilan 3D, yang jarak titiknya sekitar 30 m dan mungkin sudah bertahun-tahun. Endapan baru
   mengubah arah aliran.
2. Daftarkan tempat yang sering ditanyakan di **Pengaturan**, atau impor berkas CSV dengan kolom `name`, `lat`, `lon`,
   dan bila diketahui `population`. Tempat dan lembah yang digambar di [Lahar & hujan](lahar.md) ditambahkan sendiri.
3. Tulis beberapa skenario sejak awal, misalnya guguran kubah kecil dan besar, masing-masing dengan alasannya.
4. Orang selain yang terakhir mengubah skenario menyetujuinya. Setiap perubahan menjadikannya draf lagi.

Bila pengaturan atau peta elevasi berubah, halaman menunjukkan hasil mana yang lebih lama dan menawarkan menghitungnya
lagi.

## Cara kerjanya

- Aliran mengikuti jalan turun tercuram dari titik mulainya dan melewati cekungan lewat tepinya yang terendah.
- Aliran mengisi setiap penampang lembah sampai luas `A = a · V^(2/3)`, dan berhenti bila tanah yang ditutupinya mencapai
  `B = b · V^(2/3)`, dengan V sebagai volume. Untuk lahar, `a` adalah 0,05 dan `b` adalah 200 (Iverson dkk. 1998). Untuk
  awan panas, `a` adalah 0,05 dan `b` adalah 35 (Widiwijayanti dkk. 2009). Keempatnya dapat diubah di Pengaturan.
- Awan abu adalah garis energi: awan mencapai tanah yang masih dilewati di atasnya oleh garis yang turun merata dari
  puncak (Malin dan Sheridan 1982).

## Memvalidasinya untuk suatu gunung api

1. Pilih aliran masa lalu yang endapannya dipetakan dan volumenya diketahui, serta peta elevasi sebelum masing-masing.
2. Buat skenario untuk masing-masing dan bandingkan petanya dengan endapan: lembah, jarak, dan lebarnya.
3. Sepakati lebih dahulu apa yang cukup baik. Sesuaikan `a`, `b`, dan sebarannya bila perlu.
4. Catat hasilnya di Pengaturan → Validasi. Seorang peninjau menandatanganinya, dan catatannya menyebut pembandingnya.

**Yang sudah diperiksa.** Pengujian mencakup tanah buatan: aliran tetap di lembah, menutupi luas yang diberikan hubungan
tadi, dan bercabang di percabangan. Itu menunjukkan bahwa programnya bekerja, bukan bahwa hasilnya benar untuk gunung api
sungguhan.

## Batasan

- Satu aliran setiap kali, dengan seluruh volumenya sejak awal. Lahar yang membawa material bertambah besar di jalan; beri
  volume akhirnya.
- Tidak ada kecepatan, kedalaman, suhu, atau tekanan.
- Aliran dapat melompat keluar dari lembah di tikungan. Batas 150 m dan awan abu hanya mencakup sebagian dari itu.
- Peta elevasi yang memuat pohon atau bangunan menghalangi aliran yang seharusnya lewat. Pakai permukaan tanah bila bisa.

## Siapa boleh melakukan apa

| Peran | Boleh |
|---|---|
| Viewer | Membaca semuanya |
| Analyst | Menulis, menghitung, dan mengarsipkan skenario, mengunggah peta elevasi |
| Reviewer | Menyetujui skenario, mengubah pengaturan, menandatangani validasi |

## Mengulang perhitungan

Setiap perhitungan menyimpan tanah, titik mulai, tempat, lembah, pengaturan, dan benih acaknya
(`GET /v1/runs/{id}/inputs`), jadi masukan yang sama memberi jawaban yang sama.

## Menjalankannya

- **Secara lokal:** `make sci-python` sekali, lalu `scripts/local/demo.sh up`. Demo memakai tanah buatan untuk gunung api
  contohnya, jadi petanya tidak berarti apa-apa bagi gunung api sungguhan.
- **Pengujian:** `cd services/terrain && pytest tests`. Atur `TEST_POSTGRES_URL` untuk menjalankan penyimpanannya di
  Postgres. `make e2e-terrain` mencobanya di demo yang sedang berjalan.
- **Di klaster:** `deploy/k8s/base/terrain`. Sebuah Job migrasi berjalan lebih dahulu. Layanan ini memerlukan bucket untuk
  peta, dan token IAM untuk `service:terrain` dengan peran viewer pada platform untuk membaca sungai dan ubin elevasi.
