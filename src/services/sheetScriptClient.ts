import type { SavedAssessmentSession } from '../components/AssessmentView.tsx';
import { COMPETENCY_QUESTIONS, DISC_BLOCKS } from '../data/assessmentQuestions.ts';
import { compareEmployeesByHierarchy, DEPARTMENTS, RANKS } from '../data/handbookData.ts';
import type {
  AssessmentQuestionBank,
  AttendanceMethod,
  AttendanceRecord,
  CompetencyCategory,
  CompetencyQuestion,
  CompetencyScores,
  DepartmentId,
  DISCBlock,
  DISCDimension,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HOMRecommendationStatus,
  HrAccountCredential,
  InfractionItem,
  RankId,
  SPStatus,
} from '../types/hr.ts';

export const SPREADSHEET_TITLE = 'Database SDM & Absensi — Pemerintah San Andreas';
export const TAB_PEGAWAI = 'Pegawai';
export const TAB_ABSENSI = 'Absensi_Harian';
export const TAB_ASESMEN = 'Asesmen_DISC';
export const TAB_AKUN_HR = 'Akun_HR';
export const TAB_PENGATURAN = 'Pengaturan';
export const TAB_SURAT_IZIN = 'Surat_Izin';
export const TAB_DINAS_LUAR = 'Dinas_Luar';
export const TAB_IZIN_DINAS = 'Izin_Dinas_Luar';

export interface SpreadsheetInfo {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

export interface LiveSheetSnapshot {
  info: SpreadsheetInfo;
  pegawaiRows: string[][];
  absensiRows: string[][];
  asesmenRows: string[][];
  akunRows: string[][];
  suratIzinRows?: string[][];
  dinasLuarRows?: string[][];
  izinRows?: string[][];
  settings?: Record<string, string>;
  fetchedAt: string;
}

export const PEGAWAI_HEADERS = [
  'ID Pegawai',
  'NIP',
  'Nama Lengkap',
  'ID Jabatan',
  'ID Divisi',
  'Tanggal Bergabung',
  'Masa Aktif (Hari)',
  'Jam Duty Mingguan',
  'Poin Etik',
  'Status SP',
  'Fit & Proper',
  'Proker (YA/TIDAK)',
  'Rekomendasi HOM',
  'Profil DISC',
  'Skor Kompetensi',
  'Divisi Rekomendasi',
  'Catatan HR',
  'Terakhir Diubah',
  'JSON Tambahan',
];

export const ABSENSI_HEADERS = [
  'ID Log',
  'ID Pegawai',
  'NIP',
  'Nama Lengkap',
  'ID Divisi',
  'ID Jabatan',
  'Tanggal',
  'Jam Masuk (ISO)',
  'Jam Pulang (ISO)',
  'Durasi (Jam)',
  'Status',
  'Metode Tap ID',
  'Ringkasan ID',
];

export const ASESMEN_HEADERS = [
  'ID Asesmen',
  'ID Pegawai',
  'NIP',
  'Nama Lengkap',
  'Profil DISC',
  'Archetype',
  'D',
  'I',
  'S',
  'C',
  'Pemahaman Dasar',
  'SOP Pelayanan',
  'Etika Disiplin',
  'Pengetahuan Divisi',
  'Skor Akhir',
  'Divisi Rekomendasi',
  'Ringkasan',
  'JSON Lengkap',
];

export const AKUN_HR_HEADERS = [
  'ID Akun',
  'Username',
  'Nama Lengkap',
  'Peran (admin/hr)',
  'Hash Password (scrypt)',
  'Status Aktif (YA/TIDAK)',
  'Terakhir Diubah',
];

export const SURAT_IZIN_HEADERS = [
  'ID Pengajuan',
  'Sumber',
  'Nama Pegawai',
  'Jabatan',
  'Tanggal / Periode',
  'Alasan IC',
  'Alasan OOC',
  'Catatan',
  'Akun Discord',
  'Status',
  'Diputuskan Oleh',
  'Waktu Keputusan',
  'Catatan Keputusan',
  'ID Pesan Discord',
  'Waktu Kirim (ISO)',
];

export const DINAS_LUAR_HEADERS = [
  'ID Pengajuan',
  'Sumber',
  'Nama Pegawai',
  'Jabatan',
  'Tanggal / Periode',
  'Tujuan Lokasi',
  'Tujuan Kunjungan',
  'Catatan',
  'Akun Discord',
  'Status',
  'Diputuskan Oleh',
  'Waktu Keputusan',
  'Catatan Keputusan',
  'ID Pesan Discord',
  'Waktu Kirim (ISO)',
];

export const IZIN_DINAS_HEADERS = [
  'ID Pengajuan',
  'Jenis',
  'Sumber',
  'Nama Pegawai',
  'Jabatan',
  'Tanggal / Periode',
  'Alasan IC / Tujuan Kunjungan',
  'Alasan OOC / Tujuan Lokasi',
  'Catatan',
  'Akun Discord',
  'Status',
  'Diputuskan Oleh',
  'Waktu Keputusan',
  'Catatan Keputusan',
  'ID Pesan Discord',
  'Waktu Kirim (ISO)',
];

const VALID_RANKS = new Set<string>(RANKS.map((r) => r.id));
const VALID_DEPTS = new Set<string>(DEPARTMENTS.map((d) => d.id));
const VALID_SP = new Set<string>(['None', 'SP1', 'SP2', 'SP3']);
const VALID_FIT = new Set<string>(['Belum Tes', 'Lulus', 'Lulus Bersyarat', 'Tidak Lulus']);
const VALID_HOM = new Set<string>(['Belum Ada', 'Direkomendasikan', 'Revisi Proker']);
const VALID_METHODS = new Set<string>(['copy_paste', 'camera', 'upload', 'manual_hr']);

function parseLocaleNumber(raw: unknown): number {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return NaN;
  return Number(s);
}

export function validateAppsScriptWebAppUrl(rawInput: string): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
} {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Link Web App Google Apps Script wajib diisi.',
    };
  }
  if (/docs\.google\.com\/spreadsheets/i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      error:
        'Itu adalah link tampilan Google Sheet. Buka Ekstensi → Apps Script di Google Sheet Anda, tempel script, klik Terapkan → Aplikasi Web (Siapa saja / Anyone), lalu tempel link https://script.google.com/macros/s/.../exec di sini.',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Format URL tidak valid. Pastikan diawali https://script.google.com/macros/s/...',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'URL Web App Google Apps Script harus menggunakan HTTPS.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogleScriptHost =
    host === 'script.google.com' || host === 'script.googleusercontent.com';
  if (!isGoogleScriptHost) {
    return {
      valid: false,
      normalizedUrl: '',
      error:
        'URL harus berasal dari script.google.com (Deployment Web App Google Apps Script).',
    };
  }
  if (host === 'script.google.com' && !parsed.pathname.includes('/macros/')) {
    return {
      valid: false,
      normalizedUrl: '',
      error:
        'Gunakan URL Deployment Web App (/macros/s/.../exec), bukan URL editor Apps Script (/home/projects/...).',
    };
  }
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
  };
}

