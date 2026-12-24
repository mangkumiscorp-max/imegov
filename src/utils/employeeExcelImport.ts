import * as XLSX from 'xlsx';
import { DEPARTMENTS, DEPARTMENT_MAP, RANKS, RANK_MAP } from '../data/handbookData';
import type { DepartmentId, EmployeeRecord, RankId } from '../types/hr';
import { makeUniqueId } from './portalAuth';

export interface ParsedEmployeeImportRow {
  rowKey: string;
  rowNumber: number;
  selected: boolean;
  mode: 'create' | 'update';
  matchedEmployeeId: string | null;
  matchedEmployee: EmployeeRecord | null;
  matchReason: 'name' | 'citizen_id' | 'nip' | null;

  rawNip: string;
  rawCitizenId: string;
  rawFullName: string;
  rawRank: string;
  rawDivision: string;
  rawStatus: string;

  nip: string;
  citizenId: string;
  fullName: string;
  rankId: RankId;
  departmentId: DepartmentId | null;
  employmentStatus: 'AKTIF' | 'NON AKTIF';

  rankMatched: boolean;
  rankNote: string | null;
  deptMatched: boolean;
  deptNote: string | null;
  isVacant: boolean;
}

export interface ParsedImportSummary {
  rows: ParsedEmployeeImportRow[];
  sheetName: string;
  detectedHeaders: string[];
  totalRows: number;
  warnings: string[];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeNameForMatch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^gov\s*[-–—:]\s*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeNip(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
}

export function sanitizeCitizenId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
}

function isPlaceholderNip(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  return !clean || clean === '-' || clean === 'X' || clean === 'XX' || clean === 'XXX' || clean === 'N/A';
}

function isPlaceholderCitizenId(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  return !clean || clean === '-' || clean === 'X' || clean === 'XX' || clean === 'XXX' || clean === 'N/A';
}

function resolveDepartment(rawDivision: string): {
  departmentId: DepartmentId | null;
  matched: boolean;
  note: string | null;
} {
  const cleaned = normalizeText(rawDivision);
  const lower = cleaned.toLowerCase();

  if (!cleaned || lower === '-' || lower === 'general' || lower === 'umum' || lower === 'none' || lower === 'kosong' || lower === 'n/a') {
    return {
      departmentId: null,
      matched: true,
      note: lower === 'general' ? 'Excel: "General" → Tanpa Divisi' : null,
    };
  }

  // Exact id / name / shortName matches
  const direct = DEPARTMENTS.find(
    (d) =>
      d.id.toLowerCase() === lower ||
      d.name.toLowerCase() === lower ||
      d.shortName.toLowerCase() === lower ||
      d.plateCode.toLowerCase() === lower
  );
  if (direct) {
    return { departmentId: direct.id, matched: true, note: null };
  }

  // Known aliases from real government roster CSV / Excel sheets
  if (
    lower.includes('government personnel') ||
    lower.includes('human resource') ||
    lower.includes('kepegawaian') ||
    lower === 'hr' ||
    lower.includes('gov-hr')
  ) {
    return { departmentId: 'human_resources', matched: true, note: null };
  }
  if (
    lower.includes('social') ||
    lower.includes('community affair') ||
    lower.includes('sosial') ||
    lower.includes('gov-sa')
  ) {
    return { departmentId: 'social_affair', matched: true, note: null };
  }
  if (
    lower.includes('finance') ||
    lower.includes('keuangan') ||
    lower.includes('ekonomi') ||
    lower.includes('gov-fn')
  ) {
    return { departmentId: 'finance', matched: true, note: null };
  }
  if (
    lower.includes('public safety') ||
    lower.includes('keamanan') ||
    lower === 'dps' ||
    lower.includes('gov-ps')
  ) {
    return { departmentId: 'public_safety', matched: true, note: null };
  }
  if (
    lower.includes('civil affair') ||
    lower.includes('urusan sipil') ||
    lower.includes('kependudukan') ||
    lower === 'dca' ||
    lower.includes('gov-ca')
  ) {
    return { departmentId: 'civil_affairs', matched: true, note: null };
  }
  if (
    lower.includes('health service') ||
    lower.includes('kesehatan') ||
    lower.includes('gov-hs')
  ) {
    return { departmentId: 'health_service', matched: true, note: null };
  }
  if (lower.includes('executive secretary') || lower.includes('sekretariat eksekutif') || lower.includes('gov-es')) {
    return { departmentId: 'executive_secretary', matched: true, note: null };
  }
  if (
    lower === 'san andreas government' ||
    lower === 'pemerintah san andreas' ||
    lower === 'government' ||
    lower === 'pemerintah'
  ) {
    return {
      departmentId: 'executive_secretary',
      matched: true,
      note: `Excel: "${cleaned}" → Executive Secretary`,
    };
  }

  return {
    departmentId: null,
    matched: false,
    note: `Divisi "${cleaned}" tidak dikenali — pilih divisi yang sesuai di web.`,
  };
}

