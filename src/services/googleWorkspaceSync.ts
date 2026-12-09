import { SavedAssessmentSession } from '../components/AssessmentView';
import { DEPARTMENTS, RANKS } from '../data/handbookData';
import {
  AttendanceMethod,
  AttendanceRecord,
  DepartmentId,
  DISCDimension,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HOMRecommendationStatus,
  HrAccountCredential,
  RankId,
  SPStatus,
} from '../types/hr';

export const SPREADSHEET_TITLE = 'Database SDM & Absensi — Pemerintah San Andreas';
export const TAB_PEGAWAI = 'Pegawai';
export const TAB_ABSENSI = 'Absensi_Harian';
export const TAB_ASESMEN = 'Asesmen_DISC';
export const TAB_AKUN_HR = 'Akun_HR';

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

const VALID_RANKS = new Set<string>(RANKS.map((r) => r.id));
const VALID_DEPTS = new Set<string>(DEPARTMENTS.map((d) => d.id));
const VALID_SP = new Set<string>(['None', 'SP1', 'SP2', 'SP3']);
const VALID_FIT = new Set<string>(['Belum Tes', 'Lulus', 'Lulus Bersyarat', 'Tidak Lulus']);
const VALID_HOM = new Set<string>(['Belum Ada', 'Direkomendasikan', 'Revisi Proker']);

async function workspaceFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Google API Error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // ignore
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function getSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetInfo> {
  const data = await workspaceFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets?: Array<{ properties?: { title?: string; sheetId?: number } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(title,sheetId)`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    spreadsheetTitle: data.properties?.title || SPREADSHEET_TITLE,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheetTitles: (data.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };
}

export async function findExistingHrSpreadsheet(
  accessToken: string
): Promise<SpreadsheetInfo | null> {
  const q = encodeURIComponent(
    `name='${SPREADSHEET_TITLE.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
  );
  const res = await workspaceFetch<{
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
  }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    accessToken
  );

  const file = res.files?.[0];
  if (!file) return null;
  return getSpreadsheetMetadata(file.id, accessToken);
}

export function extractSpreadsheetIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,128})/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{15,128}$/.test(trimmed)) return trimmed;
  return null;
}

export async function createHrSpreadsheet(accessToken: string): Promise<SpreadsheetInfo> {
  const created = await workspaceFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: SPREADSHEET_TITLE,
      },
      sheets: [
        { properties: { title: TAB_PEGAWAI, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: TAB_ABSENSI, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: TAB_ASESMEN, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: TAB_AKUN_HR, gridProperties: { frozenRowCount: 1 } } },
      ],
    }),
  });

  const info: SpreadsheetInfo = {
    spreadsheetId: created.spreadsheetId,
    spreadsheetTitle: created.properties?.title || SPREADSHEET_TITLE,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheetTitles: (created.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      info.spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `${TAB_PEGAWAI}!A1`, values: [PEGAWAI_HEADERS] },
          { range: `${TAB_ABSENSI}!A1`, values: [ABSENSI_HEADERS] },
          { range: `${TAB_ASESMEN}!A1`, values: [ASESMEN_HEADERS] },
          { range: `${TAB_AKUN_HR}!A1`, values: [AKUN_HR_HEADERS] },
        ],
      }),
    }
  );

  return info;
}

export async function ensureRequiredTabs(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetInfo> {
  const info = await getSpreadsheetMetadata(spreadsheetId, accessToken);
  const missingTabs = [TAB_PEGAWAI, TAB_ABSENSI, TAB_ASESMEN, TAB_AKUN_HR].filter(
    (tab) => !info.sheetTitles.includes(tab)
  );

  if (missingTabs.length > 0) {
    await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({
            addSheet: {
              properties: {
                title,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          })),
        }),
      }
    );
    return getSpreadsheetMetadata(spreadsheetId, accessToken);
  }

  return info;
}

export function employeeToSheetRow(emp: EmployeeRecord): (string | number)[] {
  return [
    emp.id,
    emp.nip,
    emp.fullName,
    emp.rankId,
    emp.departmentId ?? '',
    emp.joinDate,
    emp.activeDaysInRank,
    Number(emp.weeklyDutyHours.toFixed(2)),
    emp.ethicsDeductionPoints,
    emp.activeSP,
    emp.fitAndProperStatus,
    emp.prokerPresented ? 'YA' : 'TIDAK',
    emp.homRecommendation,
    emp.discResult?.profileCode ?? '',
    emp.competencyScores.overall,
    emp.recommendedDepartmentId ?? '',
    emp.notes,
    new Date().toISOString(),
  ];
}

