<!-- Translated from ../../console/developer-tools.md version eed60598e461 -->

# Alat pengembang

Dua halaman di aplikasi Pengembang membantu orang yang membangun di atas Kaldera: **Permintaan** menunjukkan apa yang
diminta program Anda dan mengapa ditolak, dan **Webhook** memberi tahu program Anda bila sesuatu terjadi. Program di
stasiun punya halamannya sendiri; lihat [agen stasiun](../edge/agent.md).

## Permintaan

Buka Pengembang → Permintaan. Setiap baris adalah satu permintaan seperti yang dilihat layanan: waktu, status, alamat,
pemanggil, lamanya, dan bila ditolak, kode, pesan, serta cara memperbaikinya. Halaman diperbarui setiap tiga detik.

Yang disimpan:

| Permintaan | Disimpan |
|---|---|
| Dari program, atau aplikasi yang bertindak untuk seseorang: ditolak atau gagal | Selalu |
| Dari keduanya, berhasil | Bila membawa header `X-Log-Request` (nilai apa pun) |
| Dengan akun orang itu sendiri | Bila membawa header itu |

Nyalakan header selama Anda membangun, dan matikan di produksi:

```sh
kaldera --log-requests stations list
KALDERA_LOG_REQUESTS=1 python my_program.py      # every program that uses the Python SDK
curl -H "X-Log-Request: 1" -H "Authorization: Bearer $KALDERA_TOKEN" https://kaldera.example.org/api/events/v1/events
```

**Coba** di referensi API mengirim header ini dan memberi tautan ke permintaannya.

Setiap jawaban memiliki `X-Request-Id`. Tulis di log Anda sendiri: dengan itu permintaannya ditemukan di sini. Token, nilai
parameter kueri, dan isi permintaan tidak pernah disimpan, hanya nama parameter dan ukuran isinya. Paling banyak 300
permintaan per menit disimpan untuk setiap pemanggil di setiap salinan layanan, selama log lainnya disimpan.

Setiap orang melihat permintaannya sendiri. Permintaan akun layanan, atau semua orang, memerlukan `logs.lines.read`. Lewat
API, alamatnya `GET /v1/logs/requests` pada layanan logs.

## Webhook

Webhook adalah pesan yang dikirim Kaldera ke alamat Anda saat alarm, gempa di katalog utama, atau penilaian berubah. Pakai
untuk obrolan petugas jaga, situs publik, atau basis data lain. Program Anda tidak perlu membuka sambungan terus-menerus
atau bertanya berulang kali.

### Menambah tujuan

1. Buka Pengembang → Webhook dan pilih **Tambah tujuan**. Ini memerlukan peran admin; operator hanya dapat melihat.
2. Isi alamat `https://`-nya, lalu pilih kejadian, gunung api, dan tingkat alarm terendah.
3. Salin rahasianya. Rahasia hanya ditampilkan sekali.
4. Pilih **Kirim uji coba** di menunya. Kirimannya terbuka, dengan jawaban sistem Anda.

### Menerima

Isinya adalah [CloudEvent](https://cloudevents.io) dalam JSON, ditandatangani sesuai [Standard
Webhooks](https://www.standardwebhooks.com), jadi pustaka siap pakai dalam banyak bahasa dapat memeriksanya. Dalam Python:

```python
from http.server import BaseHTTPRequestHandler, HTTPServer

from kaldera.webhooks import WebhookError, verify

SECRET = "whsec_..."  # read it from a file or a secret store
seen: set[str] = set()


class Hook(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        try:
            event = verify(SECRET, dict(self.headers), body)
        except WebhookError:
            self.send_response(400)
            self.end_headers()
            return
        self.send_response(204)
        self.end_headers()
        if event["id"] not in seen:
            seen.add(event["id"])
            print(event["type"], event["subject"], event["data"])


HTTPServer(("", 8000), Hook).serve_forever()
```

Empat aturan:

- **Periksa tanda tangannya** pada isi persis seperti yang diterima. Tanpa itu, siapa pun yang tahu alamatnya dapat
  mengirim alarm palsu.
- **Jawab 2xx dalam 10 detik**, lalu kerjakan pekerjaan yang lama.
- **Kejadian yang sama bisa datang dua kali.** Simpan `id` yang sudah ditangani dan lewati.
- **Jangan mengandalkan urutannya.** Pakai `time`, atau baca lagi catatannya dari API.

`GET /v1/event-types` pada layanan webhooks memuat semua jenis beserta contohnya.

### Bila sistem Anda mati

Pesan tanpa jawaban 2xx dicoba lagi setelah 10 detik, lalu dengan jeda yang makin panjang selama sekitar dua hari.
Pengalihan tidak diikuti. Setiap percobaan tercatat selama 14 hari di **Kiriman**, tempat pesan juga dapat dikirim lagi.

Tujuan dimatikan bila menjawab `410 Gone`, atau bila tidak ada yang terkirim selama lima hari. Sebuah alarm lalu
memberitahukannya. Perbaiki alamatnya dan nyalakan lagi di menunya. Pesan yang menunggu sementara itu dibatalkan.

### Mengganti rahasia

Pilih **Buat rahasia baru** di menunya. Pesan ditandatangani dengan rahasia baru dan lama selama 24 jam.

**Webhook tidak menggantikan papan alarm atau panggilannya.** Webhook hanya satu salinan tambahan, lewat internet, tanpa
orang yang mengonfirmasinya.

### Menjalankan layanannya

`webhooks` (port 8132) membaca aliran kejadian dan alarm, dan memerlukan:

| Variabel | Artinya |
|---|---|
| `WEBHOOKS_DATABASE_URL` | Basis datanya |
| `WEBHOOKS_SECRETS_KEY_FILE` | Kunci yang mengenkripsi rahasia tujuan. Simpan salinannya: tanpa kunci ini, setiap tujuan perlu rahasia baru |
| `WEBHOOKS_ALARMS_URL`, `WEBHOOKS_TOKEN_FILE` | Layanan alarm, dan token `service:webhooks` |
| `WEBHOOKS_PRIVATE_NETWORKS` | Jaringan internal tempat tujuan boleh berada, misalnya `10.20.0.0/16`. Kosong secara bawaan |

Tanpa yang terakhir, hanya alamat `https` publik yang diizinkan, sehingga tujuan tidak dapat dipakai untuk menjangkau
bagian dalam jaringan. `make e2e-webhooks` mencoba semuanya di demo yang sedang berjalan.