function resolveRank(
  rawRank: string,
  resolvedDepartmentId: DepartmentId | null
): {
  rankId: RankId;
  matched: boolean;
  note: string | null;
} {
  const cleaned = normalizeText(rawRank);
  const lower = cleaned.toLowerCase();

  if (!cleaned || lower === '-') {
    return {
      rankId: 'intern',
      matched: false,
      note: 'Jabatan kosong di Excel — default ke Intern, mohon periksa.',
    };
  }

  // Exact id / title match
  const direct = RANKS.find(
    (r) => r.id.toLowerCase() === lower || r.title.toLowerCase() === lower
  );
  if (direct) {
    return { rankId: direct.id, matched: true, note: null };
  }

  // Alias map (check deputy before non-deputy!)
  if (lower.includes('deputy inspectorate general') || lower.includes('deputy inspector general')) {
    return {
      rankId: 'deputy_inspector_general',
      matched: true,
      note: lower.includes('inspectorate') ? `Excel: "${cleaned}" → Deputy Inspector General` : null,
    };
  }
  if (lower.includes('inspectorate general') || lower === 'inspector general') {
    return {
      rankId: 'inspector_general',
      matched: true,
      note: lower.includes('inspectorate') ? `Excel: "${cleaned}" → Inspector General` : null,
    };
  }
  if (lower.includes('vice president') || lower.includes('wakil presiden')) {
    return { rankId: 'vice_president', matched: true, note: null };
  }
  if (lower === 'president' || lower === 'presiden') {
    return { rankId: 'president', matched: true, note: null };
  }
  if (lower.includes('deputy executive secretary')) {
    return { rankId: 'deputy_executive_secretary', matched: true, note: null };
  }
  if (lower.includes('executive secretary')) {
    return { rankId: 'executive_secretary', matched: true, note: null };
  }
  if (lower.includes('head of oversight') || lower.includes('director of human resources') || lower.includes('director hr')) {
    return {
      rankId: 'director_hr',
      matched: true,
      note: lower.includes('oversight') ? `Excel: "${cleaned}" → Director of Human Resources` : null,
    };
  }
  if (lower.includes('deputy of human resources') || lower.includes('deputy hr')) {
    return { rankId: 'deputy_hr', matched: true, note: null };
  }
  if (lower.includes('deputy head of division') || lower.includes('deputy of ministry') || lower.includes('deputy ministry')) {
    if (resolvedDepartmentId === 'human_resources') {
      return {
        rankId: 'deputy_hr',
        matched: true,
        note: `Excel: "${cleaned}" (HR) → Deputy of Human Resources`,
      };
    }
    return {
      rankId: 'deputy_of_ministry',
      matched: true,
      note: lower.includes('division') ? `Excel: "${cleaned}" → Deputy of Ministry` : null,
    };
  }
  if (lower.includes('head of division') || lower.includes('head of ministry')) {
    return {
      rankId: 'head_of_ministry',
      matched: true,
      note: lower.includes('division') ? `Excel: "${cleaned}" → Head of Ministry` : null,
    };
  }
  if (lower.includes('secretary of division') || lower.includes('secretary department') || lower === 'secretary') {
    return {
      rankId: 'secretary_department',
      matched: true,
      note: lower.includes('division') ? `Excel: "${cleaned}" → Secretary Department` : null,
    };
  }
  if (lower.includes('chief executive')) {
    return { rankId: 'chief_executive', matched: true, note: null };
  }
  if (lower.includes('senior staff')) {
    return { rankId: 'senior_staff', matched: true, note: null };
  }
  if (lower.includes('staff office') || lower === 'staff') {
    return { rankId: 'staff_office', matched: true, note: null };
  }
  if (lower.includes('intern') || lower.includes('magang')) {
    return { rankId: 'intern', matched: true, note: null };
  }

  // Flag unrecognized titles (e.g. Executive Chancelor, Deputy Executive Chancelor, Advisor of Division)
  let fallback: RankId = 'staff_office';
  if (lower.includes('chancelor') || lower.includes('chancellor')) {
    fallback = lower.includes('deputy') ? 'vice_president' : 'president';
  } else if (lower.includes('advisor')) {
    fallback = 'senior_staff';
  }

  return {
    rankId: fallback,
    matched: false,
    note: `Jabatan "${cleaned}" tidak ada di standar web — silakan benarkan lewat dropdown.`,
  };
}