export function employeeToSheetRow(emp: EmployeeRecord): string[] {
  const hasExistingAssessment =
    Boolean(emp.discResult) || emp.fitAndProperStatus !== 'Belum Tes';
  const normalizedCompletedCount =
    typeof emp.assessmentCompletedCount === 'number' && emp.assessmentCompletedCount >= 0
      ? Math.max(Math.round(emp.assessmentCompletedCount), hasExistingAssessment ? 1 : 0)
      : hasExistingAssessment
      ? 1
      : 0;
  const extraJson = JSON.stringify({
    citizenId: (emp.citizenId || '').trim().toUpperCase().slice(0, 32),
    employmentStatus: emp.employmentStatus || 'AKTIF',
    discResult: emp.discResult ?? null,
    competencyScores: emp.competencyScores ?? null,
    infractionHistory: Array.isArray(emp.infractionHistory) ? emp.infractionHistory : [],
    assessmentCompletedCount: normalizedCompletedCount,
    assessmentRetakeAllowed: Boolean(emp.assessmentRetakeAllowed),
    lastAssessmentAt: emp.lastAssessmentAt ?? null,
  });
  return [
    emp.id,
    emp.nip,
    emp.fullName,
    emp.rankId,
    emp.departmentId ?? '',
    emp.joinDate,
    String(emp.activeDaysInRank),
    Number(emp.weeklyDutyHours || 0).toFixed(2),
    String(emp.ethicsDeductionPoints),
    emp.activeSP,
    emp.fitAndProperStatus,
    emp.prokerPresented ? 'YA' : 'TIDAK',
    emp.homRecommendation,
    emp.discResult?.profileCode ?? '',
    String(emp.competencyScores?.overall ?? 0),
    emp.recommendedDepartmentId ?? '',
    emp.notes ?? '',
    new Date().toISOString(),
    extraJson,
  ];
}

export function attendanceToSheetRow(log: AttendanceRecord): string[] {
  return [
    log.id,
    log.employeeId,
    log.nip,
    log.employeeName,
    log.departmentId ?? '',
    log.rankId,
    log.date,
    log.clockInIso,
    log.clockOutIso ?? '',
    Number(log.durationHours || 0).toFixed(2),
    log.status === 'on_duty' ? 'SEDANG BERTUGAS' : 'SELESAI',
    log.tapMethod,
    log.rawTapSummary,
  ];
}

