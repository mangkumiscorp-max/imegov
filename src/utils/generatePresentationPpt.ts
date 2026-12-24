import PptxGenJS from 'pptxgenjs';
import { DEPARTMENTS, RANKS } from '../data/handbookData';

const LOGO_GOV_PATH = '/assets/aistudio/image_95abdaf7.png';
const LOGO_IME_PATH = '/assets/aistudio/1000x1000-LOGO-IME-RP-NEW_61ff14f6.png';

// Theme palette matching San Andreas Government × IME Roleplay
const C = {
  navy: '0F172A',
  navyMid: '1E293B',
  ink: '111113',
  cream: 'F8F7F4',
  white: 'FFFFFF',
  orange: 'D35400',
  orangeLight: 'FFF7ED',
  gold: 'C9A227',
  goldLight: 'FEF9E7',
  muted: '475569',
  border: 'CBD5E1',
  red: 'DC2626',
  redBg: 'FEF2F2',
  amber: 'D97706',
  amberBg: 'FFFBEB',
  green: '15803D',
  greenBg: 'F0FDF4',
  blue: '0284C7',
  blueBg: 'F0F9FF',
  slateBg: 'F1F5F9',
};

const FONT = 'Calibri';

async function loadImageAsDataUrl(path: string, maxDim = 420): Promise<string | null> {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    const blob = await res.blob();
    const rawDataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (!rawDataUrl || typeof document === 'undefined') return rawDataUrl;

    return await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const largest = Math.max(img.width, img.height);
        if (!largest || largest <= maxDim) {
          resolve(rawDataUrl);
          return;
        }
        const scale = maxDim / largest;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    });
  } catch {
    return null;
  }
}

export interface PptLogos {
  govLogo?: string | null;
  imeLogo?: string | null;
}

export async function generateAndDownloadPortalPpt(): Promise<string> {
  const [govLogo, imeLogo] = await Promise.all([
    loadImageAsDataUrl(LOGO_GOV_PATH),
    loadImageAsDataUrl(LOGO_IME_PATH),
  ]);
  const pptx = buildPortalPresentation({ govLogo, imeLogo });
  const fileName = 'Panduan_Portal_SDM_San_Andreas_IME_RP.pptx';
  await pptx.writeFile({ fileName });
  return fileName;
}

