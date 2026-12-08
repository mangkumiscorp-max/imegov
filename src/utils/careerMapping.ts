import { DEPARTMENTS, DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import {
  CompetencyScores,
  DISCProfileResult,
  DISCScores,
  DivisionFitScore,
  EmployeeRecord,
  PromotionGateCheck,
  PromotionReadiness,
} from '../types/hr';

function computeDISCSimilarity(candidate: DISCScores, ideal: DISCScores): number {
  const dims: (keyof DISCScores)[] = ['D', 'I', 'S', 'C'];
  let weightedDiff = 0;
  let totalWeight = 0;

  dims.forEach((dim) => {
    const weight = ideal[dim] >= 75 ? 1.5 : ideal[dim] >= 55 ? 1.1 : 0.7;
    const diff = Math.abs(candidate[dim] - ideal[dim]);
    weightedDiff += diff * weight;
    totalWeight += weight;
  });

  const avgDiff = weightedDiff / totalWeight;
  return Math.max(25, Math.min(99, Math.round(100 - avgDiff * 1.1)));
}

export function computeCareerRecommendations(
  disc: DISCProfileResult | null,
  competency: CompetencyScores
): DivisionFitScore[] {
  const effectiveDISC: DISCScores = disc?.scores ?? { D: 50, I: 50, S: 50, C: 50 };

  const results: DivisionFitScore[] = DEPARTMENTS.map((dept) => {
    const discFit = computeDISCSimilarity(effectiveDISC, dept.idealDISC);

    // Weight the division's primary competency pillar more strongly
    const primaryScore = competency[dept.primaryPillar] || competency.overall;
    const competencyFit = Math.round(primaryScore * 0.5 + competency.overall * 0.5);

    // 60% DISC Personality & Communication Fit + 40% Competency Score
    const overallFit = disc
      ? Math.round(discFit * 0.6 + competencyFit * 0.4)
      : competencyFit;

    const matchReasons: string[] = [];
    if (disc) {
      if (dept.preferredCodes.includes(disc.profileCode) || dept.preferredCodes.includes(disc.primaryType)) {
        matchReasons.push(`Tipe DISC ${disc.profileCode} selaras dengan karakteristik inti ${dept.shortName}.`);
      } else {
        matchReasons.push(`Skor kesesuaian gaya komunikasi DISC sebesar ${discFit}% terhadap tuntutan ${dept.shortName}.`);
      }
      matchReasons.push(dept.discFitRationale);
    } else {
      matchReasons.push('Belum ada data profil DISC — penilaian sementara menggunakan nilai kompetensi buku pedoman.');
    }

    if (primaryScore >= 75) {
      matchReasons.push(`Penguasaan pilar kompetensi utama (${primaryScore}/100) memenuhi standar operasional divisi.`);
    }

    let developmentGap = 'Memenuhi ambang kelayakan dasar; siap penempatan atau pengayaan SOP lanjutan.';
    if (primaryScore < 70) {
      developmentGap = `Perlu penguatan kompetensi teknis pada pilar utama divisi (skor saat ini ${primaryScore}/100).`;
    } else if (disc && discFit < 68) {
      developmentGap = `Perlu adaptasi gaya komunikasi kerja untuk menyesuaikan dinamika khas ${dept.shortName}.`;
    }

    return {
      department: dept,
      overallFit,
      discFit,
      competencyFit,
      matchReasons,
      developmentGap,
    };
  });

  return results.sort((a, b) => b.overallFit - a.overallFit);
}

export function evaluatePromotionReadiness(employee: EmployeeRecord): PromotionReadiness {
  const currentRank = RANK_MAP[employee.rankId];
  const nextRankId = currentRank.nextRankIds[0] ?? null;
  const nextRank = nextRankId ? RANK_MAP[nextRankId] : null;
  const checks: PromotionGateCheck[] = [];

  if (employee.rankId === 'intern') {
    const minDaysMet = employee.activeDaysInRank >= 7;
    const dutyMet = employee.weeklyDutyHours >= 14;
    const cleanRecord = employee.ethicsDeductionPoints < 90 && employee.activeSP === 'None';
    const fitProperMet =
      employee.fitAndProperStatus === 'Lulus' || employee.fitAndProperStatus === 'Lulus Bersyarat';
    const discMet = employee.discResult !== null;

    checks.push(
      {
        label: 'Masa Aktif Intern',
        passed: minDaysMet,
        currentValue: `${employee.activeDaysInRank} hari`,
        requiredValue: 'Minimal 7 hari',
      },
      {
        label: 'Jam Duty Mingguan',
        passed: dutyMet,
        currentValue: `${employee.weeklyDutyHours.toFixed(1)} jam/mgg`,
        requiredValue: '≥18j (M1) / >16j (M2) / >14j (M3)',
      },
      {
        label: 'Rekam Jejak Kode Etik',
        passed: cleanRecord,
        currentValue: `${employee.ethicsDeductionPoints} poin (${employee.activeSP})`,
        requiredValue: 'Nol pelanggaran berat & bersih',
      },
      {
        label: 'Fit & Proper Test Dasar + SOP ID Card',
        passed: fitProperMet,
        currentValue: employee.fitAndProperStatus,
        requiredValue: 'Lulus / Lulus Bersyarat',
      },
      {
        label: 'Asesmen Kepribadian DISC & Penempatan Divisi',
        passed: discMet,
        currentValue: employee.discResult ? `Selesai (${employee.discResult.profileCode})` : 'Belum Tes',
        requiredValue: 'Profil DISC lengkap',
      }
    );

    const passedCount = checks.filter((c) => c.passed).length;
    const readinessPercentage = Math.round((passedCount / checks.length) * 100);
    const isReady = passedCount === checks.length;

    return {
      currentRank,
      nextRank,
      isReady,
      readinessPercentage,
      gateTitle: 'Pengangkatan Intern → Staff Office & Penempatan Divisi',
      handbookRef: 'BAB V §5.1',
      checks,
      hrActionNote: isReady
        ? `Kandidat memenuhi seluruh syarat BAB V §5.1 untuk diangkat menjadi Staff Office di ${
            employee.recommendedDepartmentId
              ? DEPARTMENT_MAP[employee.recommendedDepartmentId].shortName
              : employee.departmentId
              ? DEPARTMENT_MAP[employee.departmentId].shortName
              : 'Divisi Penempatan'
          }.`
        : employee.weeklyDutyHours < 10 && employee.activeDaysInRank >= 14
        ? 'Peringatan BAB V §5.1: Jam duty di bawah 10 jam pada minggu berjalan perlu ditinjau melalui Rapat Petinggi.'
        : 'Lengkapi indikator yang belum terpenuhi sebelum pengajuan SK pengangkatan pegawai tetap.',
    };
  }

  if (employee.rankId === 'staff_office') {
    const minDaysMet = employee.activeDaysInRank >= 7;
    const ethicsMet = employee.ethicsDeductionPoints < 90 && employee.activeSP !== 'SP2' && employee.activeSP !== 'SP3';
    const fitProperMet =
      employee.fitAndProperStatus === 'Lulus' || employee.fitAndProperStatus === 'Lulus Bersyarat';
    const homMet = employee.homRecommendation === 'Direkomendasikan';

    checks.push(
      {
        label: 'Masa Aktif Staff Office',
        passed: minDaysMet,
        currentValue: `${employee.activeDaysInRank} hari`,
        requiredValue: 'Minimal 7–14 hari aktif',
      },
      {
        label: 'Batas Poin Pelanggaran Etika',
        passed: ethicsMet,
        currentValue: `${employee.ethicsDeductionPoints} poin`,
        requiredValue: '< 90 poin & tanpa pelanggaran berat',
      },
      {
        label: 'Fit & Proper Test Struktur + Divisi Saat Ini',
        passed: fitProperMet,
        currentValue: employee.fitAndProperStatus,
        requiredValue: 'Lulus',
      },
      {
        label: 'Surat Rekomendasi Head of Ministry (HOM)',
        passed: homMet,
        currentValue: employee.homRecommendation,
        requiredValue: 'Direkomendasikan',
      }
    );

    const passedCount = checks.filter((c) => c.passed).length;
    const readinessPercentage = Math.round((passedCount / checks.length) * 100);
    const isReady = passedCount === checks.length;

    return {
      currentRank,
      nextRank,
      isReady,
      readinessPercentage,
      gateTitle: 'Promosi Staff Office → Senior Staff',
      handbookRef: 'BAB V §5.2',
      checks,
      hrActionNote: isReady
        ? 'Memenuhi seluruh kriteria BAB V §5.2 dan memiliki Surat Rekomendasi HOM untuk pelantikan Senior Staff.'
        : 'Pastikan hasil Fit & Proper Test dan Surat Rekomendasi HOM telah terverifikasi.',
    };
  }

  if (employee.rankId === 'senior_staff') {
    const ethicsMet = employee.ethicsDeductionPoints < 90 && employee.activeSP !== 'SP2' && employee.activeSP !== 'SP3';
    const competencyMet = employee.competencyScores.overall >= 75;
    const prokerMet = employee.prokerPresented;
    const homMet = employee.homRecommendation === 'Direkomendasikan';

    checks.push(
      {
        label: 'Rekam Jejak Etika & Disiplin',
        passed: ethicsMet,
        currentValue: `${employee.ethicsDeductionPoints} poin`,
        requiredValue: '< 90 poin & nol pelanggaran berat',
      },
      {
        label: 'Penguasaan SOP, Struktur & Regulasi',
        passed: competencyMet,
        currentValue: `${employee.competencyScores.overall}/100`,
        requiredValue: 'Minimal 75/100',
      },
      {
        label: 'Presentasi Program Kerja (Proker)',
        passed: prokerMet,
        currentValue: employee.prokerPresented ? 'Sudah Presentasi' : 'Belum Presentasi',
        requiredValue: 'Presentasi di hadapan staf divisi',
      },
      {
        label: 'Rekomendasi Tertulis HOM',
        passed: homMet,
        currentValue: employee.homRecommendation,
        requiredValue: 'Lolos tanpa syarat / direkomendasikan',
      }
    );

    const passedCount = checks.filter((c) => c.passed).length;
    const readinessPercentage = Math.round((passedCount / checks.length) * 100);
    const isReady = passedCount === checks.length;

    return {
      currentRank,
      nextRank,
      isReady,
      readinessPercentage,
      gateTitle: 'Promosi Senior Staff → Chief Executive / Jabatan Strategis',
      handbookRef: 'BAB V §5.3',
      checks,
      hrActionNote: isReady
        ? 'Siap diangkat sebagai Chief Executive (termasuk otorisasi akses Brankas & Catatan Loker Hitam).'
        : employee.homRecommendation === 'Revisi Proker'
        ? 'Catatan HOM: Kandidat lulus bersyarat namun perlu revisi Program Kerja sebelum pelantikan.'
        : 'Jadwalkan Presentasi Proker bersama Head of Ministry dan seluruh staf divisi.',
    };
  }

  // Leadership / Executive roles
  const ethicsMet = employee.ethicsDeductionPoints < 90;
  const dutyMet = employee.weeklyDutyHours >= 14;
  const compMet = employee.competencyScores.overall >= 80;

  checks.push(
    {
      label: 'Integritas & Kode Etik Pejabat',
      passed: ethicsMet,
      currentValue: `${employee.ethicsDeductionPoints} poin`,
      requiredValue: '< 90 poin',
    },
    {
      label: 'Komitmen Duty Kepemimpinan',
      passed: dutyMet,
      currentValue: `${employee.weeklyDutyHours.toFixed(1)} jam/mgg`,
      requiredValue: '≥ 14 jam/minggu',
    },
    {
      label: 'Indeks Kompetensi Kepemimpinan',
      passed: compMet,
      currentValue: `${employee.competencyScores.overall}/100`,
      requiredValue: 'Minimal 80/100',
    }
  );

  const passedCount = checks.filter((c) => c.passed).length;
  const readinessPercentage = Math.round((passedCount / checks.length) * 100);
  const isReady = nextRank !== null && passedCount === checks.length;

  return {
    currentRank,
    nextRank,
    isReady,
    readinessPercentage,
    gateTitle: nextRank
      ? `Jalur Eksekutif: ${currentRank.title} → ${nextRank.title}`
      : `Puncak Hierarki: ${currentRank.title}`,
    handbookRef: 'BAB II §2.2 & BAB V',
    checks,
    hrActionNote: nextRank
      ? isReady
        ? `Rekam jejak kepemimpinan memenuhi syarat pertimbangan promosi menuju ${nextRank.title}.`
        : 'Pertahankan jam duty dan capaian kompetensi strategis sebelum evaluasi Executive Secretary / Inspector General.'
      : 'Berada pada jabatan puncak struktural sesuai Buku Pedoman Pemerintah San Andreas.',
  };
}