export function assessmentToSheetRow(a: SavedAssessmentSession): string[] {
  const fullJson = JSON.stringify({
    discResult: a.discResult,
    competencyScores: a.competencyScores,
  });
  return [
    a.id,
    a.employeeId,
    a.nip,
    a.employeeName,
    a.discResult.profileCode,
    a.discResult.archetypeTitle,
    String(a.discResult.scores.D),
    String(a.discResult.scores.I),
    String(a.discResult.scores.S),
    String(a.discResult.scores.C),
    String(a.competencyScores.pemahaman_dasar),
    String(a.competencyScores.sop_pelayanan),
    String(a.competencyScores.etika_disiplin),
    String(a.competencyScores.pengetahuan_divisi),
    String(a.competencyScores.overall),
    a.recommendedDepartmentId ?? '',
    a.discResult.summary,
    fullJson,
  ];
}

export function hrAccountToSheetRow(acc: HrAccountCredential): string[] {
  return [
    acc.id,
    acc.username,
    acc.displayName,
    acc.role,
    acc.passwordHash,
    acc.active ? 'YA' : 'TIDAK',
    new Date().toISOString(),
  ];
}

export function parseHrAccountsFromSheetRows(
  akunRows: string[][],
  ownerUid = 'admin_primary'
): HrAccountCredential[] {
  if (akunRows.length <= 1) return [];
  const parsed: HrAccountCredential[] = [];
  for (let i = 1; i < akunRows.length; i++) {
    const row = akunRows[i] ?? [];
    const id = (row[0] ?? '').trim();
    const username = (row[1] ?? '').trim().toLowerCase();
    const displayName = (row[2] ?? '').trim();
    const roleRaw = (row[3] ?? '').trim().toLowerCase();
    const passwordHash = (row[4] ?? '').trim();
    const activeRaw = (row[5] ?? 'YA').trim().toUpperCase();

    if (
      id &&
      username.length >= 2 &&
      displayName.length >= 2 &&
      (roleRaw === 'admin' || roleRaw === 'hr') &&
      passwordHash.startsWith('scrypt$')
    ) {
      parsed.push({
        id,
        username,
        displayName,
        role: roleRaw,
        passwordHash,
        active: activeRaw !== 'TIDAK' && activeRaw !== 'FALSE',
        ownerUid,
      });
    }
  }
  return parsed.sort((a, b) => a.username.localeCompare(b.username));
}

export interface SheetEmployeeDiff {
  employee: EmployeeRecord;
  updatedFields: Partial<EmployeeRecord>;
  changedLabels: string[];
}

