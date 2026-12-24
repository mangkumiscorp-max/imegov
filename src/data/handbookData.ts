import type { DepartmentDefinition, RankDefinition, RankId, DepartmentId } from '../types/hr.ts';

export const RANKS: RankDefinition[] = [
  {
    id: 'inspector_general',
    level: 1,
    title: 'Inspector General',
    tieColor: 'Merah',
    tieSwatchHex: '#DC2626',
    category: 'Pimpinan Tertinggi & Pengawas',
    summary: 'Pengawas tertinggi pemerintahan dengan kewenangan audit kebijakan, evaluasi pejabat, hingga sanksi pemberhentian.',
    duties: [
      'Mengawasi Presiden, Wakil Presiden, dan seluruh pejabat pemerintahan tanpa kecuali.',
      'Meninjau kepatuhan hukum, prosedur administrasi, serta efektivitas program pemerintah.',
      'Menegakkan integritas kelembagaan melalui teguran, evaluasi, hingga pemberhentian jabatan.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$400.000 – $600.000 (sebelum 2 bulan)',
    nextRankIds: [],
  },
  {
    id: 'deputy_inspector_general',
    level: 2,
    title: 'Deputy Inspector General',
    tieColor: 'Merah',
    tieSwatchHex: '#DC2626',
    category: 'Pimpinan Tertinggi & Pengawas',
    summary: 'Wakil pengawas tertinggi yang melaksanakan inspeksi regulasi, audit internal, dan penyusunan laporan pengawasan.',
    duties: [
      'Membantu Inspector General dalam inspeksi dan evaluasi kinerja lintas departemen.',
      'Memastikan seluruh pelaksanaan kebijakan tidak menyimpang dari Buku Pedoman & hukum.',
      'Menyusun rekomendasi perbaikan tata kelola pemerintahan.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$400.000 – $600.000 (sebelum 2 bulan)',
    nextRankIds: ['inspector_general'],
  },
  {
    id: 'president',
    level: 3,
    title: 'President',
    tieColor: 'Merah',
    tieSwatchHex: '#DC2626',
    category: 'Pimpinan Tertinggi & Pengawas',
    summary: 'Kepala negara dan pemerintahan yang menetapkan arah kebijakan nasional dan mengarahkan seluruh departemen.',
    duties: [
      'Menetapkan visi, arah kebijakan nasional, serta keputusan strategis pemerintahan.',
      'Memimpin koordinasi antara kementerian, departemen, dan lembaga negara lainnya.',
      'Menjaga stabilitas nasional dan menjadi representasi resmi Pemerintah San Andreas.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$400.000 – $600.000 (sebelum 2 bulan)',
    nextRankIds: ['inspector_general'],
  },
  {
    id: 'vice_president',
    level: 4,
    title: 'Vice President',
    tieColor: 'Merah',
    tieSwatchHex: '#DC2626',
    category: 'Pimpinan Tertinggi & Pengawas',
    summary: 'Mendampingi Presiden dalam penyusunan kebijakan serta menjamin kesinambungan koordinasi lintas departemen.',
    duties: [
      'Mendampingi Presiden dan mengambil alih koordinasi strategis saat Presiden berhalangan.',
      'Mengawasi jalannya implementasi kebijakan di seluruh departemen.',
      'Mengelola komunikasi pimpinan tertinggi dengan jajaran kementerian.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$400.000 – $600.000 (sebelum 2 bulan)',
    nextRankIds: ['president', 'deputy_inspector_general'],
  },
  {
    id: 'executive_secretary',
    level: 5,
    title: 'Executive Secretary',
    tieColor: 'Pink',
    tieSwatchHex: '#EC4899',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Penghubung utama antar-departemen pemerintah dan instansi eksternal serta pengelola agenda pimpinan tertinggi.',
    duties: [
      'Mengatur agenda resmi pimpinan serta koordinasi lintas instansi pemerintah.',
      'Menerima dan mengonsolidasikan laporan operasional dari Secretary Department.',
      'Memastikan arus informasi strategis antara eksekutif dan departemen berjalan tertib.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$350.000 – $400.000 (sebelum 2 bulan)',
    nextRankIds: ['vice_president', 'deputy_inspector_general'],
  },
  {
    id: 'deputy_executive_secretary',
    level: 6,
    title: 'Deputy Executive Secretary',
    tieColor: 'Pink',
    tieSwatchHex: '#EC4899',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Mendampingi Executive Secretary dalam menjembatani komunikasi antar-lembaga dan pelaporan departemen.',
    duties: [
      'Mengelola sinkronisasi laporan Secretary Department dari seluruh divisi.',
      'Mengawal dokumentasi kebijakan dan protokol komunikasi eksternal resmi.',
      'Mewakili Executive Secretary dalam forum koordinasi teknis antar-instansi.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$350.000 – $400.000 (sebelum 2 bulan)',
    nextRankIds: ['executive_secretary'],
  },
  {
    id: 'director_hr',
    level: 7,
    title: 'Director of Human Resources',
    tieColor: 'Hijau',
    tieSwatchHex: '#16A34A',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Pemimpin pengelolaan SDM pemerintahan: rekrutmen, pemetaan karir, penegakan kode etik, hingga pemecatan.',
    duties: [
      'Memimpin proses rekrutmen, penempatan divisi, dan promosi jabatan secara objektif.',
      'Mengawasi evaluasi kinerja, jam duty, disiplin, dan pemberian sanksi SP1–SP3.',
      'Membina pengembangan kompetensi serta konseling kesejahteraan pegawai.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$350.000 – $400.000 (sebelum 2 bulan)',
    nextRankIds: ['executive_secretary', 'deputy_inspector_general'],
  },
  {
    id: 'deputy_hr',
    level: 8,
    title: 'Deputy of Human Resources',
    tieColor: 'Hijau',
    tieSwatchHex: '#16A34A',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Pelaksana operasional manajemen kepegawaian, pelaksanaan Fit & Proper Test, serta pembinaan disiplin pegawai.',
    duties: [
      'Menyelenggarakan Fit & Proper Test untuk kenaikan jenjang Intern, Staff Office, dan Senior Staff.',
      'Memantau poin pelanggaran kode etik, izin cuti, dan catatan absensi mingguan.',
      'Menyusun rekomendasi penempatan divisi berdasarkan hasil asesmen kompetensi.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$350.000 – $400.000 (sebelum 2 bulan)',
    nextRankIds: ['director_hr'],
  },
  {
    id: 'head_of_ministry',
    level: 9,
    title: 'Head of Ministry',
    tieColor: 'Biru Muda',
    tieSwatchHex: '#0284C7',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Pimpinan tertinggi pada tingkat kementerian/divisi yang menetapkan arah kebijakan dan menandatangani rekomendasi promosi.',
    duties: [
      'Memimpin departemen dan memastikan seluruh Program Kerja (Proker) terlaksana optimal.',
      'Menilai kelayakan Senior Staff dalam presentasi Proker dan menerbitkan surat rekomendasi tertulis.',
      'Melaporkan capaian strategis departemen kepada Executive Secretary dan pimpinan tertinggi.',
    ],
    brankasAccess: true,
    resignNotice: '5–7 hari sebelum pengunduran diri',
    earlyResignFine: '$250.000 – $300.000 (sebelum 2 bulan)',
    nextRankIds: ['executive_secretary', 'director_hr'],
  },
  {
    id: 'deputy_of_ministry',
    level: 10,
    title: 'Deputy of Ministry',
    tieColor: 'Biru Muda',
    tieSwatchHex: '#0284C7',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Wakil pimpinan kementerian yang mengoordinasikan operasional internal dan pendampingan unit kerja.',
    duties: [
      'Mengawasi pelaksanaan teknis operasional departemen dan kesiapan tim lapangan.',
      'Membantu Head of Ministry menyusun perencanaan program kerja dan evaluasi staf.',
      'Menjaga standar pelayanan publik sesuai SOP divisi.',
    ],
    brankasAccess: true,
    resignNotice: '5–7 hari sebelum pengunduran diri',
    earlyResignFine: '$250.000 – $300.000 (sebelum 2 bulan)',
    nextRankIds: ['head_of_ministry'],
  },
  {
    id: 'secretary_department',
    level: 11,
    title: 'Secretary Department',
    tieColor: 'Pink',
    tieSwatchHex: '#EC4899',
    category: 'Manajemen Eksekutif & Kementerian',
    summary: 'Pengendali administrasi departemen yang menjembatani dokumentasi operasional kepada Executive Secretary.',
    duties: [
      'Mengelola administrasi, surat-menyurat resmi, dan arsip operasional departemen.',
      'Menyusun laporan berkala departemen dan melaporkannya kepada Executive Secretary.',
      'Menjamin kelancaran koordinasi antara pimpinan departemen dan jajaran staf.',
    ],
    brankasAccess: true,
    resignNotice: '7–14 hari sebelum pengunduran diri',
    earlyResignFine: '$250.000 – $350.000 (sebelum 2 bulan)',
    nextRankIds: ['deputy_executive_secretary', 'deputy_of_ministry'],
  },
  {
    id: 'chief_executive',
    level: 12,
    title: 'Chief Executive',
    tieColor: 'Hitam',
    tieSwatchHex: '#0F172A',
    category: 'Operasional & Pelatihan',
    summary: 'Pemimpin eksekusi teknis dan operasional lapangan di bawah arahan Head of Ministry; memiliki akses Brankas khusus.',
    duties: [
      'Memimpin eksekusi teknis harian dan operasi lapangan divisi secara langsung.',
      'Memastikan kepatuhan staf terhadap SOP pelayanan, radio, dan penggunaan Brankas.',
      'Mengarahkan Senior Staff dalam penyelesaian program kerja divisi.',
    ],
    brankasAccess: true,
    resignNotice: '3–5 hari sebelum pengunduran diri',
    earlyResignFine: '$150.000 – $200.000 (sebelum 2 bulan)',
    nextRankIds: ['deputy_of_ministry', 'secretary_department', 'deputy_hr'],
  },
  {
    id: 'senior_staff',
    level: 13,
    title: 'Senior Staff',
    tieColor: 'Coklat Tua',
    tieSwatchHex: '#78350F',
    category: 'Operasional & Pelatihan',
    summary: 'Staf senior berpengalaman yang mengelola administrasi tingkat tinggi serta menjadi mentor bagi Staff Office.',
    duties: [
      'Menjalankan administrasi dan operasional tingkat lanjut serta mendampingi Chief Executive.',
      'Membimbing Staff Office dan Intern dalam penerapan SOP pelayanan publik.',
      'Menyiapkan rancangan dan presentasi Program Kerja (Proker) menuju jabatan penting.',
    ],
    brankasAccess: false,
    resignNotice: '3–5 hari sebelum pengunduran diri',
    earlyResignFine: '$100.000 – $150.000 (sebelum 2 bulan)',
    nextRankIds: ['chief_executive'],
  },
  {
    id: 'staff_office',
    level: 14,
    title: 'Staff Office',
    tieColor: 'Coklat Muda',
    tieSwatchHex: '#B45309',
    category: 'Operasional & Pelatihan',
    summary: 'Pegawai tetap lini depan yang menjalankan tugas administrasi harian, pelayanan warga, dan laporan kegiatan.',
    duties: [
      'Melaksanakan pelayanan administrasi harian sesuai divisi (seperti ID Card, dokumen, atau layanan teknis).',
      'Mendokumentasikan aktivitas tugas, absensi duty, serta laporan harian.',
      'Menjaga kesiapsiagaan radio komunikasi dan mematuhi kode etik kedinasan.',
    ],
    brankasAccess: false,
    resignNotice: '1–3 hari sebelum pengunduran diri',
    earlyResignFine: '$50.000 – $100.000 (sebelum 2 bulan)',
    nextRankIds: ['senior_staff'],
  },
  {
    id: 'intern',
    level: 15,
    title: 'Intern',
    tieColor: 'Netral / Magang',
    tieSwatchHex: '#64748B',
    category: 'Operasional & Pelatihan',
    summary: 'Pegawai masa percobaan yang mempelajari struktur, SOP, dan etika pemerintah sebelum penempatan divisi permanen.',
    duties: [
      'Mengikuti pembekalan awal struktur pemerintahan, kode etik, dan SOP pelayanan dasar.',
      'Membantu pekerjaan administrasi serta teknis dasar di bawah supervisi Senior Staff/HR.',
      'Memenuhi target jam duty (≥18 jam minggu 1 / >16 jam minggu 2 / >14 jam minggu 3) dan lulus Fit & Proper Test.',
    ],
    brankasAccess: false,
    resignNotice: '1–3 hari sebelum pengunduran diri',
    earlyResignFine: '$50.000 (sebelum masa kontrak)',
    nextRankIds: ['staff_office'],
  },
];

export const DEPARTMENTS: DepartmentDefinition[] = [
  {
    id: 'executive_secretary',
    name: 'Executive Secretary',
    shortName: 'Executive Secretary',
    indonesianTitle: 'Sekretariat Eksekutif & Koordinasi Pimpinan',
    plateCode: 'GOV-ES',
    mandate:
      'Menjadi penghubung resmi antar-departemen dan instansi eksternal, mengelola agenda pimpinan tertinggi, serta menghimpun laporan operasional seluruh Secretary Department.',
    coreDuties: [
      'Pengaturan agenda resmi Presiden, Wakil Presiden, dan forum lintas kementerian.',
      'Konsolidasi laporan operasional dan kinerja dari setiap Secretary Department.',
      'Penjagaan alur komunikasi protokol eksternal pemerintah dengan pihak luar.',
    ],
    keyCompetencies: [
      'Komunikasi eksekutif lintas pemangku kepentingan yang lugas dan diplomatis',
      'Kemampuan sintesis laporan strategis dan ketepatan waktu tinggi',
      'Kematangan koordinasi di bawah dinamika pimpinan puncak',
    ],
    idealDISC: { D: 76, I: 78, S: 54, C: 76 },
    preferredCodes: ['DI', 'ID', 'DC', 'IC'],
    discFitRationale:
      'Profil dinamis Dominance (D) dan Influence (I) yang ditopang ketertiban Conscientiousness (C) ideal untuk mengarahkan koordinasi lintas kementerian dan menjaga protokol pimpinan.',
    primaryPillar: 'pemahaman_dasar',
  },
  {
    id: 'human_resources',
    name: 'Division of Government Personnel (HR)',
    shortName: 'Human Resources (HR)',
    indonesianTitle: 'Divisi Sumber Daya Manusia & Kepegawaian',
    plateCode: 'GOV-HR',
    mandate:
      'Mengelola administrasi kepegawaian, evaluasi kinerja dan disiplin kode etik, proses rekrutmen, Fit & Proper Test, penempatan divisi, promosi, serta konseling pegawai.',
    coreDuties: [
      'Rekrutmen pegawai baru (Intern), asesmen kepribadian/kompetensi, dan penempatan divisi.',
      'Monitoring jam duty mingguan, pencatatan izin, dan penegakan poin pelanggaran kode etik.',
      'Pelaksanaan Fit & Proper Test kenaikan pangkat, konseling pegawai, serta proses sanksi/pemberhentian.',
    ],
    keyCompetencies: [
      'Objektivitas penilaian kinerja dan pemahaman menyeluruh Buku Pedoman',
      'Keterampilan wawancara, konseling, serta penyelesaian konflik internal',
      'Ketegasan menegakkan kode etik secara adil dan terukur',
    ],
    idealDISC: { D: 62, I: 72, S: 76, C: 78 },
    preferredCodes: ['SC', 'IS', 'DC', 'IC'],
    discFitRationale:
      'HR memerlukan keseimbangan empati (S/I) untuk konseling & wawancara serta ketegasan analitis (C/D) guna mengevaluasi kelayakan promosi dan menindak pelanggaran etik secara adil.',
    primaryPillar: 'etika_disiplin',
  },
  {
    id: 'social_affair',
    name: 'Division of Social Affair',
    shortName: 'Social Affair',
    indonesianTitle: 'Divisi Urusan Sosial & Komunikasi Publik',
    plateCode: 'GOV-SA',
    mandate:
      'Mengelola kesejahteraan sosial dan penyaluran bansos, menyelenggarakan acara internal/eksternal pemerintah, mengelola media sosial resmi, serta memediasi aspirasi publik.',
    coreDuties: [
      'Perencanaan dan penyaluran bantuan sosial (bansos) serta program kesejahteraan masyarakat.',
      'Penyelenggaraan acara resmi pemerintah, edukasi publik, dan pengelolaan media sosial.',
      'Mediasi dialog terbuka maupun demonstrasi masyarakat secara persuasif dan damai.',
    ],
    keyCompetencies: [
      'Komunikasi persuasif, empati sosial, dan kecakapan public speaking',
      'Koordinasi acara lintas pihak dan manajemen opini publik',
      'Kemampuan meredam konflik sosial secara diplomatis',
    ],
    idealDISC: { D: 48, I: 92, S: 80, C: 42 },
    preferredCodes: ['IS', 'SI', 'I', 'ID'],
    discFitRationale:
      'Profil Influence (I) yang ekspresif dan persuasif didukung Steadiness (S) yang empatik sangat efektif untuk edukasi publik, penyelenggaraan acara, dan mediasi masyarakat.',
    primaryPillar: 'pengetahuan_divisi',
  },
  {
    id: 'finance',
    name: 'Division of Finance',
    shortName: 'Division of Finance',
    indonesianTitle: 'Divisi Keuangan, Perbendaharaan & Ekonomi',
    plateCode: 'GOV-FN',
    mandate:
      'Mengelola anggaran internal pemerintah, melaksanakan audit keuangan lintas departemen, menjamin transparansi fiskal, serta mengembangkan pendapatan negara dan investasi.',
    coreDuties: [
      'Penyusunan anggaran operasional serta audit laporan keuangan setiap departemen.',
      'Pengawasan akuntabilitas belanja negara, pajak, ekspor-impor, dan investasi.',
      'Perumusan program ekonomi produktif guna memperkuat pendapatan daerah.',
    ],
    keyCompetencies: [
      'Akurasi numerik, audit prosedural, dan ketelitian dokumen',
      'Integritas fiskal serta objektivitas evaluasi angka',
      'Konsistensi kerja sistematis dan kepatuhan regulasi',
    ],
    idealDISC: { D: 45, I: 30, S: 68, C: 94 },
    preferredCodes: ['C', 'CS', 'SC', 'CD'],
    discFitRationale:
      'Profil Conscientiousness (C) tinggi berpasangan dengan Steadiness (S) menjamin ketelitian audit, minim kesalahan data anggaran, dan konsistensi kontrol internal.',
    primaryPillar: 'pemahaman_dasar',
  },
  {
    id: 'public_safety',
    name: 'Division of Public Safety (DPS)',
    shortName: 'Public Safety (DPS)',
    indonesianTitle: 'Divisi Keamanan & Pertahanan Publik',
    plateCode: 'GOV-PS',
    mandate:
      'Menjaga pertahanan nasional, melindungi aset dan personel pemerintahan, mengoperasikan Federal Rapid Response Unit, serta mengelola izin senjata dan verifikasi Panic Button.',
    coreDuties: [
      'Perlindungan aset vital negara, pejabat pemerintahan, serta fasilitas strategis.',
      'Respon cepat darurat (Federal Rapid Response Unit) dan verifikasi insiden Panic Button (Code RED/YELLOW/GREEN).',
      'Koordinasi operasional dengan kepolisian/penegak hukum serta penerbitan/pencabutan Weapon License.',
    ],
    keyCompetencies: [
      'Ketegasan pengambilan keputusan di bawah tekanan tinggi',
      'Kepatuhan ketat pada protokol keamanan & rantai komando',
      'Kesiapsiagaan taktis dan ketelitian verifikasi izin',
    ],
    idealDISC: { D: 88, I: 38, S: 42, C: 78 },
    preferredCodes: ['DC', 'CD', 'D', 'DI'],
    discFitRationale:
      'Profil dominan (D) dan analitis-patuh (C) unggul dalam respon krisis berisiko tinggi, penegakan protokol senjata, dan tindakan cepat yang tetap taat aturan.',
    primaryPillar: 'etika_disiplin',
  },
  {
    id: 'civil_affairs',
    name: 'Division of Civil Affairs (DCA)',
    shortName: 'Civil Affairs (DCA)',
    indonesianTitle: 'Divisi Administrasi Kependudukan & Urusan Sipil',
    plateCode: 'GOV-CA',
    mandate:
      'Menyelenggarakan administrasi kependudukan dan layanan dokumen resmi negara (ID Card, SKB, Akta Nikah & Perceraian, SIU, HGB) serta menampung aduan warga.',
    coreDuties: [
      'Pelayanan penerbitan dan pembaruan ID Card, Ganti Foto, SKB, Akta Nikah/Perceraian, SIU, dan HGB.',
      'Pengelolaan loket pelayanan publik, antrean administrasi, dan kanal pengaduan masyarakat.',
      'Verifikasi keabsahan data sipil sebelum pengesahan dokumen resmi.',
    ],
    keyCompetencies: [
      'Penguasaan SOP layanan dokumen & prosedur verifikasi identitas',
      'Kesabaran, keramahan profesional, dan ketelitian administratif',
      'Ketahanan melayani volume warga yang tinggi secara konsisten',
    ],
    idealDISC: { D: 34, I: 66, S: 86, C: 80 },
    preferredCodes: ['SC', 'CS', 'SI', 'IS'],
    discFitRationale:
      'Kombinasi Steadiness (S) dan Conscientiousness (C) dengan sentuhan Influence (I) menciptakan pelayanan loket yang ramah, sabar, namun akurat memverifikasi dokumen resmi.',
    primaryPillar: 'sop_pelayanan',
  },
  {
    id: 'health_service',
    name: 'Division of Health Service',
    shortName: 'Health Service',
    indonesianTitle: 'Divisi Layanan Kesehatan & Standar K3',
    plateCode: 'GOV-HS',
    mandate:
      'Merumuskan kebijakan kesehatan publik, mengawasi klinik/rumah sakit, memimpin edukasi vaksinasi & tanggap wabah, investigasi medis dengan DOJ/Polisi, serta mengawasi K3 dan mutu pangan.',
    coreDuties: [
      'Pengawasan fasilitas kesehatan, peredaran obat, serta standar Keselamatan dan Kesehatan Kerja (K3).',
      'Koordinasi tanggap darurat bencana/wabah, vaksinasi, dan edukasi kesehatan warga.',
      'Investigasi medis forensik bersama DOJ dan Kepolisian serta audit keamanan pangan.',
    ],
    keyCompetencies: [
      'Ketelitian standar klinis, regulasi K3, dan prosedur investigasi medis',
      'Ketenangan dan empati dalam penanganan kedaruratan kesehatan masyarakat',
      'Kepatuhan tinggi terhadap standar sertifikasi pangan & obat',
    ],
    idealDISC: { D: 42, I: 50, S: 82, C: 88 },
    preferredCodes: ['CS', 'SC', 'C', 'IS'],
    discFitRationale:
      'Sinergi Conscientiousness (C) yang presisi dalam investigasi/standar K3 dan Steadiness (S) yang tenang dalam pelayanan kesehatan menjamin keandalan regulasi medis.',
    primaryPillar: 'sop_pelayanan',
  },
];

export const RANK_MAP: Record<RankId, RankDefinition> = RANKS.reduce(
  (acc, rank) => {
    acc[rank.id] = rank;
    return acc;
  },
  {} as Record<RankId, RankDefinition>
);

export const DEPARTMENT_MAP: Record<DepartmentId, DepartmentDefinition> = DEPARTMENTS.reduce(
  (acc, dept) => {
    acc[dept.id] = dept;
    return acc;
  },
  {} as Record<DepartmentId, DepartmentDefinition>
);

export const DEPARTMENT_ORDER_INDEX: Record<DepartmentId, number> = DEPARTMENTS.reduce(
  (acc, dept, idx) => {
    acc[dept.id] = idx;
    return acc;
  },
  {} as Record<DepartmentId, number>
);

export function getDepartmentSortOrder(deptId: DepartmentId | null | undefined): number {
  if (!deptId) return DEPARTMENTS.length;
  const idx = DEPARTMENT_ORDER_INDEX[deptId];
  return typeof idx === 'number' ? idx : DEPARTMENTS.length;
}

export function getRankSortOrder(rankId: RankId | string | undefined): number {
  if (!rankId) return RANKS.length + 1;
  const def = RANK_MAP[rankId as RankId];
  return def ? def.level : RANKS.length + 1;
}

export function compareEmployeesByHierarchy(
  a: { rankId: RankId; departmentId: DepartmentId | null; nip: string; fullName: string },
  b: { rankId: RankId; departmentId: DepartmentId | null; nip: string; fullName: string },
  mode: 'division_rank' | 'rank_global' = 'division_rank'
): number {
  const deptDiff = getDepartmentSortOrder(a.departmentId) - getDepartmentSortOrder(b.departmentId);
  const rankDiff = getRankSortOrder(a.rankId) - getRankSortOrder(b.rankId);

  if (mode === 'rank_global') {
    if (rankDiff !== 0) return rankDiff;
    if (deptDiff !== 0) return deptDiff;
  } else {
    if (deptDiff !== 0) return deptDiff;
    if (rankDiff !== 0) return rankDiff;
  }

  const nipDiff = (a.nip || '').localeCompare(b.nip || '', undefined, { numeric: true });
  if (nipDiff !== 0) return nipDiff;
  return (a.fullName || '').localeCompare(b.fullName || '');
}

export const SOP_REFERENCE = {
  radioChannels: [
    { channel: '11', label: 'Utama / Pelayanan Pemerintah', scope: 'Komunikasi operasional harian dan koordinasi pelayanan internal.' },
    { channel: '1', label: 'Kepolisian', scope: 'Koordinasi keamanan lapangan, pengawalan, dan insiden kriminal.' },
    { channel: '17', label: 'Department of Justice (DOJ)', scope: 'Koordinasi hukum, investigasi, dan proses peradilan.' },
    { channel: '20', label: 'EMS / Layanan Medis', scope: 'Tanggap darurat medis, kecelakaan kerja, dan wabah.' },
  ],
  panicButtons: [
    {
      code: 'Code RED',
      severity: 'Ancaman Tinggi / Mengancam Nyawa',
      action: 'Aktifkan segera saat terjadi serangan bersenjata, penyanderaan, atau ancaman fatal terhadap personel/gedung. Tim DPS & penegak hukum merespon prioritas penuh.',
    },
    {
      code: 'Code YELLOW',
      severity: 'Ancaman Rendah–Menengah',
      action: 'Digunakan saat gangguan ketertiban di area luar gedung atau potensi ancaman terkendali. Lakukan pengamanan pintu & verifikasi lapangan.',
    },
    {
      code: 'Code GREEN',
      severity: 'Aman / False Alarm / Evakuasi Selesai',
      action: 'Diumumkan setelah situasi dinyatakan aman terkendali atau jika terjadi kekeliruan aktivasi tombol darurat.',
    },
  ],
  dressCodes: [
    { days: 'Senin – Rabu', attire: 'Jas Hitam Resmi', rule: 'Wajib mengenakan dasi sesuai warna jabatan dan atribut identitas kedinasan.' },
    { days: 'Kamis – Jum’at', attire: 'Jas Biru Putih', rule: 'Menjaga kerapian seragam formal kementerian saat tugas kantor maupun pelayanan.' },
    { days: 'Sabtu – Minggu', attire: 'Jaket Bomber Kedinasan', rule: 'Tetap menjaga etika berpakaian rapi dan radio aktif selama bertugas akhir pekan.' },
  ],
  ethicsThresholds: [
    { category: 'Ringan', points: '-5 s/d -30 Poin', consequence: 'Teguran lisan/tertulis dan pencatatan poin pengurangan oleh atasan/HR.' },
    { category: 'Sedang', points: '-50 s/d -75 Poin', consequence: 'Surat Peringatan 1 (SP1), pembinaan khusus, berlaku masa evaluasi 6 minggu.' },
    { category: 'Berat', points: '-100 s/d -150 Poin', consequence: 'SP2 (+ potongan gaji 50%), demosi jabatan, hingga PTDH (SP3 pada akumulasi 151–200 poin).' },
  ],
};
