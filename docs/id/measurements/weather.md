<!-- Translated from ../../measurements/weather.md version bda50dc02e31 -->

# Angin & cuaca

Angin & cuaca menyimpan prakiraan angin menurut ketinggian, suhu, dan hujan di atas setiap gunung api yang ditempatkan
di registri, serta hasil ukur stasiun cuaca di sekitarnya. Aplikasi ini menjawab ke mana abu atau gas akan terbawa pada
tiap ketinggian, kapan hujan diprakirakan, dan bagaimana prakiraan dibandingkan dengan bacaan. Aplikasi konsolnya adalah `console/apps/weather`. Layanannya adalah `platform/cmd/weather` dengan kode di
`platform/internal/weather`, dan kontraknya adalah `contracts/openapi/weather.yaml`.

Prakiraan ini berasal dari model cuaca dengan grid kasar, bukan pengukuran. Model ini baik untuk angin jauh di atas puncak dan kurang baik
untuk angin di sepanjang lereng. Prakiraan ini tidak menunjukkan berapa banyak abu yang jatuh dan di mana;
itu ada di [Hujan abu](ashfall.md).

## Isinya

Satu catatan untuk setiap gunung api dan jam: hujan, suhu, dan angin dekat permukaan, serta angin, ketinggian, dan suhu
pada paling banyak 16 lapisan tekanan, dari dekat permukaan laut hingga sekitar 30 km. Prakiraan yang lebih baru untuk
suatu jam menggantikan yang lama, sehingga jam yang sudah lewat menyimpan prakiraan terakhir yang dibuat untuknya. Tidak
ada yang dihapus.

Arah di API adalah arah asal angin (`direction_deg`), seperti dalam meteorologi. `toward_deg` dan panah di konsol adalah
arah tujuannya.

`GET /v1/forecasts/{volcano}/wind?height_m=&at=` memberikan angin pada satu ketinggian dan waktu, hasil interpolasi antar
lapisan dan antar jam. Aplikasi Gas memakainya untuk mengisi kecepatan dan arah kepulan sebuah traverse. Asisten juga
dapat membacanya.

## Stasiun cuaca

Tab **Terukur** menampilkan stasiun cuaca gunung api yang dipilih beserta bacaan terbarunya, dan menggambar angin, hujan,
suhu, kelembapan, dan tekanan satu stasiun di samping prakiraan. Bacaannya dapat diunduh sebagai CSV.

Bacaan stasiun harus sudah sampai ke platform sebagai telemetri, misalnya melalui agen edge
([agent.md](../edge/agent.md)). Untuk menambahkan stasiun di sini, peninjau mengisi posisinya dan kanal telemetri untuk
setiap besaran yang diukurnya. Tujuh hari terakhir dibaca dalam satu menit.

| Besaran | Satuan yang diterima | Disimpan sebagai |
|---|---|---|
| Kecepatan angin, embusan | m/s, km/h, kn, mph | m/s |
| Arah angin | deg | arah asal angin, derajat |
| Suhu | C, K, F | °C |
| Kelembapan | % | % |
| Tekanan | hPa, mbar, kPa, Pa | hPa di stasiun, tidak direduksi ke permukaan laut |
| Hujan | mm, cm, in | mm |

Kanal dengan satuan lain tidak dipakai, dan halaman menyebutkannya. Nilai yang tidak mungkin berasal dari sensor, seperti
-999 dari sebuah logger, dibuang.

**Hujan** datang dalam dua bentuk. Sebagian stasiun mengirim hujan sejak pesan terakhirnya; yang lain mengirim jumlah
berjalan yang terus bertambah sampai diulang dari nol. Nyalakan "Kanal hujan berupa jumlah berjalan" untuk jenis kedua.
Pilihan yang keliru menghasilkan hujan yang keliru: jumlah berjalan yang dibaca sebagai interval menghitung hujan yang sama
berulang kali pada setiap pesan. Hujan yang turun saat stasiun terputus dihitung pada jumlah pertama sesudahnya.

Layanan menyalin bacaan baru setiap menit dari API data (`WEATHER_DATA_URL`) dan menyimpannya sebagai rekaman sepuluh
menit: rata-rata, embusan tertinggi, dan hujan. Tanpa kanal embusan, sampel kecepatan angin tertinggi menjadi
embusannya. Sekali setiap jam layanan membaca ulang satu hari terakhir, sehingga bacaan yang datang terlambat ikut
ditambahkan. Stasiun disebut terlambat bila bacaan terbarunya lebih dari dua puluh menit yang lalu. Rekaman hanya dihapus
bersama stasiunnya.