export function diffPegawaiRowsWithEmployees(
  pegawaiRows: string[][],
  employees: EmployeeRecord[]
): SheetEmployeeDiff[] {
  if (pegawaiRows.length <= 1) return [];

  const empById = new Map(employees.map((e) => [e.id, e]));
  const empByNip = new Map(employees.map((e) => [e.nip.toUpperCase(), e]));
  const diffs: SheetEmployeeDiff[] = [];

  for (let i = 1; i < pegawaiRows.length; i++) {
    const row = pegawaiRows[i] ?? [];
    const rowId = (row[0] ?? '').trim();
    const rowNip = (row[1] ?? '').trim().toUpperCase();
    const existing = empById.get(rowId) ?? empByNip.get(rowNip);
    if (!existing) continue;

    const updatedFields: Partial<EmployeeRecord> = {};
    const changedLabels: string[] = [];

    const nameVal = (row[2] ?? '').trim();
    if (nameVal.length >= 2 && nameVal.length <= 100 && nameVal !== existing.fullName) {
      updatedFields.fullName = nameVal;
      changedLabels.push(`Nama: ${existing.fullName} → ${nameVal}`);
    }

    const rankVal = (row[3] ?? '').trim();
    if (VALID_RANKS.has(rankVal) && rankVal !== existing.rankId) {
      updatedFields.rankId = rankVal as RankId;
      changedLabels.push(`Jabatan: ${existing.rankId} → ${rankVal}`);
    }

    const deptVal = (row[4] ?? '').trim();
    if (deptVal === '' && existing.departmentId !== null) {
      updatedFields.departmentId = null;
      changedLabels.push(`Divisi: ${existing.departmentId} → Kosong`);
    } else if (VALID_DEPTS.has(deptVal) && deptVal !== existing.departmentId) {
      updatedFields.departmentId = deptVal as DepartmentId;
      changedLabels.push(`Divisi: ${existing.departmentId ?? 'Kosong'} → ${deptVal}`);
    }

    const daysVal = parseLocaleNumber(row[6]);
    if (!Number.isNaN(daysVal) && daysVal >= 0 && daysVal <= 5000 && Math.round(daysVal) !== existing.activeDaysInRank) {
      updatedFields.activeDaysInRank = Math.round(daysVal);
      changedLabels.push(`Masa Aktif: ${existing.activeDaysInRank} → ${Math.round(daysVal)}`);
    }

    const dutyVal = parseLocaleNumber(row[7]);
    if (
      !Number.isNaN(dutyVal) &&
      dutyVal >= 0 &&
      dutyVal <= 168 &&
      Math.abs(dutyVal - existing.weeklyDutyHours) > 0.01
    ) {
      updatedFields.weeklyDutyHours = Number(dutyVal.toFixed(2));
      changedLabels.push(`Jam Duty: ${existing.weeklyDutyHours} → ${Number(dutyVal.toFixed(2))}`);
    }

    const ethicsVal = parseLocaleNumber(row[8]);
    if (
      !Number.isNaN(ethicsVal) &&
      ethicsVal >= 0 &&
      ethicsVal <= 500 &&
      Math.round(ethicsVal) !== existing.ethicsDeductionPoints
    ) {
      updatedFields.ethicsDeductionPoints = Math.round(ethicsVal);
      changedLabels.push(`Poin Etik: ${existing.ethicsDeductionPoints} → ${Math.round(ethicsVal)}`);
    }

    const spVal = (row[9] ?? '').trim();
    if (VALID_SP.has(spVal) && spVal !== existing.activeSP) {
      updatedFields.activeSP = spVal as SPStatus;
      changedLabels.push(`SP: ${existing.activeSP} → ${spVal}`);
    }

    const fitVal = (row[10] ?? '').trim();
    if (VALID_FIT.has(fitVal) && fitVal !== existing.fitAndProperStatus) {
      updatedFields.fitAndProperStatus = fitVal as FitAndProperStatus;
      changedLabels.push(`Fit & Proper: ${existing.fitAndProperStatus} → ${fitVal}`);
    }

    const prokerRaw = (row[11] ?? '').trim().toUpperCase();
    if (prokerRaw === 'YA' || prokerRaw === 'TRUE' || prokerRaw === 'TIDAK' || prokerRaw === 'FALSE') {
      const prokerBool = prokerRaw === 'YA' || prokerRaw === 'TRUE';
      if (prokerBool !== existing.prokerPresented) {
        updatedFields.prokerPresented = prokerBool;
        changedLabels.push(`Proker: ${existing.prokerPresented ? 'YA' : 'TIDAK'} → ${prokerBool ? 'YA' : 'TIDAK'}`);
      }
    }

    const homVal = (row[12] ?? '').trim();
    if (VALID_HOM.has(homVal) && homVal !== existing.homRecommendation) {
      updatedFields.homRecommendation = homVal as HOMRecommendationStatus;
      changedLabels.push(`HOM: ${existing.homRecommendation} → ${homVal}`);
    }

    const notesVal = (row[16] ?? '').slice(0, 1000);
    if (row[16] !== undefined && notesVal !== existing.notes) {
      updatedFields.notes = notesVal;
      changedLabels.push('Catatan HR diperbarui');
    }

    if (changedLabels.length > 0) {
      diffs.push({
        employee: existing,
        updatedFields,
        changedLabels,
      });
    }
  }

  return diffs;
}

function buildFallbackDisc(profileCodeRaw: string): DISCProfileResult | null {
  const code = profileCodeRaw.trim().toUpperCase();
  if (!code) return null;
  const first = code[0];
  const primaryType: DISCDimension =
    first === 'D' || first === 'I' || first === 'S' || first === 'C' ? first : 'D';
  const second = code[1];
  const secondaryType: DISCDimension | null =
    second === 'D' || second === 'I' || second === 'S' || second === 'C' ? second : null;
  const scores = {
    D: primaryType === 'D' ? 80 : secondaryType === 'D' ? 60 : 35,
    I: primaryType === 'I' ? 80 : secondaryType === 'I' ? 60 : 35,
    S: primaryType === 'S' ? 80 : secondaryType === 'S' ? 60 : 35,
    C: primaryType === 'C' ? 80 : secondaryType === 'C' ? 60 : 35,
  };
  return {
    scores,
    adaptedScores: scores,
    naturalScores: scores,
    primaryType,
    secondaryType,
    profileCode: code,
    archetypeTitle: `Profil ${code}`,
    summary: `Profil DISC ${code}`,
    communicationStyle: '',
    idealEnvironment: '',
    stressBehavior: '',
    strengths: [],
    developmentAreas: [],
    supervisionTips: [],
  };
}

