<!-- Translated from ../../measurements/weather.md version bc98b2488edf -->

# Angin & cuaca

Angin & cuaca menyimpan prakiraan angin menurut ketinggian, suhu, dan hujan di atas setiap gunung api yang ditempatkan
di registri. Aplikasi ini menjawab ke mana abu atau gas akan terbawa pada tiap ketinggian, dan kapan hujan
diprakirakan. Aplikasi konsolnya adalah `console/apps/weather`. Layanannya adalah `platform/cmd/weather` dengan kode di
`platform/internal/weather`, dan kontraknya adalah `contracts/openapi/weather.yaml`.

Ini model cuaca dengan grid kasar, bukan pengukuran. Model ini baik untuk angin jauh di atas puncak dan kurang baik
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

Pembaca dapat membaca semuanya (`weather.forecasts.read`). Tidak ada yang dapat diubah di konsol.

## Menjalankannya

- **Lokal:** `scripts/local/demo.sh up` menjalankan layanan di :8129 dengan `WEATHER_SIMULATE=true`, yang membuat cuaca
  rekaan dan tidak menghubungi layanan luar. Pengaturan ini ditolak di produksi.
- **Tes:** `go test ./internal/weather/` berjalan dengan penyimpanan di memori. Atur `TEST_POSTGRES_URL` untuk menjalankannya
  di Postgres.
- **Di klaster:** `deploy/k8s/base/weather`. Job migrasi berjalan lebih dulu, lalu dua replika berjalan dengan
  `WEATHER_MIGRATE=check`; hanya satu yang mengambil prakiraan sebuah gunung api pada satu waktu. Secret-nya adalah
  `weather-database` dan `weather-service-token`, token layanan IAM untuk `service:weather` yang disimpan di OpenBao pada
  `platform/weather-service-token`. Beri peran pembaca pada platform. Kebijakan jaringan `egress-weather-source` mengizinkan
  layanan menjangkau port 443 di luar klaster; persempit ke alamat sumber jika jaringan Anda memungkinkan.
