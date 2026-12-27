/** Task guides: how to do one piece of observatory work in the console, step by step. */
import type { Guide } from "./types";

export const GUIDES: Guide[] = [
  {
    id: "pick-an-event",
    area: "picking",
    title: { en: "Pick a new event", id: "Memilih peristiwa baru" },
    summary: { en: "From a mark on the helicorder to a saved, classified event with P and S picks.", id: "Dari tanda di helikorder hingga peristiwa tersimpan dan terklasifikasi dengan pilihan P dan S." },
    where: { label: { en: "Picker", id: "Pemilih" }, path: "/seismic/picker" },
    steps: [
      { en: "Click the helicorder where the event is: a window opens in the seismogram on the right.", id: "Klik helikorder di tempat peristiwa: jendela terbuka di seismogram sebelah kanan." },
      { en: "Switch the seismogram to Pick and drag across the event, from the first arrival to the end of the coda.", id: "Ubah seismogram ke Pilih dan seret melintasi peristiwa, dari kedatangan pertama hingga akhir coda." },
      { en: "Move the cursor to the first arrival on a track and press P; press S on a horizontal component where S is clear.", id: "Arahkan kursor ke kedatangan pertama pada satu jejak lalu tekan P; tekan S pada komponen horizontal bila S jelas." },
      { en: "Choose the event type in the form (see the event reference), set the status and certainty, and add a note of what you saw.", id: "Pilih jenis peristiwa di formulir (lihat referensi peristiwa), atur status dan kepastian, lalu tambahkan catatan." },
      { en: "Choose Save event. The magnitude application measures amplitudes within seconds, and the locator places the event if there are enough picks.", id: "Pilih Simpan peristiwa. Aplikasi magnitudo mengukur amplitudo dalam hitungan detik, dan lokator menentukan lokasi bila pilihan cukup." },
    ],
    tips: [
      { en: "Use the filter and the spectrogram to see an emergent onset; Shift+↑/↓ zooms in time.", id: "Gunakan filter dan spektrogram untuk melihat awal emergen; Shift+↑/↓ memperbesar waktu." },
      { en: "If someone else saved the same event while you were editing, the console asks whether to load theirs or overwrite.", id: "Bila orang lain menyimpan peristiwa yang sama saat Anda menyunting, konsol menanyakan apakah memuat versi mereka atau menimpanya." },
    ],
  },
  {
    id: "review-detections",
    area: "picking",
    title: { en: "Review automatic detections", id: "Meninjau deteksi otomatis" },
    summary: { en: "Turn AUTO events from the detector into classified events, or reject them.", id: "Mengubah peristiwa AUTO dari detektor menjadi peristiwa terklasifikasi, atau menolaknya." },
    where: { label: { en: "Events", id: "Peristiwa" }, path: "/seismic/events?mode=automatic&status=preliminary" },
    steps: [
      { en: "Open Events and choose Automatic and Preliminary under Filters. The figure Automatic, awaiting review counts them.", id: "Buka Peristiwa lalu pilih Otomatis dan Awal di bawah Filter. Angka Otomatis, menunggu tinjauan menghitungnya." },
      { en: "Click a row, then Open in picker. The detector's window and P picks are loaded.", id: "Klik satu baris, lalu Buka di pemilih. Jendela dan pilihan P detektor dimuat." },
      { en: "Adjust the window and picks if needed, add S picks, choose the type, set the status to confirmed (or reviewed if you may), and save.", id: "Sesuaikan jendela dan pilihan bila perlu, tambahkan pilihan S, pilih jenis, atur status menjadi dikonfirmasi (atau ditinjau bila berwenang), lalu simpan." },
      { en: "Not an event? Set the status to rejected: it stays in the history but leaves the counts.", id: "Bukan peristiwa? Atur status menjadi ditolak: tetap di riwayat tetapi keluar dari hitungan." },
    ],
  },
  {
    id: "read-the-helicorder",
    area: "monitoring",
    title: { en: "Read the helicorder", id: "Membaca helikorder" },
    summary: { en: "Hours of one channel on one screen: rows, gain, events as boxes, scrolling back in time.", id: "Berjam-jam satu kanal di satu layar: baris, penguatan, peristiwa sebagai kotak, menggulir ke masa lalu." },
    where: { label: { en: "Picker", id: "Pemilih" }, path: "/seismic/picker" },
    steps: [
      { en: "Each row is one interval (30 minutes by default) in the volcano's time zone; the newest row is at the bottom.", id: "Setiap baris adalah satu selang (30 menit secara bawaan) dalam zona waktu gunung; baris terbaru di bawah." },
      { en: "The gain is set from the background noise of the newest rows, as on a paper drum: a loud hour earlier clips instead of shrinking everything.", id: "Penguatan diatur dari derau latar baris terbaru, seperti drum kertas: jam yang keras sebelumnya terpotong, bukan mengecilkan semuanya." },
      { en: "Coloured boxes are catalogued events, coloured by type; click one for a summary.", id: "Kotak berwarna adalah peristiwa terkatalog, diwarnai menurut jenis; klik untuk ringkasan." },
      { en: "Scroll the wheel over the drum (or Page Up / Page Down) to look at older rows; Back to live returns to now.", id: "Gulir roda di atas drum (atau Page Up / Page Down) untuk melihat baris lama; Kembali ke langsung kembali ke saat ini." },
    ],
  },
  {
    id: "alerts-and-routing",
    area: "monitoring",
    title: { en: "Alerts and who is notified", id: "Peringatan dan siapa yang diberi tahu" },
    summary: { en: "Rules on counts and energy fire alerts; routes send them to Telegram, e-mail, chat or a webhook.", id: "Aturan atas jumlah dan energi memicu peringatan; rute mengirimkannya ke Telegram, surel, obrolan, atau webhook." },
    where: { label: { en: "Alerts", id: "Peringatan" }, path: "/seismic/alerts" },
    steps: [
      { en: "The Alerts page lists every rule as a bar, its current value against its threshold, with the firing ones first.", id: "Halaman Peringatan mencantumkan setiap aturan sebagai batang, nilai saat ini terhadap ambangnya, dengan yang aktif lebih dulu." },
      { en: "A firing alert lists who was notified, when, and any delivery that failed.", id: "Peringatan aktif mencantumkan siapa yang diberi tahu, kapan, dan pengiriman yang gagal." },
      { en: "Choose Acknowledge on a firing alert to stop its escalation; it resolves by itself when the value falls back.", id: "Pilih Tandai diketahui pada peringatan aktif untuk menghentikan eskalasinya; peringatan selesai sendiri bila nilainya turun kembali." },
      { en: "Under Routing, administrators can choose Send test beside any channel.", id: "Di bagian Rute, administrator dapat memilih Kirim uji di samping kanal mana pun." },
    ],
  },
  {
    id: "locate-hypocentres",
    area: "picking",
    title: { en: "Where events are: hypocentres", id: "Lokasi peristiwa: hiposenter" },
    summary: { en: "Read the epicentre map, the depth sections and depth over time, with their uncertainties.", id: "Membaca peta episenter, penampang kedalaman, dan kedalaman terhadap waktu, beserta ketidakpastiannya." },
    where: { label: { en: "Hypocentres", id: "Hiposenter" }, path: "/seismic/hypocentres" },
    steps: [
      { en: "The locator places every event with at least four phases on three stations; more picks, and S picks, give better depths.", id: "Lokator menempatkan setiap peristiwa dengan minimal empat fase di tiga stasiun; lebih banyak pilihan, dan pilihan S, memberi kedalaman lebih baik." },
      { en: "Each point carries its uncertainty: a large ellipse or depth bar means the picks do not pin it down.", id: "Setiap titik membawa ketidakpastiannya: elips atau batang kedalaman besar berarti pilihan tidak cukup mengunci." },
      { en: "Trust patterns (deepening, migration towards the summit) more than single absolute depths: depths are only as good as the velocity model, drawn under Velocity model on the same page.", id: "Percayai pola (mendalam, bermigrasi ke puncak) lebih dari kedalaman absolut tunggal: kedalaman hanya sebaik model kecepatannya, yang digambar di panel Model kecepatan pada halaman yang sama." },
      { en: "Choose Preferred, Absolute or Relocated above the charts to see one kind of origin; each point's tooltip names its method and model.", id: "Pilih Utama, Absolut, atau Relokasi di atas grafik untuk melihat satu jenis origin; keterangan setiap titik menyebut metode dan modelnya." },
    ],
  },
  {
    id: "absolute-and-relative-location",
    area: "picking",
    title: { en: "Absolute and relative location", id: "Lokasi absolut dan relatif" },
    summary: { en: "Why an event can have several origins, what relocation changes, and why depths depend on the velocity model.", id: "Mengapa satu peristiwa dapat memiliki beberapa origin, apa yang diubah relokasi, dan mengapa kedalaman bergantung pada model kecepatan." },
    where: { label: { en: "Hypocentres", id: "Hiposenter" }, path: "/seismic/hypocentres?origin=compare" },
    steps: [
      { en: "Absolute location places each event on its own, from its pick times and a velocity model of the ground: a uniform half-space, or layers whose speed rises with depth. Its error grows with errors in the model.", id: "Lokasi absolut menempatkan setiap peristiwa sendiri, dari waktu pilihan dan model kecepatan bawah permukaan: ruang-setengah seragam, atau lapisan yang kecepatannya naik terhadap kedalaman. Galatnya ikut membesar bila modelnya keliru." },
      { en: "Relative relocation moves events against their neighbours, using the time differences between nearby events at the same stations, sharpened by waveform cross-correlation. Errors shared along the paths cancel, so clusters shrink into the structures that made them.", id: "Relokasi relatif menggeser peristiwa terhadap tetangganya, memakai selisih waktu antarperistiwa berdekatan di stasiun yang sama, dipertajam korelasi silang bentuk gelombang. Galat yang sama di sepanjang lintasan saling meniadakan, sehingga kelompok menyusut menjadi struktur pembentuknya." },
      { en: "Relocation is a batch run over a period, nightly or on demand for a swarm. New events have only absolute origins until the next run; a relocated origin shows the time of its run.", id: "Relokasi adalah proses batch atas satu periode, tiap malam atau atas permintaan untuk swarm. Peristiwa baru hanya memiliki origin absolut hingga proses berikutnya; origin relokasi menampilkan waktu prosesnya." },
      { en: "Each event keeps one origin per method. The preferred one, used in lists and counts, is an analyst's origin first, then the relocated one, then the absolute one; an event's page lists them all.", id: "Setiap peristiwa menyimpan satu origin per metode. Origin utama, yang dipakai di daftar dan hitungan, adalah origin analis lebih dulu, lalu hasil relokasi, lalu absolut; halaman peristiwa mencantumkan semuanya." },
      { en: "Compare draws both: rings for absolute positions, dots for relocated ones, and a line between them. Long lines mean the absolute locations were smeared.", id: "Bandingkan menggambar keduanya: cincin untuk posisi absolut, titik untuk hasil relokasi, dan garis di antaranya. Garis panjang berarti lokasi absolutnya tersebar." },
    ],
    tips: [
      { en: "Depths move with the velocity model: slower shallow layers pull events up, faster ones push them down. A model marked uncalibrated is a generic profile, so read depth changes within one method rather than single depths.", id: "Kedalaman bergeser mengikuti model kecepatan: lapisan dangkal yang lebih lambat menarik peristiwa ke atas, yang lebih cepat mendorongnya ke bawah. Model bertanda belum dikalibrasi adalah profil umum, jadi baca perubahan kedalaman dalam satu metode, bukan kedalaman tunggal." },
      { en: "Compare periods with the same method: the method name carries the model, so origins from different models never mix unnoticed.", id: "Bandingkan periode dengan metode yang sama: nama metode memuat nama modelnya, sehingga origin dari model berbeda tidak tercampur tanpa disadari." },
    ],
  },
  {
    id: "export-quakeml",
    area: "data",
    title: { en: "Export the catalogue as QuakeML", id: "Mengekspor katalog sebagai QuakeML" },
    summary: { en: "Standard QuakeML 1.2 for the national centre or other software, with picks, magnitudes and origins.", id: "QuakeML 1.2 standar untuk pusat nasional atau perangkat lunak lain, dengan pilihan, magnitudo, dan origin." },
    where: { label: { en: "Events", id: "Peristiwa" }, path: "/seismic/events" },
    steps: [
      { en: "Set the range and filters on the Events page.", id: "Atur rentang dan saringan di halaman Peristiwa." },
      { en: "Choose Export QuakeML: the file has the events the filters show, with their picks, amplitudes, magnitudes and locations.", id: "Pilih Ekspor QuakeML: berkas berisi peristiwa sesuai saringan, dengan pilihan, amplitudo, magnitudo, dan lokasinya." },
      { en: "For one event, open its page and choose Export QuakeML in the ⋯ menu.", id: "Untuk satu peristiwa, buka halamannya lalu pilih Ekspor QuakeML di menu ⋯." },
    ],
  },
  {
    id: "stream-health",
    area: "operations",
    title: { en: "Triage a data outage", id: "Menangani gangguan data" },
    summary: { en: "Find the lowest layer at fault: field, connectivity, acquisition, streams, services.", id: "Temukan lapisan terendah yang bermasalah: lapangan, konektivitas, akuisisi, aliran, layanan." },
    where: { label: { en: "Stream health", id: "Kesehatan aliran" }, path: "/stream-health" },
    steps: [
      { en: "Start at the open incidents: the lowest layer, listed first, explains the ones above it.", id: "Mulai dari insiden terbuka: lapisan terendah, yang dicantumkan pertama, menjelaskan lapisan di atasnya." },
      { en: "Open incidents are grouped by cause; expand one to see the streams and the first evidence.", id: "Insiden terbuka dikelompokkan menurut penyebab; buka satu untuk melihat aliran dan bukti pertama." },
      { en: "The station list shows where each stream stops: gateway, ingest or archive.", id: "Daftar stasiun menunjukkan di mana setiap aliran berhenti: gateway, ingest, atau arsip." },
      { en: "Follow the runbook for that layer (see Runbooks).", id: "Ikuti runbook untuk lapisan itu (lihat Runbook)." },
    ],
  },
  {
    id: "read-service-logs",
    area: "operations",
    title: { en: "Find why a service failed", id: "Mencari penyebab layanan gagal" },
    summary: { en: "Read a service's logs in the console: the burst of errors first, then its lines.", id: "Membaca log sebuah layanan di konsol: lonjakan galat lebih dulu, lalu barisnya." },
    where: { label: { en: "Logs", id: "Log" }, path: "/logs" },
    steps: [
      { en: "From Service health, open the service's Logs link, or open Logs and choose the service.", id: "Dari Kesehatan layanan, buka tautan Log layanan itu, atau buka Log lalu pilih layanannya." },
      { en: "Pick the bar where the errors start, or drag across several bars: the lines below show only that time.", id: "Pilih batang tempat galat mulai, atau seret melintasi beberapa batang: baris di bawahnya hanya menampilkan waktu itu." },
      { en: "Open a line to read its fields; choose its request ID to see that request in every service.", id: "Buka sebuah baris untuk membaca kolomnya; pilih ID permintaannya untuk melihat permintaan itu di setiap layanan." },
      { en: "Copy the page address to share the same view.", id: "Salin alamat halaman untuk membagikan tampilan yang sama." },
    ],
  },
  {
    id: "explore-data",
    area: "data",
    title: { en: "Look at any data series", id: "Melihat seri data apa pun" },
    summary: { en: "Charts of any stream or measurement over a chosen time range, raw rows on demand.", id: "Grafik aliran atau pengukuran apa pun pada rentang waktu pilihan, baris mentah bila diminta." },
    where: { label: { en: "Data explorer", id: "Penjelajah data" }, path: "/data" },
    steps: [
      { en: "Choose the station, the channel and the time range, then Query; the chart comes first.", id: "Pilih stasiun, kanal, dan rentang waktu, lalu Kueri; grafik tampil lebih dulu." },
      { en: "Open Samples as rows, under the chart, only when you need the values themselves; Export CSV has the full range.", id: "Buka Sampel sebagai baris, di bawah grafik, hanya bila memerlukan nilainya; Ekspor CSV memuat seluruh rentang." },
    ],
  },
  {
    id: "work-in-a-catalogue",
    area: "picking",
    title: { en: "Pick in a training or research catalogue", id: "Memilih di katalog pelatihan atau riset" },
    summary: { en: "A place of your own to pick: nothing you save there changes the official catalogue.", id: "Tempat sendiri untuk memilih: apa pun yang Anda simpan di sana tidak mengubah katalog resmi." },
    where: { label: { en: "Catalogues", id: "Katalog" }, path: "/seismic/catalogues" },
    steps: [
      { en: "Open Catalogues. Main is at the top; the separate ones are under it by kind, on the same 12 months, with how many events each holds and your role in it. Point at a week to read it in every catalogue; click it to open its events.", id: "Buka Katalog. Main ada di atas; katalog terpisah ada di bawahnya menurut jenis, pada 12 bulan yang sama, beserta jumlah peristiwa dan peran Anda. Arahkan ke satu minggu untuk membacanya di semua katalog; klik untuk membuka peristiwanya." },
      { en: "Choose Work here, or use the catalogue button: bottom right in the picker, beside the title on the other picker pages. It turns yellow and names the catalogue whenever it is not main.", id: "Pilih Bekerja di sini, atau gunakan tombol katalog: kanan bawah di picker, di samping judul pada halaman pemilih lainnya. Tombol berwarna kuning dan menyebut katalog bila bukan main." },
      { en: "To start from real cases, an owner or analyst opens the catalogue and chooses Copy from main… with the types, dates and statuses wanted. The originals are not changed.", id: "Untuk mulai dari kasus nyata, pemilik atau analis membuka katalog itu dan memilih Salin dari main… dengan jenis, tanggal, dan status yang diinginkan. Aslinya tidak berubah." },
      { en: "Pick as usual. To compare your work with the official picks, open the catalogue and choose the Compare tab.", id: "Pilih seperti biasa. Untuk membandingkan hasil Anda dengan pilihan resmi, buka katalog lalu pilih tab Bandingkan." },
      { en: "A reviewer of the catalogue can open a good event and choose Propose to main: it arrives there as a preliminary event for the official analysts.", id: "Peninjau katalog dapat membuka peristiwa yang baik lalu memilih Usulkan ke main: peristiwa tiba di sana sebagai peristiwa awal untuk analis resmi." },
    ],
    tips: [
      { en: "Roles build on each other: viewer reads, analyst picks, reviewer reviews and proposes, owner manages members and settings. A catalogue always keeps at least one owner, and a member's role can end on a day.", id: "Peran saling melengkapi: pembaca membaca, analis memilih, peninjau meninjau dan mengusulkan, pemilik mengelola anggota dan pengaturan. Katalog selalu memiliki setidaknya satu pemilik, dan peran anggota dapat berakhir pada suatu hari." },
      { en: "Add a whole intern group as a member instead of each person, so the semester's new interns get access at once.", id: "Tambahkan seluruh grup magang sebagai anggota, bukan per orang, agar peserta magang semester baru langsung mendapat akses." },
    ],
  },
  {
    id: "give-app-access",
    area: "operations",
    title: { en: "Give people access with groups", id: "Memberi akses lewat grup" },
    summary: { en: "Put interns, guests or visiting researchers in a group with the apps and data they need, for as long as they need it.", id: "Masukkan peserta magang, tamu, atau peneliti tamu ke grup dengan aplikasi dan data yang mereka perlukan, selama yang diperlukan." },
    where: { label: { en: "Identity & access: Groups", id: "Identitas & akses: Grup" }, path: "/access/groups" },
    steps: [
      { en: "Open Identity & access, then Groups, and choose New group. Give it a name and say what it is for.", id: "Buka Identitas & akses, lalu Grup, dan pilih Grup baru. Beri nama dan jelaskan kegunaannya." },
      { en: "On the group's page, choose what members get: apply a preset such as Intern or External researcher, or grant roles one by one, on the data and on the apps they will see.", id: "Di halaman grup, pilih yang diterima anggota: terapkan preset seperti Magang atau Peneliti eksternal, atau beri peran satu per satu, pada data dan pada aplikasi yang akan mereka lihat." },
      { en: "Add the people. For a semester or a visit, set the day their membership ends; their account stays.", id: "Tambahkan orangnya. Untuk satu semester atau kunjungan, atur hari keanggotaan berakhir; akunnya tetap ada." },
      { en: "Open a person's page to see their roles by resource, and which come from a group. To be sure, ask Check access whether they can do something.", id: "Buka halaman seseorang untuk melihat perannya menurut sumber daya, dan mana yang berasal dari grup. Untuk memastikan, tanyakan ke Periksa akses apakah ia dapat melakukan sesuatu." },
    ],
    tips: [
      { en: "Hiding an app is a convenience, not a lock: what someone can read is still decided by their roles.", id: "Menyembunyikan aplikasi hanya kemudahan, bukan kunci: yang dapat dibaca seseorang tetap ditentukan perannya." },
      { en: "The overview of Identity & access lists, under Expiring soon, the accounts and memberships that end within a week.", id: "Ringkasan Identitas & akses mencantumkan, di bawah Segera berakhir, akun dan keanggotaan yang berakhir dalam seminggu." },
    ],
  },
  {
    id: "share-and-check-access",
    area: "operations",
    title: { en: "Share a resource and check who has access", id: "Membagikan sumber daya dan memeriksa siapa yang punya akses" },
    summary: { en: "See who holds which role on a station, place, catalogue or program, give someone a role there, and ask whether a person can do something.", id: "Lihat siapa memegang peran apa pada stasiun, tempat, katalog, atau program, beri seseorang peran di sana, dan tanyakan apakah seseorang dapat melakukan sesuatu." },
    where: { label: { en: "Identity & access: Check access", id: "Identitas & akses: Periksa akses" }, path: "/access/check" },
    steps: [
      { en: "Open the resource's page and find Who has access. Each role shows its holders, and each holder where the role comes from: given here, through a group, or from a place that contains this one.", id: "Buka halaman sumber daya dan temukan Siapa yang punya akses. Setiap peran menampilkan pemegangnya, dan tiap pemegang menunjukkan asal perannya: diberikan di sini, melalui grup, atau dari tempat yang memuat ini." },
      { en: "If you own the resource, choose Share. Pick a person or a group, a role and, for a visit or a semester, the last day. Remove a role given here from the same dialog.", id: "Jika Anda pemilik sumber daya, pilih Bagikan. Pilih orang atau grup, peran, dan, untuk kunjungan atau satu semester, hari terakhirnya. Hapus peran yang diberikan di sini dari dialog yang sama." },
      { en: "To answer “can she read the precise location of this site?”, open Identity & access, then Check access: give the person, the permission and the resource.", id: "Untuk menjawab “apakah ia dapat membaca lokasi tepat tempat ini?”, buka Identitas & akses, lalu Periksa akses: isi orangnya, izinnya, dan sumber dayanya." },
    ],
    tips: [
      { en: "A role given on a volcano reaches its stations; change it on the volcano, not on each station.", id: "Peran yang diberikan pada gunung api berlaku untuk stasiunnya; ubah pada gunung api, bukan pada tiap stasiun." },
      { en: "Identity & access, then Bindings, shows the same panel for any resource, and every role a person or group holds.", id: "Identitas & akses, lalu Binding, menampilkan panel yang sama untuk sumber daya apa pun, dan setiap peran yang dipegang seseorang atau grup." },
    ],
  },
];

export function guideById(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id);
}