export function parsePegawaiRowsToEmployees(
  pegawaiRows: string[][],
  ownerUid = 'admin_primary',
  syncKey?: string
): EmployeeRecord[] {
  if (pegawaiRows.length <= 1) return [];
  const imported: EmployeeRecord[] = [];
  const seenNips = new Set<string>();

  for (let i = 1; i < pegawaiRows.length; i++) {
    const row = pegawaiRows[i] ?? [];
    const rawId = (row[0] ?? '').trim();
    const nip = (row[1] ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const fullName = (row[2] ?? '').trim().slice(0, 100);
    if (nip.length < 3 || nip.length > 32 || fullName.length < 2 || seenNips.has(nip)) {
      continue;
    }
    seenNips.add(nip);

    const empId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawId)
      ? rawId
      : `emp_sheet_${nip.replace(/[^A-Z0-9_-]/g, '')}_${i}`;

    const rankRaw = (row[3] ?? '').trim();
    const rankId: RankId = VALID_RANKS.has(rankRaw) ? (rankRaw as RankId) : 'intern';

    const deptRaw = (row[4] ?? '').trim();
    const departmentId: DepartmentId | null = VALID_DEPTS.has(deptRaw)
      ? (deptRaw as DepartmentId)
      : null;

    const joinDateRaw = (row[5] ?? '').trim();
    const joinDate =
      joinDateRaw.length >= 8 && joinDateRaw.length <= 20
        ? joinDateRaw
        : new Date().toISOString().slice(0, 10);

    const daysNum = parseLocaleNumber(row[6]);
    const activeDaysInRank =
      !Number.isNaN(daysNum) && daysNum >= 0 && daysNum <= 5000 ? Math.round(daysNum) : 0;

    const dutyNum = parseLocaleNumber(row[7]);
    const weeklyDutyHours =
      !Number.isNaN(dutyNum) && dutyNum >= 0 && dutyNum <= 168
        ? Number(dutyNum.toFixed(2))
        : 0;

    const ethicsNum = parseLocaleNumber(row[8]);
    const ethicsDeductionPoints =
      !Number.isNaN(ethicsNum) && ethicsNum >= 0 && ethicsNum <= 500
        ? Math.round(ethicsNum)
        : 0;

    const spRaw = (row[9] ?? '').trim();
    const activeSP: SPStatus = VALID_SP.has(spRaw) ? (spRaw as SPStatus) : 'None';

    const fitRaw = (row[10] ?? '').trim();
    const fitAndProperStatus: FitAndProperStatus = VALID_FIT.has(fitRaw)
      ? (fitRaw as FitAndProperStatus)
      : 'Belum Tes';

    const prokerRaw = (row[11] ?? '').trim().toUpperCase();
    const prokerPresented = prokerRaw === 'YA' || prokerRaw === 'TRUE';

    const homRaw = (row[12] ?? '').trim();
    const homRecommendation: HOMRecommendationStatus = VALID_HOM.has(homRaw)
      ? (homRaw as HOMRecommendationStatus)
      : 'Belum Ada';

    const discCodeCol = (row[13] ?? '').trim();

    const overallNum = parseLocaleNumber(row[14]);
    const overall =
      !Number.isNaN(overallNum) && overallNum >= 0 && overallNum <= 100
        ? Math.round(overallNum)
        : 0;

    const recDeptRaw = (row[15] ?? '').trim();
    const recommendedDepartmentId: DepartmentId | null = VALID_DEPTS.has(recDeptRaw)
      ? (recDeptRaw as DepartmentId)
      : null;

    const notes = (row[16] ?? '').slice(0, 1000);

    let extraCitizenId = '';
    let extraEmploymentStatus: 'AKTIF' | 'NON AKTIF' | undefined;
    let extraDisc: DISCProfileResult | null = null;
    let extraComp: CompetencyScores | null = null;
    let extraInfractions: InfractionItem[] = [];
    let extraCompletedCount: number | undefined;
    let extraRetakeAllowed = false;
    let extraLastAssessmentAt: string | null = null;
    const extraRaw = (row[18] ?? '').trim();
    if (extraRaw.startsWith('{')) {
      try {
        const parsedExtra = JSON.parse(extraRaw) as {
          citizenId?: string;
          employmentStatus?: 'AKTIF' | 'NON AKTIF';
          discResult?: DISCProfileResult | null;
          competencyScores?: CompetencyScores | null;
          infractionHistory?: InfractionItem[];
          assessmentCompletedCount?: number;
          assessmentRetakeAllowed?: boolean;
          lastAssessmentAt?: string | null;
        };
        if (typeof parsedExtra.citizenId === 'string') {
          extraCitizenId = parsedExtra.citizenId
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9-]/g, '')
            .slice(0, 32);
        }
        if (
          parsedExtra.employmentStatus === 'AKTIF' ||
          parsedExtra.employmentStatus === 'NON AKTIF'
        ) {
          extraEmploymentStatus = parsedExtra.employmentStatus;
        }
        if (parsedExtra.discResult && typeof parsedExtra.discResult === 'object') {
          extraDisc = parsedExtra.discResult;
        }
        if (parsedExtra.competencyScores && typeof parsedExtra.competencyScores === 'object') {
          extraComp = parsedExtra.competencyScores;
        }
        if (Array.isArray(parsedExtra.infractionHistory)) {
          extraInfractions = parsedExtra.infractionHistory;
        }
        if (
          typeof parsedExtra.assessmentCompletedCount === 'number' &&
          Number.isFinite(parsedExtra.assessmentCompletedCount) &&
          parsedExtra.assessmentCompletedCount >= 0
        ) {
          extraCompletedCount = Math.round(parsedExtra.assessmentCompletedCount);
        }
        if (typeof parsedExtra.assessmentRetakeAllowed === 'boolean') {
          extraRetakeAllowed = parsedExtra.assessmentRetakeAllowed;
        }
        if (typeof parsedExtra.lastAssessmentAt === 'string' && parsedExtra.lastAssessmentAt.trim()) {
          extraLastAssessmentAt = parsedExtra.lastAssessmentAt.trim();
        }
      } catch {
        // ignore invalid extra JSON
      }
    }

    const resolvedDisc = extraDisc ?? buildFallbackDisc(discCodeCol);
    const hasCompletedBefore = Boolean(resolvedDisc) || fitAndProperStatus !== 'Belum Tes';
    const assessmentCompletedCount =
      extraCompletedCount !== undefined
        ? Math.max(extraCompletedCount, hasCompletedBefore ? 1 : 0)
        : hasCompletedBefore
        ? 1
        : 0;

    imported.push({
      id: empId,
      nip,
      citizenId: extraCitizenId,
      employmentStatus: extraEmploymentStatus ?? 'AKTIF',
      fullName,
      rankId,
      departmentId,
      joinDate,
      activeDaysInRank,
      weeklyDutyHours,
      ethicsDeductionPoints,
      activeSP,
      fitAndProperStatus,
      prokerPresented,
      homRecommendation,
      discResult: resolvedDisc,
      competencyScores: extraComp ?? {
        pemahaman_dasar: overall,
        sop_pelayanan: overall,
        etika_disiplin: overall,
        pengetahuan_divisi: overall,
        overall,
      },
      recommendedDepartmentId,
      infractionHistory: extraInfractions,
      notes,
      assessmentCompletedCount,
      assessmentRetakeAllowed: extraRetakeAllowed,
      lastAssessmentAt: extraLastAssessmentAt,
      ...(syncKey ? { syncKey } : {}),
      ownerUid,
    });
  }

  return imported.sort((a, b) => compareEmployeesByHierarchy(a, b, 'division_rank'));
}

