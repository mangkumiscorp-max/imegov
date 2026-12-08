import { DISCBlockAnswer, DISCDimension, DISCProfileResult, DISCScores } from '../types/hr';

interface ArchetypeTemplate {
  title: string;
  summary: string;
  communicationStyle: string;
  idealEnvironment: string;
  stressBehavior: string;
  strengths: string[];
  developmentAreas: string[];
  supervisionTips: string[];
}

const ARCHETYPE_LIBRARY: Record<string, ArchetypeTemplate> = {
  D: {
    title: 'Komandan Tegas (Dominant Driver)',
    summary: 'Berorientasi hasil, cepat mengambil keputusan, percaya diri, dan siap memegang tanggung jawab penuh di situasi krusial.',
    communicationStyle: 'Lugas, langsung pada inti persoalan, fokus pada solusi dan target terukur tanpa bertele-tele.',
    idealEnvironment: 'Lingkungan dengan wewenang keputusan jelas, tantangan operasional cepat, dan otonomi eksekusi tinggi.',
    stressBehavior: 'Cenderung menjadi terlalu direktif, kurang sabar terhadap birokrasi lambat, atau memotong detail administratif.',
    strengths: ['Pengambilan keputusan cepat saat krisis', 'Inisiatif tinggi & berani mengambil risiko terukur', 'Kepemimpinan lapangan yang tegas'],
    developmentAreas: ['Kesabaran mendengarkan perspektif tim', 'Kelengkapan dokumentasi administratif prosedural'],
    supervisionTips: ['Berikan target dan batasan kewenangan secara eksplisit', 'Evaluasi berbasis capaian objektif, hindari micromanagement'],
  },
  DI: {
    title: 'Penggerak Strategis (Persuasive Commander)',
    summary: 'Pemimpin energik yang memadukan ketegasan arah tujuan dengan kemampuan memengaruhi dan menggerakkan lintas pihak.',
    communicationStyle: 'Karismatik, tegas sekaligus antusias, efektif memimpin forum lintas kementerian dan negosiasi.',
    idealEnvironment: 'Peran koordinasi strategis, representasi eksternal pemerintah, dan kepemimpinan program perubahan.',
    stressBehavior: 'Dapat mengambil terlalu banyak komitmen sekaligus atau tergesa-gesa sebelum verifikasi data tuntas.',
    strengths: ['Menggerakkan kolaborasi lintas divisi', 'Keberanian tampil & mengambil keputusan cepat', 'Komunikasi eksekutif yang meyakinkan'],
    developmentAreas: ['Disiplin verifikasi rincian SOP sebelum eksekusi', 'Konsistensi tindak lanjut pekerjaan rutin'],
    supervisionTips: ['Libatkan dalam presentasi Proker dan koordinasi eksternal', 'Pasangkan dengan staf berprofil C untuk kontrol detail'],
  },
  DC: {
    title: 'Eksekutor Presisi (Tactical Enforcer)',
    summary: 'Kombinasi ketegasan keputusan dengan kepatuhan kuat pada standar kualitas, protokol keamanan, dan akurasi sistem.',
    communicationStyle: 'Tegas, berbasis fakta, terstruktur, dan menuntut kejelasan standar aturan dari lawan bicara.',
    idealEnvironment: 'Operasi keamanan/DHSD, audit kepatuhan regulasi, dan eksekusi teknis berstandar ketat.',
    stressBehavior: 'Terkesan kaku atau terlalu kritis terhadap rekan yang bekerja kurang teliti atau lambat.',
    strengths: ['Kepatuhan tinggi pada protokol berisiko tinggi', 'Ketegasan menegakkan SOP tanpa kompromi', 'Analisis cepat masalah operasional'],
    developmentAreas: ['Pendekatan empatik saat membina staf baru', 'Fleksibilitas komunikasi dengan masyarakat umum'],
    supervisionTips: ['Berikan pedoman aturan tertulis yang jelas dan terukur', 'Dorong peran mentor teknis bagi Staff Office'],
  },
  I: {
    title: 'Komunikator Publik (Inspiring Influencer)',
    summary: 'Hangat, ekspresif, optimis, dan unggul membangun hubungan sosial serta citra positif institusi di mata publik.',
    communicationStyle: 'Ramah, persuasif, penuh energi positif, mudah mencairkan ketegangan dan menjalin jejaring.',
    idealEnvironment: 'Lingkungan kolaboratif dengan interaksi manusia tinggi, acara resmi, edukasi publik, dan mediasi.',
    stressBehavior: 'Mudah kehilangan fokus pada detail administrasi rutin atau menghindari konflik penegakan disiplin tegas.',
    strengths: ['Public speaking & representasi instansi', 'Membangun moral tim dan keterlibatan publik', 'Kecepatan beradaptasi dengan pemangku kepentingan baru'],
    developmentAreas: ['Ketertiban pencatatan log dan tenggat dokumen', 'Objektivitas saat mengambil keputusan tidak populer'],
    supervisionTips: ['Manfaatkan untuk sosialisasi, acara pemerintah, dan layanan publik', 'Gunakan checklist terstruktur untuk tenggat administrasi'],
  },
  IS: {
    title: 'Mediator Harmonis (Empathetic Communicator)',
    summary: 'Pribadi hangat yang menggabungkan kecakapan komunikasi sosial dengan kesabaran serta kepedulian mendalam terhadap sesama.',
    communicationStyle: 'Empatik, mendengarkan aktif, menenangkan situasi tegang, dan selalu mencari titik temu konstruktif.',
    idealEnvironment: 'Layanan kesejahteraan sosial, konseling pegawai HR, mediasi masyarakat, dan pelayanan front-office ramah.',
    stressBehavior: 'Sulit menolak permintaan berlebih atau menunda menegur pelanggaran rekan demi menjaga keharmonisan.',
    strengths: ['Mediasi konflik & penanganan keluhan warga', 'Membangun iklim kerja suportif dan loyal', 'Pendampingan onboarding pegawai baru'],
    developmentAreas: ['Ketegasan memberi sanksi atau penolakan berdasar aturan', 'Prioritas diri di tengah banyaknya permintaan'],
    supervisionTips: ['Berikan panduan objektif kapan harus bersikap tegas sesuai pasal', 'Libatkan pada tim bansos, konseling HR, dan pelayanan warga'],
  },
  ID: {
    title: 'Katalisator Dinamis (Dynamic Mobilizer)',
    summary: 'Komunikator proaktif yang mendorong inisiatif baru, cepat membangun relasi strategis, dan bersemangat mencapai visibilitas hasil.',
    communicationStyle: 'Ekspresif, lugas, berorientasi visi besar, mampu meyakinkan pimpinan maupun publik dengan cepat.',
    idealEnvironment: 'Proyek lintas divisi yang membutuhkan mobilisasi dukungan cepat dan inovasi program kerja.',
    stressBehavior: 'Cenderung kurang sabar mengerjakan arsip repetitif dan bisa bereaksi impulsif saat terhambat.',
    strengths: ['Menginisiasi program baru dan menggalang sinergi', 'Presentasi gagasan yang memikat', 'Adaptif menghadapi dinamika lapangan'],
    developmentAreas: ['Kesabaran menuntaskan detail pasca-peluncuran', 'Pengendalian tempo komunikasi saat berhadapan dengan birokrasi'],
    supervisionTips: ['Berikan ruang inovasi Proker dengan review berkala yang ringkas', 'Tetapkan indikator dokumentasi pasca-kegiatan'],
  },
  S: {
    title: 'Penjaga Stabilitas (Steady Supporter)',
    summary: 'Setia, sabar, konsisten, dan dapat diandalkan dalam menjaga kelancaran pelayanan rutin pemerintahan jangka panjang.',
    communicationStyle: 'Tenang, sopan, menghormati tata urutan komando, dan menjadi pendengar yang sangat sabar.',
    idealEnvironment: 'Tim yang harmonis dengan alur kerja jelas, tugas pelayanan berkesinambungan, dan minim konflik mendadak.',
    stressBehavior: 'Terlihat pasif atau tertekan ketika menghadapi perubahan SOP mendadak tanpa penjelasan memadai.',
    strengths: ['Keandalan menjaga pelayanan harian tanpa fluktuasi', 'Kesabaran luar biasa menghadapi warga', 'Loyalitas tinggi terhadap tim dan institusi'],
    developmentAreas: ['Keberanian menyuarakan gagasan perbaikan secara asertif', 'Kecepatan beradaptasi pada situasi darurat tak terduga'],
    supervisionTips: ['Berikan transisi bertahap dan penjelasan jelas saat ada perubahan kebijakan', 'Akui konsistensi dan kontribusi jangka panjangnya'],
  },
  SC: {
    title: 'Penyelenggara Andal (Systematic Custodian)',
    summary: 'Perpaduan ketenangan stabil (S) dan ketelitian prosedural (C) yang menjadikan setiap layanan dan administrasi tertib tanpa celah.',
    communicationStyle: 'Santun, terukur, runtut berdasarkan prosedur resmi, serta tidak mudah terpancing emosi.',
    idealEnvironment: 'Administrasi dokumen negara (Civil Affairs), pembukuan HR, keuangan rutin, dan layanan kesehatan terstandar.',
    stressBehavior: 'Menjadi sangat berhati-hati dan lambat mengambil keputusan ketika aturan belum tertulis secara eksplisit.',
    strengths: ['Ketelitian dokumen kependudukan dan arsip kepegawaian', 'Konsistensi mematuhi SOP di bawah beban kerja stabil', 'Pelayanan warga yang sabar namun akurat'],
    developmentAreas: ['Kecepatan mengambil keputusan saat situasi ambigu', 'Inisiatif tampil memimpin forum besar'],
    supervisionTips: ['Andalkan untuk verifikasi berkas, absensi, dan kepatuhan standar layanan', 'Berikan dukungan kejelasan mandat saat diberi peran pimpinan'],
  },
  SI: {
    title: 'Pelayan Publik Ramah (Supportive Liaison)',
    summary: 'Mengombinasikan kesabaran dan keramahan alami untuk menciptakan pengalaman pelayanan publik yang terpercaya dan bersahabat.',
    communicationStyle: 'Hangat, penuh perhatian, jelas namun tetap menjaga kesopanan protokol instansi.',
    idealEnvironment: 'Loket pelayanan masyarakat, program sosial kemasyarakatan, serta pembinaan pegawai baru.',
    stressBehavior: 'Terbebani oleh kritik keras atau tekanan target agresif yang mengabaikan hubungan antar-manusia.',
    strengths: ['Kepuasan warga dalam pelayanan administrasi langsung', 'Kerja sama tim lintas unit yang harmonis', 'Ketekunan menuntaskan keluhan masyarakat'],
    developmentAreas: ['Ketegasan menghadapi pemohon yang melanggar prosedur', 'Pengelolaan waktu saat antrean padat'],
    supervisionTips: ['Tempatkan pada layanan garda depan berinteraksi dengan warga', 'Sediakan prosedur eskalasi cepat bila menghadapi pelanggar aturan'],
  },
  C: {
    title: 'Analis Kepatuhan (Analytical Specialist)',
    summary: 'Teliti, objektif, menjunjung tinggi aturan dan akurasi data; penjaga mutu administrasi dan akuntabilitas pemerintahan.',
    communicationStyle: 'Presisi, faktual, berbasis data dan referensi pasal, menghindari asumsi yang belum terverifikasi.',
    idealEnvironment: 'Audit keuangan, investigasi medis/hukum, penyusunan regulasi, dan evaluasi standar K3 atau dokumen negara.',
    stressBehavior: 'Terjebak analisis berlebihan (over-analysis) atau menarik diri ketika menghadapi rekan kerja yang ceroboh.',
    strengths: ['Zero-defect mindset pada audit dan dokumen resmi', 'Pemahaman mendalam atas peraturan dan Buku Pedoman', 'Objektivitas tinggi dalam penilaian'],
    developmentAreas: ['Kecepatan pengambilan keputusan saat data tidak sempurna', 'Komunikasi interpersonal yang lebih hangat'],
    supervisionTips: ['Sertakan dalam tim audit, verifikasi kelayakan, dan penyusunan SOP', 'Beri waktu memadai untuk penelaahan data sebelum rapat'],
  },
  CS: {
    title: 'Auditor Terstruktur (Methodical Guardian)',
    summary: 'Menggabungkan ketelitian analitis dengan ketekunan jangka panjang untuk menjaga ketertiban fiskal, medis, dan arsip negara.',
    communicationStyle: 'Tenang, sistematis, informatif, dan selalu menyertakan bukti atau prosedur tertulis yang valid.',
    idealEnvironment: 'Perbendaharaan negara, pengawasan standar kesehatan & pangan, dan pengelolaan catatan etik pegawai.',
    stressBehavior: 'Menolak improvisasi mendadak dan merasa tidak nyaman pada lingkungan kerja yang kurang teratur.',
    strengths: ['Konsistensi tinggi menjaga akurasi laporan keuangan & arsip', 'Ketekunan menyelesaikan verifikasi berkas kompleks', 'Minim pelanggaran kode etik'],
    developmentAreas: ['Fleksibilitas menghadapi kondisi darurat di luar buku manual', 'Keterbukaan menyampaikan kritik secara konstruktif'],
    supervisionTips: ['Berikan peran penjaga kualitas, audit kas, atau verifikasi sertifikasi', 'Hargai ketelitiannya dengan memberi standar ekspektasi yang jelas'],
  },
  CD: {
    title: 'Arsitek Sistem & Regulasi (Decisive Strategist)',
    summary: 'Pemikir tajam yang memadukan tuntutan standar tinggi dengan dorongan eksekusi cepat untuk menata sistem pemerintahan yang kokoh.',
    communicationStyle: 'To-the-point, kritis-konstruktif, berfokus pada efektivitas sistem, logika hukum, dan kepatuhan tanpa kompromi.',
    idealEnvironment: 'Pengawasan kepatuhan DHSD, reformasi tata kelola keuangan, inspeksi mutu, dan manajemen operasional teknis.',
    stressBehavior: 'Tampak dingin atau menuntut kesempurnaan terlalu tinggi kepada tim pelaksana.',
    strengths: ['Mendeteksi celah SOP dan risiko hukum secara dini', 'Mampu mengeksekusi perbaikan sistem secara tegas', 'Integritas analitis sangat kuat'],
    developmentAreas: ['Kesabaran membangun konsensus emosional tim', 'Apresiasi terhadap kontribusi sosial rekan kerja'],
    supervisionTips: ['Percayakan perancangan sistem kontrol, Proker teknis, dan audit kepatuhan', 'Ingatkan keseimbangan antara ketegasan dan pembinaan manusia'],
  },
};