export function buildPortalPresentation(logos: PptLogos = {}): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in (16:9)
  pptx.author = 'Pemerintah San Andreas — IME Roleplay';
  pptx.company = 'San Andreas Government × IME Roleplay';
  pptx.subject = 'Panduan Lengkap Portal SDM Digital (DISC sampai Database Google Sheet)';
  pptx.title = 'Portal SDM & Manajemen Pemerintah — San Andreas × IME Roleplay';

  const W = 13.333;
  const H = 7.5;
  const TOTAL_SLIDES = 14;

  const addLogosCompact = (slide: PptxGenJS.Slide, xRight = 12.85, y = 0.22, size = 0.52) => {
    if (logos.imeLogo) {
      slide.addImage({ data: logos.imeLogo, x: xRight - size, y, w: size, h: size });
    }
    if (logos.govLogo) {
      slide.addImage({ data: logos.govLogo, x: xRight - size * 2 - 0.14, y, w: size, h: size });
    }
  };

  const addContentChrome = (
    slide: PptxGenJS.Slide,
    slideNum: number,
    kicker: string,
    title: string,
    subtitle?: string
  ) => {
    slide.background = { color: C.cream };
    // Top navy accent strip
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: W,
      h: 0.1,
      fill: { color: C.navy },
      line: { type: 'none' },
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 2.6,
      h: 0.1,
      fill: { color: C.orange },
      line: { type: 'none' },
    });

    // Kicker & Title
    slide.addText(kicker.toUpperCase(), {
      x: 0.55,
      y: 0.26,
      w: 9.8,
      h: 0.25,
      fontFace: FONT,
      fontSize: 10,
      bold: true,
      color: C.orange,
      charSpacing: 1.5,
    });
    slide.addText(title, {
      x: 0.55,
      y: 0.5,
      w: 10.2,
      h: 0.45,
      fontFace: FONT,
      fontSize: 22,
      bold: true,
      color: C.navy,
    });
    if (subtitle) {
      slide.addText(subtitle, {
        x: 0.55,
        y: 0.94,
        w: 10.4,
        h: 0.28,
        fontFace: FONT,
        fontSize: 11,
        color: C.muted,
      });
    }

    // Logos top right
    addLogosCompact(slide, 12.78, 0.26, 0.56);

    // Header divider line
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.55,
      y: subtitle ? 1.28 : 1.05,
      w: 12.23,
      h: 0.025,
      fill: { color: C.navy },
      line: { type: 'none' },
    });

    // Footer bar
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: H - 0.42,
      w: W,
      h: 0.42,
      fill: { color: C.navy },
      line: { type: 'none' },
    });
    slide.addText('Pemerintah San Andreas × IME Roleplay  |  Panduan Portal SDM Digital', {
      x: 0.55,
      y: H - 0.34,
      w: 9.5,
      h: 0.26,
      fontFace: FONT,
      fontSize: 9,
      color: 'E2E8F0',
    });
    slide.addText(`Slide ${slideNum} / ${TOTAL_SLIDES}`, {
      x: 10.8,
      y: H - 0.34,
      w: 2.0,
      h: 0.26,
      fontFace: FONT,
      fontSize: 9,
      bold: true,
      color: C.gold,
      align: 'right',
    });
  };

  // Helper card
  const addCard = (
    slide: PptxGenJS.Slide,
    x: number,
    y: number,
    w: number,
    h: number,
    bgColor = C.white,
    borderColor = C.navy,
    topAccent?: string
  ) => {
    slide.addShape(pptx.ShapeType.rect, {
      x,
      y,
      w,
      h,
      fill: { color: bgColor },
      line: { color: borderColor, width: 1.25 },
      shadow: { type: 'outer', blur: 0, offset: 3, angle: 45, color: '111113', opacity: 0.14 },
    });
    if (topAccent) {
      slide.addShape(pptx.ShapeType.rect, {
        x,
        y,
        w,
        h: 0.08,
        fill: { color: topAccent },
        line: { type: 'none' },
      });
    }
  };

  // =========================================================================
  // SLIDE 1: COVER
  // =========================================================================
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };

    // Accent geometric bars
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.24, h: H, fill: { color: C.gold }, line: { type: 'none' } });
    s.addShape(pptx.ShapeType.rect, { x: 0.24, y: 0, w: 0.09, h: H, fill: { color: C.orange }, line: { type: 'none' } });
    s.addShape(pptx.ShapeType.rect, { x: 0.33, y: H - 0.16, w: W - 0.33, h: 0.16, fill: { color: C.orange }, line: { type: 'none' } });

    // Subtle decorative frame
    s.addShape(pptx.ShapeType.rect, {
      x: 0.75,
      y: 0.55,
      w: 11.83,
      h: 6.3,
      fill: { color: C.navyMid, transparency: 55 },
      line: { color: C.gold, width: 1.2 },
    });

    // Both logos centered side-by-side
    const logoSize = 1.95;
    if (logos.govLogo) {
      s.addImage({ data: logos.govLogo, x: W / 2 - logoSize - 0.35, y: 0.95, w: logoSize, h: logoSize });
    }
    // Divider dot/bar between logos
    s.addShape(pptx.ShapeType.rect, {
      x: W / 2 - 0.015,
      y: 1.25,
      w: 0.03,
      h: 1.35,
      fill: { color: C.gold },
      line: { type: 'none' },
    });
    if (logos.imeLogo) {
      s.addImage({ data: logos.imeLogo, x: W / 2 + 0.35, y: 0.95, w: logoSize, h: logoSize });
    }

    s.addText('SAN ANDREAS GOVERNMENT  ×  IME ROLEPLAY', {
      x: 1.0,
      y: 3.18,
      w: 11.33,
      h: 0.34,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.gold,
      align: 'center',
      charSpacing: 3,
    });

    s.addText('PORTAL SDM & MANAJEMEN\nPEMERINTAH DIGITAL', {
      x: 1.0,
      y: 3.6,
      w: 11.33,
      h: 1.45,
      fontFace: FONT,
      fontSize: 40,
      bold: true,
      color: C.white,
      align: 'center',
      lineSpacingMultiple: 1.08,
    });

    s.addShape(pptx.ShapeType.rect, {
      x: W / 2 - 1.4,
      y: 5.2,
      w: 2.8,
      h: 0.06,
      fill: { color: C.orange },
      line: { type: 'none' },
    });

    s.addText(
      'Panduan Lengkap & Mudah Dipahami — Dari Asesmen DISC, Uji Kompetensi, Mapping Karir,\nAbsensi Duty, Izin/Dinas Discord, Rekap PDF, Import Excel, hingga Database Google Sheet',
      {
        x: 1.2,
        y: 5.42,
        w: 10.93,
        h: 0.72,
        fontFace: FONT,
        fontSize: 13,
        color: 'CBD5E1',
        align: 'center',
        lineSpacingMultiple: 1.25,
      }
    );

    s.addText('Disusun untuk Pegawai, Staf HR, Pejabat Approver & Administrator', {
      x: 1.2,
      y: 6.32,
      w: 10.93,
      h: 0.32,
      fontFace: FONT,
      fontSize: 10,
      bold: true,
      color: C.gold,
      align: 'center',
    });

    s.addNotes('Slide pembuka: memperkenalkan Portal SDM Digital Pemerintah San Andreas di IME Roleplay dengan kedua logo resmi.');
  }

  // =========================================================================
  // SLIDE 2: GAMBARAN BESAR & TUJUAN
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      2,
      'Bagian 1 · Pengenalan',
      'Apa Tujuan Portal SDM Ini Dibuat?',
      'Menyatukan seluruh urusan kepegawaian pemerintah dalam 1 website rapi, otomatis, dan mudah dibaca.'
    );

    const cards = [
      {
        num: '01',
        title: 'Penempatan Tepat (DISC)',
        body: 'Tidak lagi menebak-nebak kecocokan pegawai. Tes kepribadian DISC dan uji Buku Pedoman langsung merekomendasikan divisi paling cocok.',
        accent: C.orange,
        bg: C.orangeLight,
      },
      {
        num: '02',
        title: 'Absensi & Jam Duty Otomatis',
        body: 'Pegawai tinggal absen masuk/pulang (On/Off Duty). Jam duty mingguan dihitung otomatis dari Senin–Minggu tanpa rekap manual.',
        accent: C.green,
        bg: C.greenBg,
      },
      {
        num: '03',
        title: 'Izin, Dinas & PDF Transparan',
        body: 'Pengajuan dari Discord otomatis masuk ke web untuk disetujui (✅), lengkap dengan laporan kehadiran mingguan berbentuk PDF.',
        accent: C.blue,
        bg: C.blueBg,
      },
      {
        num: '04',
        title: 'Database Satu Pintu (Sheet)',
        body: 'Semua data tersimpan langsung di Google Sheet Anda dalam 7 tab terpisah. Tidak perlu database rumit atau biaya server tambahan.',
        accent: C.gold,
        bg: C.goldLight,
      },
    ];

    cards.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.55 + col * 6.26;
      const y = 1.55 + row * 1.98;
      addCard(s, x, y, 5.96, 1.72, item.bg, C.navy, item.accent);
      s.addText(item.num, {
        x: x + 0.22,
        y: y + 0.22,
        w: 0.7,
        h: 0.45,
        fontFace: FONT,
        fontSize: 22,
        bold: true,
        color: item.accent,
      });
      s.addText(item.title, {
        x: x + 0.92,
        y: y + 0.26,
        w: 4.8,
        h: 0.36,
        fontFace: FONT,
        fontSize: 16,
        bold: true,
        color: C.navy,
      });
      s.addText(item.body, {
        x: x + 0.92,
        y: y + 0.72,
        w: 4.78,
        h: 0.85,
        fontFace: FONT,
        fontSize: 12,
        color: C.ink,
        lineSpacingMultiple: 1.2,
      });
    });

    // Bottom strip: 4 Roles
    addCard(s, 0.55, 5.6, 12.23, 1.2, C.white, C.navy, C.navy);
    s.addText('SIAPA SAJA YANG MEMAKAI APLIKASI INI?', {
      x: 0.8,
      y: 5.74,
      w: 5.0,
      h: 0.28,
      fontFace: FONT,
      fontSize: 10,
      bold: true,
      color: C.orange,
    });
    const roles = [
      { label: 'Pegawai Umum', desc: 'Absen On/Off Duty, cek jam duty mingguan & isi asesmen wajib 1x' },
      { label: 'Approver (Tag Discord)', desc: 'Head of Ministry, Oversight & Secretary otomatis bisa ceklis izin' },
      { label: 'Staf HR', desc: 'Kelola pegawai, import Excel, kode etik, karir & PDF kehadiran' },
      { label: 'Administrator', desc: 'Akses penuh + hubungkan Google Sheet & atur akses akun HR' },
    ];
    roles.forEach((r, i) => {
      const rx = 0.8 + i * 2.98;
      s.addText(r.label, { x: rx, y: 6.06, w: 2.75, h: 0.26, fontFace: FONT, fontSize: 11, bold: true, color: C.navy });
      s.addText(r.desc, { x: rx, y: 6.32, w: 2.75, h: 0.42, fontFace: FONT, fontSize: 9.5, color: C.muted });
    });
    s.addNotes('Menjelaskan tujuan utama aplikasi dengan bahasa sederhana serta 4 peran pengguna.');
  }

  // =========================================================================
  // SLIDE 3: ALUR BESAR PROGRAM (END-TO-END)
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      3,
      'Bagian 1 · Alur Kerja',
      'Alur Besar Program: Dari Awal Sampai Akhir',
      'Urutan sederhana bagaimana data pegawai mengalir di dalam sistem dari hari pertama bergabung.'
    );

    const steps = [
      { n: '1', title: 'Input Pegawai', desc: 'Tambah manual, scan kartu ID, upload Excel, atau tempel link Google Sheets.', color: C.navy },
      { n: '2', title: 'Tes DISC & Soal', desc: 'Pegawai wajib mengisi 16 blok DISC & 20 soal Buku Pedoman (1x terkunci otomatis).', color: C.orange },
      { n: '3', title: 'Mapping Karir', desc: 'Sistem menilai kecocokan ke 7 divisi & mengecek syarat promosi jabatan otomatis.', color: C.gold },
      { n: '4', title: 'Absensi Duty', desc: 'Tap On/Off Duty harian. Durasi langsung terakumulasi ke rekap Senin–Minggu.', color: C.green },
      { n: '5', title: 'Izin & Review PDF', desc: 'Pengajuan Discord disetujui (✅), lalu dirangkum otomatis ke laporan PDF.', color: C.blue },
      { n: '6', title: 'Google Sheet', desc: 'Seluruh data tersimpan real-time di 7 tab Google Sheet milik pemerintah.', color: C.navyMid },
    ];

    steps.forEach((st, i) => {
      const x = 0.55 + i * 2.07;
      const y = 1.95;
      addCard(s, x, y, 1.84, 3.05, C.white, C.navy, st.color);

      // Number circle
      s.addShape(pptx.ShapeType.ellipse, {
        x: x + 0.62,
        y: y + 0.25,
        w: 0.6,
        h: 0.6,
        fill: { color: st.color },
        line: { type: 'none' },
      });
      s.addText(st.n, {
        x: x + 0.62,
        y: y + 0.25,
        w: 0.6,
        h: 0.6,
        fontFace: FONT,
        fontSize: 18,
        bold: true,
        color: C.white,
        align: 'center',
        valign: 'middle',
      });

      s.addText(st.title, {
        x: x + 0.12,
        y: y + 1.05,
        w: 1.6,
        h: 0.55,
        fontFace: FONT,
        fontSize: 13,
        bold: true,
        color: C.navy,
        align: 'center',
        valign: 'middle',
      });

      s.addText(st.desc, {
        x: x + 0.14,
        y: y + 1.68,
        w: 1.56,
        h: 1.2,
        fontFace: FONT,
        fontSize: 10,
        color: C.muted,
        align: 'center',
        lineSpacingMultiple: 1.2,
      });

      // Connector arrow
      if (i < steps.length - 1) {
        s.addText('▶', {
          x: x + 1.82,
          y: y + 1.32,
          w: 0.28,
          h: 0.4,
          fontFace: FONT,
          fontSize: 14,
          bold: true,
          color: C.orange,
          align: 'center',
          valign: 'middle',
        });
      }
    });

    // Bottom takeaway box
    addCard(s, 0.55, 5.4, 12.23, 1.3, C.orangeLight, C.orange);
    s.addText('HASIL AKHIRNYA', {
      x: 0.85,
      y: 5.56,
      w: 3.0,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.orange,
    });
    s.addText(
      'Pimpinan & HR tidak perlu lagi mengejar chat Discord satu-satu atau menghitung jam duty secara manual. Cukup buka 1 portal ini untuk melihat siapa yang sedang On Duty, siapa yang layak naik jabatan, siapa yang izin/dinas luar, dan mengunduh rekap resmi dalam format PDF maupun Excel.',
      {
        x: 0.85,
        y: 5.88,
        w: 11.6,
        h: 0.68,
        fontFace: FONT,
        fontSize: 12,
        color: C.ink,
        lineSpacingMultiple: 1.25,
      }
    );
    s.addNotes('Diagram 6 langkah alur kerja end-to-end dari input pegawai hingga database Google Sheet.');
  }

  // =========================================================================
  // SLIDE 4: APA ITU DISC?
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      4,
      'Bagian 2 · Mengenal DISC',
      'Apa Itu Tes Kepribadian DISC?',
      'DISC adalah peta karakter kerja sederhana yang membagi gaya kerja menjadi 4 tipe utama agar penempatan divisi lebih tepat.'
    );

    const quads = [
      {
        letter: 'D',
        name: 'Dominance (Dominan)',
        color: C.red,
        bg: C.redBg,
        traits: 'Tegas, berani ambil keputusan cepat, fokus pada target, siap menghadapi tekanan & krisis.',
        fit: 'Cocok di: Public Safety (DPS), Pimpinan Kementerian',
        tip: 'Berikan target jelas, tanggung jawab nyata, dan wewenang terukur.',
      },
      {
        letter: 'I',
        name: 'Influence (Persuasif)',
        color: C.amber,
        bg: C.amberBg,
        traits: 'Ramah, komunikatif, ekspresif, suka kerja sama, mudah membangun suasana & meredam konflik.',
        fit: 'Cocok di: Social Affair, Executive Secretary',
        tip: 'Libatkan dalam acara publik, komunikasi warga & diskusi tim.',
      },
      {
        letter: 'S',
        name: 'Steadiness (Stabil)',
        color: C.green,
        bg: C.greenBg,
        traits: 'Sabar, tenang, setia, konsisten mengikuti prosedur, nyaman melayani warga dengan volume tinggi.',
        fit: 'Cocok di: Civil Affairs (DCA), Health Service, HR',
        tip: 'Berikan alur kerja stabil, panduan jelas & dukungan tim.',
      },
      {
        letter: 'C',
        name: 'Conscientiousness (Teliti)',
        color: C.blue,
        bg: C.blueBg,
        traits: 'Sangat teliti, rapi, patuh aturan & SOP, kuat menganalisis data, angka, dan dokumen resmi.',
        fit: 'Cocok di: Division of Finance, Health Service, HR',
        tip: 'Berikan waktu verifikasi dokumen, data akurat & standar jelas.',
      },
    ];

    quads.forEach((q, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 0.55 + col * 6.26;
      const y = 1.55 + row * 2.5;
      addCard(s, x, y, 5.96, 2.25, q.bg, q.color, q.color);

      // Big letter box
      s.addShape(pptx.ShapeType.rect, {
        x: x + 0.25,
        y: y + 0.28,
        w: 0.92,
        h: 0.92,
        fill: { color: q.color },
        line: { type: 'none' },
      });
      s.addText(q.letter, {
        x: x + 0.25,
        y: y + 0.28,
        w: 0.92,
        h: 0.92,
        fontFace: FONT,
        fontSize: 38,
        bold: true,
        color: C.white,
        align: 'center',
        valign: 'middle',
      });

      s.addText(q.name, {
        x: x + 1.35,
        y: y + 0.28,
        w: 4.35,
        h: 0.36,
        fontFace: FONT,
        fontSize: 16,
        bold: true,
        color: C.navy,
      });
      s.addText(q.traits, {
        x: x + 1.35,
        y: y + 0.66,
        w: 4.35,
        h: 0.72,
        fontFace: FONT,
        fontSize: 11.5,
        color: C.ink,
        lineSpacingMultiple: 1.2,
      });

      // Fit bar
      s.addShape(pptx.ShapeType.rect, {
        x: x + 0.25,
        y: y + 1.48,
        w: 5.45,
        h: 0.32,
        fill: { color: C.white },
        line: { color: q.color, width: 0.8 },
      });
      s.addText(q.fit, {
        x: x + 0.35,
        y: y + 1.48,
        w: 5.25,
        h: 0.32,
        fontFace: FONT,
        fontSize: 10,
        bold: true,
        color: q.color,
        valign: 'middle',
      });
      s.addText(`Tips HR: ${q.tip}`, {
        x: x + 0.25,
        y: y + 1.88,
        w: 5.45,
        h: 0.28,
        fontFace: FONT,
        fontSize: 9.5,
        italic: true,
        color: C.muted,
      });
    });

    s.addNotes('Tidak ada tipe DISC yang lebih baik atau lebih buruk — setiap divisi membutuhkan kombinasi karakter yang berbeda.');
  }

  // =========================================================================
  // SLIDE 5: CARA KERJA ASESMEN DISC & UJI KOMPETENSI
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      5,
      'Bagian 2 · Asesmen Karyawan',
      'Cara Kerja Tes DISC & Uji Buku Pedoman di Aplikasi',
      'Pegawai mengisi langsung dari web secara mandiri — hasilnya langsung diolah otomatis untuk HR.'
    );

    // Left panel: DISC 16 blocks
    addCard(s, 0.55, 1.55, 5.95, 4.05, C.white, C.navy, C.orange);
    s.addText('1. TES KEPRIBADIAN DISC (16 BLOK)', {
      x: 0.82,
      y: 1.78,
      w: 5.4,
      h: 0.35,
      fontFace: FONT,
      fontSize: 14,
      bold: true,
      color: C.orange,
    });
    const discPoints = [
      'Di setiap blok ada 4 pernyataan sikap kerja.',
      'Pegawai memilih 1 yang PALING sesuai (Most) dan 1 yang PALING TIDAK sesuai (Least).',
      'Aplikasi otomatis menghitung skor D, I, S, dan C (Grafik Natural & Grafik Adapted).',
      'Menghasilkan Kode Profil (misalnya: SC, DC, IS, atau C) beserta gelar arketipe.',
      'Menampilkan otomatis: Kekuatan Utama, Gaya Komunikasi, Area Pengembangan, Sikap Saat Stres & Tips Supervisi HR.',
    ];
    discPoints.forEach((pt, i) => {
      s.addShape(pptx.ShapeType.ellipse, {
        x: 0.85,
        y: 2.34 + i * 0.62,
        w: 0.24,
        h: 0.24,
        fill: { color: C.orange },
        line: { type: 'none' },
      });
      s.addText(String(i + 1), {
        x: 0.85,
        y: 2.34 + i * 0.62,
        w: 0.24,
        h: 0.24,
        fontFace: FONT,
        fontSize: 9,
        bold: true,
        color: C.white,
        align: 'center',
        valign: 'middle',
      });
      s.addText(pt, {
        x: 1.2,
        y: 2.26 + i * 0.62,
        w: 5.05,
        h: 0.52,
        fontFace: FONT,
        fontSize: 11,
        color: C.ink,
        valign: 'middle',
      });
    });

    // Right panel: Competency Quiz
    addCard(s, 6.83, 1.55, 5.95, 4.05, C.white, C.navy, C.blue);
    s.addText('2. UJI KOMPETENSI PEDOMAN (20 SOAL)', {
      x: 7.1,
      y: 1.78,
      w: 5.4,
      h: 0.35,
      fontFace: FONT,
      fontSize: 14,
      bold: true,
      color: C.blue,
    });
    const pillars = [
      { title: 'Pemahaman Dasar', desc: 'Struktur pemerintahan, jabatan & wewenang' },
      { title: 'SOP Pelayanan', desc: 'Dokumen sipil, radio komunikasi & layanan warga' },
      { title: 'Etika & Disiplin', desc: 'Aturan dasi, kode etik, poin sanksi & SP1–SP3' },
      { title: 'Pengetahuan Divisi', desc: 'Tugas inti masing-masing kementerian/divisi' },
    ];
    pillars.forEach((p, i) => {
      const py = 2.28 + i * 0.6;
      s.addShape(pptx.ShapeType.rect, {
        x: 7.1,
        y: py,
        w: 5.4,
        h: 0.5,
        fill: { color: C.blueBg },
        line: { color: C.blue, width: 0.8 },
      });
      s.addText(`${p.title}: `, { x: 7.22, y: py, w: 1.9, h: 0.5, fontFace: FONT, fontSize: 10.5, bold: true, color: C.navy, valign: 'middle' });
      s.addText(p.desc, { x: 9.05, y: py, w: 3.35, h: 0.5, fontFace: FONT, fontSize: 10, color: C.muted, valign: 'middle' });
    });

    // Score threshold pills
    const badges = [
      { lbl: '≥ 75 : LULUS', bg: C.greenBg, fg: C.green },
      { lbl: '60–74 : BERSYARAT', bg: C.amberBg, fg: C.amber },
      { lbl: '< 60 : TIDAK LULUS', bg: C.redBg, fg: C.red },
    ];
    badges.forEach((b, i) => {
      const bx = 7.1 + i * 1.84;
      s.addShape(pptx.ShapeType.rect, {
        x: bx,
        y: 4.86,
        w: 1.72,
        h: 0.48,
        fill: { color: b.bg },
        line: { color: b.fg, width: 1.1 },
      });
      s.addText(b.lbl, {
        x: bx,
        y: 4.86,
        w: 1.72,
        h: 0.48,
        fontFace: FONT,
        fontSize: 9.5,
        bold: true,
        color: b.fg,
        align: 'center',
        valign: 'middle',
      });
    });

    // Bottom security strip
    addCard(s, 0.55, 5.82, 12.23, 0.98, C.goldLight, C.gold);
    s.addText('ATURAN KEAMANAN & BANK SOAL FLEKSIBEL', {
      x: 0.8,
      y: 5.95,
      w: 5.0,
      h: 0.25,
      fontFace: FONT,
      fontSize: 10,
      bold: true,
      color: C.navy,
    });
    s.addText(
      '• Asesmen mandiri hanya bisa diisi 1 kali lalu TERKUNCI otomatis.   • HR dapat membuka izin "Asesmen Ulang" per pegawai kapan saja.\n• Seluruh soal DISC & Kompetensi dapat diubah/ditambah langsung oleh HR & Admin melalui Bank Soal di dalam aplikasi.',
      { x: 0.8, y: 6.2, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.25 }
    );
    s.addNotes('Detail teknis sederhana tentang 16 blok DISC, 20 soal uji kompetensi 4 pilar, dan kunci 1x pengisian.');
  }

  // =========================================================================
  // SLIDE 6: 7 DIVISI & PROFIL DISC IDEAL
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      6,
      'Bagian 2 · Penempatan Divisi',
      '7 Divisi Resmi & Kecocokan Profil DISC Ideal',
      'Urutan divisi disesuaikan dengan hierarki resmi San Andreas Government (Executive Secretary hingga Health Service).'
    );

    const headerRow: PptxGenJS.TableRow = [
      { text: 'No', options: { bold: true, fill: { color: C.navy }, color: C.white, align: 'center' } },
      { text: 'Divisi / Kementerian', options: { bold: true, fill: { color: C.navy }, color: C.white } },
      { text: 'Kode', options: { bold: true, fill: { color: C.navy }, color: C.white, align: 'center' } },
      { text: 'DISC Ideal', options: { bold: true, fill: { color: C.navy }, color: C.white, align: 'center' } },
      { text: 'Alasan Singkat & Tugas Utama', options: { bold: true, fill: { color: C.navy }, color: C.white } },
    ];

    const bodyRows: PptxGenJS.TableRow[] = DEPARTMENTS.map((d, i) => [
      { text: String(i + 1), options: { align: 'center', bold: true, color: C.orange, fill: { color: i % 2 === 0 ? C.white : C.slateBg } } },
      { text: d.shortName, options: { bold: true, color: C.navy, fill: { color: i % 2 === 0 ? C.white : C.slateBg } } },
      { text: d.plateCode, options: { align: 'center', bold: true, color: C.muted, fill: { color: i % 2 === 0 ? C.white : C.slateBg } } },
      { text: d.preferredCodes.join(', '), options: { align: 'center', bold: true, color: C.blue, fill: { color: i % 2 === 0 ? C.white : C.slateBg } } },
      { text: d.discFitRationale, options: { color: C.ink, fill: { color: i % 2 === 0 ? C.white : C.slateBg } } },
    ]);

    s.addTable([headerRow, ...bodyRows], {
      x: 0.55,
      y: 1.52,
      w: 12.23,
      colW: [0.55, 2.45, 1.05, 1.65, 6.53],
      fontFace: FONT,
      fontSize: 9.8,
      border: { type: 'solid', pt: 0.75, color: C.border },
      valign: 'middle',
      rowH: 0.58,
      margin: [0.06, 0.08, 0.06, 0.08],
    });

    addCard(s, 0.55, 6.26, 12.23, 0.56, C.blueBg, C.blue);
    s.addText(
      'Rumus Rekomendasi Otomatis:  Skor Kecocokan Divisi  =  Gabungan Skor DISC Fit  +  Skor Kompetensi Pilar Utama Divisi  →  Di luar 7 divisi utama masuk kategori General / Tanpa Divisi (biasanya untuk Intern baru).',
      {
        x: 0.75,
        y: 6.26,
        w: 11.83,
        h: 0.56,
        fontFace: FONT,
        fontSize: 10.5,
        bold: true,
        color: C.navy,
        valign: 'middle',
      }
    );
    s.addNotes('Tabel 7 divisi resmi sesuai urutan terbaru di aplikasi dan kode DISC idealnya.');
  }

  // =========================================================================
  // SLIDE 7: 15 JABATAN RESMI & WARNA DASI (TERTINGGI -> TERENDAH)
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      7,
      'Bagian 3 · Struktur Organisasi',
      'Hierarki 15 Jabatan Resmi (Tertinggi → Terendah)',
      'Urutan jabatan dan warna dasi di seluruh menu aplikasi, dropdown, dan laporan Excel mengikuti urutan resmi ini.'
    );

    const groups = [
      {
        title: 'PIMPINAN TERTINGGI & PENGAWAS (#01–#04)',
        color: C.red,
        ranks: RANKS.slice(0, 4),
        note: 'Wewenang pengawasan tertinggi, arah kebijakan nasional & akses Brankas.',
      },
      {
        title: 'MANAJEMEN EKSEKUTIF & KEMENTERIAN (#05–#11)',
        color: C.blue,
        ranks: RANKS.slice(4, 11),
        note: 'Koordinasi lintas instansi, pengelolaan SDM, rekomendasi Proker & administrasi divisi.',
      },
      {
        title: 'OPERASIONAL & PELATIHAN (#12–#15)',
        color: C.orange,
        ranks: RANKS.slice(11, 15),
        note: 'Eksekusi lapangan, pelayanan publik harian & masa percobaan Intern.',
      },
    ];

    groups.forEach((g, gi) => {
      const x = 0.55 + gi * 4.18;
      addCard(s, x, 1.52, 3.88, 5.2, C.white, C.navy, g.color);
      s.addText(g.title, {
        x: x + 0.16,
        y: 1.7,
        w: 3.56,
        h: 0.36,
        fontFace: FONT,
        fontSize: 9.5,
        bold: true,
        color: g.color,
      });

      const stepH = gi === 1 ? 0.52 : 0.78;
      g.ranks.forEach((r, ri) => {
        const ry = 2.15 + ri * stepH;
        s.addShape(pptx.ShapeType.rect, {
          x: x + 0.16,
          y: ry,
          w: 3.56,
          h: stepH - 0.08,
          fill: { color: ri % 2 === 0 ? C.slateBg : C.white },
          line: { color: C.border, width: 0.6 },
        });
        // Rank number
        s.addText(`#${String(r.level).padStart(2, '0')}`, {
          x: x + 0.22,
          y: ry,
          w: 0.45,
          h: stepH - 0.08,
          fontFace: FONT,
          fontSize: 10,
          bold: true,
          color: g.color,
          valign: 'middle',
        });
        // Rank title
        s.addText(r.title, {
          x: x + 0.64,
          y: ry,
          w: 2.08,
          h: stepH - 0.08,
          fontFace: FONT,
          fontSize: gi === 1 ? 9.5 : 10.5,
          bold: true,
          color: C.navy,
          valign: 'middle',
        });
        // Tie swatch
        const swatchHex = r.tieSwatchHex.replace('#', '');
        s.addShape(pptx.ShapeType.rect, {
          x: x + 2.74,
          y: ry + (stepH - 0.08 - 0.2) / 2,
          w: 0.18,
          h: 0.2,
          fill: { color: swatchHex },
          line: { color: C.ink, width: 0.5 },
        });
        s.addText(r.tieColor.split(' / ')[0], {
          x: x + 2.96,
          y: ry,
          w: 0.72,
          h: stepH - 0.08,
          fontFace: FONT,
          fontSize: 8.2,
          color: C.muted,
          valign: 'middle',
        });
      });

      s.addText(g.note, {
        x: x + 0.16,
        y: 6.08,
        w: 3.56,
        h: 0.52,
        fontFace: FONT,
        fontSize: 9,
        italic: true,
        color: C.muted,
      });
    });

    s.addNotes('15 jabatan resmi lengkap dengan warna dasi sesuai Buku Pedoman BAB II.');
  }

  // =========================================================================
  // SLIDE 8: MAPPING KARIR, ETIKA & KALKULATOR RESIGN
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      8,
      'Bagian 3 · Karir & Disiplin',
      'Mapping Karir, Kode Etik & Kalkulator Resign',
      'Evaluasi kenaikan pangkat, pelanggaran etik, dan pesangon dihitung secara objektif mengikuti Buku Pedoman.'
    );

    // Card 1: Promotion Gate
    addCard(s, 0.55, 1.55, 3.88, 4.35, C.white, C.navy, C.green);
    s.addText('Syarat Promosi Otomatis', { x: 0.8, y: 1.78, w: 3.4, h: 0.36, fontFace: FONT, fontSize: 14, bold: true, color: C.green });
    const promoItems = [
      'Cek masa aktif di jabatan (hari).',
      'Cek target jam duty mingguan (Intern: ≥18 jam mgg 1 / >16 jam mgg 2 / >14 jam mgg 3).',
      'Status lulus Fit & Proper Test.',
      'Sudah presentasi Program Kerja (Proker) & rekomendasi HOM.',
      'Bebas dari sanksi SP aktif.',
      '1 klik tombol "Promosikan" atau pindah divisi langsung dari web.',
    ];
    promoItems.forEach((t, i) => {
      s.addText(`✓  ${t}`, { x: 0.8, y: 2.24 + i * 0.56, w: 3.38, h: 0.5, fontFace: FONT, fontSize: 10.5, color: C.ink });
    });

    // Card 2: Ethics & SP
    addCard(s, 4.72, 1.55, 3.88, 4.35, C.white, C.navy, C.red);
    s.addText('Poin Kode Etik & SP', { x: 4.97, y: 1.78, w: 3.4, h: 0.36, fontFace: FONT, fontSize: 14, bold: true, color: C.red });
    const spRows = [
      { tag: 'RINGAN', val: '-5 s/d -30 Poin', desc: 'Teguran lisan/tertulis & catatan HR.', col: C.amber, bg: C.amberBg },
      { tag: 'SEDANG', val: '-50 s/d -75 Poin', desc: 'SP1 otomatis + pembinaan 6 minggu.', col: C.orange, bg: C.orangeLight },
      { tag: 'BERAT', val: '-100 s/d -150 Poin', desc: 'SP2 (+ potongan gaji 50%) / Demosi.', col: C.red, bg: C.redBg },
      { tag: 'SP3', val: '151–200 Poin', desc: 'Rekomendasi pemberhentian (PTDH).', col: C.ink, bg: C.slateBg },
    ];
    spRows.forEach((r, i) => {
      const ry = 2.28 + i * 0.78;
      s.addShape(pptx.ShapeType.rect, { x: 4.97, y: ry, w: 3.38, h: 0.66, fill: { color: r.bg }, line: { color: r.col, width: 0.8 } });
      s.addText(`${r.tag} · ${r.val}`, { x: 5.1, y: ry + 0.08, w: 3.12, h: 0.24, fontFace: FONT, fontSize: 10, bold: true, color: r.col });
      s.addText(r.desc, { x: 5.1, y: ry + 0.34, w: 3.12, h: 0.26, fontFace: FONT, fontSize: 9.5, color: C.ink });
    });
    s.addText('Tersedia fitur Pemutihan Pasal 4 (via apresiasi) yang otomatis menghitung ulang poin & SP.', {
      x: 4.97,
      y: 5.42,
      w: 3.38,
      h: 0.4,
      fontFace: FONT,
      fontSize: 9.2,
      italic: true,
      color: C.muted,
    });

    // Card 3: Handbook & Resign Calc
    addCard(s, 8.9, 1.55, 3.88, 4.35, C.white, C.navy, C.gold);
    s.addText('Buku Pedoman & SOP (§5.4)', { x: 9.15, y: 1.78, w: 3.4, h: 0.36, fontFace: FONT, fontSize: 14, bold: true, color: C.navy });
    const refItems = [
      'Frekuensi Radio: Ch 11 (Gov), Ch 1 (Polisi), Ch 17 (DOJ), Ch 20 (EMS).',
      'Protokol Panic Button: Code RED (Ancaman Nyawa), YELLOW, GREEN (Aman).',
      'Aturan Seragam: Sen–Rab Jas Hitam, Kam–Jum Biru Putih, Sab–Min Bomber.',
      'Kalkulator Resign & Pesangon (§5.4): hitung otomatis denda resign <2 bulan, pesangon per 3 bulan & kelayakan kendaraan dinas (≥6 bulan).',
    ];
    refItems.forEach((t, i) => {
      s.addText(`•  ${t}`, { x: 9.15, y: 2.26 + i * 0.85, w: 3.38, h: 0.78, fontFace: FONT, fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.2 });
    });

    addCard(s, 0.55, 6.12, 12.23, 0.68, C.slateBg, C.navy);
    s.addText(
      'Dashboard Ringkasan SDM:  Menampilkan jumlah pegawai On Duty real-time, Total Pegawai, jumlah pegawai Siap Promosi, Rata-rata Kompetensi, Kepatuhan Jam Duty, serta Peringatan SP aktif secara langsung di halaman utama.',
      { x: 0.8, y: 6.12, w: 11.73, h: 0.68, fontFace: FONT, fontSize: 11, bold: true, color: C.navy, valign: 'middle' }
    );
    s.addNotes('Menjelaskan fitur Mapping Karir, Kode Etik/SP/Pemutihan Pasal 4, dan referensi Buku Pedoman/Kalkulator Resign.');
  }

  // =========================================================================
  // SLIDE 9: ABSENSI GOVERMENT & JAM DUTY REAL-TIME
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      9,
      'Bagian 4 · Operasional Harian',
      'Absensi Goverment & Pemantauan Jam Duty',
      'Terminal absensi yang bisa langsung dipakai seluruh pegawai tanpa login admin — cepat, anti dobel & tercatat otomatis.'
    );

    const methods = [
      { title: '1. Copy-Paste Format', desc: 'Tempel format pesan absensi dari Discord; sistem otomatis membaca Nama & Citizen ID/NIP.', col: C.orange },
      { title: '2. Scan Kamera (OCR)', desc: 'Arahkan kamera ke kartu identitas pegawai untuk membaca data secara otomatis.', col: C.blue },
      { title: '3. Upload Foto ID', desc: 'Unggah screenshot kartu ID Goverment, langsung terdeteksi untuk absen masuk.', col: C.green },
      { title: '4. Input Manual HR', desc: 'HR/Admin bisa membantu mencatat atau meluruskan absensi jika ada kendala teknis.', col: C.navy },
    ];
    methods.forEach((m, i) => {
      const x = 0.55 + i * 3.12;
      addCard(s, x, 1.55, 2.86, 2.0, C.white, C.navy, m.col);
      s.addText(m.title, { x: x + 0.18, y: 1.78, w: 2.5, h: 0.34, fontFace: FONT, fontSize: 12.5, bold: true, color: m.col });
      s.addText(m.desc, { x: x + 0.18, y: 2.22, w: 2.5, h: 1.15, fontFace: FONT, fontSize: 10.8, color: C.ink, lineSpacingMultiple: 1.25 });
    });

    // Bottom 2 detail boxes
    addCard(s, 0.55, 3.85, 5.95, 2.85, C.greenBg, C.green, C.green);
    s.addText('FITUR KEAMANAN & LIVE MONITORING', { x: 0.82, y: 4.1, w: 5.4, h: 0.34, fontFace: FONT, fontSize: 13, bold: true, color: C.green });
    const liveList = [
      'Anti Dobel Clock-In: Sistem menolak absen masuk ulang jika pegawai masih berstatus "On Duty".',
      'Badge Live ON DUTY di Header: Menampilkan jumlah & daftar pegawai yang sedang bertugas secara real-time.',
      'Auto-Login Cerdas: Saat Staf HR atau Pejabat Approver melakukan absen di web, portal otomatis membuka akses kerja mereka.',
      'Tersimpan Instan: Setiap jam masuk & jam pulang langsung dikirim ke tab Absensi_Harian di Google Sheet.',
    ];
    liveList.forEach((t, i) => {
      s.addText(`●  ${t}`, { x: 0.82, y: 4.55 + i * 0.52, w: 5.4, h: 0.48, fontFace: FONT, fontSize: 10.5, color: C.ink });
    });

    addCard(s, 6.83, 3.85, 5.95, 2.85, C.white, C.navy, C.gold);
    s.addText('REKAP JAM DUTY MANDIRI (SENIN – MINGGU)', { x: 7.1, y: 4.1, w: 5.4, h: 0.34, fontFace: FONT, fontSize: 13, bold: true, color: C.navy });
    s.addText(
      'Setiap pegawai dapat membuka tombol "Cek Asesmen / Rekap Duty" cukup dengan memasukkan NIP, Citizen ID, atau Nama Lengkap:',
      { x: 7.1, y: 4.52, w: 5.4, h: 0.5, fontFace: FONT, fontSize: 10.8, color: C.muted }
    );
    const days = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'];
    const sampleH = ['2.5j', '3.0j', '1.5j', '4.0j', '2.0j', '3.5j', '—'];
    days.forEach((d, i) => {
      const dx = 7.1 + i * 0.77;
      s.addShape(pptx.ShapeType.rect, {
        x: dx,
        y: 5.15,
        w: 0.68,
        h: 0.72,
        fill: { color: i === 6 ? C.slateBg : C.greenBg },
        line: { color: i === 6 ? C.border : C.green, width: 0.8 },
      });
      s.addText(d, { x: dx, y: 5.2, w: 0.68, h: 0.24, fontFace: FONT, fontSize: 8.5, bold: true, color: C.navy, align: 'center' });
      s.addText(sampleH[i], { x: dx, y: 5.48, w: 0.68, h: 0.3, fontFace: FONT, fontSize: 10, bold: true, color: i === 6 ? C.muted : C.green, align: 'center' });
    });
    s.addText('Contoh tampilan mingguan (Total: 16.5 jam — Target Intern ≥ 14 jam terpenuhi ✓)', {
      x: 7.1,
      y: 6.02,
      w: 5.4,
      h: 0.38,
      fontFace: FONT,
      fontSize: 10,
      bold: true,
      color: C.green,
    });
    s.addNotes('Menjelaskan 4 metode Absensi Goverment, pencegahan dobel clock-in, badge live On Duty, dan rekap mandiri Senin–Minggu.');
  }

  // =========================================================================
  // SLIDE 10: IZIN & DINAS LUAR (INTEGRASI DISCORD)
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      10,
      'Bagian 4 · Integrasi Discord',
      'Pengajuan Surat Izin & Dinas Luar Terhubung Discord',
      'Pesan dari channel Discord otomatis dibaca ke website dan bisa disetujui (✅) langsung dari portal.'
    );

    // Left: Surat Izin
    addCard(s, 0.55, 1.55, 5.95, 3.35, C.white, C.navy, C.amber);
    s.addText('SURAT IZIN (Tidak Hadir / Cuti)', { x: 0.82, y: 1.78, w: 5.4, h: 0.36, fontFace: FONT, fontSize: 14, bold: true, color: C.amber });
    const izinFields = [
      'Nama Pegawai & Jabatan',
      'Tanggal / Rentang Tanggal Izin',
      'Alasan IC (In-Character)',
      'Alasan OOC (Out-of-Character)',
      'Catatan tambahan & identitas akun Discord',
    ];
    izinFields.forEach((f, i) => {
      s.addText(`•  ${f}`, { x: 0.82, y: 2.28 + i * 0.42, w: 5.4, h: 0.35, fontFace: FONT, fontSize: 11, color: C.ink });
    });
    s.addShape(pptx.ShapeType.rect, { x: 0.82, y: 4.35, w: 5.4, h: 0.38, fill: { color: C.amberBg }, line: { color: C.amber, width: 0.8 } });
    s.addText('Tersimpan rapi ke tab Google Sheet:  Surat_Izin', { x: 0.94, y: 4.35, w: 5.15, h: 0.38, fontFace: FONT, fontSize: 10, bold: true, color: C.amber, valign: 'middle' });

    // Right: Dinas Luar
    addCard(s, 6.83, 1.55, 5.95, 3.35, C.white, C.navy, C.blue);
    s.addText('IZIN DINAS LUAR (Tugas Eksternal)', { x: 7.1, y: 1.78, w: 5.4, h: 0.36, fontFace: FONT, fontSize: 14, bold: true, color: C.blue });
    const dlFields = [
      'Format Resmi:  Nama  |  Tujuan Lokasi  |  Tujuan Kunjungan',
      'Tag otomatis pejabat penanggung jawab:',
      '   @Head of Ministry  ·  @Head of Oversight  ·  @Secretary',
      'Mendukung pengajuan multi-nama sekaligus (contoh: Aura, Genji, Luna).',
      'Semua yang di-tag saat login/absen di web otomatis bisa ceklis (✅).',
    ];
    dlFields.forEach((f, i) => {
      s.addText(f.startsWith('   ') ? f : `•  ${f}`, { x: 7.1, y: 2.28 + i * 0.42, w: 5.4, h: 0.35, fontFace: FONT, fontSize: 10.6, bold: f.includes('@'), color: f.includes('@') ? C.orange : C.ink });
    });
    s.addShape(pptx.ShapeType.rect, { x: 7.1, y: 4.35, w: 5.4, h: 0.38, fill: { color: C.blueBg }, line: { color: C.blue, width: 0.8 } });
    s.addText('Tersimpan rapi ke tab Google Sheet:  Dinas_Luar', { x: 7.22, y: 4.35, w: 5.15, h: 0.38, fontFace: FONT, fontSize: 10, bold: true, color: C.blue, valign: 'middle' });

    // Bottom: Approval Flow
    addCard(s, 0.55, 5.18, 12.23, 1.6, C.navy, C.gold);
    s.addText('CARA KERJA APPROVAL (SETUJU / TOLAK)', { x: 0.85, y: 5.36, w: 6.0, h: 0.28, fontFace: FONT, fontSize: 11, bold: true, color: C.gold });
    const appSteps = [
      '1. Pegawai kirim form lewat Discord / Web',
      '2. Bot membaca otomatis & tampil di menu Izin & Dinas Luar',
      '3. HR / Approver klik Setuju (✅) atau Tolak (❌) + Catatan',
      '4. Reaksi di Discord & tab Google Sheet ikut diperbarui otomatis',
    ];
    appSteps.forEach((st, i) => {
      const sx = 0.85 + i * 2.95;
      s.addShape(pptx.ShapeType.rect, { x: sx, y: 5.76, w: 2.75, h: 0.8, fill: { color: C.navyMid }, line: { color: C.gold, width: 0.9 } });
      s.addText(st, { x: sx + 0.12, y: 5.76, w: 2.51, h: 0.8, fontFace: FONT, fontSize: 10, bold: true, color: C.white, valign: 'middle' });
    });
    s.addNotes('Menjelaskan alur Surat Izin & Dinas Luar dari Discord, role yang di-tag untuk approval, hingga sinkronisasi ke tab terpisah.');
  }

  // =========================================================================
  // SLIDE 11: REVIEW KEHADIRAN MINGGUAN & PDF
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      11,
      'Bagian 5 · Laporan Resmi',
      'Review Kehadiran Mingguan & Tarikan PDF Per Pegawai',
      'Tersedia di dalam menu Pegawai & Kode Etik → tab "2. Review Kehadiran & PDF".'
    );

    // Status legend boxes
    const statuses = [
      { label: 'MASUK', desc: 'Tercatat absen duty tanpa izin', bg: C.greenBg, col: C.green },
      { label: 'MASUK / IZIN', desc: 'Tetap duty & ada surat izin di hari sama (keterangan dipisah "/")', bg: C.greenBg, col: C.green },
      { label: 'IZIN', desc: 'Surat izin yang terdaftar pada tanggal tersebut', bg: C.amberBg, col: C.amber },
      { label: 'DINAS LUAR', desc: 'Tugas resmi eksternal sesuai tujuan', bg: C.blueBg, col: C.blue },
      { label: 'TIDAK HADIR', desc: 'Tidak absen dan tidak mengajukan izin', bg: C.redBg, col: C.red },
    ];
    statuses.forEach((st, i) => {
      const sx = 0.55 + i * 2.48;
      addCard(s, sx, 1.55, 2.32, 1.32, st.bg, st.col, st.col);
      s.addText(st.label, { x: sx + 0.12, y: 1.72, w: 2.08, h: 0.34, fontFace: FONT, fontSize: 11, bold: true, color: st.col, align: 'center' });
      s.addText(st.desc, { x: sx + 0.12, y: 2.1, w: 2.08, h: 0.62, fontFace: FONT, fontSize: 9.5, color: C.ink, align: 'center', lineSpacingMultiple: 1.15 });
    });

    // Mock PDF preview card
    addCard(s, 0.55, 3.15, 7.65, 3.6, C.white, C.navy, C.navy);
    s.addText('CONTOH ISI LAPORAN PDF YANG DIUNDUH', { x: 0.8, y: 3.35, w: 7.0, h: 0.28, fontFace: FONT, fontSize: 10.5, bold: true, color: C.orange });

    const pdfHead: PptxGenJS.TableRow = [
      { text: 'Tanggal', options: { bold: true, fill: { color: C.navy }, color: C.white } },
      { text: 'Status', options: { bold: true, fill: { color: C.navy }, color: C.white, align: 'center' } },
      { text: 'Jam Duty', options: { bold: true, fill: { color: C.navy }, color: C.white, align: 'center' } },
      { text: 'Keterangan', options: { bold: true, fill: { color: C.navy }, color: C.white } },
    ];
    const pdfRows: PptxGenJS.TableRow[] = [
      [{ text: 'Senin' }, { text: 'MASUK', options: { bold: true, color: C.green, fill: { color: C.greenBg }, align: 'center' } }, { text: '3.5 j', options: { align: 'center' } }, { text: 'Duty loket layanan warga' }],
      [{ text: 'Selasa' }, { text: 'MASUK/IZIN', options: { bold: true, color: C.green, fill: { color: C.greenBg }, align: 'center' } }, { text: '1.5 j', options: { align: 'center' } }, { text: 'Duty pagi / Izin keperluan keluarga' }],
      [{ text: 'Rabu' }, { text: 'DINAS LUAR', options: { bold: true, color: C.blue, fill: { color: C.blueBg }, align: 'center' } }, { text: '—', options: { align: 'center' } }, { text: 'Kunjungan Kepolisian: Klarifikasi data' }],
      [{ text: 'Kamis' }, { text: 'IZIN', options: { bold: true, color: C.amber, fill: { color: C.amberBg }, align: 'center' } }, { text: '—', options: { align: 'center' } }, { text: 'Izin sakit (OOC)' }],
      [{ text: 'Jumat' }, { text: 'TIDAK HADIR', options: { bold: true, color: C.red, fill: { color: C.redBg }, align: 'center' } }, { text: '—', options: { align: 'center' } }, { text: 'Tidak masuk & tidak ada izin' }],
    ];
    s.addTable([pdfHead, ...pdfRows], {
      x: 0.8,
      y: 3.72,
      w: 7.15,
      colW: [1.1, 1.45, 1.0, 3.6],
      fontFace: FONT,
      fontSize: 9.8,
      border: { type: 'solid', pt: 0.6, color: C.border },
      valign: 'middle',
      rowH: 0.44,
    });
    s.addText('Tercantum juga nama pejabat penanda tangan HR, tanggal cetak, & nomor NIP/Citizen ID pegawai.', {
      x: 0.8,
      y: 6.32,
      w: 7.15,
      h: 0.28,
      fontFace: FONT,
      fontSize: 9,
      italic: true,
      color: C.muted,
    });

    // Right: Summary KPIs in PDF
    addCard(s, 8.5, 3.15, 4.28, 3.6, C.goldLight, C.gold, C.orange);
    s.addText('RINGKASAN TOTAL OTOMATIS', { x: 8.78, y: 3.38, w: 3.75, h: 0.3, fontFace: FONT, fontSize: 11.5, bold: true, color: C.navy });
    const totals = [
      'Filter Bebas: Per minggu atau pilih tanggal awal s/d tanggal akhir.',
      'Total Hari Masuk (termasuk MASUK/IZIN).',
      'Total Jam Duty selama periode terpilih.',
      'Total Hari Izin & Dinas Luar.',
      'Total Hari Tidak Masuk Tanpa Izin.',
      'Bisa unduh PDF satu pegawai atau langsung evaluasi semuanya.',
    ];
    totals.forEach((t, i) => {
      s.addText(`✓  ${t}`, { x: 8.78, y: 3.8 + i * 0.46, w: 3.72, h: 0.4, fontFace: FONT, fontSize: 10.2, color: C.ink });
    });
    s.addNotes('Contoh visual status kehadiran harian (termasuk MASUK/IZIN) dan format PDF rapi siap cetak.');
  }

  // =========================================================================
  // SLIDE 12: PEGAWAI, NIP vs CITIZEN ID & IMPORT EXCEL / LINK
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      12,
      'Bagian 5 · Manajemen Data Pegawai',
      'NIP Terpisah Citizen ID & Import Excel / Google Sheet',
      'HR & Admin dapat memperbarui puluhan data pegawai sekaligus tanpa takut merusak riwayat asesmen atau kode etik.'
    );

    // Top 3 feature strips
    const topCards = [
      {
        title: 'NIP & Citizen ID Terpisah',
        desc: 'Kolom NIP (contoh: 111007 / J019), Citizen ID (contoh: ETVWV64O), dan Status (AKTIF / NON AKTIF) disimpan terpisah & bisa dicari langsung.',
        col: C.navy,
      },
      {
        title: 'Urutan Otomatis Sesuai Hierarki',
        desc: 'Daftar pegawai otomatis rapi dari Divisi tertinggi (Executive Secretary → Health Service → General) lalu Jabatan tertinggi ke terendah.',
        col: C.orange,
      },
      {
        title: 'Export & Template Excel',
        desc: 'Tersedia tombol Unduh Template Excel (.xlsx) untuk input baru & Export Pegawai (.xlsx) kapan pun diperlukan.',
        col: C.green,
      },
    ];
    topCards.forEach((tc, i) => {
      const tx = 0.55 + i * 4.18;
      addCard(s, tx, 1.55, 3.88, 1.6, C.white, C.navy, tc.col);
      s.addText(tc.title, { x: tx + 0.2, y: 1.78, w: 3.48, h: 0.34, fontFace: FONT, fontSize: 13, bold: true, color: tc.col });
      s.addText(tc.desc, { x: tx + 0.2, y: 2.18, w: 3.48, h: 0.85, fontFace: FONT, fontSize: 10.5, color: C.ink, lineSpacingMultiple: 1.2 });
    });

    // Big Smart Import Box
    addCard(s, 0.55, 3.45, 12.23, 3.3, C.white, C.navy, C.blue);
    s.addText('CARA KERJA PINTAR "IMPORT EXCEL / LINK GOOGLE SHEET" (BISA DIPAKAI HR & ADMIN)', {
      x: 0.82,
      y: 3.68,
      w: 11.7,
      h: 0.32,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.blue,
    });

    const smartSteps = [
      {
        h: '1. Dua Cara Ambil Data',
        b: 'Unggah file .xlsx / .xls / .csv dari komputer, ATAU tempel link Google Sheets publik (cukup klik "Tarik dari Link").',
        bg: C.slateBg,
      },
      {
        h: '2. Cocokkan Otomatis',
        b: '• Belum ada → DITAMBAHKAN BARU.\n• Sudah ada → DIPERBAIKI NIP, CID, Jabatan, Divisi & Status.\n• Riwayat DISC, duty & etik TETAP AMAN.',
        bg: C.greenBg,
      },
      {
        h: '3. Notifikasi Salah Ketik',
        b: 'Jabatan/divisi di luar standar (mis. Chancelor, Advisor) atau NIP duplikat ditandai kuning — HR bisa langsung benarkan lewat dropdown di web.',
        bg: C.amberBg,
      },
      {
        h: '4. Simpan Aman (Batch)',
        b: 'Data dikirim bertahap (15 baris/batch) agar tidak pernah timeout. Baris Vacant / NON AKTIF otomatis tidak dicentang demi keamanan.',
        bg: C.blueBg,
      },
    ];
    smartSteps.forEach((st, i) => {
      const sx = 0.82 + i * 2.97;
      s.addShape(pptx.ShapeType.rect, { x: sx, y: 4.18, w: 2.75, h: 2.28, fill: { color: st.bg }, line: { color: C.navy, width: 1 } });
      s.addText(st.h, { x: sx + 0.14, y: 4.34, w: 2.47, h: 0.34, fontFace: FONT, fontSize: 11.5, bold: true, color: C.navy });
      s.addText(st.b, { x: sx + 0.14, y: 4.78, w: 2.47, h: 1.5, fontFace: FONT, fontSize: 10.2, color: C.ink, lineSpacingMultiple: 1.25 });
    });
    s.addNotes('Fitur pemisahan NIP & Citizen ID, pengurutan otomatis, serta Import Excel/Link dengan notifikasi koreksi.');
  }

  // =========================================================================
  // SLIDE 13: DATABASE GOOGLE SHEET (7 TAB) & KEAMANAN AKSES
  // =========================================================================
  {
    const s = pptx.addSlide();
    addContentChrome(
      s,
      13,
      'Bagian 6 · Database & Keamanan',
      'Database Tunggal Google Sheet (7 Tab Otomatis)',
      'Semua data tersimpan di Google Sheet milik Anda sendiri — tanpa login Google di web, cukup tempel 1 link Apps Script (/exec).'
    );

    const tabs = [
      { name: '1. Pegawai', desc: 'Data induk, NIP, Citizen ID, status, jabatan, divisi, DISC, skor, etik & SP.' },
      { name: '2. Absensi_Harian', desc: 'Seluruh catatan jam masuk/pulang, metode absen & durasi duty.' },
      { name: '3. Asesmen_DISC', desc: 'Arsip hasil tes kepribadian DISC & nilai 4 pilar kompetensi.' },
      { name: '4. Surat_Izin', desc: 'Semua pengajuan izin (IC/OOC), tanggal & status approval.' },
      { name: '5. Dinas_Luar', desc: 'Semua pengajuan dinas luar, tujuan lokasi, kunjungan & approval.' },
      { name: '6. Akun_HR', desc: 'Daftar staf HR yang diceklis Admin untuk akses login portal.' },
      { name: '7. Pengaturan', desc: 'Bank soal yang bisa diedit, konfigurasi auto-refresh & sinkron sesi.' },
    ];

    tabs.forEach((t, i) => {
      const col = i < 4 ? i : i - 4;
      const row = i < 4 ? 0 : 1;
      const cardW = i < 4 ? 2.86 : 3.88;
      const gap = i < 4 ? 0.26 : 0.29;
      const tx = 0.55 + col * (cardW + gap);
      const ty = 1.55 + row * 1.48;
      addCard(s, tx, ty, cardW, 1.24, C.white, C.navy, row === 0 ? C.green : C.orange);
      s.addText(t.name, { x: tx + 0.16, y: ty + 0.18, w: cardW - 0.32, h: 0.3, fontFace: FONT, fontSize: 12, bold: true, color: row === 0 ? C.green : C.orange });
      s.addText(t.desc, { x: tx + 0.16, y: ty + 0.52, w: cardW - 0.32, h: 0.6, fontFace: FONT, fontSize: 9.8, color: C.ink, lineSpacingMultiple: 1.15 });
    });

    // Security & Role Access Bar
    addCard(s, 0.55, 4.65, 12.23, 2.08, C.navy, C.gold);
    s.addText('HAK AKSES & KEAMANAN SISTEM', { x: 0.85, y: 4.86, w: 6.0, h: 0.28, fontFace: FONT, fontSize: 11.5, bold: true, color: C.gold });
    const secCols = [
      { role: 'Admin', items: '• Hubungkan / Putus Google Sheet\n• Ceklis pegawai jadi Staf HR\n• Reset paksa semua sesi\n• Tulis ulang seluruh 7 tab Sheet' },
      { role: 'Staf HR', items: '• Kelola pegawai & import Excel/Link\n• Asesmen, bank soal & karir\n• Kode etik, SP & pemutihan\n• Approval izin & export PDF' },
      { role: 'Approver (Tag)', items: '• Login otomatis via Absen / NIP\n• Khusus menyetujui/menolak\n  Surat Izin & Dinas Luar (✅)\n• Akses Buku Pedoman & Absensi' },
      { role: 'Fitur Pendukung', items: '• Mode Terang & Mode Malam\n• Responsif HP & Desktop\n• Auto-refresh real-time (SSE)\n• Code.gs sudah bulk write cepat' },
    ];
    secCols.forEach((sc, i) => {
      const sx = 0.85 + i * 2.96;
      s.addShape(pptx.ShapeType.rect, { x: sx, y: 5.22, w: 2.74, h: 1.32, fill: { color: C.navyMid }, line: { color: '334155', width: 0.8 } });
      s.addText(sc.role, { x: sx + 0.14, y: 5.3, w: 2.46, h: 0.26, fontFace: FONT, fontSize: 11, bold: true, color: C.gold });
      s.addText(sc.items, { x: sx + 0.14, y: 5.6, w: 2.46, h: 0.86, fontFace: FONT, fontSize: 9.2, color: 'E2E8F0', lineSpacingMultiple: 1.25 });
    });
    s.addNotes('Menjelaskan struktur 7 tab Google Sheet, arsitektur tanpa SQL/Firebase, dan pembagian hak akses.');
  }

  // =========================================================================
  // SLIDE 14: PENUTUP & LANGKAH MULAI
  // =========================================================================
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.14, fill: { color: C.gold }, line: { type: 'none' } });
    s.addShape(pptx.ShapeType.rect, { x: 0, y: H - 0.14, w: W, h: 0.14, fill: { color: C.orange }, line: { type: 'none' } });

    const logoSize = 1.45;
    if (logos.govLogo) {
      s.addImage({ data: logos.govLogo, x: W / 2 - logoSize - 0.3, y: 0.72, w: logoSize, h: logoSize });
    }
    if (logos.imeLogo) {
      s.addImage({ data: logos.imeLogo, x: W / 2 + 0.3, y: 0.72, w: logoSize, h: logoSize });
    }

    s.addText('RINGKASAN & LANGKAH MULAI CEPAT', {
      x: 1.0,
      y: 2.42,
      w: 11.33,
      h: 0.34,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.gold,
      align: 'center',
      charSpacing: 2.5,
    });
    s.addText('Satu Portal Terpadu untuk SDM yang Lebih Rapi,\nObjektif, dan Transparan', {
      x: 1.0,
      y: 2.82,
      w: 11.33,
      h: 1.05,
      fontFace: FONT,
      fontSize: 28,
      bold: true,
      color: C.white,
      align: 'center',
      lineSpacingMultiple: 1.15,
    });

    const quickStart = [
      { step: 'LANGKAH 1', title: 'Hubungkan Google Sheet', desc: 'Salin Code.gs ke Apps Script Sheet Anda, deploy Web App (/exec), lalu tempel 1x di menu Database Google Sheet.' },
      { step: 'LANGKAH 2', title: 'Masukkan Data Pegawai', desc: 'Klik "Import Excel / Link" di menu Pegawai & Kode Etik untuk langsung memasukkan atau memperbarui seluruh pegawai.' },
      { step: 'LANGKAH 3', title: 'Jalankan Operasional', desc: 'Pegawai mulai Absen On/Off Duty & tes DISC wajib; HR/Approver kelola izin Discord, karir, etik & unduh laporan PDF.' },
    ];
    quickStart.forEach((qs, i) => {
      const qx = 0.85 + i * 4.02;
      s.addShape(pptx.ShapeType.rect, { x: qx, y: 4.2, w: 3.6, h: 1.85, fill: { color: C.navyMid }, line: { color: C.gold, width: 1.25 } });
      s.addText(qs.step, { x: qx + 0.2, y: 4.38, w: 3.2, h: 0.26, fontFace: FONT, fontSize: 10, bold: true, color: C.orange });
      s.addText(qs.title, { x: qx + 0.2, y: 4.68, w: 3.2, h: 0.34, fontFace: FONT, fontSize: 14, bold: true, color: C.white });
      s.addText(qs.desc, { x: qx + 0.2, y: 5.08, w: 3.2, h: 0.82, fontFace: FONT, fontSize: 10.5, color: 'CBD5E1', lineSpacingMultiple: 1.2 });
    });

    s.addText('TERIMA KASIH  ·  PEMERINTAH SAN ANDREAS × IME ROLEPLAY', {
      x: 1.0,
      y: 6.42,
      w: 11.33,
      h: 0.35,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.gold,
      align: 'center',
      charSpacing: 2,
    });
    s.addNotes('Penutup dan 3 langkah cepat memulai penggunaan portal SDM San Andreas × IME Roleplay.');
  }

  return pptx;
}
