import { asc, desc, eq, notInArray } from 'drizzle-orm';
import type { SavedAssessmentSession } from '../components/AssessmentView.tsx';
import type {
  AttendanceMethod,
  AttendanceRecord,
  CompetencyScores,
  DepartmentId,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HOMRecommendationStatus,
  HrAccountCredential,
  InfractionItem,
  PortalUserRole,
  RankId,
  SPStatus,
  WorkspaceSheetConfig,
} from '../types/hr.ts';
import { db } from './index.ts';
import {
  assessments,
  attendanceLogs,
  employees,
  hrAccounts,
  portalSettings,
  workspaceConfigs,
} from './schema.ts';

export class DomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function mapEmployeeRow(row: typeof employees.$inferSelect): EmployeeRecord {
  return {
    id: row.id,
    nip: row.nip,
    fullName: row.fullName,
    rankId: row.rankId as RankId,
    departmentId: (row.departmentId as DepartmentId | null) ?? null,
    joinDate: row.joinDate,
    activeDaysInRank: row.activeDaysInRank,
    weeklyDutyHours: row.weeklyDutyHours,
    ethicsDeductionPoints: row.ethicsDeductionPoints,
    activeSP: row.activeSP as SPStatus,
    fitAndProperStatus: row.fitAndProperStatus as FitAndProperStatus,
    prokerPresented: row.prokerPresented,
    homRecommendation: row.homRecommendation as HOMRecommendationStatus,
    discResult: row.discResult ?? null,
    competencyScores: row.competencyScores,
    recommendedDepartmentId: (row.recommendedDepartmentId as DepartmentId | null) ?? null,
    infractionHistory: Array.isArray(row.infractionHistory) ? row.infractionHistory : [],
    notes: row.notes,
    ownerUid: row.ownerUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAttendanceRow(row: typeof attendanceLogs.$inferSelect): AttendanceRecord {
  return {
    id: row.id,
    employeeId: row.employeeId,
    nip: row.nip,
    employeeName: row.employeeName,
    departmentId: (row.departmentId as DepartmentId | null) ?? null,
    rankId: row.rankId as RankId,
    date: row.date,
    clockInIso: row.clockInIso,
    clockOutIso: row.clockOutIso ?? null,
    durationHours: row.durationHours,
    status: row.status as 'on_duty' | 'completed',
    tapMethod: row.tapMethod as AttendanceMethod,
    rawTapSummary: row.rawTapSummary,
    ownerUid: row.ownerUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAssessmentRow(row: typeof assessments.$inferSelect): SavedAssessmentSession {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    nip: row.nip,
    discResult: row.discResult,
    competencyScores: row.competencyScores,
    recommendedDepartmentId: (row.recommendedDepartmentId as DepartmentId | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapHrAccountRow(row: typeof hrAccounts.$inferSelect): HrAccountCredential {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role as PortalUserRole,
    passwordHash: row.passwordHash,
    active: row.active,
    ownerUid: row.ownerUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapWorkspaceConfigRow(row: typeof workspaceConfigs.$inferSelect): WorkspaceSheetConfig {
  return {
    id: row.id,
    spreadsheetId: row.spreadsheetId,
    spreadsheetTitle: row.spreadsheetTitle,
    spreadsheetUrl: row.spreadsheetUrl,
    autoPullEnabled: row.autoPullEnabled,
    lastSyncedAt: row.lastSyncedAt,
    ownerUid: row.ownerUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getPublicTerminalSnapshot() {
  try {
    const [empRows, attRows] = await Promise.all([
      db.select().from(employees).orderBy(asc(employees.fullName)),
      db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.clockInIso)).limit(500),
    ]);
    return {
      employees: empRows.map((e) => ({
        id: e.id,
        nip: e.nip,
        fullName: e.fullName,
        rankId: e.rankId,
        departmentId: e.departmentId ?? null,
        weeklyDutyHours: e.weeklyDutyHours,
        ownerUid: e.ownerUid,
      })),
      attendanceLogs: attRows.map(mapAttendanceRow),
    };
  } catch (error) {
    console.error('Database query failed in getPublicTerminalSnapshot:', error);
    throw new Error('Gagal memuat data absensi dari database.', { cause: error });
  }
}

export async function getWorkspaceSnapshot() {
  try {
    const [empRows, attRows, assessRows] = await Promise.all([
      db.select().from(employees).orderBy(asc(employees.fullName)),
      db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.clockInIso)).limit(1000),
      db.select().from(assessments).orderBy(desc(assessments.createdAt)).limit(500),
    ]);
    return {
      employees: empRows.map(mapEmployeeRow),
      attendanceLogs: attRows.map(mapAttendanceRow),
      assessments: assessRows.map(mapAssessmentRow),
    };
  } catch (error) {
    console.error('Database query failed in getWorkspaceSnapshot:', error);
    throw new Error('Gagal memuat data SDM dari database.', { cause: error });
  }
}

export async function createEmployeeRecord(emp: EmployeeRecord): Promise<EmployeeRecord> {
  try {
    const [inserted] = await db
      .insert(employees)
      .values({
        id: emp.id,
        nip: emp.nip.trim().toUpperCase().slice(0, 32),
        fullName: emp.fullName.trim().slice(0, 100),
        rankId: emp.rankId,
        departmentId: emp.departmentId ?? null,
        joinDate: emp.joinDate,
        activeDaysInRank: Math.min(5000, Math.max(0, Math.round(Number(emp.activeDaysInRank) || 0))),
        weeklyDutyHours: Math.min(168, Math.max(0, Number((Number(emp.weeklyDutyHours) || 0).toFixed(2)))),
        ethicsDeductionPoints: Math.min(500, Math.max(0, Math.round(Number(emp.ethicsDeductionPoints) || 0))),
        activeSP: emp.activeSP,
        fitAndProperStatus: emp.fitAndProperStatus,
        prokerPresented: Boolean(emp.prokerPresented),
        homRecommendation: emp.homRecommendation,
        discResult: emp.discResult ?? null,
        competencyScores: emp.competencyScores,
        recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
        infractionHistory: Array.isArray(emp.infractionHistory) ? emp.infractionHistory.slice(0, 50) : [],
        notes: (emp.notes || '').slice(0, 1000),
        ownerUid: emp.ownerUid,
      })
      .returning();
    return mapEmployeeRow(inserted);
  } catch (error) {
    console.error('Database query failed in createEmployeeRecord:', error);
    const pgCode = (error as { code?: string })?.code;
    if (pgCode === '23505') {
      throw new DomainError(409, `NIP / Citizen ID "${emp.nip}" sudah terdaftar di database.`);
    }
    throw new Error('Gagal menyimpan pegawai ke database.', { cause: error });
  }
}

export async function updateEmployeeRecord(emp: EmployeeRecord): Promise<EmployeeRecord> {
  try {
    const [updated] = await db
      .update(employees)
      .set({
        fullName: emp.fullName.trim().slice(0, 100),
        rankId: emp.rankId,
        departmentId: emp.departmentId ?? null,
        activeDaysInRank: Math.min(5000, Math.max(0, Math.round(Number(emp.activeDaysInRank) || 0))),
        weeklyDutyHours: Math.min(168, Math.max(0, Number((Number(emp.weeklyDutyHours) || 0).toFixed(2)))),
        ethicsDeductionPoints: Math.min(500, Math.max(0, Math.round(Number(emp.ethicsDeductionPoints) || 0))),
        activeSP: emp.activeSP,
        fitAndProperStatus: emp.fitAndProperStatus,
        prokerPresented: Boolean(emp.prokerPresented),
        homRecommendation: emp.homRecommendation,
        discResult: emp.discResult ?? null,
        competencyScores: emp.competencyScores,
        recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
        infractionHistory: Array.isArray(emp.infractionHistory) ? emp.infractionHistory.slice(0, 50) : [],
        notes: (emp.notes || '').slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(eq(employees.id, emp.id))
      .returning();

    if (!updated) {
      throw new DomainError(404, 'Pegawai tidak ditemukan.');
    }
    return mapEmployeeRow(updated);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in updateEmployeeRecord:', error);
    throw new Error('Gagal memperbarui data pegawai di database.', { cause: error });
  }
}

export async function deleteEmployeeRecord(employeeId: string): Promise<void> {
  try {
    await db.delete(employees).where(eq(employees.id, employeeId));
  } catch (error) {
    console.error('Database query failed in deleteEmployeeRecord:', error);
    throw new Error('Gagal menghapus pegawai dari database.', { cause: error });
  }
}

export async function batchImportEmployees(list: EmployeeRecord[]): Promise<number> {
  if (list.length === 0) return 0;
  try {
    await db.transaction(async (tx) => {
      for (const emp of list) {
        await tx
          .insert(employees)
          .values({
            id: emp.id,
            nip: emp.nip.trim().toUpperCase().slice(0, 32),
            fullName: emp.fullName.trim().slice(0, 100),
            rankId: emp.rankId,
            departmentId: emp.departmentId ?? null,
            joinDate: emp.joinDate,
            activeDaysInRank: emp.activeDaysInRank,
            weeklyDutyHours: emp.weeklyDutyHours,
            ethicsDeductionPoints: emp.ethicsDeductionPoints,
            activeSP: emp.activeSP,
            fitAndProperStatus: emp.fitAndProperStatus,
            prokerPresented: emp.prokerPresented,
            homRecommendation: emp.homRecommendation,
            discResult: emp.discResult ?? null,
            competencyScores: emp.competencyScores,
            recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
            infractionHistory: (emp.infractionHistory ?? []) as InfractionItem[],
            notes: emp.notes ?? '',
            ownerUid: emp.ownerUid,
          })
          .onConflictDoNothing();
      }
    });
    return list.length;
  } catch (error) {
    console.error('Database query failed in batchImportEmployees:', error);
    throw new Error('Gagal mengimpor pegawai ke database.', { cause: error });
  }
}

export async function applySheetEmployeeFieldUpdates(
  updates: Array<{ id: string; fields: Partial<EmployeeRecord> }>
): Promise<void> {
  if (updates.length === 0) return;
  try {
    await db.transaction(async (tx) => {
      for (const item of updates) {
        const patch: Partial<typeof employees.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (item.fields.fullName !== undefined) patch.fullName = item.fields.fullName;
        if (item.fields.rankId !== undefined) patch.rankId = item.fields.rankId;
        if (item.fields.departmentId !== undefined) patch.departmentId = item.fields.departmentId;
        if (item.fields.activeDaysInRank !== undefined) patch.activeDaysInRank = item.fields.activeDaysInRank;
        if (item.fields.weeklyDutyHours !== undefined) patch.weeklyDutyHours = item.fields.weeklyDutyHours;
        if (item.fields.ethicsDeductionPoints !== undefined) patch.ethicsDeductionPoints = item.fields.ethicsDeductionPoints;
        if (item.fields.activeSP !== undefined) patch.activeSP = item.fields.activeSP;
        if (item.fields.fitAndProperStatus !== undefined) patch.fitAndProperStatus = item.fields.fitAndProperStatus;
        if (item.fields.prokerPresented !== undefined) patch.prokerPresented = item.fields.prokerPresented;
        if (item.fields.homRecommendation !== undefined) patch.homRecommendation = item.fields.homRecommendation;
        if (item.fields.notes !== undefined) patch.notes = item.fields.notes;
        await tx.update(employees).set(patch).where(eq(employees.id, item.id));
      }
    });
  } catch (error) {
    console.error('Database query failed in applySheetEmployeeFieldUpdates:', error);
    throw new Error('Gagal menerapkan pembaruan dari Google Sheets ke database.', { cause: error });
  }
}

export async function saveAssessmentTransactional(params: {
  mode: 'existing' | 'new';
  employeeId: string;
  assessmentId: string;
  newEmployee?: {
    fullName: string;
    nip: string;
    departmentId: DepartmentId | null;
    joinDate: string;
  };
  discResult: DISCProfileResult;
  competencyScores: CompetencyScores;
  recommendedDepartmentId: DepartmentId | null;
  passedStatus: FitAndProperStatus;
  ownerUid: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      let targetName = '';
      let targetNip = '';

      if (params.mode === 'new' && params.newEmployee) {
        targetName = params.newEmployee.fullName.trim().slice(0, 100);
        targetNip = params.newEmployee.nip.trim().toUpperCase().slice(0, 32);
        await tx.insert(employees).values({
          id: params.employeeId,
          nip: targetNip,
          fullName: targetName,
          rankId: 'intern',
          departmentId: params.newEmployee.departmentId ?? null,
          joinDate: params.newEmployee.joinDate,
          activeDaysInRank: 1,
          weeklyDutyHours: 0,
          ethicsDeductionPoints: 0,
          activeSP: 'None',
          fitAndProperStatus: params.passedStatus,
          prokerPresented: false,
          homRecommendation: 'Belum Ada',
          discResult: params.discResult,
          competencyScores: params.competencyScores,
          recommendedDepartmentId: params.recommendedDepartmentId ?? null,
          infractionHistory: [],
          notes: `Hasil asesmen awal DISC (${params.discResult.profileCode}) & uji pedoman.`,
          ownerUid: params.ownerUid,
        });
      } else {
        const [existing] = await tx
          .select()
          .from(employees)
          .where(eq(employees.id, params.employeeId))
          .limit(1);
        if (!existing) {
          throw new DomainError(404, 'Pegawai target asesmen tidak ditemukan.');
        }
        targetName = existing.fullName;
        targetNip = existing.nip;
        await tx
          .update(employees)
          .set({
            discResult: params.discResult,
            competencyScores: params.competencyScores,
            recommendedDepartmentId: params.recommendedDepartmentId ?? null,
            fitAndProperStatus: params.passedStatus,
            updatedAt: new Date(),
          })
          .where(eq(employees.id, params.employeeId));
      }

      const [createdAssess] = await tx
        .insert(assessments)
        .values({
          id: params.assessmentId,
          employeeId: params.employeeId,
          employeeName: targetName,
          nip: targetNip,
          discResult: params.discResult,
          competencyScores: params.competencyScores,
          recommendedDepartmentId: params.recommendedDepartmentId ?? null,
          ownerUid: params.ownerUid,
        })
        .returning();

      return mapAssessmentRow(createdAssess);
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in saveAssessmentTransactional:', error);
    const pgCode = (error as { code?: string })?.code;
    if (pgCode === '23505') {
      throw new DomainError(409, 'NIP pegawai sudah terdaftar di database.');
    }
    throw new Error('Gagal menyimpan hasil asesmen ke database.', { cause: error });
  }
}

export async function clockInTransactional(params: {
  logId: string;
  employeeId: string;
  tapMethod: AttendanceMethod;
  rawTapSummary: string;
  dateStr: string;
  clockInIso: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [emp] = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, params.employeeId))
        .limit(1);
      if (!emp) {
        throw new DomainError(
          404,
          'Pegawai belum terdaftar di basis data resmi Pemerintah San Andreas.'
        );
      }

      const activeLogs = await tx
        .select()
        .from(attendanceLogs)
        .where(eq(attendanceLogs.employeeId, params.employeeId));
      if (activeLogs.some((l) => l.status === 'on_duty')) {
        throw new DomainError(
          409,
          `${emp.fullName} saat ini masih berstatus Sedang Bertugas.`
        );
      }

      const [inserted] = await tx
        .insert(attendanceLogs)
        .values({
          id: params.logId,
          employeeId: emp.id,
          nip: emp.nip,
          employeeName: emp.fullName,
          departmentId: emp.departmentId ?? null,
          rankId: emp.rankId,
          date: params.dateStr,
          clockInIso: params.clockInIso,
          clockOutIso: null,
          durationHours: 0,
          status: 'on_duty',
          tapMethod: params.tapMethod,
          rawTapSummary: params.rawTapSummary.slice(0, 220),
          ownerUid: emp.ownerUid,
        })
        .returning();

      return mapAttendanceRow(inserted);
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in clockInTransactional:', error);
    throw new Error('Gagal mencatat Absen Masuk ke database.', { cause: error });
  }
}

export async function clockOutTransactional(params: {
  employeeId: string;
  logId?: string;
  clockOutIso: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [emp] = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, params.employeeId))
        .limit(1);
      if (!emp) {
        throw new DomainError(404, 'Pegawai tidak ditemukan.');
      }

      const empLogs = await tx
        .select()
        .from(attendanceLogs)
        .where(eq(attendanceLogs.employeeId, params.employeeId))
        .orderBy(desc(attendanceLogs.clockInIso));

      const activeLog = params.logId
        ? empLogs.find((l) => l.id === params.logId && l.status === 'on_duty')
        : empLogs.find((l) => l.status === 'on_duty');

      if (!activeLog) {
        throw new DomainError(409, `${emp.fullName} belum melakukan Absen Masuk.`);
      }

      const startMs = new Date(activeLog.clockInIso).getTime();
      const endMs = new Date(params.clockOutIso).getTime();
      const elapsedHours =
        Number.isNaN(startMs) || Number.isNaN(endMs)
          ? 0.05
          : Math.max(0.01, Math.min(48, Number(((endMs - startMs) / 3600000).toFixed(2))));

      const nextWeeklyHours = Math.min(
        168,
        Number(((emp.weeklyDutyHours || 0) + elapsedHours).toFixed(2))
      );

      const [updatedLog] = await tx
        .update(attendanceLogs)
        .set({
          clockOutIso: params.clockOutIso,
          durationHours: elapsedHours,
          status: 'completed',
          updatedAt: new Date(),
        })
        .where(eq(attendanceLogs.id, activeLog.id))
        .returning();

      await tx
        .update(employees)
        .set({
          weeklyDutyHours: nextWeeklyHours,
          updatedAt: new Date(),
        })
        .where(eq(employees.id, emp.id));

      return {
        log: mapAttendanceRow(updatedLog),
        weeklyDutyHours: nextWeeklyHours,
      };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in clockOutTransactional:', error);
    throw new Error('Gagal mencatat Absen Pulang ke database.', { cause: error });
  }
}

export async function listHrAccounts(): Promise<HrAccountCredential[]> {
  try {
    const rows = await db.select().from(hrAccounts).orderBy(asc(hrAccounts.username));
    return rows.map(mapHrAccountRow);
  } catch (error) {
    console.error('Database query failed in listHrAccounts:', error);
    throw new Error('Gagal memuat daftar akun HR.', { cause: error });
  }
}

export async function findHrAccountByUsername(username: string): Promise<HrAccountCredential | null> {
  try {
    const clean = username.trim().toLowerCase();
    const rows = await db
      .select()
      .from(hrAccounts)
      .where(eq(hrAccounts.username, clean))
      .limit(1);
    return rows[0] ? mapHrAccountRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed in findHrAccountByUsername:', error);
    throw new Error('Gagal memeriksa akun pengguna.', { cause: error });
  }
}

export async function upsertHrAccountRecord(account: HrAccountCredential): Promise<HrAccountCredential> {
  try {
    const cleanUsername = account.username.trim().toLowerCase();
    const [saved] = await db
      .insert(hrAccounts)
      .values({
        id: account.id,
        username: cleanUsername,
        displayName: account.displayName.trim(),
        role: account.role,
        passwordHash: account.passwordHash,
        active: account.active,
        ownerUid: account.ownerUid,
      })
      .onConflictDoUpdate({
        target: hrAccounts.id,
        set: {
          username: cleanUsername,
          displayName: account.displayName.trim(),
          role: account.role,
          passwordHash: account.passwordHash,
          active: account.active,
          updatedAt: new Date(),
        },
      })
      .returning();
    return mapHrAccountRow(saved);
  } catch (error) {
    console.error('Database query failed in upsertHrAccountRecord:', error);
    const pgCode = (error as { code?: string })?.code;
    if (pgCode === '23505') {
      throw new DomainError(409, `Username "${account.username}" sudah digunakan.`);
    }
    throw new Error('Gagal menyimpan akun HR.', { cause: error });
  }
}

export async function setHrAccountActiveStatus(id: string, active: boolean): Promise<HrAccountCredential> {
  try {
    const [updated] = await db
      .update(hrAccounts)
      .set({ active, updatedAt: new Date() })
      .where(eq(hrAccounts.id, id))
      .returning();
    if (!updated) {
      throw new DomainError(404, 'Akun HR tidak ditemukan.');
    }
    return mapHrAccountRow(updated);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in setHrAccountActiveStatus:', error);
    throw new Error('Gagal mengubah status akun HR.', { cause: error });
  }
}

export async function deleteHrAccountRecord(id: string): Promise<void> {
  try {
    await db.delete(hrAccounts).where(eq(hrAccounts.id, id));
  } catch (error) {
    console.error('Database query failed in deleteHrAccountRecord:', error);
    throw new Error('Gagal menghapus akun HR.', { cause: error });
  }
}

export async function getWorkspaceConfigRecord(): Promise<WorkspaceSheetConfig | null> {
  try {
    const rows = await db
      .select()
      .from(workspaceConfigs)
      .orderBy(desc(workspaceConfigs.updatedAt))
      .limit(1);
    return rows[0] ? mapWorkspaceConfigRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed in getWorkspaceConfigRecord:', error);
    throw new Error('Gagal memuat konfigurasi Google Drive.', { cause: error });
  }
}

export async function saveWorkspaceConfigRecord(payload: {
  id: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  autoPullEnabled: boolean;
  lastSyncedAt: string;
  ownerUid: string;
}): Promise<WorkspaceSheetConfig> {
  try {
    const [saved] = await db
      .insert(workspaceConfigs)
      .values({
        id: payload.id,
        spreadsheetId: payload.spreadsheetId,
        spreadsheetTitle: payload.spreadsheetTitle,
        spreadsheetUrl: payload.spreadsheetUrl,
        autoPullEnabled: payload.autoPullEnabled,
        lastSyncedAt: payload.lastSyncedAt,
        ownerUid: payload.ownerUid,
      })
      .onConflictDoUpdate({
        target: workspaceConfigs.id,
        set: {
          spreadsheetId: payload.spreadsheetId,
          spreadsheetTitle: payload.spreadsheetTitle,
          spreadsheetUrl: payload.spreadsheetUrl,
          autoPullEnabled: payload.autoPullEnabled,
          lastSyncedAt: payload.lastSyncedAt,
          ownerUid: payload.ownerUid,
          updatedAt: new Date(),
        },
      })
      .returning();
    return mapWorkspaceConfigRow(saved);
  } catch (error) {
    console.error('Database query failed in saveWorkspaceConfigRecord:', error);
    throw new Error('Gagal menyimpan konfigurasi Google Drive.', { cause: error });
  }
}

export async function updateWorkspaceAutoPull(id: string, autoPullEnabled: boolean): Promise<WorkspaceSheetConfig> {
  try {
    const [updated] = await db
      .update(workspaceConfigs)
      .set({ autoPullEnabled, updatedAt: new Date() })
      .where(eq(workspaceConfigs.id, id))
      .returning();
    if (!updated) {
      throw new DomainError(404, 'Konfigurasi Google Drive belum dibuat.');
    }
    return mapWorkspaceConfigRow(updated);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database query failed in updateWorkspaceAutoPull:', error);
    throw new Error('Gagal mengubah mode sinkron otomatis.', { cause: error });
  }
}

export async function getSessionEpoch(): Promise<string> {
  try {
    const rows = await db
      .select()
      .from(portalSettings)
      .where(eq(portalSettings.key, 'session_epoch'))
      .limit(1);
    if (rows[0]?.value) {
      return rows[0].value;
    }
    const initialEpoch = `epoch_${Date.now()}`;
    await db
      .insert(portalSettings)
      .values({ key: 'session_epoch', value: initialEpoch })
      .onConflictDoNothing();
    const after = await db
      .select()
      .from(portalSettings)
      .where(eq(portalSettings.key, 'session_epoch'))
      .limit(1);
    return after[0]?.value || initialEpoch;
  } catch (error) {
    console.error('Database query failed in getSessionEpoch:', error);
    throw new Error('Gagal memeriksa versi sesi aktif.', { cause: error });
  }
}

export async function rotateSessionEpoch(): Promise<string> {
  try {
    const nextEpoch = `epoch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await db
      .insert(portalSettings)
      .values({
        key: 'session_epoch',
        value: nextEpoch,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: portalSettings.key,
        set: {
          value: nextEpoch,
          updatedAt: new Date(),
        },
      });
    return nextEpoch;
  } catch (error) {
    console.error('Database query failed in rotateSessionEpoch:', error);
    throw new Error('Gagal mereset seluruh sesi aktif.', { cause: error });
  }
}

export async function hydrateFromGoogleSheetTransactional(params: {
  employees: EmployeeRecord[];
  attendanceLogs?: AttendanceRecord[];
  assessments?: SavedAssessmentSession[];
  hrAccounts?: HrAccountCredential[];
  replaceMissing?: boolean;
  ownerUid: string;
}) {
  try {
    await db.transaction(async (tx) => {
      const sheetEmpIds = params.employees.map((e) => e.id).filter(Boolean);

      if (params.replaceMissing) {
        if (sheetEmpIds.length > 0) {
          await tx.delete(employees).where(notInArray(employees.id, sheetEmpIds));
        } else {
          await tx.delete(employees);
        }
      }

      for (const emp of params.employees) {
        await tx
          .insert(employees)
          .values({
            id: emp.id,
            nip: emp.nip.trim().toUpperCase().slice(0, 32),
            fullName: emp.fullName.trim().slice(0, 100),
            rankId: emp.rankId,
            departmentId: emp.departmentId ?? null,
            joinDate: emp.joinDate,
            activeDaysInRank: Math.min(5000, Math.max(0, Math.round(Number(emp.activeDaysInRank) || 0))),
            weeklyDutyHours: Math.min(168, Math.max(0, Number((Number(emp.weeklyDutyHours) || 0).toFixed(2)))),
            ethicsDeductionPoints: Math.min(500, Math.max(0, Math.round(Number(emp.ethicsDeductionPoints) || 0))),
            activeSP: emp.activeSP,
            fitAndProperStatus: emp.fitAndProperStatus,
            prokerPresented: Boolean(emp.prokerPresented),
            homRecommendation: emp.homRecommendation,
            discResult: emp.discResult ?? null,
            competencyScores: emp.competencyScores,
            recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
            infractionHistory: Array.isArray(emp.infractionHistory) ? emp.infractionHistory.slice(0, 50) : [],
            notes: (emp.notes || '').slice(0, 1000),
            ownerUid: emp.ownerUid || params.ownerUid,
          })
          .onConflictDoUpdate({
            target: employees.id,
            set: {
              nip: emp.nip.trim().toUpperCase().slice(0, 32),
              fullName: emp.fullName.trim().slice(0, 100),
              rankId: emp.rankId,
              departmentId: emp.departmentId ?? null,
              joinDate: emp.joinDate,
              activeDaysInRank: Math.min(5000, Math.max(0, Math.round(Number(emp.activeDaysInRank) || 0))),
              weeklyDutyHours: Math.min(168, Math.max(0, Number((Number(emp.weeklyDutyHours) || 0).toFixed(2)))),
              ethicsDeductionPoints: Math.min(500, Math.max(0, Math.round(Number(emp.ethicsDeductionPoints) || 0))),
              activeSP: emp.activeSP,
              fitAndProperStatus: emp.fitAndProperStatus,
              prokerPresented: Boolean(emp.prokerPresented),
              homRecommendation: emp.homRecommendation,
              recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
              notes: (emp.notes || '').slice(0, 1000),
              updatedAt: new Date(),
            },
          });
      }

      const existingEmps = await tx.select({ id: employees.id, nip: employees.nip }).from(employees);
      const validEmpIds = new Set(existingEmps.map((e) => e.id));
      const empIdByNip = new Map(existingEmps.map((e) => [e.nip.toUpperCase(), e.id]));

      if (Array.isArray(params.assessments)) {
        const validAssessments = params.assessments
          .map((a) => {
            const resolvedId = validEmpIds.has(a.employeeId)
              ? a.employeeId
              : empIdByNip.get((a.nip || '').toUpperCase());
            return resolvedId ? { ...a, employeeId: resolvedId } : null;
          })
          .filter((a): a is SavedAssessmentSession => Boolean(a));

        if (params.replaceMissing) {
          const assessIds = validAssessments.map((a) => a.id);
          if (assessIds.length > 0) {
            await tx.delete(assessments).where(notInArray(assessments.id, assessIds));
          } else {
            await tx.delete(assessments);
          }
        }

        for (const a of validAssessments) {
          await tx
            .insert(assessments)
            .values({
              id: a.id,
              employeeId: a.employeeId,
              employeeName: a.employeeName,
              nip: a.nip,
              discResult: a.discResult,
              competencyScores: a.competencyScores,
              recommendedDepartmentId: a.recommendedDepartmentId ?? null,
              ownerUid: params.ownerUid,
            })
            .onConflictDoUpdate({
              target: assessments.id,
              set: {
                employeeId: a.employeeId,
                employeeName: a.employeeName,
                nip: a.nip,
                discResult: a.discResult,
                competencyScores: a.competencyScores,
                recommendedDepartmentId: a.recommendedDepartmentId ?? null,
              },
            });

          await tx
            .update(employees)
            .set({
              discResult: a.discResult,
              competencyScores: a.competencyScores,
              recommendedDepartmentId: a.recommendedDepartmentId ?? null,
              updatedAt: new Date(),
            })
            .where(eq(employees.id, a.employeeId));
        }
      }

      if (Array.isArray(params.attendanceLogs)) {
        const validLogs = params.attendanceLogs
          .map((l) => {
            const resolvedId = validEmpIds.has(l.employeeId)
              ? l.employeeId
              : empIdByNip.get((l.nip || '').toUpperCase());
            return resolvedId ? { ...l, employeeId: resolvedId } : null;
          })
          .filter((l): l is AttendanceRecord => Boolean(l));

        if (params.replaceMissing) {
          const logIds = validLogs.map((l) => l.id);
          if (logIds.length > 0) {
            await tx.delete(attendanceLogs).where(notInArray(attendanceLogs.id, logIds));
          } else {
            await tx.delete(attendanceLogs);
          }
        }

        for (const log of validLogs) {
          await tx
            .insert(attendanceLogs)
            .values({
              id: log.id,
              employeeId: log.employeeId,
              nip: log.nip,
              employeeName: log.employeeName,
              departmentId: log.departmentId ?? null,
              rankId: log.rankId,
              date: log.date,
              clockInIso: log.clockInIso,
              clockOutIso: log.clockOutIso ?? null,
              durationHours: Number(log.durationHours) || 0,
              status: log.status,
              tapMethod: log.tapMethod,
              rawTapSummary: (log.rawTapSummary || '').slice(0, 220),
              ownerUid: log.ownerUid || params.ownerUid,
            })
            .onConflictDoUpdate({
              target: attendanceLogs.id,
              set: {
                clockOutIso: log.clockOutIso ?? null,
                durationHours: Number(log.durationHours) || 0,
                status: log.status,
                updatedAt: new Date(),
              },
            });
        }
      }

      if (Array.isArray(params.hrAccounts)) {
        for (const acc of params.hrAccounts) {
          if (
            acc &&
            acc.id &&
            acc.username &&
            acc.displayName &&
            (acc.role === 'admin' || acc.role === 'hr') &&
            typeof acc.passwordHash === 'string' &&
            acc.passwordHash.startsWith('scrypt$')
          ) {
            await tx
              .insert(hrAccounts)
              .values({
                id: acc.id,
                username: acc.username.trim().toLowerCase(),
                displayName: acc.displayName.trim(),
                role: acc.role,
                passwordHash: acc.passwordHash,
                active: acc.active,
                ownerUid: acc.ownerUid || params.ownerUid,
              })
              .onConflictDoUpdate({
                target: hrAccounts.id,
                set: {
                  username: acc.username.trim().toLowerCase(),
                  displayName: acc.displayName.trim(),
                  role: acc.role,
                  passwordHash: acc.passwordHash,
                  active: acc.active,
                  updatedAt: new Date(),
                },
              });
          }
        }
      }
    });
  } catch (error) {
    console.error('Database query failed in hydrateFromGoogleSheetTransactional:', error);
    throw new Error('Gagal menyinkronkan database dari Google Sheet Admin.', { cause: error });
  }
}