export function calculateDISCProfile(answers: DISCBlockAnswer[]): DISCProfileResult {
  const mostCounts: DISCScores = { D: 0, I: 0, S: 0, C: 0 };
  const leastCounts: DISCScores = { D: 0, I: 0, S: 0, C: 0 };

  answers.forEach((ans) => {
    mostCounts[ans.most] += 1;
    leastCounts[ans.least] += 1;
  });

  const totalBlocks = Math.max(answers.length, 1);

  // Adapted behavior (MOST selections normalized 0-100)
  const adaptedScores: DISCScores = {
    D: Math.min(100, Math.round((mostCounts.D / totalBlocks) * 200 + 15)),
    I: Math.min(100, Math.round((mostCounts.I / totalBlocks) * 200 + 15)),
    S: Math.min(100, Math.round((mostCounts.S / totalBlocks) * 200 + 15)),
    C: Math.min(100, Math.round((mostCounts.C / totalBlocks) * 200 + 15)),
  };

  // Natural behavior (inverted LEAST selections normalized 0-100)
  const naturalScores: DISCScores = {
    D: Math.max(5, Math.min(100, Math.round((1 - leastCounts.D / totalBlocks) * 100))),
    I: Math.max(5, Math.min(100, Math.round((1 - leastCounts.I / totalBlocks) * 100))),
    S: Math.max(5, Math.min(100, Math.round((1 - leastCounts.S / totalBlocks) * 100))),
    C: Math.max(5, Math.min(100, Math.round((1 - leastCounts.C / totalBlocks) * 100))),
  };

  // Composite net differential mapped cleanly to 10-98 range
  const calcComposite = (dim: DISCDimension) => {
    const net = mostCounts[dim] - leastCounts[dim]; // range [-totalBlocks, +totalBlocks]
    const normalized = ((net + totalBlocks / 2) / totalBlocks) * 100;
    return Math.max(8, Math.min(98, Math.round(normalized)));
  };

  const scores: DISCScores = {
    D: calcComposite('D'),
    I: calcComposite('I'),
    S: calcComposite('S'),
    C: calcComposite('C'),
  };

  return buildDISCResultFromScores(scores, adaptedScores, naturalScores);
}

