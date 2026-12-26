<!-- Translated from ../../architecture/api-conventions.md version b3282a4eb555 -->

# Konvensi API

Hal-hal yang dilakukan setiap API Kaldera dengan cara yang sama, sehingga program yang ditulis untuk satu layanan dapat
memakai layanan berikutnya. Jika dunia web, atau komunitas seismologi dan vulkanologi, sudah memiliki standar, Kaldera
memakainya dan tidak menambahkan aturan sendiri.

Tes di `platform/tools/contractgen` memeriksa aturan yang bertanda ✓, sehingga perubahan yang melanggarnya menggagalkan
build.

## Kontrak lebih dulu

- Setiap layanan dijelaskan dalam OpenAPI 3.1, di `contracts/openapi/<service>.yaml`. Ubah berkas itu sebelum kodenya. ✓
- Alamat diawali `/v1`. Kata-katanya memakai huruf kecil dengan tanda hubung (`/v1/activity-levels`). ✓
- Tindakan selain membuat, membaca, mengubah, atau menghapus adalah kata kerja setelah sumber dayanya:
  `POST /v1/events/{id}/restore`.
- Setiap operasi memiliki `operationId` dalam camelCase, yang juga menamai perubahannya di jejak audit. ✓
- Kolom dan parameter kueri memakai `snake_case`. ✓

## Pengenal

