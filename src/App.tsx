import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BookOpen,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AssessmentView, SavedAssessmentSession } from './components/AssessmentView';
import { CareerMappingView } from './components/CareerMappingView';
import { DashboardView } from './components/DashboardView';
import { EmployeesView } from './components/EmployeesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSheetsDatabaseView } from './components/GoogleSheetsDatabaseView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { HandbookReferenceView } from './components/HandbookReferenceView';
import { TapIdAttendanceView } from './components/TapIdAttendanceView';
import {
  WorkspaceConfirmModal,
  WorkspaceConfirmRequest,
} from './components/WorkspaceConfirmModal';
import {
  db,
  getAccessToken,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logout as firebaseLogout,
  OperationType,
} from './firebase';
import {
  createHrSpreadsheet,
  diffPegawaiRowsWithEmployees,
  findExistingHrSpreadsheet,
  LiveSheetSnapshot,
  parseHrAccountsFromSheetRows,
  pullSpreadsheetLiveData,
  SPREADSHEET_TITLE,
  SpreadsheetInfo,
  syncAllDataToSpreadsheet,
  TAB_ABSENSI,
  TAB_AKUN_HR,
  TAB_ASESMEN,
  TAB_PEGAWAI,
} from './services/googleWorkspaceSync';
import {
  AttendanceMethod,
  AttendanceRecord,
  AuthSessionUser,
  CompetencyScores,
  DepartmentId,
  DISCProfileResult,
  EmployeeRecord,
  HrAccountCredential,
  RankId,
  WorkspaceSheetConfig,
} from './types/hr';
import { User } from 'firebase/auth';

type ActiveSection =
  | 'dashboard'
  | 'attendance'
  | 'assessment'
  | 'career'
  | 'employees'
  | 'drive_db'
  | 'handbook';

type LoginPortalTab = 'admin_hr' | 'tap_id';
type CredentialLoginTab = 'admin' | 'hr';

interface AuthServerStatus {
  adminClaimed: boolean;
  hasEnvAdminPasscode: boolean;
  hrAccountCount: number;
}

const ALL_NAV_ITEMS: {
  id: ActiveSection;
  label: string;
  breadcrumb: string;
  adminOnly?: boolean;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'dashboard',
    label: 'Ringkasan SDM',
    breadcrumb: 'Ringkasan & Pipeline Promosi',
    icon: LayoutDashboard,
  },
  {
    id: 'attendance',
    label: 'Tap ID & Absensi',
    breadcrumb: 'Terminal Tap ID Government & Presensi Pegawai',
    icon: CreditCard,
  },
  {
    id: 'assessment',
    label: 'Asesmen Baru & DISC',
    breadcrumb: 'Asesmen Karyawan Baru & Profil DISC',
    icon: ClipboardCheck,
  },
  {
    id: 'career',
    label: 'Mapping Karir',
    breadcrumb: 'Pemetaan Kompetensi & Jenjang Karir',
    icon: GitBranch,
  },
  {
    id: 'employees',
    label: 'Pegawai & Kode Etik',
    breadcrumb: 'Direktori Pegawai & Pembinaan Etika',
    icon: Users,
  },
  {
    id: 'drive_db',
    label: 'Database & Drive Sheets',
    breadcrumb: 'Database Spreadsheet Google Drive & Kredensial (Khusus Admin)',
    adminOnly: true,
    icon: FileSpreadsheet,
  },
  {
    id: 'handbook',
    label: 'Buku Pedoman & SOP',
    breadcrumb: 'Referensi Pedoman & Kalkulator §5.4',
    icon: BookOpen,
  },
];