export function buildDISCResultFromScores(
  scores: DISCScores,
  adaptedScores: DISCScores = scores,
  naturalScores: DISCScores = scores
): DISCProfileResult {
  const sorted = (['D', 'I', 'S', 'C'] as DISCDimension[]).sort((a, b) => scores[b] - scores[a]);
  const primaryType = sorted[0];
  const candidateSecondary = sorted[1];

  // Secondary dimension is meaningful if score >= 52 or within 22 pts of primary
  const hasSecondary =
    scores[candidateSecondary] >= 52 || scores[primaryType] - scores[candidateSecondary] <= 22;
  const secondaryType = hasSecondary ? candidateSecondary : null;

  let profileCode = secondaryType ? `${primaryType}${secondaryType}` : primaryType;
  if (!ARCHETYPE_LIBRARY[profileCode]) {
    profileCode = primaryType;
  }

  const template = ARCHETYPE_LIBRARY[profileCode] || ARCHETYPE_LIBRARY[primaryType];

  return {
    scores,
    adaptedScores,
    naturalScores,
    primaryType,
    secondaryType,
    profileCode: secondaryType ? `${primaryType}${secondaryType}` : primaryType,
    archetypeTitle: template.title,
    summary: template.summary,
    communicationStyle: template.communicationStyle,
    idealEnvironment: template.idealEnvironment,
    stressBehavior: template.stressBehavior,
    strengths: template.strengths,
    developmentAreas: template.developmentAreas,
    supervisionTips: template.supervisionTips,
  };
}
