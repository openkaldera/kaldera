<!-- Translated from ../../operations/command-line.md version 1b49c0851707 -->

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
| `kaldera waveforms list ST01` | Isi arsip gelombang untuk sebuah stasiun, beserta celahnya. |
| `kaldera waveforms download ST01` | Menyimpan gelombang sebagai berkas harian. |
| `kaldera alarms list` | Alarm yang terbuka, yang paling mendesak lebih dahulu. |
| `kaldera alarms show <id>` | Satu alarm beserta riwayatnya. |
| `kaldera alarms ack <id> --note "Saya menuju ke sana"` | Mengakui alarm, sehingga panggilan berhenti. |
| `kaldera tokens list` | Token stasiun, gateway, dan layanan. |
| `kaldera tokens issue ST01` | Token baru untuk stasiun, ditampilkan sekali. `--service` untuk skrip. |
| `kaldera tokens revoke <id>` | Membuat token tidak berlaku lagi. |
| `kaldera releases list` | Build agen stasiun; `--programs` untuk program. |
| `kaldera releases publish <file>` | Menandatangani dan mengunggah build. Tidak ada yang dipasang sebelum [peluncuran](../edge/fleet.md). |

`kaldera help <perintah>` menampilkan pilihannya.

## Gelombang

```sh
kaldera waveforms list ST01 --from 2027-01-01 --to 2027-03-01
kaldera waveforms download ST01 --channel HHZ --from 2027-01-01 --to 2027-03-01 --dir data
kaldera waveforms download XX.ST01.00.HHZ --from 2027-01-01T10:00:00Z --to 2027-01-01T10:30:00Z --format csv
```

- Sebutkan satu atau beberapa stasiun atau aliran. `--channel` menerima beberapa kanal dan pola: `--channel 'HH?,BDF'`.
- Tanggal adalah hari dalam UTC, dan hari pada `--to` ikut disertakan. Waktu dipakai persis.
- Setiap aliran mendapat satu berkas per hari, dengan nama seperti di arsip: `XX.ST01.00.HHZ.D.2027.001.mseed`.
  Formatnya `miniseed` (2.4, untuk ObsPy dan sebagian besar program), `miniseed3` (seperti yang tersimpan), atau `csv`.
- Setelah terputus, jalankan lagi perintah yang sama: hari yang sudah tersimpan tidak diambil lagi. Suatu hari diambil
  ulang jika saat disimpan hari itu belum berakhir lebih dari dua jam. Untuk data yang masuk ke arsip lebih lambat dari
  itu, tambahkan `--overwrite`.
- Rekaman miniSEED tidak dipotong, sehingga berkas dua hari dapat memuat rekaman tengah malam yang sama.
- Perintah ini memerlukan peran pengunduh data pada alirannya ([auth.md](../architecture/auth.md)). `waveforms list`
  menunjukkan mana yang boleh Anda unduh.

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
- `--log-requests` membuat platform menyimpan setiap permintaan perintah itu, untuk dilihat di
  [Pengembang → Permintaan](../console/developer-tools.md).
- Perubahan yang tidak dapat dibatalkan meminta konfirmasi; skrip menambahkan `--yes`.

## Yang tetap di server

Penyiapan pertama, migrasi basis data, pencadangan, dan pemulihan tidak ada di baris perintah. Semua itu memerlukan
servernya sendiri; lihat [deployment.md](deployment.md) dan [backups.md](backups.md).