function resolveStatus(rawStatus: string): 'AKTIF' | 'NON AKTIF' {
  const lower = normalizeText(rawStatus).toLowerCase();
  if (
    lower.includes('non') ||
    lower.includes('tidak aktif') ||
    lower.includes('inactive') ||
    lower.includes('resign') ||
    lower.includes('keluar') ||
    lower.includes('cuti panjang')
  ) {
    return 'NON AKTIF';
  }
  return 'AKTIF';
}

function findHeaderColumn(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => normalizeHeader(h));
  for (const cand of candidates) {
    const idx = normalized.findIndex((h) => h === cand);
    if (idx !== -1) return idx;
  }
  for (const cand of candidates) {
    const idx = normalized.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

function matchExistingEmployee(
  fullName: string,
  citizenId: string,
  nip: string,
  existingEmployees: EmployeeRecord[]
): { employee: EmployeeRecord | null; reason: 'name' | 'citizen_id' | 'nip' | null } {
  const cleanName = normalizeNameForMatch(fullName);
  const cleanCid = sanitizeCitizenId(citizenId);
  const cleanNip = sanitizeNip(nip);

  // Skip matching Vacant placeholder rows to real employees
  if (cleanName === 'vacant') {
    return { employee: null, reason: null };
  }

  if (cleanCid && !isPlaceholderCitizenId(cleanCid)) {
    const byCid = existingEmployees.find(
      (e) =>
        (e.citizenId && sanitizeCitizenId(e.citizenId) === cleanCid) ||
        sanitizeNip(e.nip) === cleanCid
    );
    if (byCid) return { employee: byCid, reason: 'citizen_id' };
  }

  if (cleanName.length >= 2) {
    const byName = existingEmployees.find(
      (e) => normalizeNameForMatch(e.fullName) === cleanName
    );
    if (byName) return { employee: byName, reason: 'name' };
  }

  if (cleanNip && !isPlaceholderNip(cleanNip)) {
    const byNip = existingEmployees.find((e) => sanitizeNip(e.nip) === cleanNip);
    if (byNip) return { employee: byNip, reason: 'nip' };
  }

  return { employee: null, reason: null };
}

export function parseEmployeeWorkbook(
  data: ArrayBuffer,
  existingEmployees: EmployeeRecord[]
): ParsedImportSummary {
  const workbook = XLSX.read(data, { type: 'array', raw: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('File Excel/CSV tidak memiliki sheet yang dapat dibaca.');
  }
  const worksheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error('Isi file Excel/CSV kosong.');
  }

  // Locate header row within the first 10 rows
  let headerRowIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const row = (matrix[i] || []).map((cell) => normalizeHeader(cell));
    let score = 0;
    if (row.some((h) => h.includes('nama') || h.includes('name'))) score += 3;
    if (row.some((h) => h.includes('nip'))) score += 3;
    if (row.some((h) => h.includes('citizen') || h === 'cid')) score += 3;
    if (row.some((h) => h.includes('jabatan') || h.includes('rank') || h.includes('posisi'))) score += 2;
    if (row.some((h) => h.includes('divisi') || h.includes('division') || h.includes('department'))) score += 2;
    if (row.some((h) => h.includes('status'))) score += 1;
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((h) => normalizeText(h));
  const colNip = findHeaderColumn(rawHeaders, ['nip', 'nomorinduk', 'noinduk']);
  const colCitizenId = findHeaderColumn(rawHeaders, ['citizenid', 'cid', 'idwarga', 'noktp']);
  const colName = findHeaderColumn(rawHeaders, ['nama', 'namalengkap', 'fullname', 'name', 'pegawai']);
  const colRank = findHeaderColumn(rawHeaders, ['jabatan', 'rank', 'posisi', 'title', 'pangkat']);
  const colDivision = findHeaderColumn(rawHeaders, ['division', 'divisi', 'department', 'departemen', 'kementerian']);
  const colStatus = findHeaderColumn(rawHeaders, ['status', 'statuspegawai', 'keaktifan']);

  const warnings: string[] = [];
  if (colName === -1) {
    throw new Error(
      `Kolom "Nama" tidak ditemukan di baris header (${rawHeaders.filter(Boolean).join(', ') || 'kosong'}). Gunakan kolom: NIP, Citizen ID, Nama, Jabatan, Division, Status.`
    );
  }
  if (colNip === -1) {
    warnings.push('Kolom "NIP" tidak ditemukan — NIP bisa dilengkapi manual di tabel pratinjau.');
  }
  if (colCitizenId === -1) {
    warnings.push('Kolom "Citizen ID" tidak ditemukan — Citizen ID bisa dilengkapi manual atau tetap kosong.');
  }

  const rows: ParsedEmployeeImportRow[] = [];
  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const rawRow = matrix[i] || [];
    const rawNip = colNip !== -1 ? normalizeText(rawRow[colNip]) : '';
    const rawCitizenId = colCitizenId !== -1 ? normalizeText(rawRow[colCitizenId]) : '';
    const rawFullName = colName !== -1 ? normalizeText(rawRow[colName]) : '';
    const rawRank = colRank !== -1 ? normalizeText(rawRow[colRank]) : '';
    const rawDivision = colDivision !== -1 ? normalizeText(rawRow[colDivision]) : '';
    const rawStatus = colStatus !== -1 ? normalizeText(rawRow[colStatus]) : 'AKTIF';

    // Skip fully blank rows
    if (!rawFullName && !rawNip && !rawCitizenId && !rawRank) {
      continue;
    }

    const isVacant =
      rawFullName.toLowerCase() === 'vacant' ||
      rawFullName.toLowerCase() === 'kosong' ||
      (isPlaceholderNip(rawNip) && isPlaceholderCitizenId(rawCitizenId));

    const deptInfo = resolveDepartment(rawDivision);
    const rankInfo = resolveRank(rawRank, deptInfo.departmentId);
    const employmentStatus = resolveStatus(rawStatus);

    const matched = matchExistingEmployee(rawFullName, rawCitizenId, rawNip, existingEmployees);
    const cleanedNip = isPlaceholderNip(rawNip) ? '' : sanitizeNip(rawNip);
    const cleanedCid = isPlaceholderCitizenId(rawCitizenId) ? '' : sanitizeCitizenId(rawCitizenId);

    const finalNip = cleanedNip || (matched.employee ? matched.employee.nip : '');
    const finalCitizenId = cleanedCid || (matched.employee?.citizenId ? matched.employee.citizenId : '');

    // Auto-uncheck vacant & NON AKTIF rows by default so HR reviews them intentionally
    const defaultSelected = !isVacant && employmentStatus === 'AKTIF';

    rows.push({
      rowKey: makeUniqueId(`imp_${i}`),
      rowNumber: i + 1,
      selected: defaultSelected,
      mode: matched.employee ? 'update' : 'create',
      matchedEmployeeId: matched.employee?.id ?? null,
      matchedEmployee: matched.employee,
      matchReason: matched.reason,

      rawNip,
      rawCitizenId,
      rawFullName,
      rawRank,
      rawDivision,
      rawStatus: rawStatus || 'AKTIF',

      nip: finalNip,
      citizenId: finalCitizenId,
      fullName: rawFullName || matched.employee?.fullName || '',
      rankId: rankInfo.rankId,
      departmentId: deptInfo.departmentId,
      employmentStatus,

      rankMatched: rankInfo.matched,
      rankNote: rankInfo.note,
      deptMatched: deptInfo.matched,
      deptNote: deptInfo.note,
      isVacant,
    });
  }

  return {
    rows,
    sheetName,
    detectedHeaders: rawHeaders.filter(Boolean),
    totalRows: rows.length,
    warnings,
  };
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function buildEmployeeRecordsFromImport(
  rows: ParsedEmployeeImportRow[]
): EmployeeRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  return rows
    .filter((r) => r.selected)
    .map((row) => {
      const existing = row.matchedEmployee;
      const nip = sanitizeNip(row.nip);
      const citizenId = sanitizeCitizenId(row.citizenId);
      const fullName = normalizeText(row.fullName).slice(0, 100);

      if (existing) {
        return {
          ...existing,
          nip: nip || existing.nip,
          citizenId: citizenId || existing.citizenId || '',
          fullName: fullName || existing.fullName,
          rankId: row.rankId,
          departmentId: row.departmentId,
          employmentStatus: row.employmentStatus,
        };
      }

      return {
        id: makeUniqueId('emp'),
        nip,
        citizenId,
        fullName,
        rankId: row.rankId,
        departmentId: row.departmentId,
        employmentStatus: row.employmentStatus,
        joinDate: today,
        activeDaysInRank: 0,
        weeklyDutyHours: 0,
        ethicsDeductionPoints: 0,
        activeSP: 'None',
        fitAndProperStatus: 'Belum Tes',
        prokerPresented: false,
        homRecommendation: 'Belum Ada',
        discResult: null,
        competencyScores: {
          pemahaman_dasar: 0,
          sop_pelayanan: 0,
          etika_disiplin: 0,
          pengetahuan_divisi: 0,
          overall: 0,
        },
        recommendedDepartmentId: null,
        infractionHistory: [],
        notes: '',
        ownerUid: 'admin_primary',
      };
    });
}

