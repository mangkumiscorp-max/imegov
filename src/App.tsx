import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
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
  getAccessToken,
  getFirebaseIdToken,
  googleSignIn,
  initAuth,
  logout as firebaseLogout,
  refreshFirebaseIdToken,
} from './firebase';
import {
  createHrSpreadsheet,
  diffPegawaiRowsWithEmployees,
  ensureRequiredTabs,
  extractSpreadsheetIdFromInput,
  findExistingHrSpreadsheet,
  LiveSheetSnapshot,
  parseAbsensiRowsToAttendance,
  parseAsesmenRowsToAssessments,
  parseHrAccountsFromSheetRows,
  parsePegawaiRowsToEmployees,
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
import { makeUniqueId, safeFetchJson } from './utils/portalAuth';
import { getIndonesiaDateString } from './utils/indonesiaTime';
import { User } from 'firebase/auth';

type ActiveSection =
  | 'dashboard'
  | 'attendance'
  | 'assessment'
  | 'career'
  | 'employees'
  | 'drive_db'
  | 'handbook';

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
    label: 'Absensi Goverment',
    breadcrumb: 'Absensi Goverment & Presensi Pegawai',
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

const STORAGE_KEYS = {
  sessionToken: 'sa_hr_session_token',
  sessionUser: 'sa_hr_session_user',
  workspaceOwnerUid: 'sa_hr_workspace_owner_uid',
  terminalLocked: 'sa_hr_terminal_locked',
  theme: 'sa_hr_theme',
} as const;

function readStoredString(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readStoredJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function toEmployeeFromPublicRoster(item: {
  id: string;
  nip: string;
  fullName: string;
  rankId?: string;
  departmentId?: string | null;
  weeklyDutyHours?: number;
  ownerUid?: string;
}): EmployeeRecord {
  return {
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
    ownerUid: item.ownerUid || 'admin_primary',
  };
}

function PortalShell() {
  // Firebase Auth & Google Drive OAuth state (tokens kept strictly in-memory)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Persisted Portal Password Session state (never Google OAuth token)
  const [sessionToken, setSessionToken] = useState<string | null>(() =>
    readStoredString(STORAGE_KEYS.sessionToken)
  );
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(() =>
    readStoredJson<AuthSessionUser>(STORAGE_KEYS.sessionUser)
  );
  const [workspaceOwnerUid, setWorkspaceOwnerUid] = useState<string>(
    () => readStoredString(STORAGE_KEYS.workspaceOwnerUid) || 'admin_primary'
  );
  const [authStatus, setAuthStatus] = useState<AuthServerStatus>({
    adminClaimed: false,
    hasEnvAdminPasscode: false,
    hrAccountCount: 0,
  });

  // Login UI state (Admin/HR Login opens inside popup modal from bottom button)
  const [adminLoginModalOpen, setAdminLoginModalOpen] = useState(false);
  const [credTab, setCredTab] = useState<CredentialLoginTab>('admin');
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');
  const [adminOverrideUsername, setAdminOverrideUsername] = useState('admin');
  const [adminOverridePassword, setAdminOverridePassword] = useState('');
  const [adminOverrideBusy, setAdminOverrideBusy] = useState(false);
  const [adminOverrideError, setAdminOverrideError] = useState<string | null>(null);
  const [sessionChecking, setSessionChecking] = useState<boolean>(() =>
    Boolean(readStoredString(STORAGE_KEYS.sessionToken))
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [terminalLockedMode, setTerminalLockedMode] = useState<boolean>(
    () => readStoredString(STORAGE_KEYS.terminalLocked) === 'true'
  );
  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedCareerEmployeeId, setSelectedCareerEmployeeId] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return readStoredString(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // ignore storage errors
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0D1117' : '#F8F7F4');
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    if (!adminLoginModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !signingIn) {
        setAdminLoginModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adminLoginModalOpen, signingIn]);

  // Operational data backed by PostgreSQL + Real-time SSE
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

  const initialLoadDoneRef = useRef(false);

  const persistPortalSession = useCallback(
    (token: string, user: AuthSessionUser, ownerUid?: string) => {
      setSessionToken(token);
      setSessionUser(user);
      if (ownerUid) setWorkspaceOwnerUid(ownerUid);
      try {
        window.localStorage.setItem(STORAGE_KEYS.sessionToken, token);
        window.localStorage.setItem(STORAGE_KEYS.sessionUser, JSON.stringify(user));
        if (ownerUid) window.localStorage.setItem(STORAGE_KEYS.workspaceOwnerUid, ownerUid);
      } catch {
        // ignore storage quota errors
      }
    },
    []
  );

  const clearPortalSession = useCallback(() => {
    setSessionToken(null);
    setSessionUser(null);
    setTerminalLockedMode(false);
    initialLoadDoneRef.current = false;
    try {
      window.localStorage.removeItem(STORAGE_KEYS.sessionToken);
      window.localStorage.removeItem(STORAGE_KEYS.sessionUser);
      window.localStorage.removeItem(STORAGE_KEYS.workspaceOwnerUid);
      window.localStorage.removeItem(STORAGE_KEYS.terminalLocked);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      if (sessionUser && terminalLockedMode) {
        window.localStorage.setItem(STORAGE_KEYS.terminalLocked, 'true');
      } else {
        window.localStorage.removeItem(STORAGE_KEYS.terminalLocked);
      }
    } catch {
      // ignore
    }
  }, [sessionUser, terminalLockedMode]);

  const getAuthHeaders = useCallback(
    async (includeJson = false): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      const fbToken = getFirebaseIdToken() || (await refreshFirebaseIdToken());
      const bearer = sessionToken || fbToken;
      if (bearer) {
        headers.Authorization = `Bearer ${bearer}`;
      }
      if (fbToken) {
        headers['X-Firebase-Token'] = fbToken;
      }
      return headers;
    },
    [sessionToken]
  );

  const fetchAuthStatus = useCallback(async () => {
    const res = await safeFetchJson<AuthServerStatus>('/api/auth/status');
    if (res.ok && res.json) {
      setAuthStatus(res.json);
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  // Verify persisted portal session on startup against PostgreSQL-backed API
  useEffect(() => {
    if (!sessionToken) {
      setSessionChecking(false);
      return;
    }
    if (sessionToken.endsWith('.localclient')) {
      clearPortalSession();
      firebaseLogout().catch(() => {});
      setSessionChecking(false);
      return;
    }

    let cancelled = false;
    setSessionChecking(true);
    (async () => {
      try {
        const res = await safeFetchJson<{
          user?: AuthSessionUser;
          workspaceOwnerUid?: string;
        }>('/api/auth/session', {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });

        if (cancelled) return;
        if (res.status === 401) {
          clearPortalSession();
          firebaseLogout().catch(() => {});
          return;
        }
        if (res.ok && res.json?.user) {
          persistPortalSession(
            sessionToken,
            res.json.user,
            res.json.workspaceOwnerUid
          );
        }
      } finally {
        if (!cancelled) {
          setSessionChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionToken, clearPortalSession, persistPortalSession]);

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

  const onDutyCount = useMemo(() => {
    const activeIds = new Set<string>();
    for (const log of attendanceLogs) {
      if (log.status === 'on_duty' && log.employeeId) {
        activeIds.add(log.employeeId);
      }
    }
    return activeIds.size;
  }, [attendanceLogs]);

  const navItems = useMemo(() => {
    return ALL_NAV_ITEMS.filter((item) => !item.adminOnly || isAdminSession);
  }, [isAdminSession]);

  // Prevent HR user from ever staying on drive_db
  useEffect(() => {
    if (!isAdminSession && activeSection === 'drive_db') {
      setActiveSection('dashboard');
    }
  }, [isAdminSession, activeSection]);

  const loadPublicTerminalData = useCallback(async () => {
    const res = await safeFetchJson<{
      employees?: Array<{
        id: string;
        nip: string;
        fullName: string;
        rankId?: string;
        departmentId?: string | null;
        weeklyDutyHours?: number;
        ownerUid?: string;
      }>;
      attendanceLogs?: AttendanceRecord[];
      error?: string;
    }>('/api/public/terminal-data');

    if (res.ok && res.json) {
      setEmployees(
        Array.isArray(res.json.employees)
          ? res.json.employees.map(toEmployeeFromPublicRoster)
          : []
      );
      setAttendanceLogs(Array.isArray(res.json.attendanceLogs) ? res.json.attendanceLogs : []);
    }
  }, []);

  const loadWorkspaceData = useCallback(
    async (showLoader = false) => {
      if (!sessionUser) return;
      if (showLoader && !initialLoadDoneRef.current) {
        setDataLoading(true);
      }
      try {
        const headers = await getAuthHeaders();
        const res = await safeFetchJson<{
          employees?: EmployeeRecord[];
          attendanceLogs?: AttendanceRecord[];
          assessments?: SavedAssessmentSession[];
          error?: string;
        }>('/api/hr/workspace-data', { headers });

        if (res.status === 401) {
          clearPortalSession();
          firebaseLogout().catch(() => {});
          return;
        }
        if (res.ok && res.json) {
          setEmployees(Array.isArray(res.json.employees) ? res.json.employees : []);
          setAttendanceLogs(Array.isArray(res.json.attendanceLogs) ? res.json.attendanceLogs : []);
          setAssessments(Array.isArray(res.json.assessments) ? res.json.assessments : []);
          initialLoadDoneRef.current = true;
        } else if (res.json?.error) {
          setActionError(res.json.error);
        }
      } finally {
        setDataLoading(false);
      }
    },
    [sessionUser, getAuthHeaders, clearPortalSession]
  );

  const loadAdminBootstrap = useCallback(async () => {
    if (!isAdminSession) return;
    const headers = await getAuthHeaders();
    const res = await safeFetchJson<{
      hrAccounts?: HrAccountCredential[];
      workspaceConfig?: WorkspaceSheetConfig | null;
    }>('/api/admin/bootstrap', { headers });

    if (res.status === 401) {
      clearPortalSession();
      firebaseLogout().catch(() => {});
      return;
    }
    if (res.ok && res.json) {
      setHrAccounts(Array.isArray(res.json.hrAccounts) ? res.json.hrAccounts : []);
      setWorkspaceConfig(res.json.workspaceConfig ?? null);
    }
  }, [isAdminSession, getAuthHeaders, clearPortalSession]);

  // Initial load + Real-time SSE (Node) or fast polling (Netlify) across all cities
  useEffect(() => {
    if (!authReady || sessionChecking) return;
    const isTerminalView = !sessionUser || terminalLockedMode;
    let cancelled = false;
    let es: EventSource | null = null;
    let timer: number | null = null;

    const verifyActiveSession = async () => {
      if (!sessionToken || sessionToken.endsWith('.localclient')) return;
      const res = await safeFetchJson<{ user?: AuthSessionUser }>('/api/auth/session', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!cancelled && res.status === 401) {
        clearPortalSession();
        firebaseLogout().catch(() => {});
        loadPublicTerminalData();
        fetchAuthStatus();
      }
    };

    const refreshCurrentView = (showLoader = false) => {
      if (isTerminalView) {
        loadPublicTerminalData();
        if (sessionUser) {
          verifyActiveSession();
        }
      } else {
        loadWorkspaceData(showLoader);
        if (isAdminSession) {
          loadAdminBootstrap();
        }
      }
    };

    refreshCurrentView(!isTerminalView);

    (async () => {
      const health = await safeFetchJson<{ realtime?: 'sse' | 'polling' }>('/api/health');
      if (cancelled) return;
      const useSse = health.ok && health.json?.realtime === 'sse';

      if (useSse) {
        es = new EventSource('/api/events');
        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as { scope?: string };
            const scope = payload?.scope || 'all';
            if (scope === 'session_reset') {
              clearPortalSession();
              setActiveSection('dashboard');
              setAdminLoginModalOpen(false);
              setAssessments([]);
              setHrAccounts([]);
              setWorkspaceConfig(null);
              setLiveSnapshot(null);
              setDriveAutoSyncConfirmed(false);
              setHasPendingSync(false);
              firebaseLogout().catch(() => {});
              loadPublicTerminalData();
              fetchAuthStatus();
              return;
            }
            if (isTerminalView) {
              if (scope === 'attendance' || scope === 'employees' || scope === 'all') {
                loadPublicTerminalData();
              }
              if (
                isAdminSession &&
                (scope === 'attendance' || scope === 'employees' || scope === 'assessments')
              ) {
                setHasPendingSync(true);
              }
            } else if (scope === 'admin') {
              if (isAdminSession) {
                loadAdminBootstrap();
              }
              fetchAuthStatus();
            } else {
              loadWorkspaceData(false);
              if (isAdminSession && scope === 'all') {
                loadAdminBootstrap();
              }
              if (
                isAdminSession &&
                (scope === 'attendance' || scope === 'employees' || scope === 'assessments')
              ) {
                setHasPendingSync(true);
              }
            }
          } catch {
            refreshCurrentView(false);
          }
        };
      }

      const pollMs = useSse ? 30000 : 6000;
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          refreshCurrentView(false);
        }
      }, pollMs);
    })();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshCurrentView(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      es?.close();
      document.removeEventListener('visibilitychange', handleVisibility);
      if (timer !== null) {
        window.clearInterval(timer);
      }
    };
  }, [
    authReady,
    sessionChecking,
    sessionUser,
    sessionToken,
    terminalLockedMode,
    isAdminSession,
    clearPortalSession,
    loadPublicTerminalData,
    loadWorkspaceData,
    loadAdminBootstrap,
    fetchAuthStatus,
  ]);

  const saveWorkspaceConfig = useCallback(
    async (info: SpreadsheetInfo, syncedAt: string, autoPullEnabled = true) => {
      const headers = await getAuthHeaders(true);
      const res = await safeFetchJson<{
        workspaceConfig?: WorkspaceSheetConfig;
        error?: string;
      }>('/api/admin/workspace-config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          spreadsheetId: info.spreadsheetId,
          spreadsheetTitle: info.spreadsheetTitle,
          spreadsheetUrl: info.spreadsheetUrl,
          autoPullEnabled,
          lastSyncedAt: syncedAt,
        }),
      });
      if (!res.ok || !res.json?.workspaceConfig) {
        throw new Error(res.json?.error || 'Gagal menyimpan konfigurasi Google Drive.');
      }
      setWorkspaceConfig(res.json.workspaceConfig);
    },
    [getAuthHeaders]
  );

  // Import Akun_HR rows read from Google Sheets into PostgreSQL
  const syncParsedAccountsFromSheet = useCallback(
    async (akunRows: string[][]) => {
      if (!isAdminSession || akunRows.length <= 1) return;
      const parsedAccounts = parseHrAccountsFromSheetRows(
        akunRows,
        uid || workspaceOwnerUid || 'admin_primary'
      );
      if (parsedAccounts.length === 0) return;

      const changed = parsedAccounts.some((acc) => {
        const exists = hrAccounts.find((h) => h.id === acc.id);
        return (
          !exists ||
          exists.passwordHash !== acc.passwordHash ||
          exists.active !== acc.active ||
          exists.displayName !== acc.displayName
        );
      });
      if (!changed) return;

      const headers = await getAuthHeaders(true);
      const res = await safeFetchJson<{ hrAccounts?: HrAccountCredential[] }>(
        '/api/admin/sync-accounts-from-sheet',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ accounts: parsedAccounts }),
        }
      );
      if (res.ok && res.json?.hrAccounts) {
        setHrAccounts(res.json.hrAccounts);
      }
    },
    [isAdminSession, uid, workspaceOwnerUid, hrAccounts, getAuthHeaders]
  );

  // Hydrate all 4 Google Sheet Admin tabs (Pegawai, Absensi_Harian, Asesmen_DISC, Akun_HR)
  const hydrateAllTabsFromSnapshot = useCallback(
    async (snap: LiveSheetSnapshot, replaceMissing = false) => {
      if (!isAdminSession) return;
      const owner = uid || workspaceOwnerUid || 'admin_primary';
      const parsedEmployees = parsePegawaiRowsToEmployees(snap.pegawaiRows, owner);
      const parsedAttendance = parseAbsensiRowsToAttendance(snap.absensiRows, owner);
      const parsedAssessments = parseAsesmenRowsToAssessments(snap.asesmenRows);
      const parsedAccounts = parseHrAccountsFromSheetRows(snap.akunRows, owner);

      if (parsedEmployees.length === 0 && !replaceMissing) {
        if (parsedAccounts.length > 0) {
          await syncParsedAccountsFromSheet(snap.akunRows);
        }
        return;
      }

      const headers = await getAuthHeaders(true);
      const res = await safeFetchJson<{
        ok?: boolean;
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
        error?: string;
      }>('/api/admin/hydrate-from-sheet', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          employees: parsedEmployees,
          attendanceLogs: parsedAttendance,
          assessments: parsedAssessments,
          hrAccounts: parsedAccounts,
          replaceMissing,
        }),
      });

      if (!res.ok || !res.json) {
        throw new Error(res.json?.error || 'Gagal memuat 4 tab Google Sheet Admin ke portal.');
      }

      if (Array.isArray(res.json.employees)) setEmployees(res.json.employees);
      if (Array.isArray(res.json.attendanceLogs)) setAttendanceLogs(res.json.attendanceLogs);
      if (Array.isArray(res.json.assessments)) setAssessments(res.json.assessments);
      if (Array.isArray(res.json.hrAccounts)) setHrAccounts(res.json.hrAccounts);
      initialLoadDoneRef.current = true;
    },
    [isAdminSession, uid, workspaceOwnerUid, getAuthHeaders, syncParsedAccountsFromSheet]
  );

  const handlePullFromSheets = useCallback(async (): Promise<LiveSheetSnapshot | null> => {
    const token = getAccessToken() || accessToken;
    if (!token || !workspaceConfig?.spreadsheetId) return null;
    setSheetSyncing(true);
    try {
      const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
      setLiveSnapshot(snap);
      if (snap.akunRows.length > 1) {
        await syncParsedAccountsFromSheet(snap.akunRows);
      }
      if (snap.pegawaiRows.length > 1 && employees.length === 0) {
        await hydrateAllTabsFromSnapshot(snap, false);
      }
      return snap;
    } finally {
      setSheetSyncing(false);
    }
  }, [
    accessToken,
    workspaceConfig?.spreadsheetId,
    syncParsedAccountsFromSheet,
    hydrateAllTabsFromSnapshot,
    employees.length,
  ]);

  // Automatically open & load Admin's Google Drive Spreadsheet once connected
  useEffect(() => {
    if (!isAdminSession || !accessToken || autoOpenedDrive) return;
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
          const autoEnabled = workspaceConfig ? workspaceConfig.autoPullEnabled : true;
          if (!workspaceConfig) {
            await saveWorkspaceConfig(info, '', true);
          }
          const snap = await pullSpreadsheetLiveData(info.spreadsheetId, accessToken);
          if (!cancelled) {
            setLiveSnapshot(snap);
            setAutoOpenedDrive(true);
            if (autoEnabled) {
              setDriveAutoSyncConfirmed(true);
            }
            if (snap.akunRows.length > 1) {
              await syncParsedAccountsFromSheet(snap.akunRows);
            }
            if (snap.pegawaiRows.length > 1 && employees.length === 0) {
              await hydrateAllTabsFromSnapshot(snap, false);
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
    accessToken,
    autoOpenedDrive,
    workspaceConfig,
    saveWorkspaceConfig,
    syncParsedAccountsFromSheet,
    hydrateAllTabsFromSnapshot,
    employees.length,
  ]);

  // Real-time read-only polling from Google Sheets every 15s when enabled
  useEffect(() => {
    if (
      !isAdminSession ||
      !accessToken ||
      !workspaceConfig?.spreadsheetId ||
      !workspaceConfig.autoPullEnabled ||
      hasPendingSync ||
      sheetSyncing ||
      terminalLockedMode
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
    hasPendingSync,
    sheetSyncing,
    terminalLockedMode,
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
      sheetSyncing ||
      terminalLockedMode ||
      !initialLoadDoneRef.current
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
    terminalLockedMode,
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
          'Setelah dikonfirmasi sekali ini, seluruh perubahan data pegawai, Absensi Goverment, asesmen, dan akun HR akan disinkronkan otomatis ke Google Drive tanpa perlu konfirmasi berulang hingga Admin logout.',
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
            await saveWorkspaceConfig(res.info, res.syncedAt, true);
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

  const handleAttachCustomSpreadsheet = useCallback(
    (urlOrId: string) => {
      if (!isAdminSession) return;
      const token = getAccessToken() || accessToken;
      if (!token) {
        setActionError('Hubungkan akun Google Drive Admin terlebih dahulu.');
        return;
      }
      const spreadsheetId = extractSpreadsheetIdFromInput(urlOrId);
      if (!spreadsheetId) {
        setActionError(
          'Link atau ID Google Spreadsheet tidak valid. Tempel URL Google Sheets lengkap atau ID file-nya.'
        );
        return;
      }

      setConfirmRequest({
        title: 'Tautkan & Sinkronkan Spreadsheet Google Drive Anda',
        description:
          'Aplikasi akan memeriksa atau menambahkan tab wajib (Pegawai, Absensi_Harian, Asesmen_DISC, Akun_HR) pada Spreadsheet Anda dan mengaktifkan sinkronisasi otomatis real-time.',
        targetFileName: `Spreadsheet ID: ${spreadsheetId}`,
        affectedSummary: [
          `Tab ${TAB_PEGAWAI}: ${employees.length} baris pegawai (atau impor otomatis jika basis data web kosong)`,
          `Tab ${TAB_ABSENSI}: ${attendanceLogs.length} baris log absensi`,
          `Tab ${TAB_ASESMEN}: ${assessments.length} baris asesmen DISC`,
          `Tab ${TAB_AKUN_HR}: ${hrAccounts.length} baris akun HR ter-hash`,
        ],
        confirmLabel: 'Tautkan & Aktifkan Sinkron Otomatis',
        onConfirm: async () => {
          setSheetSyncing(true);
          try {
            const info = await ensureRequiredTabs(spreadsheetId, token);
            const existingSnap = await pullSpreadsheetLiveData(info.spreadsheetId, token);
            if (existingSnap.akunRows.length > 1) {
              await syncParsedAccountsFromSheet(existingSnap.akunRows);
            }
            let effectiveEmployees = employees;
            if (existingSnap.pegawaiRows.length > 1 && employees.length === 0) {
              await hydrateAllTabsFromSnapshot(existingSnap, false);
              effectiveEmployees = parsePegawaiRowsToEmployees(
                existingSnap.pegawaiRows,
                uid || workspaceOwnerUid || 'admin_primary'
              );
            }
            const res = await syncAllDataToSpreadsheet(info.spreadsheetId, token, {
              employees: effectiveEmployees,
              attendanceLogs,
              assessments,
              hrAccounts,
            });
            await saveWorkspaceConfig(res.info, res.syncedAt, true);
            const latestSnap = await pullSpreadsheetLiveData(info.spreadsheetId, token);
            setLiveSnapshot(latestSnap);
            setAutoOpenedDrive(true);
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
      employees,
      uid,
      workspaceOwnerUid,
      attendanceLogs,
      assessments,
      hrAccounts,
      syncParsedAccountsFromSheet,
      hydrateAllTabsFromSnapshot,
      saveWorkspaceConfig,
    ]
  );

  // Admin / HR Password Auth handlers (PostgreSQL-backed server API)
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
      const res = await safeFetchJson<{
        token?: string;
        user?: AuthSessionUser;
        error?: string;
      }>('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: claimPassword }),
      });

      if (!res.ok || !res.json?.token || !res.json?.user) {
        throw new Error(res.json?.error || 'Gagal mengaktifkan password Admin.');
      }

      persistPortalSession(res.json.token, res.json.user, uid || 'admin_primary');
      setClaimPassword('');
      setClaimConfirm('');
      setAdminLoginModalOpen(false);
      setTerminalLockedMode(false);
      setActiveSection('dashboard');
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
      const cleanUser =
        credTab === 'admin' ? loginUsername.trim() || 'admin' : loginUsername.trim();
      const res = await safeFetchJson<{
        token?: string;
        user?: AuthSessionUser;
        workspaceOwnerUid?: string;
        error?: string;
      }>('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          password: loginPassword,
          loginType: credTab,
        }),
      });

      if (!res.ok || !res.json?.token || !res.json?.user) {
        throw new Error(res.json?.error || 'Username atau password salah.');
      }

      persistPortalSession(res.json.token, res.json.user, res.json.workspaceOwnerUid);
      setLoginPassword('');
      setAdminLoginModalOpen(false);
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

  const performSessionClear = useCallback(async () => {
    const hadFirebaseUser = Boolean(firebaseUser);
    clearPortalSession();
    setActiveSection('dashboard');
    setAdminLoginModalOpen(false);
    setAdminOverridePassword('');
    setAdminOverrideError(null);
    setActionError(null);
    setAuthError(null);
    setAssessments([]);
    setHrAccounts([]);
    setWorkspaceConfig(null);
    setLiveSnapshot(null);
    setDriveAutoSyncConfirmed(false);
    setHasPendingSync(false);

    if (hadFirebaseUser) {
      await firebaseLogout();
    }
    await loadPublicTerminalData();
  }, [firebaseUser, clearPortalSession, loadPublicTerminalData]);

  const handleLogoutAll = async () => {
    if (!isAdminSession) {
      setAdminOverrideError(null);
      setAdminLoginModalOpen(true);
      return;
    }
    await performSessionClear();
  };

  const handleAdminAuthorizedLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminOverrideError(null);
    setAdminOverrideBusy(true);
    try {
      const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
        '/api/auth/admin-logout-override',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: adminOverrideUsername.trim() || 'admin',
            password: adminOverridePassword,
          }),
        }
      );
      if (!res.ok || !res.json?.ok) {
        throw new Error(res.json?.error || 'Password Admin tidak valid.');
      }
      await performSessionClear();
    } catch (err) {
      setAdminOverrideError(
        err instanceof Error ? err.message : 'Gagal memverifikasi otorisasi Admin.'
      );
    } finally {
      setAdminOverrideBusy(false);
    }
  };

  const handleResetAllSessions = async () => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat mereset seluruh sesi aktif.');
    }
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      '/api/admin/reset-all-sessions',
      {
        method: 'POST',
        headers,
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal mereset semua sesi aktif.');
    }
    await performSessionClear();
  };

  // Admin-only HR Account Management (PostgreSQL)
  const handleCreateHrAccount = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'hr' | 'admin';
  }) => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat membuat akun.');
    }
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ account?: HrAccountCredential; error?: string }>(
      '/api/admin/hr-accounts',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: makeUniqueId('hr'),
          username: payload.username.trim().toLowerCase(),
          displayName: payload.displayName.trim(),
          password: payload.password,
          role: payload.role,
        }),
      }
    );
    if (!res.ok || !res.json?.account) {
      throw new Error(res.json?.error || 'Gagal membuat akun HR.');
    }
    const created = res.json.account;
    setHrAccounts((prev) =>
      [...prev.filter((a) => a.id !== created.id), created].sort((a, b) =>
        a.username.localeCompare(b.username)
      )
    );
    setHasPendingSync(true);
  };

  const handleToggleHrAccountActive = async (account: HrAccountCredential) => {
    if (!isAdminSession) return;
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ account?: HrAccountCredential; error?: string }>(
      `/api/admin/hr-accounts/${encodeURIComponent(account.id)}/toggle`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ active: !account.active }),
      }
    );
    if (!res.ok || !res.json?.account) {
      throw new Error(res.json?.error || 'Gagal mengubah status akun HR.');
    }
    const updated = res.json.account;
    setHrAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setHasPendingSync(true);
  };

  const handleDeleteHrAccount = async (accountId: string) => {
    if (!isAdminSession) return;
    const headers = await getAuthHeaders();
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      `/api/admin/hr-accounts/${encodeURIComponent(accountId)}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal menghapus akun HR.');
    }
    setHrAccounts((prev) => prev.filter((a) => a.id !== accountId));
    setHasPendingSync(true);
  };

  const handleChangeAdminPassword = async (
    currentPassword: string,
    newPassword: string
  ) => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat mengubah password Admin.');
    }
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      '/api/admin/change-password',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ currentPassword, newPassword }),
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal memperbarui password Admin.');
    }
    await loadAdminBootstrap();
    setHasPendingSync(true);
  };

  // Operational CRUD (PostgreSQL + Real-time SSE)
  const handleCreateEmployee = async (
    payload: Omit<EmployeeRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>
  ) => {
    const empId = makeUniqueId('emp');
    const createdEmp: EmployeeRecord = {
      ...payload,
      nip: payload.nip.trim().toUpperCase().slice(0, 32),
      fullName: payload.fullName.trim().slice(0, 100),
      activeDaysInRank: Math.min(5000, Math.max(0, Math.round(Number(payload.activeDaysInRank) || 0))),
      weeklyDutyHours: Math.min(168, Math.max(0, Number((Number(payload.weeklyDutyHours) || 0).toFixed(2)))),
      ethicsDeductionPoints: Math.min(500, Math.max(0, Math.round(Number(payload.ethicsDeductionPoints) || 0))),
      notes: (payload.notes || '').slice(0, 1000),
      id: empId,
      ownerUid: uid || workspaceOwnerUid || 'admin_primary',
    };

    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; employee?: EmployeeRecord; error?: string }>(
      '/api/hr/employee',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'create', employee: createdEmp }),
      }
    );
    if (!res.ok || !res.json?.employee) {
      throw new Error(res.json?.error || 'Gagal menyimpan data pegawai ke database.');
    }
    const saved = res.json.employee;
    setEmployees((prev) =>
      [...prev.filter((e) => e.id !== saved.id), saved].sort((a, b) =>
        a.fullName.localeCompare(b.fullName)
      )
    );
    if (isAdminSession) setHasPendingSync(true);
  };

  const handleUpdateEmployee = async (employee: EmployeeRecord) => {
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; employee?: EmployeeRecord; error?: string }>(
      '/api/hr/employee',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'update', employee }),
      }
    );
    if (!res.ok || !res.json?.employee) {
      throw new Error(res.json?.error || 'Gagal memperbarui data pegawai.');
    }
    const saved = res.json.employee;
    setEmployees((prev) => prev.map((e) => (e.id === saved.id ? saved : e)));
    if (isAdminSession) setHasPendingSync(true);
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    const headers = await getAuthHeaders();
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      `/api/hr/employee/${encodeURIComponent(employeeId)}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal menghapus pegawai.');
    }
    setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
    setAttendanceLogs((prev) => prev.filter((l) => l.employeeId !== employeeId));
    setAssessments((prev) => prev.filter((a) => a.employeeId !== employeeId));
    if (isAdminSession) setHasPendingSync(true);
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
    const targetEmpId = payload.existingEmployeeId ?? makeUniqueId('emp');
    const passedStatus =
      payload.competencyScores.overall >= 75
        ? ('Lulus' as const)
        : payload.competencyScores.overall >= 60
        ? ('Lulus Bersyarat' as const)
        : ('Tidak Lulus' as const);

    const assessId = makeUniqueId('asmt');
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{
      ok?: boolean;
      assessment?: SavedAssessmentSession;
      error?: string;
    }>('/api/hr/assessment', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode: payload.mode,
        employeeId: targetEmpId,
        assessmentId: assessId,
        newEmployee:
          payload.mode === 'new' && payload.newEmployee
            ? {
                fullName: payload.newEmployee.fullName.trim().slice(0, 100),
                nip: payload.newEmployee.nip.trim().toUpperCase().slice(0, 32),
                departmentId: payload.newEmployee.departmentId ?? null,
                joinDate: getIndonesiaDateString(new Date()),
              }
            : undefined,
        discResult: payload.discResult,
        competencyScores: payload.competencyScores,
        recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
        passedStatus,
      }),
    });

    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal menyimpan hasil asesmen.');
    }

    await loadWorkspaceData(false);
    if (isAdminSession) setHasPendingSync(true);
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
    await handleUpdateEmployee(promoted);
  };

  const handleAssignDepartment = async (
    employee: EmployeeRecord,
    deptId: DepartmentId | null
  ) => {
    await handleUpdateEmployee({ ...employee, departmentId: deptId });
  };

  // Tap ID Government Clock In & Clock Out handlers (Atomic PostgreSQL transactions + real-time SSE)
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

    const useHrEndpoint = Boolean(sessionUser) && !terminalLockedMode;
    const headers = useHrEndpoint
      ? await getAuthHeaders(true)
      : { 'Content-Type': 'application/json' };

    const res = await safeFetchJson<{ ok?: boolean; log?: AttendanceRecord; error?: string }>(
      useHrEndpoint ? '/api/hr/clock-in' : '/api/public/clock-in',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          logId: makeUniqueId('att'),
          employeeId: employee.id,
          tapMethod: method,
          rawTapSummary,
        }),
      }
    );

    if (!res.ok || !res.json?.log) {
      throw new Error(res.json?.error || 'Gagal mencatat Absen Masuk ke database.');
    }

    const createdLog = res.json.log;
    setAttendanceLogs((prev) => [createdLog, ...prev.filter((l) => l.id !== createdLog.id)]);
    if (isAdminSession) setHasPendingSync(true);
  };

  const handleClockOut = async (
    employee: EmployeeRecord,
    activeLog: AttendanceRecord
  ) => {
    const useHrEndpoint = Boolean(sessionUser) && !terminalLockedMode;
    const headers = useHrEndpoint
      ? await getAuthHeaders(true)
      : { 'Content-Type': 'application/json' };

    const res = await safeFetchJson<{
      ok?: boolean;
      log?: AttendanceRecord;
      weeklyDutyHours?: number;
      error?: string;
    }>(useHrEndpoint ? '/api/hr/clock-out' : '/api/public/clock-out', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        employeeId: employee.id,
        logId: activeLog.id,
      }),
    });

    if (!res.ok || !res.json?.log) {
      throw new Error(res.json?.error || 'Gagal mencatat Absen Pulang.');
    }

    const updatedLog = res.json.log;
    setAttendanceLogs((prev) =>
      prev.map((l) => (l.id === updatedLog.id ? updatedLog : l))
    );
    if (typeof res.json.weeklyDutyHours === 'number') {
      const nextHours = res.json.weeklyDutyHours;
      setEmployees((prev) =>
        prev.map((e) => (e.id === employee.id ? { ...e, weeklyDutyHours: nextHours } : e))
      );
    }
    if (isAdminSession) setHasPendingSync(true);
  };

  const handleApplyEmployeeUpdatesFromSheet = async (
    updates: Array<{ employee: EmployeeRecord; fields: Partial<EmployeeRecord> }>
  ) => {
    if (!isAdminSession || updates.length === 0) return;
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      '/api/hr/employees/sheet-updates',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          updates: updates.map((item) => ({
            id: item.employee.id,
            fields: item.fields,
          })),
        }),
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal menerapkan pembaruan dari Google Sheets.');
    }
    await loadWorkspaceData(false);
    setHasPendingSync(true);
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
            await saveWorkspaceConfig(res.info, res.syncedAt, true);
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
    if (!isAdminSession || !workspaceConfig) return;
    const headers = await getAuthHeaders(true);
    const res = await safeFetchJson<{
      workspaceConfig?: WorkspaceSheetConfig;
      error?: string;
    }>('/api/admin/workspace-config/auto-pull', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ autoPullEnabled: enabled }),
    });
    if (!res.ok || !res.json?.workspaceConfig) {
      throw new Error(res.json?.error || 'Gagal mengubah pengaturan sinkron otomatis.');
    }
    setWorkspaceConfig(res.json.workspaceConfig);
  };

  const handleHydrateFromSheetReplace = async () => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat memuat penuh database dari Google Sheet.');
    }
    const token = getAccessToken() || accessToken;
    if (!token || !workspaceConfig?.spreadsheetId) {
      throw new Error('Hubungkan Google Drive Admin dan tautkan Spreadsheet terlebih dahulu.');
    }
    setSheetSyncing(true);
    try {
      const snap = await pullSpreadsheetLiveData(workspaceConfig.spreadsheetId, token);
      setLiveSnapshot(snap);
      await hydrateAllTabsFromSnapshot(snap, true);
      setHasPendingSync(false);
    } finally {
      setSheetSyncing(false);
    }
  };

  if (!authReady || sessionChecking) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#0D1117] flex items-center justify-center p-6">
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] px-6 py-5 flex items-center gap-4">
          <img
            src="/assets/aistudio/logo_gov_95abdaf7.png"
            alt="Logo Pemerintah San Andreas"
            className="w-10 h-10 rounded-full object-contain shrink-0"
          />
          <span className="font-mono text-xs uppercase tracking-widest text-[#111113] dark:text-[#F3F1EC]">
            Memeriksa sesi portal...
          </span>
        </div>
      </div>
    );
  }

  // Dual-Mode Gate: Initial screen goes straight to Absensi Goverment; Admin/HR Login opens via bottom popup button
  if (!sessionUser || terminalLockedMode) {
    const showAdminFirstClaim =
      credTab === 'admin' && !authStatus.adminClaimed && !authStatus.hasEnvAdminPasscode;

    return (
      <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#0D1117] py-5 sm:py-8 px-3.5 sm:px-6 flex flex-col justify-between">
        <div className="max-w-5xl w-full mx-auto space-y-5 sm:space-y-6">
          {/* Header Strip — Direct Absensi Goverment */}
          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] sm:shadow-[8px_8px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3.5">
                <img
                  src="/assets/aistudio/logo_gov_95abdaf7.png"
                  alt="Logo Pemerintah San Andreas"
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-contain shrink-0"
                />
                <h1 className="text-2xl sm:text-3xl font-bold text-[#111113] dark:text-[#F3F1EC] leading-none">
                  Absensi Goverment
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
                className="min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                <span className="font-mono text-[11px] uppercase font-bold hidden sm:inline">
                  {theme === 'dark' ? 'Terang' : 'Malam'}
                </span>
              </button>

              {sessionUser && (
                <>
                  <button
                    type="button"
                    onClick={() => setTerminalLockedMode(false)}
                    className="min-h-[44px] px-4 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
                  >
                    Kembali ke Portal
                  </button>
                  {isAdminSession && (
                    <button
                      type="button"
                      onClick={handleLogoutAll}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Logout
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <TapIdAttendanceView
            employees={employees}
            attendanceLogs={attendanceLogs}
            stationAuthenticated={true}
            onClockIn={handleClockIn}
            onClockOut={handleClockOut}
            onSwitchToAdminLogin={() => setAdminLoginModalOpen(true)}
          />
        </div>

        {/* Bottom Admin / HR Login Trigger */}
        <footer className="max-w-5xl w-full mx-auto mt-6 pt-4 border-t-2 border-[#111113]/20 dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#111113]/60 dark:text-[#F3F1EC]/60">
            Pemerintah San Andreas · Terminal Presensi Resmi
          </div>

          <button
            type="button"
            onClick={() => {
              setAuthError(null);
              setAdminLoginModalOpen(true);
            }}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
            {sessionUser ? 'Status Sesi & Portal Admin' : 'Admin / HR Login'}
          </button>
        </footer>

        {/* Popup Modal: Admin / HR Login */}
        {adminLoginModalOpen && (
          <div className="fixed inset-0 z-50 bg-[#111113]/70 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3.5 sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-login-popup-title"
              className="w-full max-w-[500px] my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-5 sm:p-7"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src="/assets/aistudio/logo_gov_95abdaf7.png"
                    alt="Logo Pemerintah San Andreas"
                    className="w-12 h-12 rounded-full object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="v1-label">Pemerintah San Andreas</div>
                    <h2
                      id="admin-login-popup-title"
                      className="text-xl sm:text-2xl font-bold text-[#111113] dark:text-[#F3F1EC] leading-tight"
                    >
                      {sessionUser ? 'Status Sesi Portal' : 'Admin & HR Login'}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => setAdminLoginModalOpen(false)}
                  aria-label="Tutup popup login"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <hr className="my-5 border border-[#111113] dark:border-[#3B4659]" />

              {sessionUser ? (
                <div className="space-y-4">
                  <div className="p-4 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-xs space-y-1">
                    <div className="v1-label">Sesi Aktif</div>
                    <div className="font-bold text-[#111113] dark:text-[#F3F1EC] text-sm">
                      {sessionUser.displayName} ({sessionUser.role.toUpperCase()})
                    </div>
                    <div className="font-mono text-[#111113]/70 dark:text-[#F3F1EC]/70">
                      @{sessionUser.username}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAdminLoginModalOpen(false);
                        setTerminalLockedMode(false);
                      }}
                      className="w-full min-h-[44px] py-3 px-4 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-sm font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
                    >
                      Kembali ke Portal SDM
                    </button>

                    {isAdminSession ? (
                      <button
                        type="button"
                        onClick={handleLogoutAll}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-3 px-4 border border-[#111113] dark:border-[#3B4659] bg-transparent font-display uppercase tracking-wider text-xs font-bold text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Logout Sesi Sekarang
                      </button>
                    ) : (
                      <form
                        onSubmit={handleAdminAuthorizedLogout}
                        className="p-4 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] space-y-3"
                      >
                        <div className="flex items-center gap-2 text-xs font-display uppercase tracking-wider font-bold text-[#9a3412] dark:text-[#fb923c]">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Sesi HR Terkunci · Logout Hanya Admin</span>
                        </div>
                        <p className="text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                          Staf HR tidak dapat melakukan logout mandiri. Masukkan kredensial Administrator untuk mengotorisasi logout di perangkat ini.
                        </p>
                        {adminOverrideError && (
                          <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] text-[11px] font-mono text-[#991b1b] dark:text-red-300">
                            {adminOverrideError}
                          </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={adminOverrideUsername}
                            onChange={(e) => setAdminOverrideUsername(e.target.value)}
                            placeholder="Username Admin (admin)"
                            className="min-h-[40px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                          />
                          <input
                            type="password"
                            value={adminOverridePassword}
                            onChange={(e) => setAdminOverridePassword(e.target.value)}
                            placeholder="Password Admin"
                            required
                            className="min-h-[40px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={adminOverrideBusy}
                          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          {adminOverrideBusy ? 'Memverifikasi Admin...' : 'Verifikasi Admin & Logout'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Role Switch: Admin vs HR */}
                  <div className="grid grid-cols-2 border border-[#111113] dark:border-[#3B4659] text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setCredTab('admin');
                        setLoginUsername('admin');
                        setAuthError(null);
                      }}
                      className={`min-h-[44px] py-2.5 px-3 font-mono text-[11px] uppercase tracking-wider font-bold transition-colors cursor-pointer ${
                        credTab === 'admin'
                          ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                          : 'bg-white dark:bg-[#161B22] text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:text-[#111113] dark:hover:text-[#F3F1EC]'
                      }`}
                    >
                      Admin (Full)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCredTab('hr');
                        setLoginUsername('');
                        setAuthError(null);
                      }}
                      className={`min-h-[44px] py-2.5 px-3 font-mono text-[11px] uppercase tracking-wider font-bold border-l border-[#111113] dark:border-[#3B4659] transition-colors cursor-pointer ${
                        credTab === 'hr'
                          ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                          : 'bg-white dark:bg-[#161B22] text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:text-[#111113] dark:hover:text-[#F3F1EC]'
                      }`}
                    >
                      Staf HR
                    </button>
                  </div>

                  {showAdminFirstClaim ? (
                    <form onSubmit={handleClaimAdmin} className="space-y-4">
                      <div className="space-y-1">
                        <div className="v1-label inline-flex items-center gap-1.5 text-[#d35400] dark:text-[#fb923c]">
                          <KeyRound className="w-3.5 h-3.5" />
                          Setup Awal Administrator
                        </div>
                        <h3 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                          Buat Password Admin Pertama Kali
                        </h3>
                        <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/75 leading-relaxed">
                          Tetapkan password Admin untuk membuka akses database Google Drive dan mengelola akun staf HR.
                        </p>
                      </div>

                      {authError && (
                        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs font-mono text-[#991b1b] dark:text-red-300">
                          {authError}
                        </div>
                      )}

                      <div className="space-y-3">
                        <div>
                          <label className="v1-label block mb-1">
                            Password Admin Baru (Min. 8 Karakter)
                          </label>
                          <input
                            type="password"
                            value={claimPassword}
                            onChange={(e) => setClaimPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                            required
                          />
                        </div>
                        <div>
                          <label className="v1-label block mb-1">
                            Konfirmasi Password Admin
                          </label>
                          <input
                            type="password"
                            value={claimConfirm}
                            onChange={(e) => setClaimConfirm(e.target.value)}
                            placeholder="••••••••"
                            className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                            required
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={signingIn}
                        className="w-full min-h-[46px] py-3 px-4 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-sm font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {signingIn ? 'Mengaktifkan...' : 'Simpan & Masuk sebagai Admin'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      {authError && (
                        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs font-mono text-[#991b1b] dark:text-red-300">
                          {authError}
                        </div>
                      )}

                      <div>
                        <label className="v1-label block mb-1">
                          {credTab === 'admin' ? 'Username Admin' : 'Username HR'}
                        </label>
                        <input
                          type="text"
                          value={loginUsername}
                          onChange={(e) => setLoginUsername(e.target.value)}
                          placeholder={credTab === 'admin' ? 'admin' : 'hr.sarah'}
                          className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                          required={credTab === 'hr'}
                        />
                      </div>

                      <div>
                        <label className="v1-label block mb-1">Password</label>
                        <input
                          type="password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                          required
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={signingIn}
                        className="w-full min-h-[46px] py-3 px-4 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-sm font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {signingIn
                          ? 'Memverifikasi...'
                          : credTab === 'admin'
                          ? 'Masuk sebagai Admin'
                          : 'Masuk sebagai HR'}
                      </button>

                      {credTab === 'admin' && !firebaseUser && (
                        <div className="pt-2">
                          <GoogleSignInButton
                            onClick={handleConnectGoogleDrive}
                            disabled={signingIn}
                            label="Hubungkan Google Drive"
                          />
                        </div>
                      )}

                      {credTab === 'admin' && firebaseUser && (
                        <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC] break-all">
                          DRIVE ADMIN TERHUBUNG: <strong>{firebaseUser.email}</strong>
                        </div>
                      )}
                    </form>
                  )}

                  <div className="pt-2 border-t border-[#111113]/15 dark:border-[#3B4659]">
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => setAdminLoginModalOpen(false)}
                      className="w-full min-h-[44px] py-2.5 px-4 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#0D1117] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Tutup &amp; Kembali ke Absensi
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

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

  const mobilePrimaryTabs: ActiveSection[] = ['dashboard', 'attendance', 'assessment', 'employees'];

  return (
    <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC] flex flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white dark:bg-[#161B22] border-r-2 border-[#111113] dark:border-[#3B4659] shrink-0 sticky top-0 h-screen">
        <div className="h-16 px-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center gap-3">
          <img
            src="/assets/aistudio/logo_gov_95abdaf7.png"
            alt="Logo Pemerintah San Andreas"
            className="w-9 h-9 rounded-full object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display uppercase text-sm font-bold text-[#111113] dark:text-[#F3F1EC] tracking-tight truncate">
              Portal SDM San Andreas
            </div>
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#d35400] dark:text-[#fb923c] truncate">
              {isAdminSession ? 'Administrator' : 'Staf HR'}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                    : 'text-[#111113]/80 dark:text-[#F3F1EC]/80 border border-transparent hover:border-[#111113] dark:hover:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530] hover:text-[#111113] dark:hover:text-[#F3F1EC]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="font-display uppercase tracking-wider text-xs font-bold truncate">
                    {item.label}
                  </span>
                </span>
                {item.id === 'drive_db' && (hasPendingSync || sheetDiffCount > 0) && (
                  <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 bg-[#d35400] text-white">
                    {sheetDiffCount > 0 ? sheetDiffCount : '!'}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t-2 border-[#111113] dark:border-[#3B4659] space-y-2.5 bg-[#F8F7F4] dark:bg-[#0D1117]">
          <div className="text-xs pb-1 border-b border-[#111113]/20 dark:border-[#3B4659]">
            <div className="font-bold text-[#111113] dark:text-[#F3F1EC] truncate">
              {sessionUser.displayName}
            </div>
            <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 truncate">
              @{sessionUser.username} · {sessionUser.role.toUpperCase()}
            </div>
            {isAdminSession && firebaseUser?.email && (
              <div className="font-mono text-[10px] text-emerald-800 dark:text-emerald-400 truncate mt-0.5">
                DRIVE: {firebaseUser.email}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#1E2530] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}
          </button>

          <button
            type="button"
            onClick={() => {
              setAdminLoginModalOpen(false);
              setTerminalLockedMode(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#1E2530] transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Mode Absensi Goverment
          </button>

          {isAdminSession ? (
            <button
              type="button"
              onClick={handleLogoutAll}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          ) : (
            <div className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-[#111113]/25 dark:border-[#3B4659] bg-white/70 dark:bg-[#161B22] text-[#111113]/65 dark:text-[#F3F1EC]/65 font-mono uppercase tracking-wider text-[10px] font-bold">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Logout Khusus Admin</span>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#111113]/65 dark:bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#161B22] h-full border-r-2 border-[#111113] dark:border-[#3B4659] flex flex-col z-10">
            <div className="h-14 px-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/assets/aistudio/logo_gov_95abdaf7.png"
                  alt="Logo Pemerintah San Andreas"
                  className="w-8 h-8 rounded-full object-contain shrink-0"
                />
                <span className="font-display uppercase text-sm font-bold text-[#111113] dark:text-[#F3F1EC] truncate">
                  Portal SDM San Andreas
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Tutup menu"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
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
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 font-display uppercase tracking-wider text-xs font-bold cursor-pointer ${
                      active
                        ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                        : 'text-[#111113]/80 dark:text-[#F3F1EC]/85 hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'drive_db' && (hasPendingSync || sheetDiffCount > 0) && (
                      <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 bg-[#d35400] text-white">
                        {sheetDiffCount > 0 ? sheetDiffCount : '!'}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t-2 border-[#111113] dark:border-[#3B4659] space-y-2.5 bg-[#F8F7F4] dark:bg-[#0D1117]">
              <div className="text-xs pb-1 border-b border-[#111113]/20 dark:border-[#3B4659]">
                <div className="font-bold text-[#111113] dark:text-[#F3F1EC] truncate">
                  {sessionUser.displayName}
                </div>
                <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 truncate">
                  @{sessionUser.username} · {sessionUser.role.toUpperCase()}
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                {theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setAdminLoginModalOpen(false);
                  setTerminalLockedMode(true);
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Mode Absensi Goverment
              </button>
              {isAdminSession ? (
                <button
                  type="button"
                  onClick={handleLogoutAll}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Logout
                </button>
              ) : (
                <div className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-[#111113]/25 dark:border-[#3B4659] bg-white/70 dark:bg-[#161B22] text-[#111113]/65 dark:text-[#F3F1EC]/65 font-mono uppercase tracking-wider text-[10px] font-bold">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Logout Khusus Admin</span>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white dark:bg-[#161B22] border-b-2 border-[#111113] dark:border-[#3B4659] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <img
              src="/assets/aistudio/logo_gov_95abdaf7.png"
              alt="Logo Pemerintah San Andreas"
              className="lg:hidden w-8 h-8 rounded-full object-contain shrink-0"
            />
            <div className="lg:hidden min-w-0">
              <div className="font-display text-sm font-bold uppercase text-[#111113] dark:text-[#F3F1EC] truncate leading-tight">
                {currentNav.label}
              </div>
              <div className="font-mono text-[9px] uppercase tracking-wider text-[#d35400] dark:text-[#fb923c] truncate">
                Pemprov San Andreas
              </div>
            </div>
            <div className="hidden lg:block font-mono text-[11px] uppercase tracking-[0.1em] text-[#111113]/60 dark:text-[#F3F1EC]/65 truncate">
              Pemerintah San Andreas <span className="mx-1.5 text-[#d35400] dark:text-[#fb923c] font-bold">/</span>{' '}
              <span className="font-bold text-[#111113] dark:text-[#F3F1EC]">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveSection('dashboard')}
              title="Jumlah pegawai yang sedang On Duty secara real-time"
              className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border border-[#15803d] dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap tabular-nums"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
              </span>
              <span>{onDutyCount} ON DUTY</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Malam'}
              title={theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}
              className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:px-2.5 inline-flex items-center justify-center gap-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              <span className="hidden md:inline font-mono text-[10px] font-bold uppercase tracking-wider">
                {theme === 'dark' ? 'Terang' : 'Malam'}
              </span>
            </button>

            {isAdminSession && (
              <>
                {accessToken && workspaceConfig ? (
                  <button
                    type="button"
                    disabled={sheetSyncing}
                    onClick={() => requestPushAllToSheets()}
                    className={`min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors ${
                      !driveAutoSyncConfirmed || hasPendingSync
                        ? 'bg-[#d35400] text-white hover:bg-[#111113]'
                        : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4]'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">
                      {sheetSyncing
                        ? 'Menyinkronkan Drive...'
                        : !driveAutoSyncConfirmed
                        ? 'Aktifkan Sinkron Otomatis'
                        : hasPendingSync
                        ? 'Sinkronkan Otomatis...'
                        : 'Drive Sinkron Real-Time'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveSection('drive_db')}
                    className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Hubungkan Drive Admin</span>
                  </button>
                )}
              </>
            )}

            {isAdminSession && (
              <button
                type="button"
                onClick={handleLogoutAll}
                title="Logout dari akun Admin saat ini"
                className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 pb-20 lg:pb-6 max-w-7xl w-full mx-auto">
          {isAdminSession && !accessToken && activeSection !== 'drive_db' && (
            <div className="mb-5 p-4 bg-[#111113] dark:bg-[#161B22] text-[#F8F7F4] border-2 border-[#111113] dark:border-[#ea6c1f] shadow-[4px_4px_0px_#d35400] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="font-mono leading-relaxed">
                Hubungkan akun Google Drive Admin agar Spreadsheet &amp; kredensial HR tersinkron otomatis ke Drive.
              </span>
              <button
                type="button"
                onClick={handleConnectGoogleDrive}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-white hover:text-[#111113] transition-colors cursor-pointer whitespace-nowrap"
              >
                Hubungkan Google Drive
              </button>
            </div>
          )}

          {actionError && (
            <div className="mb-5 p-3.5 bg-red-50 dark:bg-red-950/50 border-2 border-[#b91c1c] dark:border-red-700 text-xs font-mono text-[#991b1b] dark:text-red-300 flex items-center justify-between gap-3">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="min-h-[36px] px-2 font-display uppercase tracking-wider font-bold underline cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {dataLoading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] animate-pulse" />
              <div className="h-64 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] animate-pulse" />
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardView
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  onStartNewAssessment={() => setActiveSection('assessment')}
                  onInspectCareer={(id) => {
                    setSelectedCareerEmployeeId(id);
                    setActiveSection('career');
                  }}
                  onOpenAttendance={() => setActiveSection('attendance')}
                />
              )}

              {activeSection === 'attendance' && (
                <TapIdAttendanceView
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  stationAuthenticated={true}
                  showLiveOnDutySummary={true}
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
                  connectedGoogleEmail={firebaseUser?.email ?? null}
                  driveAutoSyncConfirmed={driveAutoSyncConfirmed}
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
                  onAttachCustomSpreadsheet={handleAttachCustomSpreadsheet}
                  onPushAllToSheets={() => requestPushAllToSheets()}
                  onPullFromSheets={handlePullFromSheets}
                  onHydrateFromSheetReplace={handleHydrateFromSheetReplace}
                  onToggleAutoPull={handleToggleAutoPull}
                  onApplyEmployeeUpdatesFromSheet={handleApplyEmployeeUpdatesFromSheet}
                  onSaveInlineEmployeeAndPush={handleSaveInlineEmployeeAndPush}
                  onCreateHrAccount={handleCreateHrAccount}
                  onToggleHrAccountActive={handleToggleHrAccountActive}
                  onDeleteHrAccount={handleDeleteHrAccount}
                  onChangeAdminPassword={handleChangeAdminPassword}
                  onResetAllSessions={handleResetAllSessions}
                />
              )}

              {activeSection === 'handbook' && <HandbookReferenceView />}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Cepat Seluler"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white dark:bg-[#161B22] border-t-2 border-[#111113] dark:border-[#3B4659] grid grid-cols-5 pb-[env(safe-area-inset-bottom)]"
      >
        {mobilePrimaryTabs.map((tabId) => {
          const item = navItems.find((n) => n.id === tabId);
          if (!item) return null;
          const Icon = item.icon;
          const active = activeSection === tabId;
          const shortLabel =
            tabId === 'dashboard'
              ? 'Ringkas'
              : tabId === 'attendance'
              ? 'Absensi'
              : tabId === 'assessment'
              ? 'Asesmen'
              : 'Pegawai';
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveSection(tabId)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
                active
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                  : 'text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="font-mono text-[9px] font-bold uppercase tracking-wider">
                {shortLabel}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
            !mobilePrimaryTabs.includes(activeSection)
              ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
              : 'text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
          }`}
        >
          <Menu className="w-4 h-4 shrink-0" />
          <span className="font-mono text-[9px] font-bold uppercase tracking-wider">
            Lainnya
          </span>
        </button>
      </nav>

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
