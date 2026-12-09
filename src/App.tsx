import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
import {
  createLocalClientToken,
  decodeLocalClientToken,
  fetchAuthLookupFromFirestore,
  getDeterministicPortalSyncKey,
  hashPasswordScryptClient,
  makeUniqueId,
  safeFetchJson,
  verifyScryptHashClient,
} from './utils/portalAuth';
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
  portalSyncKey: 'sa_hr_portal_sync_key',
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

function PortalShell() {
  // Firebase + Google Drive OAuth state (Google OAuth accessToken stays strictly in-memory)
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
  const [portalSyncKey, setPortalSyncKey] = useState<string | null>(() =>
    readStoredString(STORAGE_KEYS.portalSyncKey)
  );
  const [workspaceOwnerUid, setWorkspaceOwnerUid] = useState<string>(
    () => readStoredString(STORAGE_KEYS.workspaceOwnerUid) || 'workspace_mirror'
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

  // Raw Firestore & Mirror streams
  const [rawEmployees, setRawEmployees] = useState<EmployeeRecord[]>([]);
  const [rawAssessments, setRawAssessments] = useState<SavedAssessmentSession[]>([]);
  const [rawOfficialAttendance, setRawOfficialAttendance] = useState<AttendanceRecord[]>([]);
  const [rawPublicAttendance, setRawPublicAttendance] = useState<AttendanceRecord[]>([]);
  const [hrAccounts, setHrAccounts] = useState<HrAccountCredential[]>([]);
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceSheetConfig | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [hrFirestoreFallback, setHrFirestoreFallback] = useState(false);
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

  const reconcilingPublicRef = useRef(false);
  const syncedPortalSecretRef = useRef<string | null>(null);
  const hasRunBackfillRef = useRef(false);

  const persistPortalSession = useCallback(
    (token: string, user: AuthSessionUser, syncKey?: string, ownerUid?: string) => {
      setSessionToken(token);
      setSessionUser(user);
      if (syncKey) setPortalSyncKey(syncKey);
      if (ownerUid) setWorkspaceOwnerUid(ownerUid);
      try {
        window.localStorage.setItem(STORAGE_KEYS.sessionToken, token);
        window.localStorage.setItem(STORAGE_KEYS.sessionUser, JSON.stringify(user));
        if (syncKey) window.localStorage.setItem(STORAGE_KEYS.portalSyncKey, syncKey);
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
    setPortalSyncKey(null);
    setTerminalLockedMode(false);
    setHrFirestoreFallback(false);
    hasRunBackfillRef.current = false;
    try {
      window.localStorage.removeItem(STORAGE_KEYS.sessionToken);
      window.localStorage.removeItem(STORAGE_KEYS.sessionUser);
      window.localStorage.removeItem(STORAGE_KEYS.portalSyncKey);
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

  const fetchAuthStatus = useCallback(async () => {
    const res = await safeFetchJson<AuthServerStatus>('/api/auth/status');
    if (res.ok && res.json) {
      setAuthStatus(res.json);
      return;
    }
    if (res.apiUnavailable) {
      const fsAdmin = await fetchAuthLookupFromFirestore('admin');
      setAuthStatus((prev) => ({
        ...prev,
        adminClaimed: Boolean(
          fsAdmin &&
            fsAdmin.active === true &&
            fsAdmin.role === 'admin' &&
            fsAdmin.passwordHash?.startsWith('scrypt$')
        ),
      }));
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  // Verify persisted portal session on startup (supports server API, Netlify Functions, and static Netlify fallback)
  useEffect(() => {
    if (!sessionToken) return;
    let cancelled = false;

    (async () => {
      if (sessionToken.endsWith('.localclient')) {
        const localUser = decodeLocalClientToken(sessionToken);
        if (!localUser) {
          if (!cancelled) clearPortalSession();
          return;
        }
        const fsAcc = await fetchAuthLookupFromFirestore(localUser.username);
        if (localUser.role === 'hr' && fsAcc && fsAcc.active === false) {
          if (!cancelled) clearPortalSession();
          return;
        }
        const syncKey = portalSyncKey || (await getDeterministicPortalSyncKey());
        if (!cancelled) {
          persistPortalSession(
            sessionToken,
            localUser,
            syncKey,
            fsAcc?.ownerUid || workspaceOwnerUid
          );
        }
        return;
      }

      const res = await safeFetchJson<{
        user?: AuthSessionUser;
        portalSyncKey?: string;
        workspaceOwnerUid?: string;
      }>('/api/auth/session', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });

      if (cancelled) return;
      if (res.status === 401) {
        clearPortalSession();
        return;
      }
      if (res.ok && res.json?.user) {
        persistPortalSession(
          sessionToken,
          res.json.user,
          res.json.portalSyncKey,
          res.json.workspaceOwnerUid
        );
        return;
      }
      if (res.apiUnavailable && !portalSyncKey) {
        const syncKey = await getDeterministicPortalSyncKey();
        if (!cancelled && sessionUser) {
          persistPortalSession(sessionToken, sessionUser, syncKey, workspaceOwnerUid);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    sessionToken,
    sessionUser,
    portalSyncKey,
    workspaceOwnerUid,
    clearPortalSession,
    persistPortalSession,
  ]);

  useEffect(() => {
    const unsub = initAuth((fbUser, token) => {
      setFirebaseUser(fbUser);
      setAccessToken(token);
      if (!fbUser) {
        setLiveSnapshot(null);
        setAutoOpenedDrive(false);
        setDriveAutoSyncConfirmed(false);
        syncedPortalSecretRef.current = null;
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isAdminSession = sessionUser?.role === 'admin';
  const uid = firebaseUser?.uid ?? null;

  // Derived employees & attendanceLogs merging official Firestore + real-time publicAttendance
  const pendingHoursByEmpId = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of rawPublicAttendance) {
      if (!log.reconciled && log.status === 'completed' && log.employeeId) {
        const prev = map.get(log.employeeId) ?? 0;
        map.set(log.employeeId, Number((prev + (Number(log.durationHours) || 0)).toFixed(2)));
      }
    }
    return map;
  }, [rawPublicAttendance]);

  const employees = useMemo(() => {
    return rawEmployees
      .map((emp) => {
        const extra = pendingHoursByEmpId.get(emp.id) ?? 0;
        if (extra <= 0) return emp;
        return {
          ...emp,
          weeklyDutyHours: Math.min(168, Number(((emp.weeklyDutyHours || 0) + extra).toFixed(2))),
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [rawEmployees, pendingHoursByEmpId]);

  const attendanceLogs = useMemo(() => {
    const byId = new Map<string, AttendanceRecord>();
    for (const log of rawOfficialAttendance) {
      byId.set(log.id, log);
    }
    for (const pub of rawPublicAttendance) {
      if (!pub.reconciled) {
        const existing = byId.get(pub.id);
        if (!existing || (existing.status === 'on_duty' && pub.status === 'completed')) {
          byId.set(pub.id, pub);
        }
      } else if (!byId.has(pub.id)) {
        byId.set(pub.id, pub);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.clockInIso.localeCompare(a.clockInIso)
    );
  }, [rawOfficialAttendance, rawPublicAttendance]);

  const assessments = rawAssessments;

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

  // Authenticated session controls all roster & attendance access


  // Real-time stream 1: publicAttendance (always live so employees can Tap ID even when Admin/HR is logged out)
  useEffect(() => {
    if (!authReady) return;
    const pubAttQuery = query(
      collection(db, 'publicAttendance'),
      where('visibility', '==', 'public'),
      limit(500)
    );
    const unsub = onSnapshot(
      pubAttQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }));
        setRawPublicAttendance(list);
      },
      (err) => {
        console.warn('publicAttendance listener warning:', err);
      }
    );
    return unsub;
  }, [authReady]);

  // Real-time stream 2: Public Kiosk / Terminal Locked Mode -> Firestore publicRoster (no login required for attendance)
  useEffect(() => {
    if (!authReady || (sessionUser && !terminalLockedMode)) return;

    const rosterQuery = query(
      collection(db, 'publicRoster'),
      where('visibility', '==', 'public'),
      limit(500)
    );
    const unsubRoster = onSnapshot(
      rosterQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => {
          const raw = d.data() as {
            nip: string;
            fullName: string;
            rankId?: string;
            departmentId?: string | null;
            weeklyDutyHours?: number;
            ownerUid?: string;
          };
          return toEmployeeFromPublicRoster({
            id: d.id,
            nip: raw.nip,
            fullName: raw.fullName,
            rankId: raw.rankId,
            departmentId: raw.departmentId,
            weeklyDutyHours: raw.weeklyDutyHours,
            ownerUid: raw.ownerUid,
          });
        });
        if (list.length > 0) {
          setRawEmployees(list);
        } else {
          safeFetchJson<{
            employees?: Array<{
              id: string;
              nip: string;
              fullName: string;
              rankId?: string;
              departmentId?: string | null;
              weeklyDutyHours?: number;
            }>;
            attendanceLogs?: AttendanceRecord[];
          }>('/api/public/terminal-data').then((res) => {
            if (res.ok && res.json) {
              if (Array.isArray(res.json.employees) && res.json.employees.length > 0) {
                setRawEmployees(res.json.employees.map(toEmployeeFromPublicRoster));
              }
              if (Array.isArray(res.json.attendanceLogs) && res.json.attendanceLogs.length > 0) {
                setRawOfficialAttendance((prev) =>
                  prev.length === 0 ? res.json!.attendanceLogs! : prev
                );
              }
            }
          });
        }
      },
      (err) => {
        console.warn('publicRoster listener warning:', err);
      }
    );

    return () => {
      unsubRoster();
    };
  }, [authReady, sessionUser, terminalLockedMode, toEmployeeFromPublicRoster]);

  // Real-time stream 3: Admin Firestore collections (works with Google Auth OR password-only via syncKey across 30 concurrent users)
  useEffect(() => {
    if (!authReady || !isAdminSession) return;

    const logListenerError = (err: unknown, path: string) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        console.error(wrapped);
        setActionError(
          `Koneksi real-time ke ${path} terkendala izin Firestore. Pastikan Admin sudah menghubungkan Google Drive Admin minimal sekali.`
        );
      }
    };

    if (!uid) {
      if (!portalSyncKey) {
        setDataLoading(false);
        return;
      }
      setDataLoading(true);
      const unsubEmp = onSnapshot(
        query(collection(db, 'employees'), where('syncKey', '==', portalSyncKey), limit(500)),
        (snapshot) => {
          setRawEmployees(
            snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EmployeeRecord, 'id'>),
            }))
          );
          setDataLoading(false);
        },
        () => {
          setDataLoading(false);
          if (sessionToken) {
            safeFetchJson<{
              employees?: EmployeeRecord[];
              attendanceLogs?: AttendanceRecord[];
              assessments?: SavedAssessmentSession[];
            }>('/api/hr/workspace-data', {
              headers: { Authorization: `Bearer ${sessionToken}` },
            }).then((r) => {
              if (r.ok && r.json) {
                setRawEmployees(r.json.employees || []);
                setRawOfficialAttendance(r.json.attendanceLogs || []);
                setRawAssessments(r.json.assessments || []);
              }
            });
          }
        }
      );

      const unsubAssess = onSnapshot(
        query(collection(db, 'assessments'), where('syncKey', '==', portalSyncKey), limit(200)),
        (snapshot) => {
          setRawAssessments(
            snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<SavedAssessmentSession, 'id'>),
            }))
          );
        },
        () => {}
      );

      const unsubAtt = onSnapshot(
        query(collection(db, 'attendanceLogs'), where('syncKey', '==', portalSyncKey), limit(500)),
        (snapshot) => {
          setRawOfficialAttendance(
            snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<AttendanceRecord, 'id'>),
            }))
          );
        },
        () => {}
      );

      return () => {
        unsubEmp();
        unsubAssess();
        unsubAtt();
      };
    }

    setDataLoading(true);

    const empQuery = query(collection(db, 'employees'), limit(500));
    const unsubEmployees = onSnapshot(
      empQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<EmployeeRecord, 'id'>),
        }));
        setRawEmployees(list);
        setDataLoading(false);
      },
      (error) => {
        setDataLoading(false);
        logListenerError(error, 'employees');
      }
    );

    const assessQuery = query(collection(db, 'assessments'), limit(200));
    const unsubAssessments = onSnapshot(
      assessQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SavedAssessmentSession, 'id'>),
        }));
        setRawAssessments(list);
      },
      (error) => logListenerError(error, 'assessments')
    );

    const attQuery = query(collection(db, 'attendanceLogs'), limit(500));
    const unsubAttendance = onSnapshot(
      attQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }));
        setRawOfficialAttendance(list);
      },
      (error) => logListenerError(error, 'attendanceLogs')
    );

    const hrQuery = query(collection(db, 'hrAccounts'), limit(100));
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
      (error) => logListenerError(error, 'hrAccounts')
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
      (error) => logListenerError(error, `workspaceConfigs/${uid}`)
    );

    return () => {
      unsubEmployees();
      unsubAssessments();
      unsubAttendance();
      unsubHr();
      unsubWs();
    };
  }, [authReady, uid, isAdminSession, portalSyncKey, sessionToken]);

  // Real-time stream 4: HR multi-computer Firestore listeners (up to 30+ concurrent HR/staff sessions)
  useEffect(() => {
    if (!authReady || sessionUser?.role !== 'hr') return;

    const loadFromMirror = () => {
      if (!sessionToken || sessionToken.endsWith('.localclient')) {
        setDataLoading(false);
        return;
      }
      safeFetchJson<{
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
      }>('/api/hr/workspace-data', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      })
        .then((res) => {
          if (res.ok && res.json) {
            setRawEmployees(res.json.employees || []);
            setRawOfficialAttendance(res.json.attendanceLogs || []);
            setRawAssessments(res.json.assessments || []);
          }
        })
        .finally(() => setDataLoading(false));
    };

    if (!portalSyncKey || hrFirestoreFallback) {
      setDataLoading(true);
      loadFromMirror();
      const timer = window.setInterval(loadFromMirror, 10000);
      return () => window.clearInterval(timer);
    }

    setDataLoading(true);
    const empQuery = query(
      collection(db, 'employees'),
      where('syncKey', '==', portalSyncKey),
      limit(500)
    );
    const unsubEmp = onSnapshot(
      empQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<EmployeeRecord, 'id'>),
        }));
        setRawEmployees(list);
        setDataLoading(false);
      },
      () => {
        setHrFirestoreFallback(true);
        loadFromMirror();
      }
    );

    const assessQuery = query(
      collection(db, 'assessments'),
      where('syncKey', '==', portalSyncKey),
      limit(200)
    );
    const unsubAssess = onSnapshot(
      assessQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SavedAssessmentSession, 'id'>),
        }));
        setRawAssessments(list);
      },
      () => {}
    );

    const attQuery = query(
      collection(db, 'attendanceLogs'),
      where('syncKey', '==', portalSyncKey),
      limit(500)
    );
    const unsubAtt = onSnapshot(
      attQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }));
        setRawOfficialAttendance(list);
      },
      () => {}
    );

    return () => {
      unsubEmp();
      unsubAssess();
      unsubAtt();
    };
  }, [authReady, sessionUser?.role, sessionToken, portalSyncKey, hrFirestoreFallback]);

  // Admin: ensure /portalSecrets/hrAccess is provisioned in Firestore so HR sessions work across 30+ computers
  useEffect(() => {
    if (!isAdminSession || !uid) return;
    let cancelled = false;
    (async () => {
      const effectiveKey = portalSyncKey || (await getDeterministicPortalSyncKey());
      if (cancelled || !effectiveKey) return;
      if (!portalSyncKey) setPortalSyncKey(effectiveKey);
      if (syncedPortalSecretRef.current === effectiveKey) return;
      syncedPortalSecretRef.current = effectiveKey;
      setDoc(doc(db, 'portalSecrets', 'hrAccess'), {
        key: effectiveKey,
        ownerUid: uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        syncedPortalSecretRef.current = null;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminSession, uid, portalSyncKey]);

  // Admin: mirror hrAccounts into /authLookup/{usernameKey} so Admin/HR can log in on any computer
  useEffect(() => {
    if (!isAdminSession || !uid || hrAccounts.length === 0) return;
    hrAccounts.forEach((acc) => {
      const key = acc.username.trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,64}$/.test(key) || !acc.passwordHash.startsWith('scrypt$')) return;
      setDoc(doc(db, 'authLookup', key), {
        username: key,
        displayName: acc.displayName,
        role: acc.role,
        passwordHash: acc.passwordHash,
        active: acc.active,
        ownerUid: uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    });
  }, [isAdminSession, uid, hrAccounts]);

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
          visibility: 'public',
          ownerUid: uid,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking roster mirror sync
      }
    },
    [uid]
  );

  // Admin: atomically reconcile completed publicAttendance docs into attendanceLogs + employees + publicRoster (race-safe with runTransaction)
  useEffect(() => {
    if (!isAdminSession || !uid || !portalSyncKey || dataLoading || reconcilingPublicRef.current) {
      return;
    }
    const pendingCompleted = rawPublicAttendance.filter(
      (l) => !l.reconciled && l.status === 'completed' && l.employeeId
    );
    if (pendingCompleted.length === 0) return;

    reconcilingPublicRef.current = true;
    (async () => {
      try {
        for (const pub of pendingCompleted) {
          await runTransaction(db, async (tx) => {
            const pubRef = doc(db, 'publicAttendance', pub.id);
            const pubSnap = await tx.get(pubRef);
            if (!pubSnap.exists() || pubSnap.data()?.reconciled === true) {
              return;
            }
            const empRef = doc(db, 'employees', pub.employeeId);
            const empSnap = await tx.get(empRef);
            const addedHours = Number(pub.durationHours) || 0;

            tx.set(doc(db, 'attendanceLogs', pub.id), {
              employeeId: pub.employeeId,
              nip: pub.nip,
              employeeName: pub.employeeName,
              departmentId: pub.departmentId ?? null,
              rankId: pub.rankId,
              date: pub.date,
              clockInIso: pub.clockInIso,
              clockOutIso: pub.clockOutIso ?? null,
              durationHours: addedHours,
              status: 'completed',
              tapMethod: pub.tapMethod,
              rawTapSummary: (pub.rawTapSummary || '').slice(0, 220),
              syncKey: portalSyncKey,
              ownerUid: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            tx.update(pubRef, {
              reconciled: true,
              updatedAt: serverTimestamp(),
            });

            if (empSnap.exists()) {
              const empData = empSnap.data() as Partial<EmployeeRecord>;
              const nextHours = Math.min(
                168,
                Number(((empData.weeklyDutyHours || 0) + addedHours).toFixed(2))
              );
              tx.update(empRef, {
                weeklyDutyHours: nextHours,
                syncKey: portalSyncKey,
                updatedAt: serverTimestamp(),
              });
              tx.set(doc(db, 'publicRoster', pub.employeeId), {
                nip: (empData.nip || pub.nip).toUpperCase(),
                fullName: empData.fullName || pub.employeeName,
                rankId: empData.rankId || pub.rankId,
                departmentId: empData.departmentId ?? null,
                weeklyDutyHours: nextHours,
                visibility: 'public',
                ownerUid: uid,
                updatedAt: serverTimestamp(),
              });
            }
          });
        }
        setHasPendingSync(true);
      } catch (err) {
        console.warn('Reconcile publicAttendance warning:', err);
      } finally {
        reconcilingPublicRef.current = false;
      }
    })();
  }, [isAdminSession, uid, portalSyncKey, dataLoading, rawPublicAttendance]);

  // Admin: one-time per-session backfill of syncKey & publicRoster (prevents write storms across 30 users)
  useEffect(() => {
    if (!isAdminSession || !uid || !portalSyncKey || dataLoading || hasRunBackfillRef.current) {
      return;
    }
    if (rawEmployees.length === 0 && rawOfficialAttendance.length === 0) return;
    hasRunBackfillRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'publicRoster'), where('visibility', '==', 'public'), limit(500))
        );
        if (cancelled) return;
        const existingMap = new Map<
          string,
          { nip: string; fullName: string; rankId: string; weeklyDutyHours: number; departmentId: DepartmentId | null }
        >();
        snap.docs.forEach((d) => {
          const data = d.data() as {
            nip?: string;
            fullName?: string;
            rankId?: string;
            weeklyDutyHours?: number;
            departmentId?: DepartmentId | null;
          };
          existingMap.set(d.id, {
            nip: data.nip || '',
            fullName: data.fullName || '',
            rankId: data.rankId || 'intern',
            weeklyDutyHours: typeof data.weeklyDutyHours === 'number' ? data.weeklyDutyHours : 0,
            departmentId: data.departmentId ?? null,
          });
        });

        let batch = writeBatch(db);
        let ops = 0;
        const commitIfNeeded = async (force = false) => {
          if (ops >= 380 || (force && ops > 0)) {
            await batch.commit();
            batch = writeBatch(db);
            ops = 0;
          }
        };

        for (const emp of rawEmployees) {
          if (cancelled) break;
          if (emp.syncKey !== portalSyncKey) {
            batch.update(doc(db, 'employees', emp.id), {
              syncKey: portalSyncKey,
              updatedAt: serverTimestamp(),
            });
            ops++;
            await commitIfNeeded();
          }
          const prev = existingMap.get(emp.id);
          if (
            !prev ||
            prev.nip !== emp.nip ||
            prev.fullName !== emp.fullName ||
            prev.rankId !== emp.rankId ||
            prev.weeklyDutyHours !== emp.weeklyDutyHours ||
            (prev.departmentId ?? null) !== (emp.departmentId ?? null)
          ) {
            batch.set(doc(db, 'publicRoster', emp.id), {
              nip: emp.nip.toUpperCase(),
              fullName: emp.fullName,
              rankId: emp.rankId,
              departmentId: emp.departmentId ?? null,
              weeklyDutyHours: Number((emp.weeklyDutyHours ?? 0).toFixed(2)),
              visibility: 'public',
              ownerUid: uid,
              updatedAt: serverTimestamp(),
            });
            ops++;
            await commitIfNeeded();
          }
        }
        for (const log of rawOfficialAttendance) {
          if (cancelled) break;
          if (log.syncKey !== portalSyncKey) {
            batch.update(doc(db, 'attendanceLogs', log.id), {
              syncKey: portalSyncKey,
              updatedAt: serverTimestamp(),
            });
            ops++;
            await commitIfNeeded();
          }
        }
        await commitIfNeeded(true);
      } catch {
        // ignore non-critical backfill errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminSession, uid, portalSyncKey, dataLoading, rawEmployees, rawOfficialAttendance]);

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
          const existsInState = rawOfficialAttendance.some((l) => l.id === log.id);
          if (existsInState) {
            await updateDoc(doc(db, 'attendanceLogs', log.id), {
              clockOutIso: log.clockOutIso ?? null,
              durationHours: log.durationHours ?? 0,
              status: log.status,
              updatedAt: serverTimestamp(),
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
              ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
              ownerUid: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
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
            updatedAt: serverTimestamp(),
          });
          const emp = rawEmployees.find((e) => e.id === item.employeeId);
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
        if (!sessionToken.endsWith('.localclient')) {
          safeFetchJson('/api/admin/ack-public-logs', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({ logIds: ackedLogIds, employeeIds: ackedEmpIds }),
          }).catch(() => {});
        }
      }
    },
    [
      isAdminSession,
      sessionToken,
      uid,
      portalSyncKey,
      rawOfficialAttendance,
      rawEmployees,
      upsertPublicRoster,
    ]
  );

  // Admin: mirror hrAccounts + operational state to server when running with Node server backend
  useEffect(() => {
    if (!isAdminSession || !sessionToken || sessionToken.endsWith('.localclient')) return;
    const timer = window.setTimeout(() => {
      safeFetchJson<{
        pendingPublicLogs?: AttendanceRecord[];
        pendingEmployeeHours?: Array<{ employeeId: string; weeklyDutyHours: number }>;
      }>('/api/admin/sync-state', {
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
      }).then((res) => {
        if (!res.apiUnavailable) fetchAuthStatus();
        if (
          res.ok &&
          res.json &&
          (res.json.pendingPublicLogs?.length || res.json.pendingEmployeeHours?.length)
        ) {
          reconcilePendingPublicAttendance(
            res.json.pendingPublicLogs,
            res.json.pendingEmployeeHours
          );
        }
      });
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

  useEffect(() => {
    if (!isAdminSession || !uid || !claimedAdminHashDraft) return;
    const hash = claimedAdminHashDraft;
    setClaimedAdminHashDraft(null);
    const batch = writeBatch(db);
    batch.set(doc(db, 'hrAccounts', 'admin_primary'), {
      username: 'admin',
      displayName: 'Administrator Utama',
      role: 'admin',
      passwordHash: hash,
      active: true,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'authLookup', 'admin'), {
      username: 'admin',
      displayName: 'Administrator Utama',
      role: 'admin',
      passwordHash: hash,
      active: true,
      ownerUid: uid,
      updatedAt: serverTimestamp(),
    });
    batch.commit().catch(() => {});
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

  // Import Akun_HR rows read from Google Sheets back into Firestore + authLookup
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
          const key = acc.username.trim().toLowerCase();
          if (/^[a-z0-9._-]{2,64}$/.test(key)) {
            await setDoc(doc(db, 'authLookup', key), {
              username: key,
              displayName: acc.displayName,
              role: acc.role,
              passwordHash: acc.passwordHash,
              active: acc.active,
              ownerUid: uid,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      }
    },
    [uid, hrAccounts]
  );

  // Import Pegawai rows from Google Sheets into Firestore + publicRoster when Firestore is empty
  const importEmployeesFromSheetIfEmpty = useCallback(
    async (pegawaiRows: string[][]) => {
      if (!uid || pegawaiRows.length <= 1 || rawEmployees.length > 0) return;
      const parsed = parsePegawaiRowsToEmployees(pegawaiRows, uid, portalSyncKey || undefined);
      if (parsed.length === 0) return;
      const batch = writeBatch(db);
      for (const emp of parsed) {
        batch.set(doc(db, 'employees', emp.id), {
          nip: emp.nip,
          fullName: emp.fullName,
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
          discResult: emp.discResult,
          competencyScores: emp.competencyScores,
          recommendedDepartmentId: emp.recommendedDepartmentId ?? null,
          infractionHistory: emp.infractionHistory,
          notes: emp.notes,
          ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRoster', emp.id), {
          nip: emp.nip.toUpperCase(),
          fullName: emp.fullName,
          rankId: emp.rankId,
          departmentId: emp.departmentId ?? null,
          weeklyDutyHours: emp.weeklyDutyHours,
          visibility: 'public',
          ownerUid: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit().catch(() => {});
    },
    [uid, portalSyncKey, rawEmployees.length]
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
      if (snap.pegawaiRows.length > 1 && rawEmployees.length === 0) {
        await importEmployeesFromSheetIfEmpty(snap.pegawaiRows);
      }
      return snap;
    } finally {
      setSheetSyncing(false);
    }
  }, [
    accessToken,
    workspaceConfig?.spreadsheetId,
    syncParsedAccountsIntoFirestore,
    importEmployeesFromSheetIfEmpty,
    rawEmployees.length,
  ]);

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
            if (snap.pegawaiRows.length > 1 && rawEmployees.length === 0) {
              await importEmployeesFromSheetIfEmpty(snap.pegawaiRows);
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
    importEmployeesFromSheetIfEmpty,
    rawEmployees.length,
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

  // Admin / HR Password Auth handlers (Node API, Netlify Functions, + Static Netlify Client Fallback)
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
        adminAccountHash?: string;
        portalSyncKey?: string;
        error?: string;
      }>('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: claimPassword }),
      });

      if (res.apiUnavailable) {
        const fsAdmin = await fetchAuthLookupFromFirestore('admin');
        if (
          fsAdmin &&
          fsAdmin.active === true &&
          fsAdmin.role === 'admin' &&
          fsAdmin.passwordHash?.startsWith('scrypt$')
        ) {
          throw new Error(
            'Password Admin sudah dikonfigurasi. Silakan masuk menggunakan password Admin.'
          );
        }
        const adminHash = await hashPasswordScryptClient(claimPassword);
        const user: AuthSessionUser = {
          id: 'admin_primary',
          username: 'admin',
          displayName: 'Administrator Utama',
          role: 'admin',
        };
        const token = createLocalClientToken(user);
        const syncKey = await getDeterministicPortalSyncKey();
        persistPortalSession(token, user, syncKey, uid || 'workspace_mirror');
        setClaimedAdminHashDraft(adminHash);
        setAuthStatus((prev) => ({ ...prev, adminClaimed: true }));
        setClaimPassword('');
        setClaimConfirm('');
        setAdminLoginModalOpen(false);
        setTerminalLockedMode(false);
        return;
      }

      if (!res.ok || !res.json?.token || !res.json?.user) {
        throw new Error(res.json?.error || 'Gagal mengaktifkan password Admin.');
      }
      persistPortalSession(
        res.json.token,
        res.json.user,
        res.json.portalSyncKey,
        uid || 'workspace_mirror'
      );
      if (res.json.adminAccountHash) {
        setClaimedAdminHashDraft(res.json.adminAccountHash);
      }
      setClaimPassword('');
      setClaimConfirm('');
      setAdminLoginModalOpen(false);
      setTerminalLockedMode(false);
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
        portalSyncKey?: string;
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

      if (res.apiUnavailable) {
        if (credTab === 'hr' && !cleanUser) {
          throw new Error('Username HR wajib diisi.');
        }
        const lookupKey = cleanUser.toLowerCase();
        const fsAcc = await fetchAuthLookupFromFirestore(lookupKey);
        if (
          !fsAcc ||
          fsAcc.active !== true ||
          fsAcc.role !== credTab ||
          typeof fsAcc.passwordHash !== 'string' ||
          !(await verifyScryptHashClient(loginPassword, fsAcc.passwordHash))
        ) {
          throw new Error(
            credTab === 'admin'
              ? 'Username atau password Admin tidak valid.'
              : 'Username atau password HR tidak valid atau akun nonaktif.'
          );
        }
        const user: AuthSessionUser = {
          id: credTab === 'admin' ? 'admin_primary' : `hr_${lookupKey}`,
          username: fsAcc.username || lookupKey,
          displayName:
            fsAcc.displayName || (credTab === 'admin' ? 'Administrator Utama' : cleanUser),
          role: credTab,
        };
        const token = createLocalClientToken(user);
        const syncKey = await getDeterministicPortalSyncKey();
        persistPortalSession(token, user, syncKey, fsAcc.ownerUid || 'workspace_mirror');
      } else {
        if (!res.ok || !res.json?.token || !res.json?.user) {
          throw new Error(res.json?.error || 'Username atau password salah.');
        }
        persistPortalSession(
          res.json.token,
          res.json.user,
          res.json.portalSyncKey,
          res.json.workspaceOwnerUid
        );
      }

      setHrFirestoreFallback(false);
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

  const handleLogoutAll = async () => {
    const hadFirebaseUser = Boolean(firebaseUser) || sessionUser?.role === 'admin';
    clearPortalSession();
    setActiveSection('dashboard');
    setAdminLoginModalOpen(false);
    setActionError(null);
    setAuthError(null);
    setRawEmployees([]);
    setRawPublicAttendance([]);
    setRawAssessments([]);
    setRawOfficialAttendance([]);
    setHrAccounts([]);
    setWorkspaceConfig(null);
    setLiveSnapshot(null);
    setDriveAutoSyncConfirmed(false);
    setHasPendingSync(false);

    if (hadFirebaseUser) {
      await firebaseLogout();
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
    const cleanUsername = payload.username.trim();
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(cleanUsername)) {
      throw new Error('Username hanya boleh berisi huruf, angka, titik (.), garis bawah (_), atau strip (-).');
    }
    if (
      hrAccounts.some(
        (acc) => acc.username.toLowerCase() === cleanUsername.toLowerCase()
      )
    ) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan.`);
    }

    let passwordHash = '';
    if (!sessionToken.endsWith('.localclient')) {
      const hashRes = await safeFetchJson<{ passwordHash?: string; error?: string }>(
        '/api/auth/hash-password',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ password: payload.password }),
        }
      );
      if (!hashRes.apiUnavailable) {
        if (!hashRes.ok || !hashRes.json?.passwordHash) {
          throw new Error(hashRes.json?.error || 'Gagal mengenkripsi password.');
        }
        passwordHash = hashRes.json.passwordHash;
      }
    }
    if (!passwordHash) {
      passwordHash = await hashPasswordScryptClient(payload.password);
    }

    const accId = makeUniqueId('hr');
    const newAccount: HrAccountCredential = {
      id: accId,
      username: cleanUsername,
      displayName: payload.displayName,
      role: payload.role,
      passwordHash,
      active: true,
      ownerUid: uid || 'admin_local',
    };

    const nextAccounts = [...hrAccounts, newAccount];
    setHrAccounts(nextAccounts);

    if (uid) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'hrAccounts', accId), {
          username: newAccount.username,
          displayName: newAccount.displayName,
          role: newAccount.role,
          passwordHash: newAccount.passwordHash,
          active: true,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'authLookup', cleanUsername.toLowerCase()), {
          username: cleanUsername.toLowerCase(),
          displayName: newAccount.displayName,
          role: newAccount.role,
          passwordHash: newAccount.passwordHash,
          active: true,
          ownerUid: uid,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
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
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'hrAccounts', account.id), {
          active: nextActive,
          updatedAt: serverTimestamp(),
        });
        const key = account.username.trim().toLowerCase();
        if (/^[a-z0-9._-]{2,64}$/.test(key)) {
          batch.set(doc(db, 'authLookup', key), {
            username: key,
            displayName: account.displayName,
            role: account.role,
            passwordHash: account.passwordHash,
            active: nextActive,
            ownerUid: uid,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `hrAccounts/${account.id}`);
      }
    }
    setHasPendingSync(true);
  };

  const handleDeleteHrAccount = async (accountId: string) => {
    if (!isAdminSession) return;
    const target = hrAccounts.find((a) => a.id === accountId);
    const nextAccounts = hrAccounts.filter((a) => a.id !== accountId);
    setHrAccounts(nextAccounts);
    if (uid) {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'hrAccounts', accountId));
        if (target) {
          const key = target.username.trim().toLowerCase();
          if (/^[a-z0-9._-]{2,64}$/.test(key)) {
            batch.delete(doc(db, 'authLookup', key));
          }
        }
        await batch.commit();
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
    if (newPassword.length < 8 || newPassword.length > 128) {
      throw new Error('Password Admin baru minimal 8 karakter.');
    }

    let nextAdminHash = '';
    if (!sessionToken.endsWith('.localclient')) {
      const res = await safeFetchJson<{
        ok?: boolean;
        adminHash?: string;
        error?: string;
      }>('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.apiUnavailable) {
        if (!res.ok || !res.json?.adminHash) {
          throw new Error(res.json?.error || 'Gagal memperbarui password Admin.');
        }
        nextAdminHash = res.json.adminHash;
      }
    }

    if (!nextAdminHash) {
      const fsAdmin = await fetchAuthLookupFromFirestore('admin');
      if (
        fsAdmin &&
        typeof fsAdmin.passwordHash === 'string' &&
        !(await verifyScryptHashClient(currentPassword, fsAdmin.passwordHash))
      ) {
        throw new Error('Password Admin saat ini tidak sesuai.');
      }
      if (!uid) {
        throw new Error(
          'Hubungkan akun Google Drive Admin terlebih dahulu agar password baru tersimpan ke database.'
        );
      }
      nextAdminHash = await hashPasswordScryptClient(newPassword);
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
        passwordHash: nextAdminHash,
        active: true,
        ownerUid: uid,
      };
      const nextAccounts = existingAdminRow
        ? hrAccounts.map((h) => (h.id === adminDocId ? adminRecord : h))
        : [adminRecord, ...hrAccounts];
      setHrAccounts(nextAccounts);
      const batch = writeBatch(db);
      batch.set(doc(db, 'hrAccounts', adminDocId), {
        username: adminRecord.username,
        displayName: adminRecord.displayName,
        role: 'admin',
        passwordHash: adminRecord.passwordHash,
        active: true,
        ownerUid: uid,
        createdAt: existingAdminRow?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'authLookup', 'admin'), {
        username: 'admin',
        displayName: adminRecord.displayName,
        role: 'admin',
        passwordHash: adminRecord.passwordHash,
        active: true,
        ownerUid: uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setHasPendingSync(true);
    }
  };

  // Operational CRUD (real-time Firestore writeBatch for Admin & HR across 30+ computers, with server fallback)
  const canUseDirectFirestore =
    (isAdminSession && (Boolean(uid) || Boolean(portalSyncKey))) ||
    (sessionUser?.role === 'hr' && Boolean(portalSyncKey) && !hrFirestoreFallback);

  const getBaseWeeklyHours = useCallback(
    (empId: string, displayedHours: number) =>
      Math.max(0, Number((displayedHours - (pendingHoursByEmpId.get(empId) ?? 0)).toFixed(2))),
    [pendingHoursByEmpId]
  );

  const handleCreateEmployee = async (
    payload: Omit<EmployeeRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>
  ) => {
    const empId = makeUniqueId('emp');
    const targetOwnerUid = uid || workspaceOwnerUid || 'workspace_mirror';
    const cleanNip = payload.nip.trim().toUpperCase().slice(0, 32);
    const cleanFullName = payload.fullName.trim().slice(0, 100);
    const cleanDays = Math.min(5000, Math.max(0, Math.round(Number(payload.activeDaysInRank) || 0)));
    const cleanHours = Math.min(168, Math.max(0, Number((Number(payload.weeklyDutyHours) || 0).toFixed(2))));
    const cleanEthics = Math.min(500, Math.max(0, Math.round(Number(payload.ethicsDeductionPoints) || 0)));
    const cleanNotes = (payload.notes || '').slice(0, 1000);

    const createdEmp: EmployeeRecord = {
      ...payload,
      nip: cleanNip,
      fullName: cleanFullName,
      activeDaysInRank: cleanDays,
      weeklyDutyHours: cleanHours,
      ethicsDeductionPoints: cleanEthics,
      notes: cleanNotes,
      id: empId,
      ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
      ownerUid: targetOwnerUid,
    };

    if (canUseDirectFirestore) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'employees', empId), {
          ...createdEmp,
          departmentId: createdEmp.departmentId ?? null,
          ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
          ownerUid: targetOwnerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRoster', empId), {
          nip: cleanNip,
          fullName: cleanFullName,
          rankId: createdEmp.rankId,
          departmentId: createdEmp.departmentId ?? null,
          weeklyDutyHours: cleanHours,
          visibility: 'public',
          ownerUid: targetOwnerUid,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.CREATE, `employees/${empId}`);
        }
      }
    }

    if (sessionToken && !sessionToken.endsWith('.localclient')) {
      setRawEmployees((prev) => [...prev, createdEmp]);
      await safeFetchJson('/api/hr/employee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ employee: createdEmp }),
      });
    } else {
      throw new Error(
        'Gagal menyimpan pegawai ke Firestore. Pastikan Admin sudah menghubungkan Google Drive Admin minimal sekali.'
      );
    }
  };

  const handleUpdateEmployee = async (employee: EmployeeRecord) => {
    const baseHours = Math.min(168, Math.max(0, getBaseWeeklyHours(employee.id, employee.weeklyDutyHours)));
    const cleanDays = Math.min(5000, Math.max(0, Math.round(Number(employee.activeDaysInRank) || 0)));
    const cleanEthics = Math.min(500, Math.max(0, Math.round(Number(employee.ethicsDeductionPoints) || 0)));
    const cleanName = employee.fullName.trim().slice(0, 100);
    const cleanNotes = (employee.notes || '').slice(0, 1000);
    const targetOwnerUid = employee.ownerUid || uid || workspaceOwnerUid || 'workspace_mirror';

    if (canUseDirectFirestore) {
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'employees', employee.id), {
          fullName: cleanName,
          rankId: employee.rankId,
          departmentId: employee.departmentId ?? null,
          activeDaysInRank: cleanDays,
          weeklyDutyHours: baseHours,
          ethicsDeductionPoints: cleanEthics,
          activeSP: employee.activeSP,
          fitAndProperStatus: employee.fitAndProperStatus,
          prokerPresented: employee.prokerPresented,
          homRecommendation: employee.homRecommendation,
          infractionHistory: employee.infractionHistory.slice(0, 50),
          notes: cleanNotes,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRoster', employee.id), {
          nip: employee.nip.toUpperCase().slice(0, 32),
          fullName: cleanName,
          rankId: employee.rankId,
          departmentId: employee.departmentId ?? null,
          weeklyDutyHours: baseHours,
          visibility: 'public',
          ownerUid: targetOwnerUid,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.UPDATE, `employees/${employee.id}`);
        }
      }
    }

    if (sessionToken && !sessionToken.endsWith('.localclient')) {
      const updatedBase = { ...employee, fullName: cleanName, activeDaysInRank: cleanDays, ethicsDeductionPoints: cleanEthics, notes: cleanNotes, weeklyDutyHours: baseHours };
      setRawEmployees((prev) => prev.map((e) => (e.id === employee.id ? updatedBase : e)));
      await safeFetchJson('/api/hr/employee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ employee: updatedBase }),
      });
    }
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    if (canUseDirectFirestore) {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'employees', employeeId));
        batch.delete(doc(db, 'publicRoster', employeeId));
        await batch.commit();
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.DELETE, `employees/${employeeId}`);
        }
      }
    }

    if (sessionToken && !sessionToken.endsWith('.localclient')) {
      setRawEmployees((prev) => prev.filter((e) => e.id !== employeeId));
      await safeFetchJson(`/api/hr/employee/${encodeURIComponent(employeeId)}`, {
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
    const targetEmpId = payload.existingEmployeeId ?? makeUniqueId('emp');
    let targetName = '';
    let targetNip = '';
    const targetOwnerUid = uid || workspaceOwnerUid || 'workspace_mirror';

    const passedStatus =
      payload.competencyScores.overall >= 75
        ? 'Lulus'
        : payload.competencyScores.overall >= 60
        ? 'Lulus Bersyarat'
        : 'Tidak Lulus';

    const assessId = makeUniqueId('asmt');

    if (canUseDirectFirestore) {
      try {
        const batch = writeBatch(db);
        if (payload.mode === 'new' && payload.newEmployee) {
          targetName = payload.newEmployee.fullName.trim().slice(0, 100);
          targetNip = payload.newEmployee.nip.trim().toUpperCase().slice(0, 32);
          batch.set(doc(db, 'employees', targetEmpId), {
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
            ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
            ownerUid: targetOwnerUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'publicRoster', targetEmpId), {
            nip: targetNip,
            fullName: targetName,
            rankId: 'intern',
            departmentId: payload.newEmployee.departmentId ?? null,
            weeklyDutyHours: 0,
            visibility: 'public',
            ownerUid: targetOwnerUid,
            updatedAt: serverTimestamp(),
          });
        } else if (payload.existingEmployeeId) {
          const existingEmp = rawEmployees.find((e) => e.id === payload.existingEmployeeId);
          targetName = (existingEmp?.fullName ?? 'Pegawai').slice(0, 100);
          targetNip = (existingEmp?.nip ?? 'SA-GOV-0000').toUpperCase().slice(0, 32);
          batch.update(doc(db, 'employees', targetEmpId), {
            discResult: payload.discResult,
            competencyScores: payload.competencyScores,
            recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
            fitAndProperStatus: passedStatus,
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'assessments', assessId), {
          employeeId: targetEmpId,
          employeeName: targetName,
          nip: targetNip,
          discResult: payload.discResult,
          competencyScores: payload.competencyScores,
          recommendedDepartmentId: payload.recommendedDepartmentId ?? null,
          ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
          ownerUid: targetOwnerUid,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.WRITE, `assessments/${targetEmpId}`);
        }
      }
    }

    if (sessionToken && !sessionToken.endsWith('.localclient')) {
      let updatedEmployee: EmployeeRecord | undefined;
      if (payload.mode === 'new' && payload.newEmployee) {
        targetName = payload.newEmployee.fullName.trim().slice(0, 100);
        targetNip = payload.newEmployee.nip.trim().toUpperCase().slice(0, 32);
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
          ownerUid: targetOwnerUid,
        };
        setRawEmployees((prev) => [...prev, updatedEmployee!]);
      } else if (payload.existingEmployeeId) {
        const existingEmp = rawEmployees.find((e) => e.id === payload.existingEmployeeId);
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
          setRawEmployees((prev) =>
            prev.map((e) => (e.id === updatedEmployee!.id ? updatedEmployee! : e))
          );
        }
      }

      const newAssessment: SavedAssessmentSession = {
        id: assessId,
        employeeId: targetEmpId,
        employeeName: targetName,
        nip: targetNip,
        discResult: payload.discResult,
        competencyScores: payload.competencyScores,
        recommendedDepartmentId: payload.recommendedDepartmentId,
      };
      setRawAssessments((prev) => [newAssessment, ...prev]);

      await safeFetchJson('/api/hr/assessment', {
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
    const baseHours = getBaseWeeklyHours(employee.id, employee.weeklyDutyHours);
    const promoted: EmployeeRecord = {
      ...employee,
      rankId: nextRankId,
      departmentId: employee.recommendedDepartmentId ?? employee.departmentId ?? null,
      weeklyDutyHours: baseHours,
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

  // Tap ID Government Clock In & Clock Out handlers (works both when logged in AND when Admin/HR is logged out; race-safe across 30+ users)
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
    const dateStr = getIndonesiaDateString(now);
    const targetOwnerUid = uid || employee.ownerUid || workspaceOwnerUid || 'workspace_mirror';
    const isAuthenticatedOperational = Boolean(sessionUser) && canUseDirectFirestore && !terminalLockedMode;

    if (isAuthenticatedOperational) {
      const logId = makeUniqueId('att');
      try {
        await setDoc(doc(db, 'attendanceLogs', logId), {
          employeeId: employee.id,
          nip: employee.nip.toUpperCase().slice(0, 32),
          employeeName: employee.fullName.slice(0, 100),
          departmentId: employee.departmentId ?? null,
          rankId: employee.rankId,
          date: dateStr,
          clockInIso: nowIso,
          clockOutIso: null,
          durationHours: 0,
          status: 'on_duty',
          tapMethod: method,
          rawTapSummary: rawTapSummary.slice(0, 220),
          ...(portalSyncKey ? { syncKey: portalSyncKey } : {}),
          ownerUid: targetOwnerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.CREATE, `attendanceLogs/${logId}`);
        }
      }
    }

    // Real-time Firestore publicAttendance path (works even when Admin/HR is logged out across all computers)
    const pubLogId = makeUniqueId('pubatt');
    try {
      await setDoc(doc(db, 'publicAttendance', pubLogId), {
        employeeId: employee.id,
        nip: employee.nip.toUpperCase().slice(0, 32),
        employeeName: employee.fullName.slice(0, 100),
        departmentId: employee.departmentId ?? null,
        rankId: employee.rankId,
        date: dateStr,
        clockInIso: nowIso,
        clockOutIso: null,
        durationHours: 0,
        status: 'on_duty',
        tapMethod: method,
        rawTapSummary: rawTapSummary.slice(0, 220),
        visibility: 'public',
        reconciled: false,
        ownerUid: targetOwnerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    } catch {
      // fall through to API mirror if available
    }

    const res = await safeFetchJson<{ ok?: boolean; log?: AttendanceRecord; error?: string }>(
      '/api/public/clock-in',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: employee.id,
          tapMethod: method,
          rawTapSummary,
        }),
      }
    );
    if (!res.ok || !res.json?.log) {
      throw new Error(res.json?.error || 'Gagal mencatat Absen Masuk ke server real-time.');
    }
    setRawOfficialAttendance((prev) => [res.json!.log!, ...prev]);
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
      : Math.max(0.01, Math.min(48, Number(((now.getTime() - startMs) / 3600000).toFixed(2))));

    const isPublicLog =
      activeLog.id.startsWith('pubatt_') ||
      activeLog.visibility === 'public' ||
      rawPublicAttendance.some((p) => p.id === activeLog.id);

    if (isPublicLog) {
      await updateDoc(doc(db, 'publicAttendance', activeLog.id), {
        clockOutIso: nowIso,
        durationHours: elapsedHours,
        status: 'completed',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const targetOwnerUid = employee.ownerUid || uid || workspaceOwnerUid || 'workspace_mirror';

    if (canUseDirectFirestore) {
      try {
        await runTransaction(db, async (tx) => {
          const logRef = doc(db, 'attendanceLogs', activeLog.id);
          const empRef = doc(db, 'employees', employee.id);
          const [logSnap, empSnap] = await Promise.all([tx.get(logRef), tx.get(empRef)]);
          if (!logSnap.exists() || logSnap.data()?.status === 'completed') {
            return;
          }
          const currentHours = empSnap.exists()
            ? Number((empSnap.data() as Partial<EmployeeRecord>).weeklyDutyHours) || 0
            : getBaseWeeklyHours(employee.id, employee.weeklyDutyHours);
          const nextHours = Math.min(168, Number((currentHours + elapsedHours).toFixed(2)));

          tx.update(logRef, {
            clockOutIso: nowIso,
            durationHours: elapsedHours,
            status: 'completed',
            updatedAt: serverTimestamp(),
          });
          if (empSnap.exists()) {
            tx.update(empRef, {
              weeklyDutyHours: nextHours,
              updatedAt: serverTimestamp(),
            });
          }
          tx.set(doc(db, 'publicRoster', employee.id), {
            nip: employee.nip.toUpperCase().slice(0, 32),
            fullName: employee.fullName.slice(0, 100),
            rankId: employee.rankId,
            departmentId: employee.departmentId ?? null,
            weeklyDutyHours: nextHours,
            visibility: 'public',
            ownerUid: targetOwnerUid,
            updatedAt: serverTimestamp(),
          });
        });
        if (isAdminSession) setHasPendingSync(true);
        return;
      } catch (error) {
        if (isAdminSession && uid) {
          handleFirestoreError(error, OperationType.UPDATE, `attendanceLogs/${activeLog.id}`);
        }
      }
    }

    const baseHours = getBaseWeeklyHours(employee.id, employee.weeklyDutyHours);
    const nextBaseHours = Math.min(168, Number((baseHours + elapsedHours).toFixed(2)));

    if (sessionToken && !sessionToken.endsWith('.localclient')) {
      setRawOfficialAttendance((prev) =>
        prev.map((l) =>
          l.id === activeLog.id
            ? { ...l, clockOutIso: nowIso, durationHours: elapsedHours, status: 'completed' }
            : l
        )
      );
      setRawEmployees((prev) =>
        prev.map((e) =>
          e.id === employee.id ? { ...e, weeklyDutyHours: nextBaseHours } : e
        )
      );
      await safeFetchJson('/api/hr/clock-out', {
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
          weeklyDutyHours: nextBaseHours,
        }),
      });
      return;
    }

    const res = await safeFetchJson<{
      ok?: boolean;
      log?: AttendanceRecord;
      weeklyDutyHours?: number;
      error?: string;
    }>('/api/public/clock-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: employee.id }),
    });
    if (!res.ok || !res.json?.log) {
      throw new Error(res.json?.error || 'Gagal mencatat Absen Pulang.');
    }
    setRawOfficialAttendance((prev) =>
      prev.map((l) => (l.id === activeLog.id ? res.json!.log! : l))
    );
    if (typeof res.json.weeklyDutyHours === 'number') {
      setRawEmployees((prev) =>
        prev.map((e) =>
          e.id === employee.id ? { ...e, weeklyDutyHours: res.json!.weeklyDutyHours! } : e
        )
      );
    }
  };

  const handleApplyEmployeeUpdatesFromSheet = async (
    updates: Array<{ employee: EmployeeRecord; fields: Partial<EmployeeRecord> }>
  ) => {
    if (!uid || updates.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const item of updates) {
        const merged = { ...item.employee, ...item.fields };
        batch.update(doc(db, 'employees', item.employee.id), {
          ...item.fields,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicRoster', item.employee.id), {
          nip: merged.nip.toUpperCase(),
          fullName: merged.fullName,
          rankId: merged.rankId,
          departmentId: merged.departmentId ?? null,
          weeklyDutyHours: Number((merged.weeklyDutyHours ?? 0).toFixed(2)),
          visibility: 'public',
          ownerUid: merged.ownerUid || uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setHasPendingSync(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'employees');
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
      <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#0D1117] flex items-center justify-center p-6">
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] px-6 py-5 flex items-center gap-4">
          <img
            src="/assets/aistudio/logo_gov_95abdaf7.png"
            alt="Logo Pemerintah San Andreas"
            className="w-10 h-10 rounded-full object-contain shrink-0"
          />
          <span className="font-mono text-xs uppercase tracking-widest text-[#111113] dark:text-[#F3F1EC]">
            Memuat portal kepegawaian...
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
                  <button
                    type="button"
                    onClick={handleLogoutAll}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Logout
                  </button>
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
                    <button
                      type="button"
                      onClick={handleLogoutAll}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-3 px-4 border border-[#111113] dark:border-[#3B4659] bg-transparent font-display uppercase tracking-wider text-xs font-bold text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Logout Sesi Sekarang
                    </button>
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

          <button
            type="button"
            onClick={handleLogoutAll}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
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
              <button
                type="button"
                onClick={handleLogoutAll}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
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

            <button
              type="button"
              onClick={handleLogoutAll}
              title="Logout dari akun saat ini"
              className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>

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