function PortalShell() {
  // Firebase + Google Drive OAuth state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Server Password Session state (strictly in-memory Bearer token)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthServerStatus>({
    adminClaimed: false,
    hasEnvAdminPasscode: false,
    hrAccountCount: 0,
  });

  // Login UI state
  const [loginTab, setLoginTab] = useState<LoginPortalTab>('admin_hr');
  const [credTab, setCredTab] = useState<CredentialLoginTab>('admin');
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [terminalLockedMode, setTerminalLockedMode] = useState(false);
  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedCareerEmployeeId, setSelectedCareerEmployeeId] = useState<string | null>(null);

  // Data state
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [assessments, setAssessments] = useState<SavedAssessmentSession[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([]);
  const [hrAccounts, setHrAccounts] = useState<HrAccountCredential[]>([]);
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceSheetConfig | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Google Drive & Sheets Sync state
  const [liveSnapshot, setLiveSnapshot] = useState<LiveSheetSnapshot | null>(null);
  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [hasPendingSync, setHasPendingSync] = useState(false);
  const [driveAutoSyncConfirmed, setDriveAutoSyncConfirmed] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<WorkspaceConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [autoOpenedDrive, setAutoOpenedDrive] = useState(false);
  const [claimedAdminHashDraft, setClaimedAdminHashDraft] = useState<string | null>(null);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthServerStatus;
        setAuthStatus(data);
      }
    } catch {
      // ignore transient network check
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    const unsub = initAuth((fbUser, token) => {
      setFirebaseUser(fbUser);
      setAccessToken(token);
      if (!fbUser) {
        setLiveSnapshot(null);
        setAutoOpenedDrive(false);
        setDriveAutoSyncConfirmed(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isAdminSession = sessionUser?.role === 'admin';
  const uid = firebaseUser?.uid ?? null;

  const navItems = useMemo(() => {
    return ALL_NAV_ITEMS.filter((item) => !item.adminOnly || isAdminSession);
  }, [isAdminSession]);

  // Prevent HR user from ever staying on drive_db
  useEffect(() => {
    if (!isAdminSession && activeSection === 'drive_db') {
      setActiveSection('dashboard');
    }
  }, [isAdminSession, activeSection]);

  const toEmployeeFromPublicRoster = useCallback(
    (item: {
      id: string;
      nip: string;
      fullName: string;
      rankId?: string;
      departmentId?: string | null;
      weeklyDutyHours?: number;
      ownerUid?: string;
    }): EmployeeRecord => ({
      id: item.id,
      nip: item.nip,
      fullName: item.fullName,
      rankId: (item.rankId as RankId) || 'intern',
      departmentId: (item.departmentId as DepartmentId | null) ?? null,
      joinDate: '',
      activeDaysInRank: 0,
      weeklyDutyHours: typeof item.weeklyDutyHours === 'number' ? item.weeklyDutyHours : 0,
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
      ownerUid: item.ownerUid || 'workspace_mirror',
    }),
    []
  );

  const loadPublicTerminalData = useCallback(async () => {
    try {
      const res = await fetch('/api/public/terminal-data');
      if (!res.ok) return;
      const data = (await res.json()) as {
        employees?: Array<{
          id: string;
          nip: string;
          fullName: string;
          rankId?: string;
          departmentId?: string | null;
          weeklyDutyHours?: number;
        }>;
        attendanceLogs?: AttendanceRecord[];
      };

      let rosterList = Array.isArray(data.employees)
        ? data.employees.map(toEmployeeFromPublicRoster)
        : [];

      if (rosterList.length === 0) {
        try {
          const snap = await getDocs(query(collection(db, 'publicRoster'), limit(200)));
          if (!snap.empty) {
            const firestoreRoster = snap.docs.map((d) => {
              const raw = d.data() as {
                nip: string;
                fullName: string;
                rankId?: string;
                departmentId?: string | null;
                weeklyDutyHours?: number;
                ownerUid?: string;
              };
              return {
                id: d.id,
                nip: raw.nip,
                fullName: raw.fullName,
                rankId: raw.rankId || 'intern',
                departmentId: raw.departmentId ?? null,
                weeklyDutyHours:
                  typeof raw.weeklyDutyHours === 'number' ? raw.weeklyDutyHours : 0,
                ownerUid: raw.ownerUid || 'workspace_mirror',
              };
            });
            const bootRes = await fetch('/api/public/bootstrap-roster', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ employees: firestoreRoster }),
            });
            if (bootRes.ok) {
              const bootData = (await bootRes.json()) as {
                employees?: Array<{
                  id: string;
                  nip: string;
                  fullName: string;
                  rankId?: string;
                  departmentId?: string | null;
                  weeklyDutyHours?: number;
                }>;
              };
              if (Array.isArray(bootData.employees)) {
                rosterList = bootData.employees.map(toEmployeeFromPublicRoster);
              }
            }
          }
        } catch {
          // ignore if publicRoster not yet populated
        }
      }

      rosterList.sort((a, b) => a.fullName.localeCompare(b.fullName));
      setEmployees(rosterList);
      if (Array.isArray(data.attendanceLogs)) {
        setAttendanceLogs(data.attendanceLogs);
      }
    } catch {
      // ignore transient network check
    }
  }, [toEmployeeFromPublicRoster]);

  // Public unauthenticated Tap ID Terminal loading & polling
  useEffect(() => {
    if (!authReady || sessionUser) return;
    loadPublicTerminalData();
    const timer = window.setInterval(() => {
      loadPublicTerminalData();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [authReady, sessionUser, loadPublicTerminalData]);

  // Admin: subscribe to Firestore collections when Google Auth is active
  useEffect(() => {
    if (!authReady || !uid || !isAdminSession) {
      if (isAdminSession && !uid && sessionToken) {
        // Admin logged in via password only so far — pull mirror from server
        fetch('/api/hr/workspace-data', {
          headers: { Authorization: `Bearer ${sessionToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data) {
              setEmployees((data.employees as EmployeeRecord[]) || []);
              setAttendanceLogs((data.attendanceLogs as AttendanceRecord[]) || []);
              setAssessments((data.assessments as SavedAssessmentSession[]) || []);
            }
          })
          .catch(() => {});
      }
      setDataLoading(false);
      return;
    }

    setDataLoading(true);

    const empQuery = query(
      collection(db, 'employees'),
      where('ownerUid', '==', uid),
      limit(200)
    );
    const unsubEmployees = onSnapshot(
      empQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<EmployeeRecord, 'id'>),
        }));
        list.sort((a, b) => a.fullName.localeCompare(b.fullName));
        setEmployees(list);
        setDataLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'employees')
    );

    const assessQuery = query(
      collection(db, 'assessments'),
      where('ownerUid', '==', uid),
      limit(100)
    );
    const unsubAssessments = onSnapshot(
      assessQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SavedAssessmentSession, 'id'>),
        }));
        setAssessments(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'assessments')
    );

    const attQuery = query(
      collection(db, 'attendanceLogs'),
      where('ownerUid', '==', uid),
      limit(200)
    );
    const unsubAttendance = onSnapshot(
      attQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }));
        list.sort((a, b) => b.clockInIso.localeCompare(a.clockInIso));
        setAttendanceLogs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'attendanceLogs')
    );

    const hrQuery = query(
      collection(db, 'hrAccounts'),
      where('ownerUid', '==', uid),
      limit(100)
    );
    const unsubHr = onSnapshot(
      hrQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<HrAccountCredential, 'id'>),
        }));
        list.sort((a, b) => a.username.localeCompare(b.username));
        setHrAccounts(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'hrAccounts')
    );

    const wsRef = doc(db, 'workspaceConfigs', uid);
    const unsubWs = onSnapshot(
      wsRef,
      (snap) => {
        if (snap.exists()) {
          setWorkspaceConfig({
            id: snap.id,
            ...(snap.data() as Omit<WorkspaceSheetConfig, 'id'>),
          });
        } else {
          setWorkspaceConfig(null);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, `workspaceConfigs/${uid}`)
    );

    return () => {
      unsubEmployees();
      unsubAssessments();
      unsubAttendance();
      unsubHr();
      unsubWs();
    };
  }, [authReady, uid, isAdminSession, sessionToken]);

  // HR session: load operational workspace data via Bearer token (never hrAccounts / Drive config)
  useEffect(() => {
    if (!sessionToken || sessionUser?.role !== 'hr') return;
    setDataLoading(true);
    fetch('/api/hr/workspace-data', {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setEmployees((data.employees as EmployeeRecord[]) || []);
          setAttendanceLogs((data.attendanceLogs as AttendanceRecord[]) || []);
          setAssessments((data.assessments as SavedAssessmentSession[]) || []);
        }
      })
      .catch(() => {})
      .finally(() => setDataLoading(false));
  }, [sessionToken, sessionUser?.role]);

  const upsertPublicRoster = useCallback(
    async (emp: {
      id: string;
      nip: string;
      fullName: string;
      rankId: RankId;
      departmentId: DepartmentId | null;
      weeklyDutyHours: number;
    }) => {
      if (!uid) return;
      try {
        await setDoc(doc(db, 'publicRoster', emp.id), {
          nip: emp.nip.toUpperCase(),
          fullName: emp.fullName,
          rankId: emp.rankId,
          departmentId: emp.departmentId ?? null,
          weeklyDutyHours: Number((emp.weeklyDutyHours ?? 0).toFixed(2)),
          ownerUid: uid,
          updatedAt: Timestamp.now(),
        });
      } catch {
        // non-blocking roster mirror sync
      }
    },
    [uid]
  );

  const reconcilePendingPublicAttendance = useCallback(
    async (
      pendingPublicLogs?: AttendanceRecord[],
      pendingEmployeeHours?: Array<{ employeeId: string; weeklyDutyHours: number }>
    ) => {
      if (!isAdminSession || !sessionToken || !uid) return;
      const logsToApply = Array.isArray(pendingPublicLogs) ? pendingPublicLogs : [];
      const hoursToApply = Array.isArray(pendingEmployeeHours) ? pendingEmployeeHours : [];
      if (logsToApply.length === 0 && hoursToApply.length === 0) return;

      const ackedLogIds: string[] = [];
      const ackedEmpIds: string[] = [];

      for (const log of logsToApply) {
        if (!log?.id || !log?.employeeId) continue;
        try {
          const existsInState = attendanceLogs.some((l) => l.id === log.id);
          if (existsInState) {
            await updateDoc(doc(db, 'attendanceLogs', log.id), {
              clockOutIso: log.clockOutIso ?? null,
              durationHours: log.durationHours ?? 0,
              status: log.status,
              updatedAt: Timestamp.now(),
            });
          } else {
            await setDoc(doc(db, 'attendanceLogs', log.id), {
              employeeId: log.employeeId,
              nip: log.nip,
              employeeName: log.employeeName,
              departmentId: log.departmentId ?? null,
              rankId: log.rankId,
              date: log.date,
              clockInIso: log.clockInIso,
              clockOutIso: log.clockOutIso ?? null,
              durationHours: log.durationHours ?? 0,
              status: log.status,
              tapMethod: log.tapMethod,
              rawTapSummary: (log.rawTapSummary || '').slice(0, 220),
              ownerUid: uid,
              createdAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });
          }
          ackedLogIds.push(log.id);
        } catch {
          // retry on next sync cycle
        }
      }

      for (const item of hoursToApply) {
        if (!item?.employeeId) continue;
        try {
          await updateDoc(doc(db, 'employees', item.employeeId), {
            weeklyDutyHours: item.weeklyDutyHours,
            updatedAt: Timestamp.now(),
          });
          const emp = employees.find((e) => e.id === item.employeeId);
          if (emp) {
            await upsertPublicRoster({
              ...emp,
              weeklyDutyHours: item.weeklyDutyHours,
            });
          }
          ackedEmpIds.push(item.employeeId);
        } catch {
          // retry on next sync cycle
        }
      }

      if (ackedLogIds.length > 0 || ackedEmpIds.length > 0) {
        setHasPendingSync(true);
        fetch('/api/admin/ack-public-logs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ logIds: ackedLogIds, employeeIds: ackedEmpIds }),
        }).catch(() => {});
      }
    },
    [isAdminSession, sessionToken, uid, attendanceLogs, employees, upsertPublicRoster]
  );

  // Admin: mirror hrAccounts + operational state to server so HR & Public Tap ID stay updated
  useEffect(() => {
    if (!isAdminSession || !sessionToken) return;
    const timer = window.setTimeout(() => {
      fetch('/api/admin/sync-state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          hrAccounts,
          employees,
          attendanceLogs,
          assessments,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          fetchAuthStatus();
          if (data && (data.pendingPublicLogs?.length || data.pendingEmployeeHours?.length)) {
            reconcilePendingPublicAttendance(
              data.pendingPublicLogs as AttendanceRecord[],
              data.pendingEmployeeHours as Array<{ employeeId: string; weeklyDutyHours: number }>
            );
          }
        })
        .catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    isAdminSession,
    sessionToken,
    hrAccounts,
    employees,
    attendanceLogs,
    assessments,
    fetchAuthStatus,
    reconcilePendingPublicAttendance,
  ]);

  // Admin: poll server every 10s to pull any unauthenticated Tap ID attendance logs into Firestore & Drive
  useEffect(() => {
    if (!isAdminSession || !sessionToken || !uid) return;
    const interval = window.setInterval(() => {
      fetch('/api/hr/workspace-data', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && (data.pendingPublicLogs?.length || data.pendingEmployeeHours?.length)) {
            reconcilePendingPublicAttendance(
              data.pendingPublicLogs as AttendanceRecord[],
              data.pendingEmployeeHours as Array<{ employeeId: string; weeklyDutyHours: number }>
            );
          }
        })
        .catch(() => {});
    }, 10000);
    return () => window.clearInterval(interval);
  }, [isAdminSession, sessionToken, uid, reconcilePendingPublicAttendance]);

  // Admin: backfill publicRoster when employees snapshot loads
  useEffect(() => {
    if (!isAdminSession || !uid || employees.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'publicRoster'), limit(200)));
        if (cancelled) return;
        const existingMap = new Map<string, { nip: string; weeklyDutyHours: number; departmentId: DepartmentId | null }>();
        snap.docs.forEach((d) => {
          const data = d.data() as {
            nip?: string;
            weeklyDutyHours?: number;
            departmentId?: DepartmentId | null;
          };
          existingMap.set(d.id, {
            nip: data.nip || '',
            weeklyDutyHours: typeof data.weeklyDutyHours === 'number' ? data.weeklyDutyHours : 0,
            departmentId: data.departmentId ?? null,
          });
        });
        for (const emp of employees) {
          if (cancelled) break;
          const prev = existingMap.get(emp.id);
          if (
            !prev ||
            prev.nip !== emp.nip ||
            prev.weeklyDutyHours !== emp.weeklyDutyHours ||
            (prev.departmentId ?? null) !== (emp.departmentId ?? null)
          ) {
            await upsertPublicRoster(emp);
          }
        }
      } catch {
        // ignore non-critical backfill errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminSession, uid, employees, upsertPublicRoster]);

  useEffect(() => {
    if (!isAdminSession || !uid || !claimedAdminHashDraft) return;
    const hash = claimedAdminHashDraft;
    setClaimedAdminHashDraft(null);
    setDoc(doc(db, 'hrAccounts', 'admin_primary'), {
      username: 'admin',
      displayName: 'Administrator Utama',
      role: 'admin',
      passwordHash: hash,
      active: true,
      ownerUid: uid,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }).catch(() => {});
  }, [isAdminSession, uid, claimedAdminHashDraft]);

  const saveWorkspaceConfig = useCallback(
    async (info: SpreadsheetInfo, syncedAt: string, autoPullEnabled = true) => {
      if (!uid) return;
      const ref = doc(db, 'workspaceConfigs', uid);
      try {
        await setDoc(ref, {
          spreadsheetId: info.spreadsheetId,
          spreadsheetTitle: info.spreadsheetTitle,
          spreadsheetUrl: info.spreadsheetUrl,
          autoPullEnabled,
          lastSyncedAt: syncedAt,
          ownerUid: uid,
          createdAt: workspaceConfig?.createdAt ?? Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `workspaceConfigs/${uid}`);
      }
    },
    [uid, workspaceConfig?.createdAt]
  );

  // Import Akun_HR rows read from Google Sheets back into Firestore + server store
  const syncParsedAccountsIntoFirestore = useCallback(
    async (akunRows: string[][]) => {
      if (!uid || akunRows.length <= 1) return;
      const parsedAccounts = parseHrAccountsFromSheetRows(akunRows, uid);
      for (const acc of parsedAccounts) {
        const exists = hrAccounts.find((h) => h.id === acc.id);
        if (!exists || exists.passwordHash !== acc.passwordHash || exists.active !== acc.active) {
          const ref = doc(db, 'hrAccounts', acc.id);
          await setDoc(ref, {
            username: acc.username,
            displayName: acc.displayName,
            role: acc.role,
            passwordHash: acc.passwordHash,
            active: acc.active,
            ownerUid: uid,
            createdAt: exists?.createdAt ?? Timestamp.now(),
            updatedAt: Timestamp.now(),
          });
        }
      }
    },
    [uid, hrAccounts]
  );

  const handlePullFromSheets = useCallback(async (): Promise<LiveSheetSnapshot | null> => {
    const token = getAccessToken() || accessToken;
    if (!token || !workspaceConfig?.spreadsheetId) return null;
    setSheetSyncing(true);
    try {
      const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
      setLiveSnapshot(snap);
      if (snap.akunRows.length > 1) {
        await syncParsedAccountsIntoFirestore(snap.akunRows);
      }
      return snap;
    } finally {
      setSheetSyncing(false);
    }
  }, [accessToken, workspaceConfig?.spreadsheetId, syncParsedAccountsIntoFirestore]);

  // Automatically open & load Admin's Google Drive Spreadsheet once connected
  useEffect(() => {
    if (!isAdminSession || !uid || !accessToken || autoOpenedDrive) return;
    let cancelled = false;
    (async () => {
      try {
        const targetId = workspaceConfig?.spreadsheetId;
        const info = targetId
          ? {
              spreadsheetId: targetId,
              spreadsheetTitle: workspaceConfig.spreadsheetTitle,
              spreadsheetUrl: workspaceConfig.spreadsheetUrl,
              sheetTitles: [],
            }
          : await findExistingHrSpreadsheet(accessToken);

        if (!cancelled && info) {
          if (!workspaceConfig) {
            await saveWorkspaceConfig(info, '', true);
          }
          const snap = await pullSpreadsheetLiveData(info.spreadsheetId, accessToken);
          if (!cancelled) {
            setLiveSnapshot(snap);
            setAutoOpenedDrive(true);
            if (snap.akunRows.length > 1) {
              await syncParsedAccountsIntoFirestore(snap.akunRows);
            }
          }
        }
      } catch (err) {
        console.error('Auto-open Drive spreadsheet failed:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isAdminSession,
    uid,
    accessToken,
    autoOpenedDrive,
    workspaceConfig,
    saveWorkspaceConfig,
    syncParsedAccountsIntoFirestore,
  ]);

  // Real-time read-only polling from Google Sheets every 15s when enabled
  useEffect(() => {
    if (
      !isAdminSession ||
      !accessToken ||
      !workspaceConfig?.spreadsheetId ||
      !workspaceConfig.autoPullEnabled
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      handlePullFromSheets().catch((err) => {
        console.error('Auto-pull Sheets error:', err);
      });
    }, 15000);
    return () => window.clearInterval(interval);
  }, [
    isAdminSession,
    accessToken,
    workspaceConfig?.spreadsheetId,
    workspaceConfig?.autoPullEnabled,
    handlePullFromSheets,
  ]);

  const executeConfirmRequest = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    setActionError(null);
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal menyinkronkan ke Google Drive Sheets.'
      );
      setConfirmRequest(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  // Continuous background push to Google Drive once Admin confirms auto-sync for the session
  const runBackgroundDriveSync = useCallback(
    async (overrideData?: {
      employees?: EmployeeRecord[];
      attendanceLogs?: AttendanceRecord[];
      assessments?: SavedAssessmentSession[];
      hrAccounts?: HrAccountCredential[];
    }) => {
      const token = getAccessToken() || accessToken;
      if (!isAdminSession || !token || !workspaceConfig?.spreadsheetId) return;
      setSheetSyncing(true);
      try {
        const res = await syncAllDataToSpreadsheet(workspaceConfig.spreadsheetId, token, {
          employees: overrideData?.employees ?? employees,
          attendanceLogs: overrideData?.attendanceLogs ?? attendanceLogs,
          assessments: overrideData?.assessments ?? assessments,
          hrAccounts: overrideData?.hrAccounts ?? hrAccounts,
        });
        await saveWorkspaceConfig(
          res.info,
          res.syncedAt,
          workspaceConfig.autoPullEnabled
        );
        const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
        setLiveSnapshot(snap);
        setHasPendingSync(false);
      } catch (err) {
        console.error('Background Drive sync error:', err);
      } finally {
        setSheetSyncing(false);
      }
    },
    [
      accessToken,
      isAdminSession,
      workspaceConfig,
      employees,
      attendanceLogs,
      assessments,
      hrAccounts,
      saveWorkspaceConfig,
    ]
  );

  useEffect(() => {
    const token = getAccessToken() || accessToken;
    if (
      !isAdminSession ||
      !token ||
      !workspaceConfig?.spreadsheetId ||
      !workspaceConfig.autoPullEnabled ||
      !driveAutoSyncConfirmed ||
      !hasPendingSync ||
      sheetSyncing
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      runBackgroundDriveSync();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    isAdminSession,
    accessToken,
    workspaceConfig?.spreadsheetId,
    workspaceConfig?.autoPullEnabled,
    driveAutoSyncConfirmed,
    hasPendingSync,
    sheetSyncing,
    runBackgroundDriveSync,
  ]);

  const requestPushAllToSheets = useCallback(
    (
      overrideData?: {
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
      },
      customTitle?: string,
      customDescription?: string
    ) => {
      if (!isAdminSession) return;
      const token = getAccessToken() || accessToken;
      if (!token) {
        setActionError(
          'Akun Google Drive Admin belum terhubung di sesi ini. Buka menu Database & Drive Sheets untuk menghubungkan Google Drive.'
        );
        return;
      }

      const nextEmployees = overrideData?.employees ?? employees;
      const nextAttendance = overrideData?.attendanceLogs ?? attendanceLogs;
      const nextAssessments = overrideData?.assessments ?? assessments;
      const nextAccounts = overrideData?.hrAccounts ?? hrAccounts;

      // If Admin already authorized continuous Drive sync in this session, push directly without modal
      if (driveAutoSyncConfirmed && workspaceConfig?.spreadsheetId) {
        runBackgroundDriveSync(overrideData);
        return;
      }

      if (!workspaceConfig) {
        setConfirmRequest({
          title: customTitle || 'Buat & Aktifkan Sinkronisasi Otomatis Google Drive Admin',
          description:
            customDescription ||
            'Aplikasi akan membuat file Google Spreadsheet di Google Drive Admin dan mengaktifkan sinkronisasi otomatis real-time (data pegawai, absensi, asesmen, dan hash akun HR terus tersinkron sampai Admin logout).',
          targetFileName: SPREADSHEET_TITLE,
          affectedSummary: [
            `Tab ${TAB_PEGAWAI}: ${nextEmployees.length} baris pegawai`,
            `Tab ${TAB_ABSENSI}: ${nextAttendance.length} baris log absensi`,
            `Tab ${TAB_ASESMEN}: ${nextAssessments.length} baris asesmen DISC`,
            `Tab ${TAB_AKUN_HR}: ${nextAccounts.length} baris akun & kredensial ter-hash`,
          ],
          confirmLabel: 'Buat & Aktifkan Sinkron Otomatis',
          onConfirm: async () => {
            setSheetSyncing(true);
            try {
              const info =
                (await findExistingHrSpreadsheet(token)) ??
                (await createHrSpreadsheet(token));
              const res = await syncAllDataToSpreadsheet(info.spreadsheetId, token, {
                employees: nextEmployees,
                attendanceLogs: nextAttendance,
                assessments: nextAssessments,
                hrAccounts: nextAccounts,
              });
              await saveWorkspaceConfig(res.info, res.syncedAt, true);
              const snap = await pullSpreadsheetLiveData(info.spreadsheetId, token);
              setLiveSnapshot(snap);
              setHasPendingSync(false);
              setDriveAutoSyncConfirmed(true);
            } finally {
              setSheetSyncing(false);
            }
          },
        });
        return;
      }

      setConfirmRequest({
        title: customTitle || 'Aktifkan Sinkronisasi Otomatis Google Drive Admin',
        description:
          customDescription ||
          'Setelah dikonfirmasi sekali ini, seluruh perubahan data pegawai, absensi Tap ID, asesmen, dan akun HR akan disinkronkan otomatis ke Google Drive tanpa perlu konfirmasi berulang hingga Admin logout.',
        targetFileName: workspaceConfig.spreadsheetTitle,
        affectedSummary: [
          `Tab ${TAB_PEGAWAI}: ${nextEmployees.length} baris pegawai`,
          `Tab ${TAB_ABSENSI}: ${nextAttendance.length} baris log absensi`,
          `Tab ${TAB_ASESMEN}: ${nextAssessments.length} baris asesmen DISC`,
          `Tab ${TAB_AKUN_HR}: ${nextAccounts.length} baris akun & kredensial ter-hash`,
        ],
        confirmLabel: 'Aktifkan Sinkron Otomatis Drive',
        onConfirm: async () => {
          setSheetSyncing(true);
          try {
            const res = await syncAllDataToSpreadsheet(workspaceConfig.spreadsheetId, token, {
              employees: nextEmployees,
              attendanceLogs: nextAttendance,
              assessments: nextAssessments,
              hrAccounts: nextAccounts,
            });
            await saveWorkspaceConfig(
              res.info,
              res.syncedAt,
              true
            );
            const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
            setLiveSnapshot(snap);
            setHasPendingSync(false);
            setDriveAutoSyncConfirmed(true);
          } finally {
            setSheetSyncing(false);
          }
        },
      });
    },
    [
      isAdminSession,
      accessToken,
      assessments,
      attendanceLogs,
      employees,
      hrAccounts,
      driveAutoSyncConfirmed,
      runBackgroundDriveSync,
      saveWorkspaceConfig,
      workspaceConfig,
    ]
  );

  // Admin / HR Password Auth handlers
  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (claimPassword.length < 8) {
      setAuthError('Password Admin minimal 8 karakter.');
      return;
    }
    if (claimPassword !== claimConfirm) {
      setAuthError('Konfirmasi password Admin tidak cocok.');
      return;
    }
    setSigningIn(true);
    try {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: claimPassword }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthSessionUser;
        adminAccountHash?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Gagal mengaktifkan password Admin.');
      }
      setSessionToken(data.token);
      setSessionUser(data.user);
      if (data.adminAccountHash) {
        setClaimedAdminHashDraft(data.adminAccountHash);
      }
      setClaimPassword('');
      setClaimConfirm('');
      await fetchAuthStatus();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal klaim Admin.');
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: credTab === 'admin' ? loginUsername.trim() || 'admin' : loginUsername.trim(),
          password: loginPassword,
          loginType: credTab,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthSessionUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Username atau password salah.');
      }
      setSessionToken(data.token);
      setSessionUser(data.user);
      setLoginPassword('');
      setTerminalLockedMode(false);
      setActiveSection('dashboard');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal login.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleConnectGoogleDrive = async () => {
    setAuthError(null);
    setActionError(null);
    setSigningIn(true);
    try {
      const res = await googleSignIn();
      setFirebaseUser(res.user);
      setAccessToken(res.accessToken);
      setAutoOpenedDrive(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google Drive Admin.';
      setAuthError(msg);
      setActionError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogoutAll = async () => {
    const wasAdmin = sessionUser?.role === 'admin';
    setSessionToken(null);
    setSessionUser(null);
    setTerminalLockedMode(false);
    setActiveSection('dashboard');

    if (wasAdmin) {
      // Only Admin logout disconnects Google Drive & clears Admin workspace session
      setEmployees([]);
      setAttendanceLogs([]);
      setAssessments([]);
      setHrAccounts([]);
      setLiveSnapshot(null);
      setDriveAutoSyncConfirmed(false);
      setHasPendingSync(false);
      await firebaseLogout();
    } else {
      // HR logout keeps Admin's Google Drive connected and switches cleanly back to Tap ID terminal
      await loadPublicTerminalData();
    }
  };

  // Admin-only HR Account Management
  const handleCreateHrAccount = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'hr' | 'admin';
  }) => {
    if (!isAdminSession || !sessionToken) {
      throw new Error('Hanya Admin yang dapat membuat akun.');
    }
    if (
      hrAccounts.some(
        (acc) => acc.username.toLowerCase() === payload.username.toLowerCase()
      )
    ) {
      throw new Error(`Username "${payload.username}" sudah digunakan.`);
    }

    const hashRes = await fetch('/api/auth/hash-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ password: payload.password }),
    });
    const hashData = (await hashRes.json()) as { passwordHash?: string; error?: string };
    if (!hashRes.ok || !hashData.passwordHash) {
      throw new Error(hashData.error || 'Gagal mengenkripsi password.');
    }

    const accId = `hr_${Date.now()}`;
    const newAccount: HrAccountCredential = {
      id: accId,
      username: payload.username,
      displayName: payload.displayName,
      role: payload.role,
      passwordHash: hashData.passwordHash,
      active: true,
      ownerUid: uid || 'admin_local',
    };

    const nextAccounts = [...hrAccounts, newAccount];
    setHrAccounts(nextAccounts);

    if (uid) {
      const ref = doc(db, 'hrAccounts', accId);
      try {
        await setDoc(ref, {
          username: newAccount.username,
          displayName: newAccount.displayName,
          role: newAccount.role,
          passwordHash: newAccount.passwordHash,
          active: true,
          ownerUid: uid,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `hrAccounts/${accId}`);
      }
    }

    setHasPendingSync(true);
  };

  const handleToggleHrAccountActive = async (account: HrAccountCredential) => {
    if (!isAdminSession) return;
    const nextActive = !account.active;
    const nextAccounts = hrAccounts.map((a) =>
      a.id === account.id ? { ...a, active: nextActive } : a
    );
    setHrAccounts(nextAccounts);
    if (uid) {
      const ref = doc(db, 'hrAccounts', account.id);
      try {
        await updateDoc(ref, {
          active: nextActive,
          updatedAt: Timestamp.now(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `hrAccounts/${account.id}`);
      }
    }
    setHasPendingSync(true);
  };

  const handleDeleteHrAccount = async (accountId: string) => {
    if (!isAdminSession) return;
    const nextAccounts = hrAccounts.filter((a) => a.id !== accountId);
    setHrAccounts(nextAccounts);
    if (uid) {
      const ref = doc(db, 'hrAccounts', accountId);
      try {
        await deleteDoc(ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `hrAccounts/${accountId}`);
      }
    }
    setHasPendingSync(true);
  };

  const handleChangeAdminPassword = async (
    currentPassword: string,
    newPassword: string
  ) => {
    if (!isAdminSession || !sessionToken) {
      throw new Error('Hanya Admin yang dapat mengubah password Admin.');
    }
    const res = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      adminHash?: string;
      error?: string;
    };
    if (!res.ok || !data.adminHash) {
      throw new Error(data.error || 'Gagal memperbarui password Admin.');
    }

    if (uid) {
      const existingAdminRow = hrAccounts.find(
        (h) => h.role === 'admin' && h.username.toLowerCase() === 'admin'
      );
      const adminDocId = existingAdminRow?.id || 'admin_primary';
      const adminRecord: HrAccountCredential = {
        id: adminDocId,
        username: 'admin',
        displayName: 'Administrator Utama',
        role: 'admin',
        passwordHash: data.adminHash,
        active: true,
        ownerUid: uid,
      };
      const nextAccounts = existingAdminRow
        ? hrAccounts.map((h) => (h.id === adminDocId ? adminRecord : h))
        : [adminRecord, ...hrAccounts];
      setHrAccounts(nextAccounts);
      await setDoc(doc(db, 'hrAccounts', adminDocId), {
        username: adminRecord.username,
        displayName: adminRecord.displayName,
        role: 'admin',
        passwordHash: adminRecord.passwordHash,
        active: true,
        ownerUid: uid,
        createdAt: existingAdminRow?.createdAt ?? Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      setHasPendingSync(true);
    }
  };

  // Operational CRUD (works for both Admin Firestore+Drive and HR Bearer server mirror)
  const handleCreateEmployee = async (
    payload: Omit<EmployeeRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>
  ) => {
    const empId = `emp_${Date.now()}`;
    const createdEmp: EmployeeRecord = {
      ...payload,
      id: empId,
      ownerUid: uid || 'workspace_mirror',
    };

    if (isAdminSession && uid) {
      const ref = doc(db, 'employees', empId);
      try {
        await setDoc(ref, {
          ...payload,
          departmentId: payload.departmentId ?? null,
          ownerUid: uid,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        await upsertPublicRoster(createdEmp);
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `employees/${empId}`);
      }
      return;
    }

    if (sessionToken) {
      setEmployees((prev) => [...prev, createdEmp].sort((a, b) => a.fullName.localeCompare(b.fullName)));
      await fetch('/api/hr/employee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ employee: createdEmp }),
      });
    }
  };

  const handleUpdateEmployee = async (employee: EmployeeRecord) => {
    if (isAdminSession && uid) {
      const ref = doc(db, 'employees', employee.id);
      try {
        await updateDoc(ref, {
          fullName: employee.fullName,
          rankId: employee.rankId,
          departmentId: employee.departmentId ?? null,
          activeDaysInRank: employee.activeDaysInRank,
          weeklyDutyHours: employee.weeklyDutyHours,
          ethicsDeductionPoints: employee.ethicsDeductionPoints,
          activeSP: employee.activeSP,
          fitAndProperStatus: employee.fitAndProperStatus,
          prokerPresented: employee.prokerPresented,
          homRecommendation: employee.homRecommendation,
          infractionHistory: employee.infractionHistory,
          notes: employee.notes,
          updatedAt: Timestamp.now(),
        });
        await upsertPublicRoster(employee);
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `employees/${employee.id}`);
      }
      return;
    }

    if (sessionToken) {
      setEmployees((prev) => prev.map((e) => (e.id === employee.id ? employee : e)));
      await fetch('/api/hr/employee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ employee }),
      });
    }
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    if (isAdminSession && uid) {
      const ref = doc(db, 'employees', employeeId);
      try {
        await deleteDoc(ref);
        await deleteDoc(doc(db, 'publicRoster', employeeId)).catch(() => {});
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `employees/${employeeId}`);
      }
      return;
    }

    if (sessionToken) {
      setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
      await fetch(`/api/hr/employee/${encodeURIComponent(employeeId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
    }
  };

  const handleSaveAssessment = async (payload: {
    mode: 'existing' | 'new';
    existingEmployeeId?: string;
    newEmployee?: {
      fullName: string;
      nip: string;
      departmentId: DepartmentId | null;
    };
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
  }) => {
    let targetEmpId = payload.existingEmployeeId ?? `emp_${Date.now()}`;
    let targetName = '';
    let targetNip = '';

    const passedStatus =
      payload.competencyScores.overall >= 75
        ? 'Lulus'
        : payload.competencyScores.overall >= 60
        ? 'Lulus Bersyarat'
        : 'Tidak Lulus';

    if (isAdminSession && uid) {
      if (payload.mode === 'new' && payload.newEmployee) {
        targetName = payload.newEmployee.fullName;
        targetNip = payload.newEmployee.nip;
        const empRef = doc(db, 'employees', targetEmpId);
        try {
          await setDoc(empRef, {
            nip: targetNip,
            fullName: targetName,
            rankId: 'intern',
            departmentId: payload.newEmployee.departmentId ?? null,
            joinDate: new Date().toISOString().slice(0, 10),
            activeDaysInRank: 1,
            weeklyDutyHours: 0,
            ethicsDeductionPoints: 0,
            activeSP: 'None',
            fitAndProperStatus: passedStatus,
            prokerPresented: false,
            homRecommendation: 'Belum Ada',
            discResult: payload.discResult,
            competencyScores: payload.competencyScores,
            recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
            infractionHistory: [],
            notes: `Hasil asesmen awal DISC (${payload.discResult.profileCode}) & uji pedoman.`,
            ownerUid: uid,
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now(),
          });
          await upsertPublicRoster({
            id: targetEmpId,
            nip: targetNip,
            fullName: targetName,
            rankId: 'intern',
            departmentId: payload.newEmployee.departmentId ?? null,
            weeklyDutyHours: 0,
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `employees/${targetEmpId}`);
        }
      } else if (payload.existingEmployeeId) {
        const existingEmp = employees.find((e) => e.id === payload.existingEmployeeId);
        targetName = existingEmp?.fullName ?? 'Pegawai';
        targetNip = existingEmp?.nip ?? '';
        const empRef = doc(db, 'employees', targetEmpId);
        try {
          await updateDoc(empRef, {
            discResult: payload.discResult,
            competencyScores: payload.competencyScores,
            recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
            fitAndProperStatus: passedStatus,
            updatedAt: Timestamp.now(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `employees/${targetEmpId}`);
        }
      }

      const assessId = `asmt_${Date.now()}`;
      const assessRef = doc(db, 'assessments', assessId);
      try {
        await setDoc(assessRef, {
          employeeId: targetEmpId,
          employeeName: targetName,
          nip: targetNip,
          discResult: payload.discResult,
          competencyScores: payload.competencyScores,
          recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
          ownerUid: uid,
          createdAt: Timestamp.now(),
        });
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `assessments/${assessId}`);
      }
      return;
    }

    if (sessionToken) {
      let updatedEmployee: EmployeeRecord | undefined;
      if (payload.mode === 'new' && payload.newEmployee) {
        targetName = payload.newEmployee.fullName;
        targetNip = payload.newEmployee.nip;
        updatedEmployee = {
          id: targetEmpId,
          nip: targetNip,
          fullName: targetName,
          rankId: 'intern',
          departmentId: payload.newEmployee.departmentId,
          joinDate: new Date().toISOString().slice(0, 10),
          activeDaysInRank: 1,
          weeklyDutyHours: 0,
          ethicsDeductionPoints: 0,
          activeSP: 'None',
          fitAndProperStatus: passedStatus,
          prokerPresented: false,
          homRecommendation: 'Belum Ada',
          discResult: payload.discResult,
          competencyScores: payload.competencyScores,
          recommendedDepartmentId: payload.recommendedDepartmentId,
          infractionHistory: [],
          notes: `Hasil asesmen awal DISC (${payload.discResult.profileCode}) & uji pedoman.`,
          ownerUid: 'workspace_mirror',
        };
        setEmployees((prev) => [...prev, updatedEmployee!]);
      } else if (payload.existingEmployeeId) {
        const existingEmp = employees.find((e) => e.id === payload.existingEmployeeId);
        targetName = existingEmp?.fullName ?? 'Pegawai';
        targetNip = existingEmp?.nip ?? 'SA-GOV-0000';
        if (existingEmp) {
          updatedEmployee = {
            ...existingEmp,
            discResult: payload.discResult,
            competencyScores: payload.competencyScores,
            recommendedDepartmentId: payload.recommendedDepartmentId,
            fitAndProperStatus: passedStatus,
          };
          setEmployees((prev) =>
            prev.map((e) => (e.id === updatedEmployee!.id ? updatedEmployee! : e))
          );
        }
      }

      const newAssessment: SavedAssessmentSession = {
        id: `asmt_${Date.now()}`,
        employeeId: targetEmpId,
        employeeName: targetName,
        nip: targetNip,
        discResult: payload.discResult,
        competencyScores: payload.competencyScores,
        recommendedDepartmentId: payload.recommendedDepartmentId,
      };
      setAssessments((prev) => [newAssessment, ...prev]);

      await fetch('/api/hr/assessment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ assessment: newAssessment, employee: updatedEmployee }),
      });
    }
  };

  const handlePromoteEmployee = async (employee: EmployeeRecord, nextRankId: RankId) => {
    const promoted: EmployeeRecord = {
      ...employee,
      rankId: nextRankId,
      departmentId: employee.recommendedDepartmentId ?? employee.departmentId ?? null,
      activeDaysInRank: 0,
      fitAndProperStatus: 'Belum Tes',
      prokerPresented: false,
      homRecommendation: 'Belum Ada',
    };
    if (isAdminSession && uid) {
      const ref = doc(db, 'employees', employee.id);
      try {
        await updateDoc(ref, {
          rankId: promoted.rankId,
          departmentId: promoted.departmentId,
          activeDaysInRank: 0,
          fitAndProperStatus: 'Belum Tes',
          prokerPresented: false,
          homRecommendation: 'Belum Ada',
          updatedAt: Timestamp.now(),
        });
        await upsertPublicRoster(promoted);
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `employees/${employee.id}`);
      }
      return;
    }
    await handleUpdateEmployee(promoted);
  };

  const handleAssignDepartment = async (
    employee: EmployeeRecord,
    deptId: DepartmentId | null
  ) => {
    const updated = { ...employee, departmentId: deptId };
    if (isAdminSession && uid) {
      const ref = doc(db, 'employees', employee.id);
      try {
        await updateDoc(ref, {
          departmentId: deptId,
          updatedAt: Timestamp.now(),
        });
        await upsertPublicRoster(updated);
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `employees/${employee.id}`);
      }
      return;
    }
    await handleUpdateEmployee(updated);
  };

  // Tap ID Government Clock In & Clock Out handlers (Admin, HR, and Unauthenticated Kiosk)
  const handleClockIn = async (
    employee: EmployeeRecord,
    method: AttendanceMethod,
    rawTapSummary: string
  ) => {
    const alreadyOnDuty = attendanceLogs.find(
      (l) => l.employeeId === employee.id && l.status === 'on_duty'
    );
    if (alreadyOnDuty) {
      throw new Error(`${employee.fullName} saat ini masih berstatus Sedang Bertugas.`);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const dateStr = nowIso.slice(0, 10);
    const logId = `att_${Date.now()}`;

    const newLog: AttendanceRecord = {
      id: logId,
      employeeId: employee.id,
      nip: employee.nip,
      employeeName: employee.fullName,
      departmentId: employee.departmentId ?? null,
      rankId: employee.rankId,
      date: dateStr,
      clockInIso: nowIso,
      clockOutIso: null,
      durationHours: 0,
      status: 'on_duty',
      tapMethod: method,
      rawTapSummary: rawTapSummary.slice(0, 220),
      ownerUid: uid || 'workspace_mirror',
    };

    if (isAdminSession && uid) {
      const ref = doc(db, 'attendanceLogs', logId);
      try {
        await setDoc(ref, {
          employeeId: newLog.employeeId,
          nip: newLog.nip,
          employeeName: newLog.employeeName,
          departmentId: newLog.departmentId,
          rankId: newLog.rankId,
          date: newLog.date,
          clockInIso: newLog.clockInIso,
          clockOutIso: null,
          durationHours: 0,
          status: 'on_duty',
          tapMethod: newLog.tapMethod,
          rawTapSummary: newLog.rawTapSummary,
          ownerUid: uid,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `attendanceLogs/${logId}`);
      }
      return;
    }

    if (sessionToken) {
      setAttendanceLogs((prev) => [newLog, ...prev]);
      await fetch('/api/hr/clock-in', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ log: newLog }),
      });
      return;
    }

    // Public unauthenticated terminal mode
    const res = await fetch('/api/public/clock-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: employee.id,
        tapMethod: method,
        rawTapSummary,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; log?: AttendanceRecord; error?: string };
    if (!res.ok || !data.log) {
      throw new Error(data.error || 'Gagal mencatat Absen Masuk.');
    }
    setAttendanceLogs((prev) => [data.log!, ...prev]);
  };

  const handleClockOut = async (
    employee: EmployeeRecord,
    activeLog: AttendanceRecord
  ) => {
    const now = new Date();
    const nowIso = now.toISOString();
    const startMs = new Date(activeLog.clockInIso).getTime();
    const elapsedHours = Number.isNaN(startMs)
      ? 0.05
      : Math.max(0.01, Number(((now.getTime() - startMs) / 3600000).toFixed(2)));

    const nextWeeklyHours = Math.min(
      168,
      Number((employee.weeklyDutyHours + elapsedHours).toFixed(2))
    );

    if (isAdminSession && uid) {
      const logRef = doc(db, 'attendanceLogs', activeLog.id);
      const empRef = doc(db, 'employees', employee.id);
      try {
        await updateDoc(logRef, {
          clockOutIso: nowIso,
          durationHours: elapsedHours,
          status: 'completed',
          updatedAt: Timestamp.now(),
        });
        await updateDoc(empRef, {
          weeklyDutyHours: nextWeeklyHours,
          updatedAt: Timestamp.now(),
        });
        await upsertPublicRoster({ ...employee, weeklyDutyHours: nextWeeklyHours });
        setHasPendingSync(true);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `attendanceLogs/${activeLog.id}`);
      }
      return;
    }

    if (sessionToken) {
      setAttendanceLogs((prev) =>
        prev.map((l) =>
          l.id === activeLog.id
            ? { ...l, clockOutIso: nowIso, durationHours: elapsedHours, status: 'completed' }
            : l
        )
      );
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === employee.id ? { ...e, weeklyDutyHours: nextWeeklyHours } : e
        )
      );
      await fetch('/api/hr/clock-out', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          logId: activeLog.id,
          clockOutIso: nowIso,
          durationHours: elapsedHours,
          employeeId: employee.id,
          weeklyDutyHours: nextWeeklyHours,
        }),
      });
      return;
    }

    // Public unauthenticated terminal mode
    const res = await fetch('/api/public/clock-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: employee.id }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      log?: AttendanceRecord;
      weeklyDutyHours?: number;
      error?: string;
    };
    if (!res.ok || !data.log) {
      throw new Error(data.error || 'Gagal mencatat Absen Pulang.');
    }
    setAttendanceLogs((prev) =>
      prev.map((l) => (l.id === activeLog.id ? data.log! : l))
    );
    if (typeof data.weeklyDutyHours === 'number') {
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === employee.id ? { ...e, weeklyDutyHours: data.weeklyDutyHours! } : e
        )
      );
    }
  };

  const handleApplyEmployeeUpdatesFromSheet = async (
    updates: Array<{ employee: EmployeeRecord; fields: Partial<EmployeeRecord> }>
  ) => {
    if (!uid || updates.length === 0) return;
    for (const item of updates) {
      const ref = doc(db, 'employees', item.employee.id);
      try {
        await updateDoc(ref, {
          ...item.fields,
          updatedAt: Timestamp.now(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `employees/${item.employee.id}`);
      }
    }
  };

  const handleSaveInlineEmployeeAndPush = (updated: EmployeeRecord) => {
    const token = getAccessToken() || accessToken;
    if (token && workspaceConfig && driveAutoSyncConfirmed) {
      handleUpdateEmployee(updated).catch((err) => {
        setActionError(err instanceof Error ? err.message : 'Gagal memperbarui pegawai.');
      });
      return;
    }
    const nextEmployees = employees.map((e) => (e.id === updated.id ? updated : e));
    if (token && workspaceConfig) {
      setConfirmRequest({
        title: `Simpan Perubahan Baris "${updated.fullName}" ke Web & Drive`,
        description:
          'Perubahan sel yang Anda edit dari tabel web akan disimpan dan sinkronisasi otomatis real-time akan diaktifkan untuk sesi ini.',
        targetFileName: workspaceConfig.spreadsheetTitle,
        affectedSummary: [
          `Pegawai: ${updated.fullName} (${updated.nip})`,
          `Jabatan: ${updated.rankId} · Divisi: ${updated.departmentId || 'Kosong'}`,
          `Jam Duty: ${updated.weeklyDutyHours.toFixed(2)}j · Poin Etik: ${updated.ethicsDeductionPoints}`,
        ],
        confirmLabel: 'Simpan & Aktifkan Sinkron Otomatis',
        onConfirm: async () => {
          await handleUpdateEmployee(updated);
          setSheetSyncing(true);
          try {
            const res = await syncAllDataToSpreadsheet(workspaceConfig.spreadsheetId, token, {
              employees: nextEmployees,
              attendanceLogs,
              assessments,
              hrAccounts,
            });
            await saveWorkspaceConfig(
              res.info,
              res.syncedAt,
              true
            );
            const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
            setLiveSnapshot(snap);
            setHasPendingSync(false);
            setDriveAutoSyncConfirmed(true);
          } finally {
            setSheetSyncing(false);
          }
        },
      });
    } else {
      handleUpdateEmployee(updated).catch((err) => {
        setActionError(err instanceof Error ? err.message : 'Gagal memperbarui pegawai.');
      });
    }
  };

  const handleToggleAutoPull = async (enabled: boolean) => {
    if (!uid || !workspaceConfig) return;
    const ref = doc(db, 'workspaceConfigs', uid);
    try {
      await updateDoc(ref, {
        autoPullEnabled: enabled,
        updatedAt: Timestamp.now(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `workspaceConfigs/${uid}`);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-xs font-medium text-slate-500">Memuat portal kepegawaian...</div>
      </div>
    );
  }

  // Dual-Tab Login / Tap ID Government Terminal Gate
  if (!sessionUser || terminalLockedMode) {
    const showAdminFirstClaim =
      credTab === 'admin' && !authStatus.adminClaimed && !authStatus.hasEnvAdminPasscode;

    return (
      <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Top Brand + Dual-Tab Selector */}
          <div className="bg-white border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-slate-900">
                  Portal SDM &amp; Terminal Tap ID Government
                </h1>
                <p className="text-xs text-slate-500">
                  Pemerintah San Andreas · Autentikasi Admin/HR &amp; Presensi Pegawai
                </p>
              </div>
            </div>

            <div className="inline-flex border border-slate-300 bg-slate-50 p-1 gap-1">
              <button
                type="button"
                onClick={() => setLoginTab('admin_hr')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  loginTab === 'admin_hr'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Login Admin &amp; HR
              </button>
              <button
                type="button"
                onClick={() => setLoginTab('tap_id')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  loginTab === 'tap_id'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                Tap ID Government (Absensi)
              </button>
            </div>
          </div>

          {loginTab === 'admin_hr' ? (
            <div className="max-w-lg mx-auto bg-white border border-slate-200 p-7 space-y-5">
              {/* Role Switch: Admin vs HR */}
              <div className="grid grid-cols-2 border border-slate-200 bg-slate-50 p-1 gap-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setCredTab('admin');
                    setLoginUsername('admin');
                    setAuthError(null);
                  }}
                  className={`py-2 px-3 transition-colors cursor-pointer ${
                    credTab === 'admin'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Login Admin (Full &amp; Database)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCredTab('hr');
                    setLoginUsername('');
                    setAuthError(null);
                  }}
                  className={`py-2 px-3 transition-colors cursor-pointer ${
                    credTab === 'hr'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Login HR (Operasional)
                </button>
              </div>

              {sessionUser ? (
                <div className="space-y-4">
                  <div className="p-3 bg-slate-50 border border-slate-200 text-xs">
                    <div className="font-semibold text-slate-900">
                      Sesi Aktif: {sessionUser.displayName} ({sessionUser.role.toUpperCase()})
                    </div>
                    <div className="text-slate-500">Username: {sessionUser.username}</div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTerminalLockedMode(false)}
                      className="px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      Kembali ke Portal
                    </button>
                    <button
                      type="button"
                      onClick={handleLogoutAll}
                      className="px-4 py-2.5 border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Keluar
                    </button>
                  </div>
                </div>
              ) : showAdminFirstClaim ? (
                <form onSubmit={handleClaimAdmin} className="space-y-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <KeyRound className="w-3.5 h-3.5 text-slate-900" />
                      Setup Awal Administrator
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      Buat Password Admin Pertama Kali
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Buat password khusus Admin untuk membuka akses database Google Drive dan mengelola akun staf HR.
                    </p>
                  </div>

                  {authError && (
                    <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
                      {authError}
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Password Admin Baru (Min. 8 Karakter)
                      </label>
                      <input
                        type="password"
                        value={claimPassword}
                        onChange={(e) => setClaimPassword(e.target.value)}
                        placeholder="Masukkan password Admin..."
                        className="w-full px-3 py-2 border border-slate-300 text-sm text-slate-900"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Konfirmasi Password Admin
                      </label>
                      <input
                        type="password"
                        value={claimConfirm}
                        onChange={(e) => setClaimConfirm(e.target.value)}
                        placeholder="Ulangi password Admin..."
                        className="w-full px-3 py-2 border border-slate-300 text-sm text-slate-900"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {signingIn ? 'Mengaktifkan...' : 'Simpan Password & Masuk sebagai Admin'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-base font-bold text-slate-900">
                      {credTab === 'admin'
                        ? 'Masuk sebagai Administrator'
                        : 'Masuk sebagai Staf Human Resources (HR)'}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {credTab === 'admin'
                        ? 'Hanya Admin yang dapat mengakses database, kredensial HR, serta sinkronisasi otomatis Google Drive Spreadsheet.'
                        : 'Staf HR dapat mengakses penilaian DISC, pemetaan karir, direktori pegawai, serta terminal absensi Tap ID.'}
                    </p>
                  </div>

                  {authError && (
                    <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
                      {authError}
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {credTab === 'admin' ? 'Username Admin' : 'Username HR'}
                      </label>
                      <input
                        type="text"
                        value={loginUsername}
                        onChange={(e) => setLoginUsername(e.target.value)}
                        placeholder={credTab === 'admin' ? 'admin' : 'Contoh: hr.sarah'}
                        className="w-full px-3 py-2 border border-slate-300 font-mono text-sm text-slate-900"
                        required={credTab === 'hr'}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Masukkan password..."
                        className="w-full px-3 py-2 border border-slate-300 text-sm text-slate-900"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    {signingIn
                      ? 'Memverifikasi...'
                      : credTab === 'admin'
                      ? 'Masuk sebagai Admin'
                      : 'Masuk sebagai HR'}
                  </button>

                  {credTab === 'admin' && !firebaseUser && (
                    <div className="pt-3 border-t border-slate-200 space-y-2">
                      <div className="text-[11px] text-slate-500">
                        Opsional sebelum/sesudah login Admin: hubungkan akun Google Drive Admin agar Spreadsheet &amp; data password di Drive langsung dimuat otomatis ke web.
                      </div>
                      <GoogleSignInButton
                        onClick={handleConnectGoogleDrive}
                        disabled={signingIn}
                        label="Hubungkan Google Drive Admin"
                      />
                    </div>
                  )}

                  {credTab === 'admin' && firebaseUser && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                      Google Drive Admin terhubung: <strong>{firebaseUser.email}</strong>. Masukkan password Admin di atas untuk membuka portal &amp; database.
                    </div>
                  )}
                </form>
              )}
            </div>
          ) : (
            <TapIdAttendanceView
              employees={employees}
              attendanceLogs={attendanceLogs}
              stationAuthenticated={true}
              onClockIn={handleClockIn}
              onClockOut={handleClockOut}
              onSwitchToAdminLogin={() => setLoginTab('admin_hr')}
            />
          )}
        </div>

        <WorkspaceConfirmModal
          request={confirmRequest}
          busy={confirmBusy}
          onCancel={() => setConfirmRequest(null)}
        />
      </div>
    );
  }

  const currentNav =
    navItems.find((n) => n.id === activeSection) ?? navItems[0];
  const sheetDiffCount = liveSnapshot
    ? diffPegawaiRowsWithEmployees(liveSnapshot.pegawaiRows, employees).length
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center gap-3">
          <div className="w-7 h-7 bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 truncate">
              HR Pemerintah San Andreas
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {isAdminSession ? 'Mode Administrator' : 'Mode Staf HR'}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'drive_db' && (hasPendingSync || sheetDiffCount > 0) && (
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                      active ? 'bg-white text-slate-900' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {sheetDiffCount > 0 ? sheetDiffCount : '!'}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="text-xs">
            <div className="font-semibold text-slate-900 truncate">
              {sessionUser.displayName}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              @{sessionUser.username} · {sessionUser.role.toUpperCase()}
            </div>
            {isAdminSession && firebaseUser?.email && (
              <div className="text-[11px] text-emerald-700 truncate mt-0.5">
                Drive: {firebaseUser.email}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setLoginTab('tap_id');
              setTerminalLockedMode(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-200 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Mode Terminal Tap ID
          </button>

          <button
            type="button"
            onClick={handleLogoutAll}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">HR Pemerintah San Andreas</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setLoginTab('tap_id');
                  setTerminalLockedMode(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800"
              >
                <Lock className="w-3.5 h-3.5" />
                Mode Terminal Tap ID
              </button>
              <button
                type="button"
                onClick={handleLogoutAll}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 border border-slate-300 text-xs font-medium text-slate-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 border border-slate-200 text-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              Pemerintah San Andreas <span className="mx-1.5 text-slate-300">/</span>{' '}
              <span className="font-semibold text-slate-900">{currentNav.breadcrumb}</span>
            </div>
          </div>

          {isAdminSession && (
            <div className="flex items-center gap-2 shrink-0">
              {accessToken && workspaceConfig ? (
                <button
                  type="button"
                  disabled={sheetSyncing}
                  onClick={() => requestPushAllToSheets()}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    !driveAutoSyncConfirmed || hasPendingSync
                      ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">
                    {sheetSyncing
                      ? 'Menyinkronkan Drive...'
                      : !driveAutoSyncConfirmed
                      ? 'Aktifkan Sinkron Otomatis Drive'
                      : hasPendingSync
                      ? 'Sinkronkan Otomatis...'
                      : 'Drive Sinkron Real-Time'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveSection('drive_db')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Hubungkan Google Drive Admin</span>
                </button>
              )}
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {isAdminSession && !accessToken && activeSection !== 'drive_db' && (
            <div className="mb-4 p-3 bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-3">
              <span>
                Hubungkan akun Google Drive Admin untuk membuka database Spreadsheet secara otomatis ke web dan menyimpan kredensial HR ke Drive.
              </span>
              <button
                type="button"
                onClick={handleConnectGoogleDrive}
                className="px-3 py-1.5 bg-white text-slate-900 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Hubungkan Google Drive Sekarang
              </button>
            </div>
          )}

          {actionError && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-3">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="text-red-700 font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {dataLoading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 animate-pulse" />
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardView
                  employees={employees}
                  onStartNewAssessment={() => setActiveSection('assessment')}
                  onInspectCareer={(id) => {
                    setSelectedCareerEmployeeId(id);
                    setActiveSection('career');
                  }}
                />
              )}

              {activeSection === 'attendance' && (
                <TapIdAttendanceView
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  stationAuthenticated={true}
                  onClockIn={handleClockIn}
                  onClockOut={handleClockOut}
                />
              )}

              {activeSection === 'assessment' && (
                <AssessmentView
                  employees={employees}
                  assessments={assessments}
                  onSaveAssessment={handleSaveAssessment}
                  onNavigateToCareer={(id) => {
                    setSelectedCareerEmployeeId(id);
                    setActiveSection('career');
                  }}
                />
              )}

              {activeSection === 'career' && (
                <CareerMappingView
                  employees={employees}
                  selectedEmployeeId={selectedCareerEmployeeId}
                  onSelectEmployee={setSelectedCareerEmployeeId}
                  onPromoteEmployee={handlePromoteEmployee}
                  onAssignDepartment={handleAssignDepartment}
                  onStartAssessmentForEmployee={() => setActiveSection('assessment')}
                />
              )}

              {activeSection === 'employees' && (
                <EmployeesView
                  employees={employees}
                  onCreateEmployee={handleCreateEmployee}
                  onUpdateEmployee={handleUpdateEmployee}
                  onDeleteEmployee={handleDeleteEmployee}
                  onInspectCareer={(id) => {
                    setSelectedCareerEmployeeId(id);
                    setActiveSection('career');
                  }}
                />
              )}

              {activeSection === 'drive_db' && isAdminSession && (
                <GoogleSheetsDatabaseView
                  accessToken={accessToken}
                  workspaceConfig={workspaceConfig}
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  assessments={assessments}
                  hrAccounts={hrAccounts}
                  liveSnapshot={liveSnapshot}
                  syncing={sheetSyncing}
                  hasPendingSync={hasPendingSync}
                  hasEnvAdminPasscode={authStatus.hasEnvAdminPasscode}
                  onConnectGoogleWorkspace={handleConnectGoogleDrive}
                  onInitializeOrAttachSpreadsheet={() => requestPushAllToSheets()}
                  onPushAllToSheets={() => requestPushAllToSheets()}
                  onPullFromSheets={handlePullFromSheets}
                  onToggleAutoPull={handleToggleAutoPull}
                  onApplyEmployeeUpdatesFromSheet={handleApplyEmployeeUpdatesFromSheet}
                  onSaveInlineEmployeeAndPush={handleSaveInlineEmployeeAndPush}
                  onCreateHrAccount={handleCreateHrAccount}
                  onToggleHrAccountActive={handleToggleHrAccountActive}
                  onDeleteHrAccount={handleDeleteHrAccount}
                  onChangeAdminPassword={handleChangeAdminPassword}
                />
              )}

              {activeSection === 'handbook' && <HandbookReferenceView />}
            </>
          )}
        </main>
      </div>

      <WorkspaceConfirmModal
        request={confirmRequest}
        busy={confirmBusy}
        onCancel={() => setConfirmRequest(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalShell />
    </ErrorBoundary>
  );
}