export function parseAbsensiRowsToAttendance(
  absensiRows: string[][],
  ownerUid = 'admin_primary'
): AttendanceRecord[] {
  if (absensiRows.length <= 1) return [];
  const parsed: AttendanceRecord[] = [];
  for (let i = 1; i < absensiRows.length; i++) {
    const row = absensiRows[i] ?? [];
    const id = (row[0] ?? '').trim();
    const employeeId = (row[1] ?? '').trim();
    const nip = (row[2] ?? '').trim().toUpperCase();
    const employeeName = (row[3] ?? '').trim();
    const deptRaw = (row[4] ?? '').trim();
    const departmentId: DepartmentId | null = VALID_DEPTS.has(deptRaw)
      ? (deptRaw as DepartmentId)
      : null;
    const rankRaw = (row[5] ?? '').trim();
    const rankId: RankId = VALID_RANKS.has(rankRaw) ? (rankRaw as RankId) : 'intern';
    const date = (row[6] ?? '').trim();
    const clockInIso = (row[7] ?? '').trim();
    const clockOutRaw = (row[8] ?? '').trim();
    const clockOutIso = clockOutRaw ? clockOutRaw : null;
    const durNum = parseLocaleNumber(row[9]);
    const durationHours = !Number.isNaN(durNum) && durNum >= 0 ? Number(durNum.toFixed(2)) : 0;
    const statusRaw = (row[10] ?? '').trim().toUpperCase();
    const status =
      statusRaw === 'SEDANG BERTUGAS' || statusRaw === 'ON_DUTY' ? 'on_duty' : 'completed';
    const methodRaw = (row[11] ?? '').trim();
    const tapMethod: AttendanceMethod = VALID_METHODS.has(methodRaw)
      ? (methodRaw as AttendanceMethod)
      : 'upload';
    const rawTapSummary = (row[12] ?? '').trim();

    if (id && nip && employeeName && clockInIso) {
      parsed.push({
        id,
        employeeId: employeeId || `emp_sheet_${nip}`,
        nip,
        employeeName,
        departmentId,
        rankId,
        date: date || clockInIso.slice(0, 10),
        clockInIso,
        clockOutIso,
        durationHours,
        status,
        tapMethod,
        rawTapSummary,
        ownerUid,
      });
    }
  }
  return parsed.sort((a, b) => b.clockInIso.localeCompare(a.clockInIso));
}

