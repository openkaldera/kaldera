<!-- Translated from ../../getting-started/running.md version 98803727520b -->

# Menjalankan platform secara lokal

Cara menjalankan stack dan demo di komputer pengembangan, serta cara menjalankan layanan secara manual.

Memerlukan Go 1.25+, Node 22, Docker, dan Python 3. `make check` juga memerlukan `kubectl`; video langsung memerlukan
MediaMTX (`brew install mediamtx`) dan ffmpeg.

```sh
make sci-python    # sekali saja: Python untuk layanan analisis, di .state/sci (sekitar 500 MB)
make demo          # semuanya, dengan data langsung hasil simulasi; konsol di localhost:5173
make demo-down     # menghentikan proses demo (dependensi Docker tetap berjalan dan datanya tetap ada)
make console-dev   # hanya konsol, dengan layanan yang sudah berjalan
```

Masuk ke konsol demo sebagai `admin@kaldera.local` dengan kata sandi `dev-admin-password-123`.

`scripts/local/demo.sh exercise` menjalankan demo sebagai salinan untuk melatih penanganan erupsi
([exercises.md](../duty/exercises.md#secara-lokal)).

Layanan analisis (RSAM, spektral, magnitudo, pengklasifikasi, detektor, penentu lokasi, kemiripan, tensor momen, lokasi
sumber dari amplitudo, prakiraan, infrasonik, deformasi, termal, dan hujan abu) adalah program Python. Demo menjalankannya dengan
`.state/sci`, yang disiapkan `make sci-python` dari `.github/requirements-ci.txt`. Untuk memakai Python lain yang memiliki
paket-paket itu, isi `SCI_PYTHON` dengan alamatnya. Tanpa keduanya, demo berjalan tanpa layanan ini dan memberitahukannya.

Penentu lokasi memakai NonLinLoc untuk menghitung lokasi dan
GrowClust untuk merelokasi. Keduanya cukup dibangun sekali dari kode sumber dengan versi yang sudah ditetapkan
(memerlukan kompiler C, cmake, dan gfortran; di macOS `brew install cmake gcc`):

```sh
make location-tools   # NonLinLoc dan GrowClust ke bin/location-tools
LOCATOR_TOOLS=bin/location-tools LOCATOR_DATA=.state/demo/locator KALDERA_TOKEN=dev-app-locator-0000000000000008 \
  KALDERA_EVENTS_URL=http://localhost:8099 KALDERA_FDSN_URL=http://localhost:8088 \
  .state/sci/bin/python services/locator/app.py relocate --volcano volcano1 --start -48h   # merelokasi dua hari terakhir
```

Prakiraan hujan abu memerlukan model Tephra2, yang juga cukup dibangun sekali (memerlukan kompiler C). Tanpa model itu,
demo berjalan tanpa prakiraan ini dan memberitahukannya:

```sh
make tephra2   # ke bin/tephra2
```

`make stack-down` menghentikan dependensi Docker **dan menghapus datanya**, beserta data lokal demo di `.state/demo`
(log-nya dipertahankan) dan rahasia faktor kedua di `.state/mfa`. Untuk menghentikannya tanpa menghapus data, jalankan
`docker compose -f deploy/local/docker-compose.yml stop`.

## Menjalankan layanan secara manual

Jalankan dependensinya dengan `make stack-up` (Kafka, ClickHouse, PostgreSQL, OpenFGA, dan S3 di Docker), bangun, lalu
jalankan layanan yang Anda perlukan. Setiap layanan membaca pengaturannya dari variabel lingkungan; daftarnya ada di
komentar pembuka setiap perintah.

```sh
make build
export AUTHZ_URL=http://localhost:18060
bin/iam authz seed deploy/local/config/authz-seed.yaml   # pemberian akses untuk demo (modelnya sudah ditulis oleh stack-up)
IAM_DATABASE_URL="postgres://iam:iam-dev@localhost:15432/iam?sslmode=disable" \
IAM_SIGNING_PRIVATE_KEY_FILE=deploy/local/config/iam-signing-ed25519.key IAM_BOOTSTRAP_PASSWORD=dev-admin-password-123 bin/iam &
SIGNING_PUBLIC_KEYS_FILE=deploy/local/config/iam-signing-public.json bin/device &   # begitu juga ingest, projector, dataapi
STATION_ID=ST01 DEVICE_TOKEN=dev-device-ST01-0000000000000001 bin/agent &
```

`deploy/local/config/` berisi konfigurasi pengembangan:

- `tokens.json`: token pengembangan yang tetap, masing-masing menyebut satu principal seperti `user:operator`,
  `service:magnitude`, atau `device:ST01`;
- `authz-seed.yaml`: akses yang diberikan kepada principal tersebut dan kepada administrator awal;
- `inventory.json`: isi awal inventaris aliran di registri;
- `network.json`: isi awal registri;
- `iam-signing-ed25519.key` dan `iam-signing-public.json`: pasangan kunci IAM untuk menandatangani token (dibuat oleh
  `make stack-up` dengan `iam keys generate`, diabaikan oleh git).

Hanya IAM yang membaca kunci privat; semua layanan lain memeriksa tanda tangan dengan kunci publik. Layanan menerima token
yang ditandatangani IAM maupun token tetap ini. Token dan kata sandi `dev-*` hanya untuk pengembangan; dengan
`KALDERA_ENV=production`, layanan tidak membaca berkas token dan menolak berjalan jika `TOKENS_FILE` diisi. Stasiun
telemetri berasal dari isi awal registri (`network.json`): kanal telemetri setiap stasiun adalah
`telemetry_channel_id` milik kanal-kanal sensornya.

## Otorisasi secara lokal

OpenFGA berjalan di stack lokal pada `localhost:18060` (API HTTP, tanpa kunci) dan menyimpan relasinya di PostgreSQL lokal
(basis data `openfga`). `make stack-up` memigrasikan skemanya dan menjalankan `iam authz bootstrap`, yang membuat store
`kaldera`, menulis modelnya jika store itu belum memilikinya, lalu menulis pemberian akses standar untuk layanan bawaan.
Layanan mencari model yang isinya sama dengan model yang dikompilasi di dalamnya, sehingga tidak ada id model yang perlu
diatur. Demo kemudian menulis `authz-seed.yaml` dengan `iam authz seed` (aman dijalankan berulang kali). Untuk memeriksa
sebuah izin secara manual:

```sh
AUTHZ_URL=http://localhost:18060 bin/iam authz check device:ST01 ingest.batches.create \
  //registry.openkaldera.org/volcanoes/volcano1/stations/ST01
```

Setelah mengubah `contracts/authz/model.fga`, pengujiannya, `permissions.yaml`, atau `contracts/resources.yaml`, jalankan
`scripts/tools/authz-model.sh`. Skrip ini menjalankan `fga model test` pada `contracts/authz/*.fga.yaml` (dengan CLI `fga`,
atau image kontainernya jika CLI itu tidak terpasang), mengompilasi model ke `platform/internal/authz/model.json`, serta
membangkitkan ulang kode pembantu nama dan tabel izin. Sebuah pengujian Go gagal jika salah satunya tidak mutakhir.

Secara lokal, Kafka memakai faktor replikasi 1 dan ClickHouse hanya satu node; di produksi berbeda (lihat
[deployment.md](../operations/deployment.md)).

Gateway mendengarkan di port 8092 dan 8093, simulator Scream! di 15670, dan S3 (SeaweedFS) di 18333. ClickHouse memakai
18123 dan 19000, sedangkan PostgreSQL memakai 15432, sehingga tidak bentrok dengan instalasi lokal lain. Loki ada di 3100;
Alloy (12345) mengikuti berkas log demo di `.state/demo/logs` dan mengirimkannya ke Loki, satu layanan per berkas.

Agen ST01 juga mengirim baris log-nya sendiri ke layanan log (`AGENT_LOGS_URL=http://localhost:8103`): peringatannya dan
peringatan program-programnya, dengan `station=ST01`. Baris itu tampil di tab Log stasiun di konsol, di samping berkas
lengkap agen yang sama, yang dibaca Alloy sebagai layanan `agent-st01`. Untuk melihat log lengkap, mintalah di tab itu,
atau:

```sh
curl -X PUT -H "Authorization: Bearer dev-admin-00000000000000000003" http://localhost:8084/v1/stations/ST01/desired-state/logs \
  -d "{\"level\":\"info\",\"until\":\"$(date -u -v+15M +%Y-%m-%dT%H:%M:%SZ)\"}"   # null menghentikannya
```
