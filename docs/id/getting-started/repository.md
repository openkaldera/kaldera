<!-- Translated from ../../getting-started/repository.md version 09eb5d544b62 -->

# Susunan repositori

Letak setiap bagian di dalam repositori. Repositori ini adalah satu Go workspace (`go.work`) dengan lima modul:
`contracts/go`, `shared`, `edge`, `platform`, dan `cli`. Satu pull request dapat mengubah sebuah kontrak, kode yang dibangkitkan
darinya, dan pemakainya sekaligus, sedangkan edge dibangun dan dirilis terpisah dari platform.

| Path | Isinya |
|---|---|
| `contracts/` | Kontrak platform: tipe data yang dikirim (`go/wire`), spesifikasi OpenAPI, protobuf, topik Kafka, nama sumber daya (`resources.yaml`, `go/resname`), dan model otorisasi (`authz/`). |
| `shared/` | Kode Go yang dipakai bersama oleh edge dan platform: berkas yang tahan gangguan, pembaca GCF, codec miniSEED 3, arsip SDS. |
| `edge/` | Yang berjalan di stasiun dan di edge kantor: agen stasiun (`cmd/agent`), gateway Scream! (`cmd/gateway`), simulator. Kode untuk stasiun: SDK di `sdk/<language>` (Go, Rust, Python), `driver`, dan `stationagent` (lihat [SDK edge](../edge/sdk.md)). |
| `cli/` | Baris perintah `kaldera` (lihat [baris perintah](../operations/command-line.md)). `operations_gen.json` mendaftar API dan dibangkitkan dari kontrak. |
| `platform/` | Layanan-layanan platform. Setiap perintah di `platform/cmd/` adalah satu layanan; kode bersama ada di `platform/internal/`. |
| `platform/sdk/python` | SDK Python untuk aplikasi: data FDSN sebagai objek ObsPy, penerbitan aliran turunan. HTTP-nya hanya memakai pustaka standar. |
| `services/` | Aplikasi yang dibangun di atas platform (RSAM, detektor, penentu lokasi, magnitudo, pemilih fase ML). `_template/` adalah titik awal untuk aplikasi baru. |
| `console/` | Konsol operasi: React dan TypeScript, satu aplikasi per bidang. Lihat `console/README.md`. |
| `deploy/local/` | Docker Compose untuk dependensi lokal (Kafka, ClickHouse, PostgreSQL, OpenFGA, S3) dan konfigurasi pengembangan. |
| `deploy/` (selebihnya) | Produksi: base dan overlay Kubernetes, Strimzi, penyimpanan data, rahasia, penyiapan kluster, image. |
| `scripts/` | Stack lokal, demo, pengujian ujung ke ujung, uji beban, pemeriksaan kesesuaian. |
| `docs/` | Dokumentasi pengembang, ditampilkan di aplikasi Pengembang pada konsol. |