export function parseAsesmenRowsToAssessments(
  asesmenRows: string[][]
): SavedAssessmentSession[] {
  if (asesmenRows.length <= 1) return [];
  const parsed: SavedAssessmentSession[] = [];
  for (let i = 1; i < asesmenRows.length; i++) {
    const row = asesmenRows[i] ?? [];
    const id = (row[0] ?? '').trim();
    const employeeId = (row[1] ?? '').trim();
    const nip = (row[2] ?? '').trim().toUpperCase();
    const employeeName = (row[3] ?? '').trim();
    const profileCode = (row[4] ?? '').trim() || 'D';
    const archetypeTitle = (row[5] ?? '').trim() || 'Profil DISC';
    const dScore = parseLocaleNumber(row[6]) || 0;
    const iScore = parseLocaleNumber(row[7]) || 0;
    const sScore = parseLocaleNumber(row[8]) || 0;
    const cScore = parseLocaleNumber(row[9]) || 0;
    const pemahaman_dasar = parseLocaleNumber(row[10]) || 0;
    const sop_pelayanan = parseLocaleNumber(row[11]) || 0;
    const etika_disiplin = parseLocaleNumber(row[12]) || 0;
    const pengetahuan_divisi = parseLocaleNumber(row[13]) || 0;
    const overall = parseLocaleNumber(row[14]) || 0;
    const recDeptRaw = (row[15] ?? '').trim();
    const recommendedDepartmentId: DepartmentId | null = VALID_DEPTS.has(recDeptRaw)
      ? (recDeptRaw as DepartmentId)
      : null;
    const summary = (row[16] ?? '').trim();

    if (!id || !nip || !employeeName) continue;

    let extraDisc: DISCProfileResult | null = null;
    let extraComp: CompetencyScores | null = null;
    const extraRaw = (row[17] ?? '').trim();
    if (extraRaw.startsWith('{')) {
      try {
        const parsedExtra = JSON.parse(extraRaw) as {
          discResult?: DISCProfileResult;
          competencyScores?: CompetencyScores;
        };
        if (parsedExtra.discResult) extraDisc = parsedExtra.discResult;
        if (parsedExtra.competencyScores) extraComp = parsedExtra.competencyScores;
      } catch {
        // ignore
      }
    }

    const scores = { D: dScore, I: iScore, S: sScore, C: cScore };
    const dims = (['D', 'I', 'S', 'C'] as DISCDimension[]).sort(
      (a, b) => scores[b] - scores[a]
    );
    const primaryType = dims[0];
    const secondaryType = dims[1];

    const discResult: DISCProfileResult = extraDisc ?? {
      scores,
      adaptedScores: scores,
      naturalScores: scores,
      primaryType,
      secondaryType,
      profileCode,
      archetypeTitle,
      summary: summary || `Profil DISC ${profileCode} (${archetypeTitle})`,
      communicationStyle: '',
      idealEnvironment: '',
      stressBehavior: '',
      strengths: [],
      developmentAreas: [],
      supervisionTips: [],
    };

    parsed.push({
      id,
      employeeId: employeeId || `emp_sheet_${nip}`,
      employeeName,
      nip,
      discResult,
      competencyScores: extraComp ?? {
        pemahaman_dasar,
        sop_pelayanan,
        etika_disiplin,
        pengetahuan_divisi,
        overall,
      },
      recommendedDepartmentId,
    });
  }
  return parsed;
}

const VALID_COMP_CATEGORIES = new Set<string>([
  'pemahaman_dasar',
  'sop_pelayanan',
  'etika_disiplin',
  'pengetahuan_divisi',
]);

const VALID_TARGET_STAGES = new Set<string>([
  'Onboarding / Intern',
  'Staff Office → Senior Staff',
  'Semua Jenjang',
]);

const VALID_DISC_DIMS: DISCDimension[] = ['D', 'I', 'S', 'C'];