**Prakiraan dibanding pengukuran** membandingkan jam yang memiliki keduanya. Prakiraan angin diambil pada ketinggian
stasiun di udara bebas. Prakiraan suhu adalah suhu dekat permukaan di gunung api, disesuaikan ke ketinggian stasiun
sebesar 6,5 °C per km. Lereng dan pepohonan memperlambat dan membelokkan angin, sehingga selisih yang tetap itu wajar; selisih yang
tiba-tiba adalah alasan untuk meragukan prakiraan.

Aplikasi lain memakai stasiun ini:

- **Lahar:** penakar hujan dapat diisi dari stasiun cuaca ([lahar.md](lahar.md)).
- **Gas:** traverse dapat mengambil kecepatan dan arah kepulan dari angin rata-rata stasiun selama traverse
  ([gas.md](gas.md)).
- **Asisten** dapat membaca nilai terbaru setiap stasiun.

## Memilih sumber

Tidak ada yang diambil sampai situs mengatur `WEATHER_SOURCE_URL`.

| Situs | `WEATHER_SOURCE_URL` | Catatan |
|---|---|---|
| Dengan akses internet | `https://api.open-meteo.com` | API publik Open-Meteo. Gratis untuk penggunaan nonkomersial dalam batasnya, tanpa jaminan ketersediaan. Baca [ketentuannya](https://open-meteo.com/en/terms) dan putuskan apakah penggunaan organisasi Anda sesuai. |
| Dengan paket berbayar | alamat yang diberikan paket itu | Simpan kuncinya dalam berkas dan sebutkan di `WEATHER_API_KEY_FILE`. |
| Dengan salinan sendiri | alamat salinan itu | Open-Meteo bersifat sumber terbuka dan dapat berjalan di dalam jaringan, tempat ia mengunduh berkas modelnya sendiri. |
| Tanpa akses internet | `file:///folder` | Satu berkas per gunung api, `<volcano>.json`: jawaban `/v1/forecast` dengan `timeformat=unixtime`, `wind_speed_unit=ms`, dan variabel yang diminta layanan (`source.go`). Salin berkas baru sebelum berkas lama habis masanya. |

Permintaan ke sumber daring memuat posisi gunung api dan tidak memuat hal lain tentang situs. Lisensi datanya
(CC BY 4.0) meminta pencantuman sumber, yang ditampilkan konsol di bawah grafik. Cantumkan pada apa pun yang dibuat dari
data ini.

`WEATHER_MODEL` menyebut sebuah model cuaca, misalnya `ecmwf_ifs025`. Jika kosong, sumber memilih model untuk tempat itu.
Model tersebut harus memiliki lapisan tekanan.

## Saat pengambilan gagal

Setiap gunung api diambil tiap tiga jam (`WEATHER_FETCH_EVERY`). Pengambilan yang gagal dicoba lagi setelah sepuluh menit,
dan halaman menyebutkan penyebabnya. Setelah dua belas jam tanpa pengambilan yang berhasil, prakiraan ditandai lama. Jam
yang sudah tersimpan tetap dapat dibaca. Setelah ada celah, pengambilan berikutnya meminta hingga tujuh hari ke belakang
untuk mengisinya.

Jika registri tidak dapat dibaca, layanan melanjutkan dengan gunung api yang sudah dikenalnya.

## Siapa boleh melakukan apa

Pembaca dapat membaca prakiraan (`weather.forecasts.read`) dan semua stasiun cuaca (`weather.stations.read`). Peninjau
menambah, mengubah, dan menghapus stasiun (`weather.stations.update`).

## Menjalankannya

- **Lokal:** `scripts/local/demo.sh up` menjalankan layanan di :8129 dengan `WEATHER_SIMULATE=true`, yang membuat cuaca
  rekaan, dua stasiun cuaca beserta bacaannya, dan tidak menghubungi layanan luar. Pengaturan ini ditolak di produksi.
- **Tes:** `go test ./internal/weather/` berjalan dengan penyimpanan di memori. Atur `TEST_POSTGRES_URL` untuk menjalankannya
  di Postgres.
- **Di klaster:** `deploy/k8s/base/weather`. Job migrasi berjalan lebih dulu, lalu dua replika berjalan dengan
  `WEATHER_MIGRATE=check`; hanya satu yang mengambil prakiraan sebuah gunung api atau membaca sebuah stasiun pada satu waktu. Secret-nya adalah
  `weather-database` dan `weather-service-token`, token layanan IAM untuk `service:weather` yang disimpan di OpenBao pada
  `platform/weather-service-token`. Beri peran pembaca pada platform: dengan itu layanan membaca registri dan API data. Kebijakan jaringan `egress-weather-source` mengizinkan
  layanan menjangkau port 443 di luar klaster; persempit ke alamat sumber jika jaringan Anda memungkinkan.