| Apa | Pengenal | Contoh |
|---|---|---|
| Sesuatu yang sudah memiliki kode yang dipakai orang | Kode itu | `XX`, `ST01`, id gunung api, alamat email seseorang |
| Stream | [FDSN Source Identifier](https://docs.fdsn.org/projects/source-identifiers/)-nya | `FDSN:XX_ST01_00_H_H_Z` |
| Kejadian seismik, pick, origin, erupsi | UUID | `0b1f6a1e-5c0c-4b52-9d0e-3f0f7a4f2c11` |
| Selain itu | Awalan menurut jenisnya dan 16 karakter acak | `al-k3v9x2m7qdh4t8wz` |

- Buat jenis yang terakhir dengan `api.NewID` di Go atau `new_id` di Python, jangan membuatnya sendiri. ✓ Dengan 80 bit
  acak, dalam huruf dan angka yang tidak mudah tertukar, tabrakan praktis mustahil.
- Catatan baru disisipkan dan tidak pernah menimpa catatan lain: `Tx.Add` di penyimpanan dokumen. Id yang sudah terpakai
  adalah kesalahan.
- Pengenal acak tidak mengatakan apa pun tentang catatannya. Jangan menguraikannya, dan jangan mengurutkan berdasarkan itu.
- Antarlayanan, dalam izin dan di jejak audit, sumber daya memakai nama lengkapnya:
  `//registry.openkaldera.org/volcanoes/volcano1/stations/ST01`. Polanya ada di `contracts/resources.yaml`.

## Kesalahan

- Permintaan yang ditolak dijawab dengan Problem Details, [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), sebagai
  `application/problem+json`. ✓
- `code`-nya ada di `contracts/errors.yaml`, selalu dengan status HTTP yang sama. ✓ Program berpegang pada kode itu.
  `detail` ditujukan bagi orang, dan kata-katanya dapat berubah.
- Tolak dengan `apierr` di Go, dan `ApiError` atau `Problem` di Python. ✓
- [errors.md](../operations/errors.md) menjelaskan kolom-kolomnya dan setiap kode.

Ada tiga pengecualian. Layanan web FDSN menjawab dengan teks biasa, sesuai spesifikasinya. API lokal agen di stasiun
memiliki bentuk pendek yang memberi tahu program apakah perlu mencoba lagi. `/readyz` menjawab pemeriksaan klaster.

## Log

Setiap layanan, agen stasiun, dan simulator menulis satu objek JSON per baris ke stderr, dengan nama yang sama: ✓

```json
{"time":"2026-12-26T13:00:00.25Z","level":"warn","service":"gas","msg":"upload failed","request_id":"5f0c","error":"status 401"}
```

| Kolom | Isinya |
|---|---|
| `time` | RFC 3339 dalam UTC, dengan pecahan detik |
| `level` | `debug`, `info`, `warn`, atau `error` |
| `service` | Program yang menulis baris itu |
| `msg` | Apa yang terjadi, selalu dengan kata-kata yang sama. Hal yang berubah-ubah ditulis di kolom tersendiri. |
| `request_id` | `X-Request-Id` permintaan, pada baris tentang sebuah permintaan |
| `error` | Mengapa gagal. `stack` memuat jejak tumpukan, jika ada. |

- Kolom lain memakai `snake_case` dan mengikuti [Satuan](#satuan).
- Di Go, ini dilakukan oleh `server.SetupLogging` (platform) atau `logging.Setup` (`shared/logging`), dan di Python oleh
  `kaldera.service.process.setup_logging`. Jangan menyiapkan logger dengan cara lain. ✓
- `LOG_LEVEL` mengatur tingkat terendah yang ditulis, bawaannya `info`. `LOG_FORMAT=text` menghasilkan baris yang mudah
  dibaca saat mengembangkan.
- Jangan pernah mencatat kata sandi, token, atau kunci.
- Aplikasi Log juga menampilkan baris dari perangkat lunak lain. Baris tanpa tingkat yang dikenali ditampilkan sebagai
  "Tanpa tingkat".

## Dua orang mengubah hal yang sama

Catatan yang disunting orang memiliki versi. Perubahan menyebut versi asalnya, dan perubahan dari versi lama ditolak
alih-alih menimpa catatan yang lebih baru:

- layanan events mengirim versi sebagai `ETag` dan menerimanya kembali dalam `If-Match`; versi lama dijawab 412
  `version_conflict`;
- layanan lain menyimpannya di dokumen sebagai `version`; versi lama dijawab 409.

`details.current` memuat catatan yang lebih baru jika layanan mengirimkannya.

## Waktu dan tempat

- Waktu ditulis menurut [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) dalam UTC: `2026-12-26T04:30:00Z`. Nama
  kolomnya berakhir dengan `_at`. ✓ Hari kalender ditulis `2026-12-26`, dalam zona waktu observatorium.
- Hanya konsol, laporan, dan pesan yang menampilkan waktu setempat, disertai nama zonanya.
- Layanan seismik menerima periode sebagai `start` dan `end`, nama pendek pada layanan web FDSN. Layanan lain menerima
  `from` dan `to`.
- Posisi memakai WGS 84 dalam derajat desimal, sebagai `lat` dan `lon`. Bentuk memakai GeoJSON
  ([RFC 7946](https://www.rfc-editor.org/rfc/rfc7946)), dengan bujur lebih dulu.
- `elevation_m` dihitung dari permukaan laut. `depth_km` adalah kedalaman hiposenter.

## Satuan

SI, atau satuan yang dipakai bidangnya. Nama kolom baru berakhir dengan satuannya: `velocity_m_s`, `azimuth_deg`,
`flux_t_d` (ton per hari). Nilai yang tidak terukur adalah `null`, bukan 0 atau -9999.

## Standar bidang

| Untuk | Standar |
|---|---|
| Penamaan stasiun dan kanal | Kode jaringan FDSN dan Source Identifier |
| Bentuk gelombang | miniSEED 3, dan miniSEED 2.4 dari peralatan lama |
| Bentuk gelombang langsung | SeedLink 3 dan 4 |
| Stasiun dan respons instrumen | StationXML 1.2 |
| Kejadian seismik | QuakeML 1.2 (BED) |
| Membaca semua itu | Layanan web FDSN: dataselect, station, availability, dan event |
| Gunung api | Nomor dari Smithsonian Global Volcanism Program, di samping id setempat |
| Notis penerbangan | VONA dengan kode warna ICAO GREEN, YELLOW, ORANGE, dan RED |

- Data seismik dan notis penerbangan dikirim ke sistem lain dalam format-format ini, bukan dalam format buatan sendiri.
- Jenis kejadian dan tingkat aktivitas milik observatorium tetap berada di pengaturannya. Saat diekspor, setiap jenis
  kejadian dipetakan ke jenis QuakeML, dan nama setempatnya ikut dikirim.
- Hasil menyebut cara pembuatannya: metode, model, stasiun yang dipakai, dan ketidakpastiannya. Hasil otomatis ditandai
  demikian sampai ditinjau orang.
- Ajukan kode jaringan ke [FDSN](https://www.fdsn.org/networks/) sebelum bertukar data. `XX` hanya untuk pengujian.

[standards-exchange.md](../seismology/standards-exchange.md) menunjukkan pertukaran dengan SeisComP dan ObsPy, dan
[validation.md](../seismology/validation.md) apa yang diperiksa terhadap ObsPy.

## Versi dan perubahan

- Platform dan semua API-nya memakai satu [versi semantik](https://semver.org), sekarang 0.1.0. ✓ Sebelum 1.0, sebuah
  rilis boleh mengubah kontrak, dan catatannya menyebutkan hal itu.
- Sejak 1.0, `/v1` hanya bertambah: kolom opsional baru, alamat baru, kode baru. Selain itu berarti versi mayor baru.
- Klien mengabaikan kolom yang tidak dikenalnya.
- Kode, satuan, atau arti sebuah kolom tidak pernah dipakai ulang untuk hal lain.