export function sanitizeCompetencyQuestions(raw: unknown): CompetencyQuestion[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: CompetencyQuestion[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<CompetencyQuestion> | null;
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof item.id === 'string' ? item.id.trim().slice(0, 64) : '';
    const id = rawId && !seenIds.has(rawId) ? rawId : `q_custom_${Date.now()}_${i}`;
    seenIds.add(id);

    const category: CompetencyCategory = VALID_COMP_CATEGORIES.has(String(item.category || ''))
      ? (item.category as CompetencyCategory)
      : 'pemahaman_dasar';

    const targetStage: CompetencyQuestion['targetStage'] = VALID_TARGET_STAGES.has(
      String(item.targetStage || '')
    )
      ? (item.targetStage as CompetencyQuestion['targetStage'])
      : 'Semua Jenjang';

    const question = typeof item.question === 'string' ? item.question.trim().slice(0, 600) : '';
    const options = Array.isArray(item.options)
      ? item.options.slice(0, 4).map((o) => String(o ?? '').trim().slice(0, 260))
      : [];
    while (options.length < 4) {
      options.push('');
    }

    if (question.length < 5 || options.some((o) => o.length === 0)) {
      continue;
    }

    const correctIdxNum = Number(item.correctIndex);
    const correctIndex =
      Number.isInteger(correctIdxNum) && correctIdxNum >= 0 && correctIdxNum <= 3
        ? correctIdxNum
        : 0;

    const handbookRef =
      typeof item.handbookRef === 'string' && item.handbookRef.trim()
        ? item.handbookRef.trim().slice(0, 140)
        : 'Buku Pedoman Pemerintah';
    const explanation =
      typeof item.explanation === 'string' && item.explanation.trim()
        ? item.explanation.trim().slice(0, 600)
        : 'Sesuai standar evaluasi HR Pemerintah San Andreas.';

    cleaned.push({
      id,
      category,
      targetStage,
      question,
      options,
      correctIndex,
      handbookRef,
      explanation,
    });
  }
  return cleaned;
}

export function sanitizeDiscBlocks(raw: unknown): DISCBlock[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: DISCBlock[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const block = raw[i] as Partial<DISCBlock> | null;
    if (!block || typeof block !== 'object') continue;
    const rawId = typeof block.id === 'string' ? block.id.trim().slice(0, 64) : '';
    const id = rawId && !seenIds.has(rawId) ? rawId : `disc_custom_${Date.now()}_${i}`;
    seenIds.add(id);

    const context = typeof block.context === 'string' ? block.context.trim().slice(0, 220) : '';
    if (context.length < 3 || !Array.isArray(block.items)) continue;

    const byDim = new Map<DISCDimension, string>();
    for (const it of block.items) {
      if (!it || typeof it !== 'object') continue;
      const dim = String(it.dimension || '').toUpperCase() as DISCDimension;
      const statement = typeof it.statement === 'string' ? it.statement.trim().slice(0, 240) : '';
      if (VALID_DISC_DIMS.includes(dim) && statement.length >= 3 && !byDim.has(dim)) {
        byDim.set(dim, statement);
      }
    }

    if (byDim.size !== 4) continue;

    cleaned.push({
      id,
      context,
      items: VALID_DISC_DIMS.map((dim) => ({
        dimension: dim,
        statement: byDim.get(dim)!,
      })),
    });
  }
  return cleaned;
}

export function getDefaultQuestionBank(): AssessmentQuestionBank {
  return {
    competencyQuestions: COMPETENCY_QUESTIONS,
    discBlocks: DISC_BLOCKS,
    updatedAt: null,
  };
}

export function parseQuestionBankFromSettings(
  settings?: Record<string, string>
): AssessmentQuestionBank {
  const defaults = getDefaultQuestionBank();
  if (!settings || typeof settings !== 'object') {
    return defaults;
  }

  let competencyQuestions = defaults.competencyQuestions;
  let discBlocks = defaults.discBlocks;

  if (settings.custom_competency_questions) {
    try {
      const parsed = JSON.parse(settings.custom_competency_questions);
      const valid = sanitizeCompetencyQuestions(parsed);
      if (valid.length > 0) {
        competencyQuestions = valid;
      }
    } catch {
      // fall back to default questions
    }
  }

  if (settings.custom_disc_blocks) {
    try {
      const parsed = JSON.parse(settings.custom_disc_blocks);
      const valid = sanitizeDiscBlocks(parsed);
      if (valid.length > 0) {
        discBlocks = valid;
      }
    } catch {
      // fall back to default DISC blocks
    }
  }

  return {
    competencyQuestions,
    discBlocks,
    updatedAt: settings.question_bank_updated_at || null,
  };
}

