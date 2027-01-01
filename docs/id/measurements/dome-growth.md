<!-- Translated from ../../measurements/dome-growth.md version 4d2fe7f5ea59 -->

# Pertumbuhan kubah

Pertumbuhan kubah mengukur kubah lava dari survei elevasi berulang, misalnya penerbangan drone: volumenya, seberapa cepat
tumbuhnya, dan di mana permukaannya naik atau turun. Ini adalah satu tab di aplikasi "Aliran & kubah"; layanannya adalah
`services/terrain`, yang dijelaskan bersama peran dan cara menjalankannya di [flow-paths.md](flow-paths.md).

## Dari penerbangan menjadi angka

1. Terbangkan drone di atas kubah dan tanah yang tidak bergerak di sekitarnya, setidaknya selebar kubah itu, lalu olah
   fotonya dengan program pemetaan drone Anda.
2. Ekspor **model elevasi** sebagai GeoTIFF dengan ketinggian dalam meter, dalam derajat (WGS 84) atau zona UTM. Bukan
   ortofoto, yang hanya gambar tanpa ketinggian.
3. Unggah di **Peta elevasi** sebagai "Pertumbuhan kubah", dengan waktu penerbangan dan akurasi ketinggiannya.
4. Setelah survei pertama, seorang peninjau menggambar tepi kubah sekali, sedikit di luarnya. Hanya yang di dalam yang
   dihitung.
5. Mulai survei kedua, volume dan pertumbuhannya muncul.

Satu berkas boleh sampai 512 MB. Tanpa konsol, pakai `services/terrain/app.py import`; lihat `--help`.

## Membaca angkanya

| Pada halaman | Artinya |
|---|---|
| Volume sejak suatu tanggal | Perubahan sejak survei pertama yang dipakai, bukan seluruh volume kubah |
| Pertumbuhan | Perubahan sejak survei sebelumnya, dibagi jumlah hari di antaranya |
| ± | 95 dari 100 galat ketinggian acak survei berada di dalamnya |
| Kubah terlihat | Seberapa besar bagian garis batas yang tercakup kedua survei. Pertumbuhan diberikan mulai 80% |

Sebelum dua survei dibandingkan, yang lebih baru digeser sampai tanah di sekitar kubah cocok (menurut Nuth dan Kääb 2011).
Halaman menyebutkan besarnya. Selisih yang tersisa di tanah itu menghasilkan ± (menurut Rolstad dkk. 2009). Bila terlalu
sedikit tanah yang tercakup, halaman menyebut bahwa keduanya tidak dapat disejajarkan, dan ± berasal dari akurasi yang
Anda berikan.

**± hanya mencakup galat acak survei.** Nilai itu tidak mencakup skala yang salah atau model yang miring atau berbentuk
mangkuk, yang sering terjadi pada survei drone tanpa titik kontrol tanah. Ukur beberapa titik kontrol pada setiap
penerbangan, dan curigai perubahan yang tampak seperti bidang miring atau mangkuk.

## Bila suatu survei buruk

Buka menunya di **Peta elevasi** dan pilih **Berhenti memakai**, dengan alasannya. Survei itu tetap ada di daftar, dan
volumenya dihitung lagi tanpanya. Menghapus survei menghilangkan berkasnya untuk selamanya.

## Batasan

- Lava yang mengalir melewati garis batas, atau jatuh sebagai guguran dan awan panas, tidak dihitung.
- Volumenya termasuk rongga berisi gas. Ini bukan volume batuan padat.
- Uap, bayangan, dan batuan yang menggantung meninggalkan celah, yang tidak dihitung dan menurunkan "Kubah terlihat".
- Ketinggian harus memakai acuan yang sama pada setiap penerbangan. Selisih tetap dihilangkan saat survei disejajarkan.

## Hal yang sama lewat API

```sh
curl -H "Authorization: Bearer $KALDERA_TOKEN" -H "Content-Type: image/tiff" --data-binary @dome.tif \
  "https://kaldera.example.org/api/terrain/v1/surveys?volcano=volcano1&kind=dome&title=Flight%2012&surveyed_at=2026-11-01T02:00:00Z&method=drone&accuracy_m=0.1"
curl -H "Authorization: Bearer $KALDERA_TOKEN" "https://kaldera.example.org/api/terrain/v1/volcanoes/volcano1/growth"
```