export function attendanceToSheetRow(log: AttendanceRecord): (string | number)[] {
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
    Number(log.durationHours.toFixed(2)),
    log.status === 'on_duty' ? 'SEDANG BERTUGAS' : 'SELESAI',
    log.tapMethod,
    log.rawTapSummary,
  ];
}

export function assessmentToSheetRow(a: SavedAssessmentSession): (string | number)[] {
  return [
    a.id,
    a.employeeId,
    a.nip,
    a.employeeName,
    a.discResult.profileCode,
    a.discResult.archetypeTitle,
    a.discResult.scores.D,
    a.discResult.scores.I,
    a.discResult.scores.S,
    a.discResult.scores.C,
    a.competencyScores.pemahaman_dasar,
    a.competencyScores.sop_pelayanan,
    a.competencyScores.etika_disiplin,
    a.competencyScores.pengetahuan_divisi,
    a.competencyScores.overall,
    a.recommendedDepartmentId ?? '',
    a.discResult.summary,
  ];
}

export function hrAccountToSheetRow(acc: HrAccountCredential): (string | number)[] {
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

export async function syncAllDataToSpreadsheet(
  spreadsheetId: string,
  accessToken: string,
  payload: {
    employees: EmployeeRecord[];
    attendanceLogs: AttendanceRecord[];
    assessments: SavedAssessmentSession[];
    hrAccounts: HrAccountCredential[];
  }
): Promise<{ info: SpreadsheetInfo; syncedAt: string }> {
  const info = await ensureRequiredTabs(spreadsheetId, accessToken);

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [
          `${TAB_PEGAWAI}!A1:R2000`,
          `${TAB_ABSENSI}!A1:M2000`,
          `${TAB_ASESMEN}!A1:Q2000`,
          `${TAB_AKUN_HR}!A1:G500`,
        ],
      }),
    }
  );

  const pegawaiValues = [PEGAWAI_HEADERS, ...payload.employees.map(employeeToSheetRow)];
  const absensiValues = [ABSENSI_HEADERS, ...payload.attendanceLogs.map(attendanceToSheetRow)];
  const asesmenValues = [ASESMEN_HEADERS, ...payload.assessments.map(assessmentToSheetRow)];
  const akunValues = [AKUN_HR_HEADERS, ...payload.hrAccounts.map(hrAccountToSheetRow)];

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `${TAB_PEGAWAI}!A1`, values: pegawaiValues },
          { range: `${TAB_ABSENSI}!A1`, values: absensiValues },
          { range: `${TAB_ASESMEN}!A1`, values: asesmenValues },
          { range: `${TAB_AKUN_HR}!A1`, values: akunValues },
        ],
      }),
    }
  );

  return {
    info,
    syncedAt: new Date().toISOString(),
  };
}

