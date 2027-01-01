<!-- Translated from ../../operations/command-line.md version a3fbb4407c7e -->

# Baris perintah

`kaldera` mengelola sebuah instalasi dari terminal di Linux, macOS, atau Windows. Programnya satu berkas, tidak perlu
memasang apa pun di server, dan memakai API serta izin yang sama dengan konsol. Wewenangnya tidak melebihi akun yang
dipakai masuk.

`make cli-dist` membangunnya untuk setiap sistem ke `dist/cli/`, beserta `SHA256SUMS`. Letakkan berkas untuk sistem Anda
di `PATH` dengan nama `kaldera`.

## Masuk

```sh
kaldera login https://kaldera.example.org    # alamat konsol
kaldera whoami
kaldera logout
```

`kaldera login` membuka konsol. Masuklah seperti biasa, dengan faktor kedua, lalu tekan **Setujui**. Lewat SSH, atau
dengan `--no-browser`, buka alamat yang ditampilkan di komputer mana pun dan tempelkan kode dari halaman itu. Jangan
pernah memberikan kode tersebut kepada siapa pun.

Sesi masuk berlaku 8 jam; untuk akun tanpa faktor kedua, sesi berakhir bersama sesi di browser. Administrator melihatnya
di daftar sesi orang tersebut dan dapat mengakhirinya. Sesi disimpan dalam berkas yang hanya dapat Anda baca:
`~/.config/kaldera` di Linux, `~/Library/Application Support/kaldera` di macOS, `%AppData%\kaldera` di Windows.

Perubahan kritis memerlukan faktor kedua dari 10 menit terakhir, sama seperti di konsol. Baris perintah lalu meminta kode
dari aplikasi autentikator, atau membuka browser lagi untuk passkey.

Anda dapat masuk ke beberapa instalasi. Perintah ditujukan ke yang terakhir; `--url` memilih yang lain. Alamat tanpa
enkripsi ditolak, kecuali di komputer Anda sendiri, atau jika Anda menambahkan `--allow-http`.

## Perintah

| Perintah | Kegunaan |
|---|---|
| `kaldera stations list` | Semua stasiun, apakah masih melapor, dan data yang belum terkirim. |
| `kaldera stations status ST01` | Satu stasiun: agen, komputer, bagian, dan program. |
| `kaldera logs ST01 --follow` | Log stasiun saat ditulis. Tanpa stasiun, semua layanan yang boleh Anda baca. |
| `kaldera alarms list` | Alarm yang terbuka, yang paling mendesak lebih dahulu. |
| `kaldera alarms show <id>` | Satu alarm beserta riwayatnya. |
| `kaldera alarms ack <id> --note "Saya menuju ke sana"` | Mengakui alarm, sehingga panggilan berhenti. |
| `kaldera tokens list` | Token stasiun, gateway, dan layanan. |
| `kaldera tokens issue ST01` | Token baru untuk stasiun, ditampilkan sekali. `--service` untuk skrip. |
| `kaldera tokens revoke <id>` | Membuat token tidak berlaku lagi. |
| `kaldera releases list` | Build agen stasiun; `--programs` untuk program. |
| `kaldera releases publish <file>` | Menandatangani dan mengunggah build. Tidak ada yang dipasang sebelum [peluncuran](../edge/fleet.md). |

`kaldera help <perintah>` menampilkan pilihannya.

## Operasi lainnya

`kaldera api` memanggil operasi API mana pun, dengan nama layanan di depan path:

```sh
kaldera api list alarm rules
kaldera api 'alarms/v1/alarms?state=all'
kaldera api POST alarms/v1/alarms/al-1/notes --data '{"note":"Battery changed"}'
kaldera api GET fleet/v1/programs/so2/releases/1.0.0/any --output so2.tar.gz
```

## Skrip

Skrip masuk dengan token layanan, bukan akun seseorang:

```sh
kaldera tokens issue nightly-report --service --days 90    # lalu beri peran di Identitas & akses
export KALDERA_URL=https://kaldera.example.org KALDERA_TOKEN=…
kaldera stations list --json
```

- `--json` menampilkan jawaban layanan; `kaldera logs --json` menampilkan satu objek per baris.
- Hasil ditulis ke standard output; pertanyaan dan catatan ke standard error.
- Status keluar 0 jika berhasil, 1 jika gagal, 2 jika perintah salah ketik.
- Perubahan yang tidak dapat dibatalkan meminta konfirmasi; skrip menambahkan `--yes`.

## Yang tetap di server

Penyiapan pertama, migrasi basis data, pencadangan, dan pemulihan tidak ada di baris perintah. Semua itu memerlukan
servernya sendiri; lihat [deployment.md](deployment.md) dan [backups.md](backups.md).
