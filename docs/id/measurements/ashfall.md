<!-- Translated from ../../measurements/ashfall.md version ad563a201fa0 -->

# Hujan abu

Hujan abu memprakirakan seberapa besar peluang abu mencapai setiap tempat di sekitar gunung api, seberapa banyak, dan
seberapa cepat, untuk beberapa hari ke depan dan saat terjadi erupsi. Aplikasi konsolnya adalah `console/apps/ashfall`.
Layanannya adalah `services/ashfall`, dan kontraknya adalah `contracts/openapi/ashfall.yaml`. Layanan ini menjalankan
[Tephra2](https://github.com/geoscience-community-codes/tephra2), model yang telah dipublikasikan, tanpa perubahan,
dengan prakiraan angin dari [Angin & cuaca](weather.md).

**Ini panduan, bukan peringatan.** Tidak ada yang dikirim kepada siapa pun, dan prakiraan tidak pernah digabungkan ke
peta bahaya. Sebelum seorang ahli membandingkannya dengan abu yang diukur di lapangan, setiap halaman dan berkas
menyatakan "Belum divalidasi untuk gunung api ini".

## Membaca prakiraan

Satu prakiraan mencoba banyak variasi erupsi, secara bawaan 30. Variasinya berbeda dalam ketinggian kolom, durasi,
massa, dan jam angin. Hasilnya berupa peluang: 60% pada 1 kg/m² berarti pada 6 dari 10 variasi tempat itu menerima
sedikitnya sebanyak itu. Peluang ini hanya berlaku jika gunung api meletus seperti yang digambarkan, bukan peluang
terjadinya erupsi. Konsol menampilkan "<5%" dan ">95%" di kedua ujung, karena 30 variasi tidak dapat membedakan peluang
kecil dari nol.

| Di halaman | Artinya |
|---|---|
| Peluang pada setiap tingkat beban | Persentase variasi, di peta dan per tempat |
| Perkiraan beban | Separuh variasi menghasilkan lebih banyak. Rentang di bawahnya memuat 8 dari 10 variasi |
| Abu pertama setelah | Perkiraan: lama butir terkasar yang jatuh di sana turun dari puncak kolom |

Tingkat beban awalnya 1, 10, dan 100 kg/m² abu kering, kira-kira 1 mm, 1 cm, dan 10 cm. Ini nilai awal, bukan standar.
Isi dengan nilai yang dipakai kantor Anda. Abu basah lebih berat.

## Empat tab

- **Hari-hari ke depan** menghitung setiap skenario yang disetujui untuk tiap enam jam selama tiga hari ke depan,
  setiap kali prakiraan angin baru tiba.
- **Prakiraan erupsi** dimulai oleh petugas dengan ketinggian yang terlihat atau diperkirakan. Halaman erupsi memiliki
  tombol yang membuka formulirnya dengan ketinggian kepulan terbaru. Buat lagi jika ketinggian atau angin berubah.
- **Skenario** adalah erupsi yang disiapkan sebelumnya, masing-masing dengan alasannya. Skenario disetujui oleh orang
  selain yang terakhir mengubahnya. Setiap perubahan menjadikannya draf lagi.
- **Pengaturan** memuat tingkat beban, area, jumlah variasi, tempat, dan nilai model. Tempat diimpor dari berkas CSV
  dengan kolom `name`, `lat`, `lon`, dan `elevation_m` jika diketahui.

## Nilai erupsi

Ketinggian adalah puncak kolom dalam meter di atas permukaan laut, paling rendah 200 m di atas puncak gunung. Massa
erupsi jarang diketahui saat kejadian. Jika dikosongkan, massa diperkirakan dari ketinggian dan durasi dengan hubungan
Mastin dkk. (2009). Erupsi nyata dapat berbeda beberapa kali lipat dari hubungan itu, sehingga prakiraan memberi sebaran
dan halaman menyebutnya perkiraan.

## Jika angin sudah lama atau tidak ada

Layanan menolak prakiraan baru dengan data angin yang diambil lebih dari dua belas jam lalu, kecuali petugas
mengonfirmasinya. Hasilnya lalu menyatakan bahwa prakiraan dibuat dengan angin lama. Prakiraan harian menunggu data
angin baru. Tanpa data angin, tidak ada yang dihitung.

## Memvalidasi untuk suatu gunung api

1. Pilih erupsi terdahulu yang memiliki pengukuran ketebalan atau beban abu di titik yang diketahui.
2. Ambil data angin pada hari itu dari arsip cuaca dan nilai erupsi terbaik yang diketahui.
3. Bandingkan beban prakiraan dan pengukuran di setiap titik. Sepakati lebih dulu seberapa baik yang dianggap cukup.
4. Catat hasilnya di Pengaturan → Validasi. Seorang reviewer menandatanganinya, dan catatannya menyebutkan
   pembandingnya.

Jika tidak ada pengukuran, pakai hanya untuk arah dan perkiraan luas. Perubahan nilai model dapat menggugurkan validasi;
cabut validasinya jika nilai itu berubah.

**Yang sudah diperiksa.** Tephra2 yang dibangun di sini telah dijalankan pada contoh yang disertakan pembuatnya. Dari 59
titik pengukuran di dalamnya, 66% berada dalam faktor 2 dan 76% dalam faktor 3. Ini menunjukkan programnya berjalan, dan
tidak menyatakan apa pun tentang gunung api lain.

## Batasan

- Satu data angin untuk seluruh area. Erupsi yang lebih lama dari tiga jam dibagi menjadi paling banyak empat bagian,
  masing-masing dengan angin pada jamnya. Hasilnya kurang baik untuk tempat yang jauh, erupsi yang lama, dan angin yang
  cepat berubah.
- Angin di dekat lereng kurang baik di model cuaca mana pun, sehingga kepulan rendah paling tidak dapat diandalkan.
- Hujan tidak diperhitungkan sebagai pencuci abu di udara.
- Ketinggian tanah berasal dari ubin elevasi twin sampai 30 km dari puncak. Di luar itu tanah dianggap datar.
- Prakiraan berakhir di tepi areanya, 80 km dari puncak kecuali diubah di Pengaturan. Abu dari erupsi besar dapat jatuh
  lebih jauh, dan halaman ini memberi tahu bila abu mencapai tepi tersebut.
- Hanya abu di tanah: tidak mencakup awan panas, lontaran batu, gas, atau abu di udara untuk penerbangan.

## Siapa boleh melakukan apa

| Peran | Boleh |
|---|---|
| Viewer | Membaca semuanya |
| Analyst | Memulai prakiraan erupsi, menulis dan mengarsipkan skenario |
| Reviewer | Menyetujui skenario, mengubah pengaturan, menandatangani validasi |

## Mengulang prakiraan

Setiap prakiraan menyimpan data angin, ketinggian tanah, tempat, nilai model, dan benih acaknya
(`GET /v1/runs/{id}/inputs`), sehingga masukan yang sama memberi jawaban yang sama. Prakiraan erupsi disimpan. Prakiraan
untuk hari-hari ke depan dihapus setelah tujuh hari.

## Menjalankannya

- **Lokal:** jalankan `make tephra2` sekali; perintah ini membangun model dari kode sumber dengan versi dan checksum
  yang ditetapkan ke `bin/tephra2` dan memerlukan kompiler C. Lalu `scripts/local/demo.sh up` menjalankan layanan di
  :8130 dengan contoh tempat dan skenario di atas angin simulasi. Tanpa internet, isi `TEPHRA2_MIRROR` dengan folder
  yang memuat arsip kode sumbernya.
- **Pengujian:** `cd services/ashfall && pytest tests`. Isi `TEST_POSTGRES_URL` untuk menguji penyimpanan di Postgres.
- **Di klaster:** `deploy/k8s/base/ashfall`. Job migrasi berjalan lebih dulu, lalu layanan dengan `ASHFALL_MIGRATE=check`.
  Rahasianya adalah `ashfall-database` dan `ashfall-service-token`, token layanan IAM untuk `service:ashfall`. Beri token
  itu peran viewer di platform agar dapat membaca angin dan ketinggian tanah.

Tephra2 berlisensi GPL-3.0. Program ini dijalankan terpisah, dan lisensinya ada di image dan di `THIRD_PARTY.md`.