export function downloadEmployeeExcelTemplate(): void {
  const data = [
    ['NIP', 'Citizen ID', 'Nama', 'Jabatan', 'Division', 'Status'],
    ['100003', 'YQT41ESK', 'Contoh Pegawai Aktif', 'Senior Staff', 'Division of Government Personnel', 'AKTIF'],
    ['J019', 'F5EE002E', 'Contoh Magang', 'Intern', '', 'AKTIF'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 26 },
    { wch: 36 },
    { wch: 12 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Pegawai');
  XLSX.writeFile(wb, 'Template_Import_Pegawai_Gov.xlsx');
}

export function exportEmployeesToExcel(employees: EmployeeRecord[]): void {
  const rows: string[][] = [
    ['NIP', 'Citizen ID', 'Nama', 'Jabatan', 'Division', 'Status', 'Masa Aktif (Hari)', 'Jam Duty Mingguan', 'Poin Etik', 'Status SP'],
  ];
  for (const emp of employees) {
    const rankTitle = RANK_MAP[emp.rankId]?.title ?? emp.rankId;
    const deptName = emp.departmentId ? (DEPARTMENT_MAP[emp.departmentId]?.name ?? emp.departmentId) : '';
    rows.push([
      emp.nip || '',
      emp.citizenId || '',
      emp.fullName || '',
      rankTitle,
      deptName,
      emp.employmentStatus || 'AKTIF',
      String(emp.activeDaysInRank ?? 0),
      String(emp.weeklyDutyHours ?? 0),
      String(emp.ethicsDeductionPoints ?? 0),
      emp.activeSP || 'None',
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 26 },
    { wch: 36 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 10 },
    { wch: 10 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'List_Pegawai');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Data_Pegawai_Gov_${dateStr}.xlsx`);
}