export async function pullSpreadsheetLiveData(
  spreadsheetId: string,
  accessToken: string
): Promise<LiveSheetSnapshot> {
  const info = await getSpreadsheetMetadata(spreadsheetId, accessToken);

  const requestedRanges: string[] = [];
  if (info.sheetTitles.includes(TAB_PEGAWAI)) requestedRanges.push(`${TAB_PEGAWAI}!A1:R1000`);
  if (info.sheetTitles.includes(TAB_ABSENSI)) requestedRanges.push(`${TAB_ABSENSI}!A1:M1000`);
  if (info.sheetTitles.includes(TAB_ASESMEN)) requestedRanges.push(`${TAB_ASESMEN}!A1:Q1000`);
  if (info.sheetTitles.includes(TAB_AKUN_HR)) requestedRanges.push(`${TAB_AKUN_HR}!A1:G500`);

  if (requestedRanges.length === 0) {
    return {
      info,
      pegawaiRows: [],
      absensiRows: [],
      asesmenRows: [],
      akunRows: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  const rangesQuery = requestedRanges
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');

  const res = await workspaceFetch<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${rangesQuery}`,
    accessToken
  );

  const vr = res.valueRanges ?? [];
  const getByPrefix = (prefix: string) =>
    vr.find((v) => (v.range ?? '').startsWith(prefix))?.values ?? [];

  return {
    info,
    pegawaiRows: getByPrefix(TAB_PEGAWAI),
    absensiRows: getByPrefix(TAB_ABSENSI),
    asesmenRows: getByPrefix(TAB_ASESMEN),
    akunRows: getByPrefix(TAB_AKUN_HR),
    fetchedAt: new Date().toISOString(),
  };
}

export function parseHrAccountsFromSheetRows(
  akunRows: string[][],
  ownerUid: string
): HrAccountCredential[] {
  if (akunRows.length <= 1) return [];
  const parsed: HrAccountCredential[] = [];
  for (let i = 1; i < akunRows.length; i++) {
    const row = akunRows[i] ?? [];
    const id = (row[0] ?? '').trim();
    const username = (row[1] ?? '').trim();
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
  return parsed;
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

    const daysVal = Number(row[6]);
    if (!Number.isNaN(daysVal) && daysVal >= 0 && daysVal <= 5000 && daysVal !== existing.activeDaysInRank) {
      updatedFields.activeDaysInRank = Math.round(daysVal);
      changedLabels.push(`Masa Aktif: ${existing.activeDaysInRank} → ${Math.round(daysVal)}`);
    }

    const dutyVal = Number(row[7]);
    if (
      !Number.isNaN(dutyVal) &&
      dutyVal >= 0 &&
      dutyVal <= 168 &&
      Math.abs(dutyVal - existing.weeklyDutyHours) > 0.01
    ) {
      updatedFields.weeklyDutyHours = Number(dutyVal.toFixed(2));
      changedLabels.push(`Jam Duty: ${existing.weeklyDutyHours} → ${Number(dutyVal.toFixed(2))}`);
    }

    const ethicsVal = Number(row[8]);
    if (
      !Number.isNaN(ethicsVal) &&
      ethicsVal >= 0 &&
      ethicsVal <= 500 &&
      ethicsVal !== existing.ethicsDeductionPoints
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

export function parsePegawaiRowsToEmployees(
  pegawaiRows: string[][],
  ownerUid: string,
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

    const daysNum = Number(row[6]);
    const activeDaysInRank =
      !Number.isNaN(daysNum) && daysNum >= 0 && daysNum <= 5000 ? Math.round(daysNum) : 0;

    const dutyNum = Number(row[7]);
    const weeklyDutyHours =
      !Number.isNaN(dutyNum) && dutyNum >= 0 && dutyNum <= 168
        ? Number(dutyNum.toFixed(2))
        : 0;

    const ethicsNum = Number(row[8]);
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

    const overallNum = Number(row[14]);
    const overall =
      !Number.isNaN(overallNum) && overallNum >= 0 && overallNum <= 100
        ? Math.round(overallNum)
        : 0;

    const recDeptRaw = (row[15] ?? '').trim();
    const recommendedDepartmentId: DepartmentId | null = VALID_DEPTS.has(recDeptRaw)
      ? (recDeptRaw as DepartmentId)
      : null;

    const notes = (row[16] ?? '').slice(0, 1000);

    imported.push({
      id: empId,
      nip,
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
      discResult: null,
      competencyScores: {
        pemahaman_dasar: overall,
        sop_pelayanan: overall,
        etika_disiplin: overall,
        pengetahuan_divisi: overall,
        overall,
      },
      recommendedDepartmentId,
      infractionHistory: [],
      notes,
      ...(syncKey ? { syncKey } : {}),
      ownerUid,
    });
  }

  return imported;
}

const VALID_METHODS = new Set<string>(['copy_paste', 'camera', 'upload', 'manual_hr']);

export function parseAbsensiRowsToAttendance(
  absensiRows: string[][],
  ownerUid: string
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
    const durNum = Number(row[9]);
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
  return parsed;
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
    const dScore = Number(row[6]) || 0;
    const iScore = Number(row[7]) || 0;
    const sScore = Number(row[8]) || 0;
    const cScore = Number(row[9]) || 0;
    const pemahaman_dasar = Number(row[10]) || 0;
    const sop_pelayanan = Number(row[11]) || 0;
    const etika_disiplin = Number(row[12]) || 0;
    const pengetahuan_divisi = Number(row[13]) || 0;
    const overall = Number(row[14]) || 0;
    const recDeptRaw = (row[15] ?? '').trim();
    const recommendedDepartmentId: DepartmentId | null = VALID_DEPTS.has(recDeptRaw)
      ? (recDeptRaw as DepartmentId)
      : null;
    const summary = (row[16] ?? '').trim();

    if (!id || !nip || !employeeName) continue;

    const scores = { D: dScore, I: iScore, S: sScore, C: cScore };
    const dims = (['D', 'I', 'S', 'C'] as DISCDimension[]).sort(
      (a, b) => scores[b] - scores[a]
    );
    const primaryType = dims[0];
    const secondaryType = dims[1];

    const discResult: DISCProfileResult = {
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
      competencyScores: {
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

