import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  BookOpen,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Send,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AssessmentView, SavedAssessmentSession } from './components/AssessmentView';
import { CareerMappingView } from './components/CareerMappingView';
import { DashboardView } from './components/DashboardView';
import { DiscordLeaveModal } from './components/DiscordLeaveModal';
import { EmployeesView } from './components/EmployeesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSheetsDatabaseView } from './components/GoogleSheetsDatabaseView';
import { HandbookReferenceView } from './components/HandbookReferenceView';
import { LeaveRequestsView } from './components/LeaveRequestsView';
import { SelfAssessmentModal } from './components/SelfAssessmentModal';
import { TapIdAttendanceView } from './components/TapIdAttendanceView';
import { WeeklyDutyRecapPanel } from './components/WeeklyDutyRecapPanel';
import { COMPETENCY_QUESTIONS, DISC_BLOCKS } from './data/assessmentQuestions';
import { compareEmployeesByHierarchy } from './data/handbookData';
import {
  AssessmentQuestionBank,
  AttendanceMethod,
  AttendanceRecord,
  AuthSessionUser,
  CompetencyQuestion,
  CompetencyScores,
  DepartmentId,
  DISCBlock,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HrAccountCredential,
  LeaveRequestRecord,
  RankId,
  WorkspaceSheetConfig,
} from './types/hr';
import { makeUniqueId, safeFetchJson } from './utils/portalAuth';
import { getIndonesiaDateString } from './utils/indonesiaTime';

type ActiveSection =
  | 'dashboard'
  | 'attendance'
  | 'leave_requests'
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
  sheetConnected?: boolean;
  sheetSource?: 'env' | 'server' | 'client' | 'none';
  scriptUrl?: string | null;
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
    id: 'leave_requests',
    label: 'Izin & Dinas Luar',
    breadcrumb: 'Tinjauan Pengajuan Izin & Dinas Luar (Discord)',
    icon: Send,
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
    label: 'Database Google Sheet',
    breadcrumb: 'Database Google Sheet (Tanpa Login) & Kredensial Admin',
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
  terminalLocked: 'sa_hr_terminal_locked',
  theme: 'sa_hr_theme',
  sheetScriptUrl: 'sa_hr_sheet_script_url',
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
  assessmentCompletedCount?: number;
  assessmentRetakeAllowed?: boolean;
  lastAssessmentAt?: string | null;
  fitAndProperStatus?: FitAndProperStatus;
  discProfileCode?: string | null;
  competencyOverall?: number;
}): EmployeeRecord {
  const overall = typeof item.competencyOverall === 'number' ? item.competencyOverall : 0;
  const code = item.discProfileCode || null;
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
    fitAndProperStatus: item.fitAndProperStatus || 'Belum Tes',
    prokerPresented: false,
    homRecommendation: 'Belum Ada',
    discResult: code
      ? {
          scores: { D: 50, I: 50, S: 50, C: 50 },
          adaptedScores: { D: 50, I: 50, S: 50, C: 50 },
          naturalScores: { D: 50, I: 50, S: 50, C: 50 },
          primaryType: (code[0] as 'D' | 'I' | 'S' | 'C') || 'D',
          secondaryType: (code[1] as 'D' | 'I' | 'S' | 'C') || null,
          profileCode: code,
          archetypeTitle: `Profil ${code}`,
          summary: '',
          communicationStyle: '',
          idealEnvironment: '',
          stressBehavior: '',
          strengths: [],
          developmentAreas: [],
          supervisionTips: [],
        }
      : null,
    competencyScores: {
      pemahaman_dasar: overall,
      sop_pelayanan: overall,
      etika_disiplin: overall,
      pengetahuan_divisi: overall,
      overall,
    },
    recommendedDepartmentId: null,
    infractionHistory: [],
    notes: '',
    assessmentCompletedCount:
      typeof item.assessmentCompletedCount === 'number' ? item.assessmentCompletedCount : 0,
    assessmentRetakeAllowed: Boolean(item.assessmentRetakeAllowed),
    lastAssessmentAt: item.lastAssessmentAt ?? null,
    ownerUid: item.ownerUid || 'admin_primary',
  };
}

function PortalShell() {
  // Persisted Google Apps Script Web App URL (fallback for Netlify before env var is added)
  const [sheetScriptUrl, setSheetScriptUrl] = useState<string>(
    () => readStoredString(STORAGE_KEYS.sheetScriptUrl) || ''
  );
  const [sheetConnected, setSheetConnected] = useState<boolean>(() =>
    Boolean(readStoredString(STORAGE_KEYS.sheetScriptUrl))
  );
  const [connectorSource, setConnectorSource] = useState<'env' | 'server' | 'client' | 'none'>('none');

  // Persisted Portal Password Session state (Zero Firebase / Zero Google OAuth)
  const [sessionToken, setSessionToken] = useState<string | null>(() =>
    readStoredString(STORAGE_KEYS.sessionToken)
  );
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(() =>
    readStoredJson<AuthSessionUser>(STORAGE_KEYS.sessionUser)
  );
  const [authStatus, setAuthStatus] = useState<AuthServerStatus>({
    adminClaimed: false,
    hasEnvAdminPasscode: false,
    hrAccountCount: 0,
    sheetConnected: false,
    sheetSource: 'none',
  });

  // Login UI state (Admin/HR Login opens inside popup modal from bottom button)
  const [adminLoginModalOpen, setAdminLoginModalOpen] = useState(false);
  const [credTab, setCredTab] = useState<CredentialLoginTab>('admin');
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');
  const [claimScriptUrl, setClaimScriptUrl] = useState('');
  const [employeeAssessmentModalOpen, setEmployeeAssessmentModalOpen] = useState(false);
  const [employeeDutyRecapId, setEmployeeDutyRecapId] = useState<string | null>(null);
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
    if (!adminLoginModalOpen && !employeeAssessmentModalOpen && !employeeDutyRecapId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !signingIn) {
        setAdminLoginModalOpen(false);
        setEmployeeAssessmentModalOpen(false);
        setEmployeeDutyRecapId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adminLoginModalOpen, employeeAssessmentModalOpen, employeeDutyRecapId, signingIn]);

  // Operational data backed directly by Google Sheet via Apps Script
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [assessments, setAssessments] = useState<SavedAssessmentSession[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([]);
  const [hrAccounts, setHrAccounts] = useState<HrAccountCredential[]>([]);
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceSheetConfig | null>(null);
  const [questionBank, setQuestionBank] = useState<AssessmentQuestionBank>({
    competencyQuestions: COMPETENCY_QUESTIONS,
    discBlocks: DISC_BLOCKS,
    updatedAt: null,
  });
  const [selfAssessmentEmployeeId, setSelfAssessmentEmployeeId] = useState<string | null>(null);
  const [discordModalOpen, setDiscordModalOpen] = useState(false);
  const [discordModalEmployeeId, setDiscordModalEmployeeId] = useState<string | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [leaveRequestsLoading, setLeaveRequestsLoading] = useState(false);
  const [discordBotConfigured, setDiscordBotConfigured] = useState(false);
  const [discordBotUsername, setDiscordBotUsername] = useState<string | undefined>(undefined);
  const [discordBotInviteUrl, setDiscordBotInviteUrl] = useState<string | undefined>(undefined);
  const [discordSynced, setDiscordSynced] = useState(false);
  const [discordMissingContentCount, setDiscordMissingContentCount] = useState(0);
  const [discordSyncWarning, setDiscordSyncWarning] = useState<string | undefined>(undefined);
  const [employeeLoginNip, setEmployeeLoginNip] = useState('');
  const [employeeLoginMatchedId, setEmployeeLoginMatchedId] = useState<string | null>(null);
  const [employeeLoginError, setEmployeeLoginError] = useState<string | null>(null);
  const [employeeLoginBusy, setEmployeeLoginBusy] = useState(false);
  const [autoLoginNotice, setAutoLoginNotice] = useState<string | null>(null);
  const [dismissedHrAssessmentBanner, setDismissedHrAssessmentBanner] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [sheetSyncing, setSheetSyncing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeSelfAssessmentEmployee = useMemo(() => {
    if (!selfAssessmentEmployeeId) return null;
    return employees.find((e) => e.id === selfAssessmentEmployeeId) ?? null;
  }, [employees, selfAssessmentEmployeeId]);

  const employeeLoginMatched = useMemo(() => {
    if (!employeeLoginMatchedId) return null;
    return employees.find((e) => e.id === employeeLoginMatchedId) ?? null;
  }, [employees, employeeLoginMatchedId]);

  const activeDutyRecapEmployee = useMemo(() => {
    if (!employeeDutyRecapId) return null;
    return employees.find((e) => e.id === employeeDutyRecapId) ?? null;
  }, [employees, employeeDutyRecapId]);

  const activeDiscordEmployee = useMemo(() => {
    if (!discordModalEmployeeId) return null;
    return employees.find((e) => e.id === discordModalEmployeeId) ?? null;
  }, [employees, discordModalEmployeeId]);

  const pendingLeaveCount = useMemo(
    () => leaveRequests.filter((r) => r.status === 'pending').length,
    [leaveRequests]
  );

  const pendingAssessmentCount = useMemo(() => {
    return employees.filter((e) => {
      const count =
        e.assessmentCompletedCount ??
        (e.discResult || e.fitAndProperStatus !== 'Belum Tes' ? 1 : 0);
      return count === 0;
    }).length;
  }, [employees]);

  const initialLoadDoneRef = useRef(false);
  const verifiedTokenRef = useRef<string | null>(null);

  const saveLocalScriptUrl = useCallback((url: string) => {
    const clean = url.trim();
    setSheetScriptUrl(clean);
    try {
      if (clean) {
        window.localStorage.setItem(STORAGE_KEYS.sheetScriptUrl, clean);
      } else {
        window.localStorage.removeItem(STORAGE_KEYS.sheetScriptUrl);
      }
    } catch {
      // ignore
    }
  }, []);

  const persistPortalSession = useCallback(
    (token: string, user: AuthSessionUser, alreadyVerified = false) => {
      if (alreadyVerified) {
        verifiedTokenRef.current = token;
        setSessionChecking(false);
      }
      setSessionToken(token);
      setSessionUser(user);
      try {
        window.localStorage.setItem(STORAGE_KEYS.sessionToken, token);
        window.localStorage.setItem(STORAGE_KEYS.sessionUser, JSON.stringify(user));
      } catch {
        // ignore storage quota errors
      }
    },
    []
  );

  const clearPortalSession = useCallback(() => {
    verifiedTokenRef.current = null;
    setSessionToken(null);
    setSessionUser(null);
    setTerminalLockedMode(false);
    initialLoadDoneRef.current = false;
    try {
      window.localStorage.removeItem(STORAGE_KEYS.sessionToken);
      window.localStorage.removeItem(STORAGE_KEYS.sessionUser);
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

  const getBaseHeaders = useCallback(
    (includeJson = false, overrideScriptUrl?: string): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      const effectiveUrl = overrideScriptUrl !== undefined ? overrideScriptUrl : sheetScriptUrl;
      if (effectiveUrl) {
        headers['X-Sheet-Script-Url'] = effectiveUrl;
      }
      return headers;
    },
    [sheetScriptUrl]
  );

  const getAuthHeaders = useCallback(
    (includeJson = false, overrideScriptUrl?: string): Record<string, string> => {
      const headers = getBaseHeaders(includeJson, overrideScriptUrl);
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      return headers;
    },
    [getBaseHeaders, sessionToken]
  );

  const fetchAuthStatus = useCallback(async () => {
    const res = await safeFetchJson<AuthServerStatus>('/api/auth/status', {
      headers: getBaseHeaders(false),
    });
    if (res.ok && res.json) {
      setAuthStatus(res.json);
      const isConnected = Boolean(res.json.sheetConnected);
      setSheetConnected(isConnected);
      if (res.json.sheetSource) {
        setConnectorSource(res.json.sheetSource);
      }
      if (isConnected && res.json.scriptUrl && res.json.scriptUrl !== sheetScriptUrl) {
        saveLocalScriptUrl(res.json.scriptUrl);
      }
    }
  }, [getBaseHeaders, sheetScriptUrl, saveLocalScriptUrl]);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  // Verify persisted portal session on startup against Google Sheet session_epoch
  useEffect(() => {
    if (!sessionToken) {
      setSessionChecking(false);
      return;
    }
    if (sessionToken.endsWith('.localclient')) {
      clearPortalSession();
      setSessionChecking(false);
      return;
    }
    if (verifiedTokenRef.current === sessionToken) {
      setSessionChecking(false);
      return;
    }

    let cancelled = false;
    setSessionChecking(true);
    (async () => {
      try {
        const res = await safeFetchJson<{ user?: AuthSessionUser }>('/api/auth/session', {
          headers: getAuthHeaders(false),
        });

        if (cancelled) return;
        if (res.status === 401) {
          clearPortalSession();
          return;
        }
        if (res.ok && res.json?.user) {
          verifiedTokenRef.current = sessionToken;
          persistPortalSession(sessionToken, res.json.user, true);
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
  }, [sessionToken, getAuthHeaders, clearPortalSession, persistPortalSession]);

  const isAdminSession = sessionUser?.role === 'admin';
  const isApproverSession = sessionUser?.role === 'approver';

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
    if (isApproverSession) {
      return ALL_NAV_ITEMS.filter(
        (item) =>
          item.id === 'leave_requests' ||
          item.id === 'attendance' ||
          item.id === 'handbook'
      );
    }
    return ALL_NAV_ITEMS.filter((item) => !item.adminOnly || isAdminSession);
  }, [isAdminSession, isApproverSession]);

  // Prevent HR/Approver users from accessing unauthorized sections
  useEffect(() => {
    if (!isAdminSession && activeSection === 'drive_db') {
      setActiveSection(isApproverSession ? 'leave_requests' : 'dashboard');
    } else if (
      isApproverSession &&
      activeSection !== 'leave_requests' &&
      activeSection !== 'attendance' &&
      activeSection !== 'handbook'
    ) {
      setActiveSection('leave_requests');
    }
  }, [isAdminSession, isApproverSession, activeSection]);

  const loadPublicTerminalData = useCallback(async () => {
    const res = await safeFetchJson<{
      sheetConnected?: boolean;
      scriptUrl?: string | null;
      sheetSource?: 'env' | 'server' | 'client' | 'none';
      employees?: Array<{
        id: string;
        nip: string;
        fullName: string;
        rankId?: string;
        departmentId?: string | null;
        weeklyDutyHours?: number;
        ownerUid?: string;
        assessmentCompletedCount?: number;
        assessmentRetakeAllowed?: boolean;
        lastAssessmentAt?: string | null;
        fitAndProperStatus?: FitAndProperStatus;
        discProfileCode?: string | null;
        competencyOverall?: number;
      }>;
      attendanceLogs?: AttendanceRecord[];
      questionBank?: AssessmentQuestionBank;
      error?: string;
    }>('/api/public/terminal-data', {
      headers: getBaseHeaders(false),
    });

    if (res.ok && res.json) {
      const isConnected = Boolean(res.json.sheetConnected);
      setSheetConnected(isConnected);
      if (res.json.sheetSource) {
        setConnectorSource(res.json.sheetSource);
      }
      if (isConnected && res.json.scriptUrl && res.json.scriptUrl !== sheetScriptUrl) {
        saveLocalScriptUrl(res.json.scriptUrl);
      }
      setEmployees(
        Array.isArray(res.json.employees)
          ? res.json.employees.map(toEmployeeFromPublicRoster)
          : []
      );
      setAttendanceLogs(Array.isArray(res.json.attendanceLogs) ? res.json.attendanceLogs : []);
      if (
        res.json.questionBank &&
        Array.isArray(res.json.questionBank.competencyQuestions) &&
        Array.isArray(res.json.questionBank.discBlocks)
      ) {
        setQuestionBank(res.json.questionBank);
      }
    }
  }, [getBaseHeaders, sheetScriptUrl, saveLocalScriptUrl]);

  const loadWorkspaceData = useCallback(
    async (showLoader = false, forceRefresh = false) => {
      if (!sessionUser) return;
      if (sessionUser.role === 'approver') {
        if (showLoader && !initialLoadDoneRef.current) {
          setDataLoading(true);
        }
        try {
          await loadPublicTerminalData();
          const headers = getAuthHeaders(false);
          const lrRes = await safeFetchJson<{
            leaveRequests?: LeaveRequestRecord[];
            botTokenConfigured?: boolean;
            botUsername?: string;
            botInviteUrl?: string;
            discordSynced?: boolean;
            missingMessageContentCount?: number;
            discordSyncWarning?: string;
          }>('/api/hr/leave-requests', { headers });
          if (lrRes.status === 401) {
            clearPortalSession();
            return;
          }
          if (lrRes.ok && lrRes.json) {
            setLeaveRequests(
              Array.isArray(lrRes.json.leaveRequests) ? lrRes.json.leaveRequests : []
            );
            setDiscordBotConfigured(Boolean(lrRes.json.botTokenConfigured));
            setDiscordBotUsername(lrRes.json.botUsername);
            setDiscordBotInviteUrl(lrRes.json.botInviteUrl);
            setDiscordSynced(Boolean(lrRes.json.discordSynced));
            setDiscordMissingContentCount(
              typeof lrRes.json.missingMessageContentCount === 'number'
                ? lrRes.json.missingMessageContentCount
                : 0
            );
            setDiscordSyncWarning(lrRes.json.discordSyncWarning);
          }
          initialLoadDoneRef.current = true;
          setActionError(null);
        } finally {
          setDataLoading(false);
          setSheetSyncing(false);
        }
        return;
      }
      if (showLoader && !initialLoadDoneRef.current) {
        setDataLoading(true);
      }
      if (forceRefresh) {
        setSheetSyncing(true);
      }
      try {
        const headers = getAuthHeaders(false);
        const url = forceRefresh ? '/api/hr/workspace-data?refresh=1' : '/api/hr/workspace-data';
        const res = await safeFetchJson<{
          sheetConnected?: boolean;
          scriptUrl?: string | null;
          sheetSource?: 'env' | 'server' | 'client' | 'none';
          employees?: EmployeeRecord[];
          attendanceLogs?: AttendanceRecord[];
          assessments?: SavedAssessmentSession[];
          questionBank?: AssessmentQuestionBank;
          error?: string;
        }>(url, { headers });

        if (res.status === 401) {
          clearPortalSession();
          return;
        }
        if (res.ok && res.json) {
          const isConnected = Boolean(res.json.sheetConnected);
          setSheetConnected(isConnected);
          if (res.json.sheetSource) {
            setConnectorSource(res.json.sheetSource);
          }
          if (isConnected && res.json.scriptUrl && res.json.scriptUrl !== sheetScriptUrl) {
            saveLocalScriptUrl(res.json.scriptUrl);
          }
          setEmployees(Array.isArray(res.json.employees) ? res.json.employees : []);
          setAttendanceLogs(Array.isArray(res.json.attendanceLogs) ? res.json.attendanceLogs : []);
          setAssessments(Array.isArray(res.json.assessments) ? res.json.assessments : []);
          if (
            res.json.questionBank &&
            Array.isArray(res.json.questionBank.competencyQuestions) &&
            Array.isArray(res.json.questionBank.discBlocks)
          ) {
            setQuestionBank(res.json.questionBank);
          }
          initialLoadDoneRef.current = true;
          setActionError(null);
          void (async () => {
            const lrRes = await safeFetchJson<{
              leaveRequests?: LeaveRequestRecord[];
              botTokenConfigured?: boolean;
              botUsername?: string;
              botInviteUrl?: string;
              discordSynced?: boolean;
              missingMessageContentCount?: number;
              discordSyncWarning?: string;
            }>('/api/hr/leave-requests', { headers });
            if (lrRes.ok && lrRes.json) {
              setLeaveRequests(
                Array.isArray(lrRes.json.leaveRequests) ? lrRes.json.leaveRequests : []
              );
              setDiscordBotConfigured(Boolean(lrRes.json.botTokenConfigured));
              setDiscordBotUsername(lrRes.json.botUsername);
              setDiscordBotInviteUrl(lrRes.json.botInviteUrl);
              setDiscordSynced(Boolean(lrRes.json.discordSynced));
              setDiscordMissingContentCount(
                typeof lrRes.json.missingMessageContentCount === 'number'
                  ? lrRes.json.missingMessageContentCount
                  : 0
              );
              setDiscordSyncWarning(lrRes.json.discordSyncWarning);
            }
          })();
        } else if (res.json?.error) {
          setActionError(res.json.error);
        }
      } finally {
        setDataLoading(false);
        setSheetSyncing(false);
      }
    },
    [sessionUser, getAuthHeaders, clearPortalSession, sheetScriptUrl, saveLocalScriptUrl, loadPublicTerminalData]
  );

  const loadLeaveRequests = useCallback(async () => {
    if (!sessionUser) return;
    setLeaveRequestsLoading(true);
    try {
      const headers = getAuthHeaders(false);
      const res = await safeFetchJson<{
        leaveRequests?: LeaveRequestRecord[];
        botTokenConfigured?: boolean;
        botUsername?: string;
        botInviteUrl?: string;
        discordSynced?: boolean;
        missingMessageContentCount?: number;
        discordSyncWarning?: string;
      }>('/api/hr/leave-requests', { headers });
      if (res.status === 401) {
        clearPortalSession();
        return;
      }
      if (res.ok && res.json) {
        setLeaveRequests(
          Array.isArray(res.json.leaveRequests) ? res.json.leaveRequests : []
        );
        setDiscordBotConfigured(Boolean(res.json.botTokenConfigured));
        setDiscordBotUsername(res.json.botUsername);
        setDiscordBotInviteUrl(res.json.botInviteUrl);
        setDiscordSynced(Boolean(res.json.discordSynced));
        setDiscordMissingContentCount(
          typeof res.json.missingMessageContentCount === 'number'
            ? res.json.missingMessageContentCount
            : 0
        );
        setDiscordSyncWarning(res.json.discordSyncWarning);
      }
    } finally {
      setLeaveRequestsLoading(false);
    }
  }, [sessionUser, getAuthHeaders, clearPortalSession]);

  const handleLeaveDecision = useCallback(
    async (
      id: string,
      decision: 'approved' | 'rejected',
      note: string,
      fallbackRecord?: LeaveRequestRecord
    ): Promise<{
      ok: boolean;
      discordSyncMode?: 'reaction' | 'message_edit' | 'none';
      discordWarning?: string;
    }> => {
      const headers = getAuthHeaders(true);
      const res = await safeFetchJson<{
        ok?: boolean;
        leaveRequest?: LeaveRequestRecord;
        discordSyncMode?: 'reaction' | 'message_edit' | 'none';
        discordWarning?: string;
        error?: string;
      }>(`/api/hr/leave-requests/${encodeURIComponent(id)}/decision`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ decision, note, fallbackRecord }),
      });
      if (!res.ok || !res.json?.ok) {
        throw new Error(res.json?.error || 'Gagal memperbarui keputusan pengajuan.');
      }
      if (res.json.leaveRequest) {
        const updated = res.json.leaveRequest;
        setLeaveRequests((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      }
      return {
        ok: true,
        discordSyncMode: res.json.discordSyncMode,
        discordWarning: res.json.discordWarning,
      };
    },
    [getAuthHeaders]
  );

  const handleSyncLeaveRequestsToSheet = useCallback(async () => {
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{
      ok?: boolean;
      tabSynced?: boolean;
      count?: number;
      suratIzinCount?: number;
      dinasLuarCount?: number;
      tabWarning?: string;
      error?: string;
    }>('/api/hr/leave-requests/sync-to-sheet', {
      method: 'POST',
      headers,
    });
    if (!res.ok || !res.json) {
      return {
        ok: false,
        error: res.json?.error || 'Gagal menyinkronkan ke Google Sheet.',
      };
    }
    return {
      ok: Boolean(res.json.ok),
      tabSynced: res.json.tabSynced,
      count: res.json.count,
      suratIzinCount: res.json.suratIzinCount,
      dinasLuarCount: res.json.dinasLuarCount,
      tabWarning: res.json.tabWarning,
      error: res.json.error,
    };
  }, [getAuthHeaders]);

  const loadAdminBootstrap = useCallback(async () => {
    if (!isAdminSession) return;
    const headers = getAuthHeaders(false);
    const res = await safeFetchJson<{
      hrAccounts?: HrAccountCredential[];
      workspaceConfig?: WorkspaceSheetConfig | null;
      connector?: {
        connected?: boolean;
        scriptUrl?: string | null;
        source?: 'env' | 'server' | 'client' | 'none';
      };
    }>('/api/admin/bootstrap', { headers });

    if (res.status === 401) {
      clearPortalSession();
      return;
    }
    if (res.ok && res.json) {
      setHrAccounts(Array.isArray(res.json.hrAccounts) ? res.json.hrAccounts : []);
      setWorkspaceConfig(res.json.workspaceConfig ?? null);
      if (res.json.connector) {
        setSheetConnected(Boolean(res.json.connector.connected));
        if (res.json.connector.source) {
          setConnectorSource(res.json.connector.source);
        }
        if (res.json.connector.scriptUrl && res.json.connector.scriptUrl !== sheetScriptUrl) {
          saveLocalScriptUrl(res.json.connector.scriptUrl);
        }
      }
    }
  }, [isAdminSession, getAuthHeaders, clearPortalSession, sheetScriptUrl, saveLocalScriptUrl]);

  // Initial load + Real-time SSE (Node) or fast polling (Netlify) across all cities
  useEffect(() => {
    if (sessionChecking) return;
    const isTerminalView = !sessionUser || terminalLockedMode;
    let cancelled = false;
    let es: EventSource | null = null;
    let timer: number | null = null;

    const verifyActiveSession = async () => {
      if (!sessionToken || sessionToken.endsWith('.localclient')) return;
      const res = await safeFetchJson<{ user?: AuthSessionUser }>('/api/auth/session', {
        headers: getAuthHeaders(false),
      });
      if (!cancelled && res.status === 401) {
        clearPortalSession();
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
        loadWorkspaceData(showLoader, false);
        if (isAdminSession) {
          loadAdminBootstrap();
        }
      }
    };

    refreshCurrentView(!isTerminalView);

    (async () => {
      const health = await safeFetchJson<{ realtime?: 'sse' | 'polling' }>('/api/health', {
        headers: getBaseHeaders(false),
      });
      if (cancelled) return;
      const useSse = health.ok && health.json?.realtime === 'sse';

      if (useSse) {
        es = new EventSource('/api/events');
        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as { scope?: string };
            const scope = payload?.scope || 'all';
            if (scope === 'sheet_disconnected') {
              saveLocalScriptUrl('');
              setSheetConnected(false);
              setConnectorSource('none');
              setWorkspaceConfig(null);
              setEmployees([]);
              setAttendanceLogs([]);
              setAssessments([]);
              setHrAccounts([]);
              fetchAuthStatus();
              return;
            }
            if (scope === 'session_reset') {
              clearPortalSession();
              setActiveSection('dashboard');
              setAdminLoginModalOpen(false);
              setAssessments([]);
              setHrAccounts([]);
              setWorkspaceConfig(null);
              loadPublicTerminalData();
              fetchAuthStatus();
              return;
            }
            if (isTerminalView) {
              if (scope === 'attendance' || scope === 'employees' || scope === 'all') {
                loadPublicTerminalData();
              }
            } else if (scope === 'admin') {
              if (isAdminSession) {
                loadAdminBootstrap();
              }
              fetchAuthStatus();
            } else {
              loadWorkspaceData(false, false);
              if (isAdminSession && scope === 'all') {
                loadAdminBootstrap();
              }
            }
          } catch {
            refreshCurrentView(false);
          }
        };
      }

      const pollMs = useSse ? 15000 : 6000;
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          if (workspaceConfig && !workspaceConfig.autoPullEnabled && !isTerminalView) {
            return;
          }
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
    sessionChecking,
    sessionUser,
    sessionToken,
    terminalLockedMode,
    isAdminSession,
    workspaceConfig?.autoPullEnabled,
    getBaseHeaders,
    getAuthHeaders,
    clearPortalSession,
    loadPublicTerminalData,
    loadWorkspaceData,
    loadAdminBootstrap,
    fetchAuthStatus,
    saveLocalScriptUrl,
  ]);

  // Connect / Disconnect Google Sheet Web App URL (Zero Google Login)
  const handleConnectScriptUrl = async (url: string) => {
    const clean = url.trim();
    const headers = getAuthHeaders(true, clean);
    const res = await safeFetchJson<{
      ok?: boolean;
      connected?: boolean;
      scriptUrl?: string;
      source?: 'env' | 'server' | 'client' | 'none';
      workspaceConfig?: WorkspaceSheetConfig;
      error?: string;
    }>('/api/sheet-connector/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ scriptUrl: clean }),
    });
    if (!res.ok || !res.json?.ok) {
      throw new Error(res.json?.error || 'Gagal menghubungkan link Web App Google Sheet.');
    }
    const confirmedUrl = res.json.scriptUrl || clean;
    saveLocalScriptUrl(confirmedUrl);
    setSheetConnected(true);
    setConnectorSource(res.json.source || 'server');
    if (res.json.workspaceConfig) {
      setWorkspaceConfig(res.json.workspaceConfig);
    }
    await Promise.all([
      loadWorkspaceData(false, true),
      loadAdminBootstrap(),
      fetchAuthStatus(),
    ]);
  };

  const handleDisconnectScriptUrl = async () => {
    const headers = getAuthHeaders(true);
    await safeFetchJson('/api/sheet-connector/disconnect', {
      method: 'POST',
      headers,
    });
    saveLocalScriptUrl('');
    setSheetConnected(false);
    setConnectorSource('none');
    setWorkspaceConfig(null);
    setEmployees([]);
    setAttendanceLogs([]);
    setAssessments([]);
    setHrAccounts([]);
    await fetchAuthStatus();
  };

  const handleRefreshFromSheet = async () => {
    await Promise.all([
      loadWorkspaceData(false, true),
      isAdminSession ? loadAdminBootstrap() : Promise.resolve(),
    ]);
  };

  const handlePushReplaceAllToSheet = async (): Promise<{
    warning?: string;
    supportsSplitLeaveTabs?: boolean;
  }> => {
    if (!isAdminSession) return {};
    setSheetSyncing(true);
    try {
      const headers = getAuthHeaders(true);
      const res = await safeFetchJson<{
        ok?: boolean;
        error?: string;
        warning?: string;
        supportsSplitLeaveTabs?: boolean;
      }>('/api/admin/replace-all-sheet', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          employees,
          attendanceLogs,
          assessments,
          hrAccounts,
          leaveRequests,
        }),
      });
      if (!res.ok) {
        throw new Error(res.json?.error || 'Gagal menulis ulang Google Sheet.');
      }
      await loadWorkspaceData(false, true);
      return {
        warning: res.json?.warning,
        supportsSplitLeaveTabs: res.json?.supportsSplitLeaveTabs,
      };
    } finally {
      setSheetSyncing(false);
    }
  };

  // Admin / HR Password Auth handlers (Google Sheet Akun_HR + ADMIN_PASSCODE)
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
    const targetUrl = claimScriptUrl.trim() || sheetScriptUrl;
    if (!sheetConnected && !targetUrl) {
      setAuthError('Tempel link Web App Google Sheet (/exec) terlebih dahulu agar password Admin dapat disimpan.');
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
        headers: getBaseHeaders(true, targetUrl),
        body: JSON.stringify({
          password: claimPassword,
          scriptUrl: targetUrl || undefined,
        }),
      });

      if (!res.ok || !res.json?.token || !res.json?.user) {
        throw new Error(res.json?.error || 'Gagal mengaktifkan password Admin.');
      }

      if (targetUrl) {
        saveLocalScriptUrl(targetUrl);
      }
      persistPortalSession(res.json.token, res.json.user, true);
      setClaimPassword('');
      setClaimConfirm('');
      setClaimScriptUrl('');
      setAdminLoginModalOpen(false);
      setTerminalLockedMode(false);
      setActiveSection('drive_db');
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
        error?: string;
      }>('/api/auth/login', {
        method: 'POST',
        headers: getBaseHeaders(true),
        body: JSON.stringify({
          username: cleanUser,
          password: loginPassword,
          loginType: credTab,
        }),
      });

      if (!res.ok || !res.json?.token || !res.json?.user) {
        throw new Error(res.json?.error || 'Username atau password salah.');
      }

      persistPortalSession(res.json.token, res.json.user, true);
      setLoginPassword('');
      setAdminLoginModalOpen(false);
      setTerminalLockedMode(false);
      if (res.json.user.role === 'admin' && !sheetConnected && !sheetScriptUrl) {
        setActiveSection('drive_db');
      } else {
        setActiveSection('dashboard');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal login.');
    } finally {
      setSigningIn(false);
    }
  };

  const performSessionClear = useCallback(async () => {
    clearPortalSession();
    setActiveSection('dashboard');
    setAdminLoginModalOpen(false);
    setMobileNavOpen(false);
    setActionError(null);
    setAuthError(null);
    setAutoLoginNotice(null);
    setAssessments([]);
    setHrAccounts([]);
    await loadPublicTerminalData();
  }, [clearPortalSession, loadPublicTerminalData]);

  const handleLogoutAll = async () => {
    await performSessionClear();
  };

  const handleResetAllSessions = async () => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat mereset seluruh sesi aktif.');
    }
    const headers = getAuthHeaders(true);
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

  // Admin-only HR Account Management (stored in Google Sheet Akun_HR)
  const handleCreateHrAccount = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'hr' | 'admin';
  }) => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat membuat akun.');
    }
    const headers = getAuthHeaders(true);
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
  };

  const handleToggleHrAccountActive = async (account: HrAccountCredential) => {
    if (!isAdminSession) return;
    const headers = getAuthHeaders(true);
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
  };

  const handleDeleteHrAccount = async (accountId: string) => {
    if (!isAdminSession) return;
    const headers = getAuthHeaders(false);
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
  };

  const handleToggleEmployeeHrAccess = async (
    employeeId: string,
    enabled: boolean,
    customPassword?: string
  ) => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat mengatur akses HR pegawai.');
    }
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{
      ok?: boolean;
      account?: HrAccountCredential | null;
      isNewlyCreated?: boolean;
      defaultPassword?: string | null;
      error?: string;
    }>('/api/admin/hr-from-employee', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        employeeId,
        enabled,
        customPassword: customPassword?.trim() || undefined,
      }),
    });
    if (!res.ok || !res.json?.ok) {
      throw new Error(res.json?.error || 'Gagal memperbarui akses HR dari data pegawai.');
    }
    const updatedAcc = res.json.account;
    if (updatedAcc) {
      setHrAccounts((prev) =>
        [...prev.filter((a) => a.id !== updatedAcc.id), updatedAcc].sort((a, b) =>
          a.username.localeCompare(b.username)
        )
      );
    } else {
      await loadAdminBootstrap();
    }
    return {
      account: updatedAcc ?? null,
      isNewlyCreated: Boolean(res.json.isNewlyCreated),
      defaultPassword: res.json.defaultPassword ?? null,
    };
  };

  const handleChangeAdminPassword = async (
    currentPassword: string,
    newPassword: string
  ) => {
    if (!isAdminSession) {
      throw new Error('Hanya Admin yang dapat mengubah password Admin.');
    }
    const headers = getAuthHeaders(true);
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
  };

  // Operational CRUD (Direct to Google Sheet)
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
      ownerUid: 'admin_primary',
    };

    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; employee?: EmployeeRecord; error?: string }>(
      '/api/hr/employee',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'create', employee: createdEmp }),
      }
    );
    if (!res.ok || !res.json?.employee) {
      throw new Error(res.json?.error || 'Gagal menyimpan data pegawai ke Google Sheet.');
    }
    const saved = res.json.employee;
    setEmployees((prev) =>
      [...prev.filter((e) => e.id !== saved.id), saved].sort((a, b) =>
        compareEmployeesByHierarchy(a, b, 'division_rank')
      )
    );
  };

  const handleUpdateEmployee = async (employee: EmployeeRecord) => {
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{ ok?: boolean; employee?: EmployeeRecord; error?: string }>(
      '/api/hr/employee',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'update', employee }),
      }
    );
    if (!res.ok || !res.json?.employee) {
      throw new Error(res.json?.error || 'Gagal memperbarui data pegawai di Google Sheet.');
    }
    const saved = res.json.employee;
    setEmployees((prev) =>
      prev
        .map((e) => (e.id === saved.id ? saved : e))
        .sort((a, b) => compareEmployeesByHierarchy(a, b, 'division_rank'))
    );
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    const headers = getAuthHeaders(false);
    const res = await safeFetchJson<{ ok?: boolean; error?: string }>(
      `/api/hr/employee/${encodeURIComponent(employeeId)}`,
      {
        method: 'DELETE',
        headers,
      }
    );
    if (!res.ok) {
      throw new Error(res.json?.error || 'Gagal menghapus pegawai dari Google Sheet.');
    }
    setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
    setAttendanceLogs((prev) => prev.filter((l) => l.employeeId !== employeeId));
    setAssessments((prev) => prev.filter((a) => a.employeeId !== employeeId));
  };

  const handleBatchImportEmployees = async (list: EmployeeRecord[]) => {
    const headers = getAuthHeaders(true);
    const CHUNK_SIZE = 15;
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const res = await safeFetchJson<{
        ok?: boolean;
        importedCount?: number;
        error?: string;
      }>('/api/hr/employees/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ employees: chunk }),
      });
      if (!res.ok || !res.json?.ok) {
        throw new Error(
          res.json?.error ||
            `Gagal mengimpor data pegawai ke Google Sheet (baris ${i + 1}–${i + chunk.length}).`
        );
      }
    }
    await loadWorkspaceData(false, true);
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
    const headers = getAuthHeaders(true);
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
      throw new Error(res.json?.error || 'Gagal menyimpan hasil asesmen ke Google Sheet.');
    }

    await loadWorkspaceData(false, true);
  };

  const handleSubmitSelfAssessment = async (payload: {
    employeeId: string;
    nip: string;
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
  }): Promise<EmployeeRecord> => {
    const res = await safeFetchJson<{
      ok?: boolean;
      employee?: EmployeeRecord;
      assessment?: SavedAssessmentSession;
      error?: string;
    }>('/api/public/self-assessment', {
      method: 'POST',
      headers: getBaseHeaders(true),
      body: JSON.stringify({
        ...payload,
        assessmentId: makeUniqueId('asmt_self'),
      }),
    });
    if (!res.ok || !res.json?.employee) {
      throw new Error(
        res.json?.error || 'Gagal menyimpan hasil asesmen mandiri ke Google Sheet.'
      );
    }
    const updatedEmp = res.json.employee;
    setEmployees((prev) => prev.map((e) => (e.id === updatedEmp.id ? updatedEmp : e)));
    if (sessionUser && !terminalLockedMode) {
      loadWorkspaceData(false, true);
    } else {
      loadPublicTerminalData();
    }
    return updatedEmp;
  };

  const handleSaveQuestionBank = async (payload: {
    competencyQuestions?: CompetencyQuestion[];
    discBlocks?: DISCBlock[];
    resetToDefault?: boolean;
  }): Promise<AssessmentQuestionBank> => {
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{
      ok?: boolean;
      questionBank?: AssessmentQuestionBank;
      error?: string;
    }>('/api/hr/assessment-bank', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.json?.questionBank) {
      throw new Error(res.json?.error || 'Gagal menyimpan perubahan bank soal ke Google Sheet.');
    }
    setQuestionBank(res.json.questionBank);
    return res.json.questionBank;
  };

  const handleToggleEmployeeRetake = async (employeeId: string, allowed: boolean) => {
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{
      ok?: boolean;
      employee?: EmployeeRecord;
      error?: string;
    }>(`/api/hr/employee/${encodeURIComponent(employeeId)}/assessment-retake`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ allowed }),
    });
    if (!res.ok || !res.json?.employee) {
      throw new Error(res.json?.error || 'Gagal memperbarui izin asesmen ulang pegawai.');
    }
    const updated = res.json.employee;
    setEmployees((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const applyHrAutoLoginSession = useCallback(
    (token: string, user: AuthSessionUser, noticePrefix?: string) => {
      persistPortalSession(token, user, true);
      setEmployeeLoginNip('');
      setEmployeeLoginMatchedId(null);
      setEmployeeAssessmentModalOpen(false);
      setAdminLoginModalOpen(false);
      setTerminalLockedMode(false);
      if (user.role === 'approver') {
        setActiveSection('leave_requests');
        const label = user.approverTitle ? ` (${user.approverTitle})` : '';
        setAutoLoginNotice(
          noticePrefix
            ? `${noticePrefix} · Akses Persetujuan Izin & Dinas Luar (✅) aktif otomatis untuk ${user.displayName}${label}.`
            : `Akses Persetujuan Izin & Dinas Luar (✅) aktif otomatis untuk ${user.displayName}${label}.`
        );
      } else {
        setActiveSection('dashboard');
        setAutoLoginNotice(
          noticePrefix
            ? `${noticePrefix} · Anda otomatis masuk ke Portal HR sebagai ${user.displayName}.`
            : `Anda otomatis masuk ke Portal HR sebagai ${user.displayName}.`
        );
      }
    },
    [persistPortalSession]
  );

  const tryAutoLoginHrEmployee = async (
    employee: EmployeeRecord,
    noticePrefix?: string
  ): Promise<boolean> => {
    const res = await safeFetchJson<{
      ok?: boolean;
      isHr?: boolean;
      token?: string;
      user?: AuthSessionUser;
    }>('/api/public/employee-hr-auto-login', {
      method: 'POST',
      headers: getBaseHeaders(true),
      body: JSON.stringify({
        employeeId: employee.id,
        nip: employee.nip,
      }),
    });

    if (res.ok && res.json?.isHr && res.json.token && res.json.user) {
      applyHrAutoLoginSession(res.json.token, res.json.user, noticePrefix);
      return true;
    }
    return false;
  };

  const handleEmployeeLoginLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmployeeLoginError(null);
    const query = employeeLoginNip.trim();
    if (query.length < 2) {
      setEmployeeLoginError('Masukkan Citizen ID / NIP atau Nama Lengkap Anda.');
      setEmployeeLoginMatchedId(null);
      return;
    }
    const upper = query.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const lower = query.toLowerCase();
    const matched =
      employees.find((emp) => emp.nip.toUpperCase() === upper) ??
      employees.find((emp) => emp.fullName.toLowerCase() === lower) ??
      employees.find(
        (emp) =>
          (upper.length >= 2 && emp.nip.toUpperCase().includes(upper)) ||
          emp.fullName.toLowerCase().includes(lower)
      );
    if (!matched) {
      setEmployeeLoginError(
        `Data pegawai "${query}" tidak ditemukan di database Google Sheet. Pastikan Citizen ID / NIP benar atau hubungi HR.`
      );
      setEmployeeLoginMatchedId(null);
      return;
    }

    // Automatically check server if this employee has active HR access checked by Admin
    setEmployeeLoginBusy(true);
    try {
      const loggedIn = await tryAutoLoginHrEmployee(matched);
      if (loggedIn) return;
    } finally {
      setEmployeeLoginBusy(false);
    }

    setEmployeeLoginMatchedId(matched.id);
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

  // Tap ID Government Clock In & Clock Out handlers (Atomic LockService in Google Sheet)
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
    const headers = useHrEndpoint ? getAuthHeaders(true) : getBaseHeaders(true);

    const res = await safeFetchJson<{
      ok?: boolean;
      log?: AttendanceRecord;
      hrAutoLogin?: { token: string; user: AuthSessionUser } | null;
      error?: string;
    }>(useHrEndpoint ? '/api/hr/clock-in' : '/api/public/clock-in', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        logId: makeUniqueId('att'),
        employeeId: employee.id,
        tapMethod: method,
        rawTapSummary,
      }),
    });

    if (!res.ok || !res.json?.log) {
      throw new Error(res.json?.error || 'Gagal mencatat Absen Masuk ke Google Sheet.');
    }

    const createdLog = res.json.log;
    setAttendanceLogs((prev) => [createdLog, ...prev.filter((l) => l.id !== createdLog.id)]);

    // Auto-login checked HR employee directly into HR Portal when clocking in from Absensi Goverment
    const canAutoLoginHr = !sessionUser || (terminalLockedMode && sessionUser.role !== 'admin');
    if (canAutoLoginHr) {
      if (res.json.hrAutoLogin?.token && res.json.hrAutoLogin?.user) {
        applyHrAutoLoginSession(
          res.json.hrAutoLogin.token,
          res.json.hrAutoLogin.user,
          'Absen Masuk berhasil tercatat'
        );
      } else {
        await tryAutoLoginHrEmployee(employee, 'Absen Masuk berhasil tercatat');
      }
    }
  };

  const handleClockOut = async (
    employee: EmployeeRecord,
    activeLog: AttendanceRecord
  ) => {
    const useHrEndpoint = Boolean(sessionUser) && !terminalLockedMode;
    const headers = useHrEndpoint ? getAuthHeaders(true) : getBaseHeaders(true);

    const res = await safeFetchJson<{
      ok?: boolean;
      log?: AttendanceRecord;
      weeklyDutyHours?: number;
      hrAutoLogin?: { token: string; user: AuthSessionUser } | null;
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
      throw new Error(res.json?.error || 'Gagal mencatat Absen Pulang ke Google Sheet.');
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

    // Auto-login checked HR employee directly into HR Portal when clocking out from Absensi Goverment
    const canAutoLoginHr = !sessionUser || (terminalLockedMode && sessionUser.role !== 'admin');
    if (canAutoLoginHr) {
      if (res.json.hrAutoLogin?.token && res.json.hrAutoLogin?.user) {
        applyHrAutoLoginSession(
          res.json.hrAutoLogin.token,
          res.json.hrAutoLogin.user,
          'Absen Pulang berhasil tercatat'
        );
      } else {
        await tryAutoLoginHrEmployee(employee, 'Absen Pulang berhasil tercatat');
      }
    }
  };

  const handleToggleAutoPull = async (enabled: boolean) => {
    if (!isAdminSession) return;
    const headers = getAuthHeaders(true);
    const res = await safeFetchJson<{
      workspaceConfig?: WorkspaceSheetConfig;
      error?: string;
    }>('/api/admin/workspace-config/auto-pull', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ autoPullEnabled: enabled }),
    });
    if (!res.ok || !res.json?.workspaceConfig) {
      throw new Error(res.json?.error || 'Gagal mengubah pengaturan auto-refresh.');
    }
    setWorkspaceConfig(res.json.workspaceConfig);
  };

  if (sessionChecking) {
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
                onClick={() => {
                  setEmployeeLoginError(null);
                  setEmployeeAssessmentModalOpen(true);
                }}
                className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 bg-[#d35400] text-white border border-[#111113] dark:border-[#fb923c] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4 shrink-0" />
                <span>Login Pegawai / Asesmen</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDiscordModalEmployeeId(null);
                  setDiscordModalOpen(true);
                }}
                className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 bg-[#5865F2] text-white border border-[#111113] dark:border-indigo-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#4752C4] transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Izin / Dinas Luar</span>
              </button>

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
                  <span className="hidden sm:inline-flex items-center px-2.5 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC]">
                    Sesi: {sessionUser.role.toUpperCase()}
                  </span>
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

          {!sheetConnected && (
            <div className="p-4 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1 text-[#111113] dark:text-[#F3F1EC]">
                <div className="font-bold text-[#d35400] dark:text-[#fb923c] flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 shrink-0" />
                  Database Google Sheet Belum Dihubungkan
                </div>
                <p className="text-[#111113]/80 dark:text-[#F3F1EC]/80">
                  Masuk melalui tombol <strong>Admin / HR Login</strong> di bawah untuk menyalin Apps Script ke Google Sheet Anda dan menempelkan link Web App-nya (tanpa login Google).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCredTab('admin');
                  setAuthError(null);
                  setAdminLoginModalOpen(true);
                }}
                className="min-h-[42px] px-4 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer shrink-0"
              >
                Hubungkan Sheet Sekarang
              </button>
            </div>
          )}

          <TapIdAttendanceView
            employees={employees}
            attendanceLogs={attendanceLogs}
            stationAuthenticated={true}
            onClockIn={handleClockIn}
            onClockOut={handleClockOut}
            onEnterHrPortal={
              !sessionUser || (terminalLockedMode && sessionUser.role !== 'admin')
                ? (emp) => tryAutoLoginHrEmployee(emp, 'ID Goverment terverifikasi')
                : undefined
            }
            onSwitchToAdminLogin={() => {
              setCredTab('admin');
              setAdminLoginModalOpen(true);
            }}
            onStartSelfAssessment={(emp) => setSelfAssessmentEmployeeId(emp.id)}
            onOpenDiscordForm={(emp) => {
              setDiscordModalEmployeeId(emp.id);
              setDiscordModalOpen(true);
            }}
          />
        </div>

        {/* Bottom Admin / HR Login Trigger */}
        <footer className="max-w-5xl w-full mx-auto mt-6 pt-4 border-t-2 border-[#111113]/20 dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#111113]/60 dark:text-[#F3F1EC]/60 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Pemerintah San Andreas</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 font-bold text-[#15803d] dark:text-emerald-400 tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              Total On Duty: {onDutyCount} Orang
            </span>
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
                      Admin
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
                          Hubungkan Google Sheet &amp; Buat Password Admin
                        </h3>
                        <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/75 leading-relaxed">
                          Tempel link Web App Google Sheet Anda lalu buat password Admin utama (tanpa login Google).
                        </p>
                      </div>

                      {authError && (
                        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs font-mono text-[#991b1b] dark:text-red-300">
                          {authError}
                        </div>
                      )}

                      <div className="space-y-3">
                        {!sheetConnected && (
                          <div>
                            <label className="v1-label block mb-1">
                              URL Web App Google Apps Script (/exec)
                            </label>
                            <input
                              type="url"
                              value={claimScriptUrl}
                              onChange={(e) => setClaimScriptUrl(e.target.value)}
                              placeholder="https://script.google.com/macros/s/.../exec"
                              className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                              required
                            />
                          </div>
                        )}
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
                          {credTab === 'admin' ? 'Username Admin' : 'Username / NIP Pegawai HR'}
                        </label>
                        <input
                          type="text"
                          value={loginUsername}
                          onChange={(e) => setLoginUsername(e.target.value)}
                          placeholder={credTab === 'admin' ? 'admin' : 'SA-GOV-101 atau username HR'}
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
                          placeholder={credTab === 'hr' ? 'NIP pegawai atau password HR' : '••••••••'}
                          className="w-full min-h-[44px] p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                          required
                        />
                      </div>

                      {credTab === 'hr' && (
                        <p className="text-[11px] font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 leading-relaxed">
                          Pegawai yang diceklis sebagai HR oleh Admin login memakai <strong>NIP / Citizen ID</strong> sebagai Username &amp; Password bawaan.
                        </p>
                      )}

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

        {/* Dedicated Popup Modal: Asesmen Wajib Karyawan (terpisah dari Admin/HR Login) */}
        {employeeAssessmentModalOpen && (
          <div className="fixed inset-0 z-50 bg-[#111113]/70 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3.5 sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="employee-assessment-popup-title"
              className="w-full max-w-[500px] my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-5 sm:p-7 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src="/assets/aistudio/logo_gov_95abdaf7.png"
                    alt="Logo Pemerintah San Andreas"
                    className="w-11 h-11 rounded-full object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="v1-label inline-flex items-center gap-1.5 text-[#d35400] dark:text-[#fb923c]">
                      <UserCheck className="w-3.5 h-3.5" />
                      Pegawai &amp; Auto-Login Staf HR
                    </div>
                    <h2
                      id="employee-assessment-popup-title"
                      className="text-xl sm:text-2xl font-bold text-[#111113] dark:text-[#F3F1EC] leading-tight"
                    >
                      Login Pegawai / Asesmen Wajib
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={employeeLoginBusy}
                  onClick={() => setEmployeeAssessmentModalOpen(false)}
                  aria-label="Tutup popup login pegawai"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <hr className="border border-[#111113] dark:border-[#3B4659]" />

              <div className="space-y-4">
                <form onSubmit={handleEmployeeLoginLookup} className="space-y-3">
                  <p className="text-xs text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                    Masukkan <strong>Citizen ID / NIP</strong> atau nama lengkap Anda. Pegawai terdaftar sebagai <strong>HR</strong> atau jabatan pengesah (<strong>Head of Ministry</strong>, <strong>Head of Oversight / Inspector General</strong>, <strong>Secretary</strong>) akan otomatis mendapatkan akses persetujuan (✅).
                  </p>

                  {employeeLoginError && (
                    <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs font-mono text-[#991b1b] dark:text-red-300">
                      {employeeLoginError}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={employeeLoginNip}
                      onChange={(e) => setEmployeeLoginNip(e.target.value)}
                      placeholder="Contoh: SA-GOV-101 atau Nama Anda"
                      className="flex-1 min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                      required
                    />
                    <button
                      type="submit"
                      disabled={employeeLoginBusy}
                      className="min-h-[44px] px-4 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {employeeLoginBusy ? 'Memeriksa...' : 'Masuk'}
                    </button>
                  </div>
                </form>

                {employeeLoginMatched && (() => {
                  const completedCount =
                    employeeLoginMatched.assessmentCompletedCount ??
                    (employeeLoginMatched.discResult ||
                    employeeLoginMatched.fitAndProperStatus !== 'Belum Tes'
                      ? 1
                      : 0);
                  const retakeAllowed = Boolean(employeeLoginMatched.assessmentRetakeAllowed);

                  return (
                    <div
                      className={`p-4 border-2 space-y-3 ${
                        completedCount === 0
                          ? 'bg-[#fff7ed] dark:bg-amber-950/50 border-[#d35400] dark:border-amber-600'
                          : retakeAllowed
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-[#15803d] dark:border-emerald-700'
                          : 'bg-[#F8F7F4] dark:bg-[#1E2530] border-[#111113] dark:border-[#3B4659]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {completedCount === 0 || retakeAllowed ? (
                          <BellRing className="w-5 h-5 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-0.5 animate-pulse" />
                        ) : (
                          <Lock className="w-5 h-5 text-[#15803d] dark:text-emerald-400 shrink-0 mt-0.5" />
                        )}
                        <div className="text-xs space-y-1">
                          <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC]">
                            {employeeLoginMatched.fullName} ({employeeLoginMatched.nip})
                          </div>
                          {completedCount === 0 ? (
                            <>
                              <div className="font-mono text-[11px] font-bold uppercase text-[#d35400] dark:text-[#fb923c]">
                                NOTIFIKASI WAJIB: ANDA BELUM MENGISI ASESMEN
                              </div>
                              <p className="text-[#111113]/80 dark:text-[#F3F1EC]/85 leading-relaxed">
                                Seluruh karyawan wajib mengisi asesmen mandiri. Pengisian hanya dapat dilakukan 1 kali lalu terkunci otomatis.
                              </p>
                            </>
                          ) : retakeAllowed ? (
                            <>
                              <div className="font-mono text-[11px] font-bold uppercase text-[#15803d] dark:text-emerald-400">
                                NOTIFIKASI: IZIN ASESMEN ULANG DIBUKA HR
                              </div>
                              <p className="text-[#111113]/80 dark:text-[#F3F1EC]/85 leading-relaxed">
                                HR telah memberi izin asesmen ulang untuk akun Anda. Silakan lengkapi asesmen sekarang.
                              </p>
                            </>
                          ) : (
                            <>
                              <div className="font-mono text-[11px] font-bold uppercase text-[#15803d] dark:text-emerald-400">
                                ASESMEN SELESAI · TERKUNCI (1x)
                              </div>
                              <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                                Anda sudah mengisi asesmen wajib (DISC:{' '}
                                <strong>
                                  {employeeLoginMatched.discResult?.profileCode ?? 'Tercatat'}
                                </strong>
                                , Skor:{' '}
                                <strong>
                                  {employeeLoginMatched.competencyScores?.overall ?? 0}/100
                                </strong>
                                ). Hubungi HR jika memerlukan izin asesmen ulang.
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      {(completedCount === 0 || retakeAllowed) && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = employeeLoginMatched.id;
                            setEmployeeAssessmentModalOpen(false);
                            setSelfAssessmentEmployeeId(targetId);
                          }}
                          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer"
                        >
                          <ClipboardCheck className="w-4 h-4" />
                          {retakeAllowed
                            ? 'Mulai Asesmen Ulang Sekarang'
                            : 'Isi Asesmen Wajib Sekarang'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const targetId = employeeLoginMatched.id;
                          setEmployeeAssessmentModalOpen(false);
                          setEmployeeDutyRecapId(targetId);
                        }}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer"
                      >
                        <Clock className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
                        Lihat Rekap Jam Duty (Senin – Minggu)
                      </button>
                    </div>
                  );
                })()}
              </div>

              <div className="pt-2 border-t border-[#111113]/15 dark:border-[#3B4659]">
                <button
                  type="button"
                  onClick={() => setEmployeeAssessmentModalOpen(false)}
                  className="w-full min-h-[44px] py-2.5 px-4 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#0D1117] transition-colors cursor-pointer"
                >
                  Tutup &amp; Kembali ke Absensi
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dedicated Popup Modal: Rekap Jam Duty Mingguan (Senin – Minggu) untuk Karyawan */}
        {activeDutyRecapEmployee && (
          <div className="fixed inset-0 z-50 bg-[#111113]/75 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3.5 sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Rekap Jam Duty Mingguan Karyawan"
              className="w-full max-w-3xl my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-4 sm:p-6 space-y-4"
            >
              <WeeklyDutyRecapPanel
                employee={activeDutyRecapEmployee}
                attendanceLogs={attendanceLogs}
                compact
              />
              <div className="pt-2 border-t border-[#111113]/20 dark:border-[#3B4659] flex justify-end">
                <button
                  type="button"
                  onClick={() => setEmployeeDutyRecapId(null)}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
                >
                  Tutup Rekap Duty
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Employee Mandatory Self-Assessment Modal */}
        {activeSelfAssessmentEmployee && (
          <SelfAssessmentModal
            employee={activeSelfAssessmentEmployee}
            competencyQuestions={questionBank.competencyQuestions}
            discBlocks={questionBank.discBlocks}
            onClose={() => setSelfAssessmentEmployeeId(null)}
            onSubmitSelfAssessment={handleSubmitSelfAssessment}
          />
        )}

        <DiscordLeaveModal
          open={discordModalOpen}
          onClose={() => {
            setDiscordModalOpen(false);
            setDiscordModalEmployeeId(null);
          }}
          employees={employees}
          initialEmployee={activeDiscordEmployee}
        />
      </div>
    );
  }

  const currentNav =
    navItems.find((n) => n.id === activeSection) ?? navItems[0];

  const mobilePrimaryTabs: ActiveSection[] = isApproverSession
    ? ['leave_requests', 'attendance', 'handbook']
    : ['dashboard', 'attendance', 'assessment', 'employees'];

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
              {isAdminSession
                ? 'Administrator'
                : isApproverSession
                ? sessionUser?.approverTitle || 'Approver'
                : 'Staf HR'}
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
                {item.id === 'drive_db' && !sheetConnected && (
                  <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 bg-[#d35400] text-white">
                    !
                  </span>
                )}
                {item.id === 'leave_requests' && pendingLeaveCount > 0 && (
                  <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 bg-[#d35400] text-white tabular-nums">
                    {pendingLeaveCount}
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
            {sheetConnected && workspaceConfig && (
              <div className="font-mono text-[10px] text-emerald-800 dark:text-emerald-400 truncate mt-0.5">
                SHEET: {workspaceConfig.spreadsheetTitle}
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
                    {item.id === 'drive_db' && !sheetConnected && (
                      <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 bg-[#d35400] text-white">
                        !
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
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-[#b91c1c] dark:text-red-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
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

            {sheetConnected ? (
              <button
                type="button"
                disabled={sheetSyncing}
                onClick={handleRefreshFromSheet}
                title="Tarik data terbaru dari Google Sheet"
                className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">
                  {sheetSyncing ? 'Memuat Sheet...' : 'Sheet Real-Time'}
                </span>
              </button>
            ) : (
              isAdminSession && (
                <button
                  type="button"
                  onClick={() => setActiveSection('drive_db')}
                  className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Tempel Link Sheet</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleLogoutAll}
              title={isAdminSession ? 'Logout dari akun Admin saat ini' : 'Logout dari akun HR saat ini'}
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
          {autoLoginNotice && (
            <div className="mb-5 p-3.5 bg-[#f0fdf4] dark:bg-emerald-950/50 border-2 border-[#15803d] dark:border-emerald-700 shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#15803d] dark:text-emerald-300 font-semibold">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>{autoLoginNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAutoLoginNotice(null)}
                className="min-h-[34px] px-2.5 py-1 border border-[#15803d]/40 dark:border-emerald-700 font-mono text-[10px] font-bold uppercase text-[#15803d] dark:text-emerald-300 cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {isAdminSession && !sheetConnected && activeSection !== 'drive_db' && (
            <div className="mb-5 p-4 bg-[#111113] dark:bg-[#161B22] text-[#F8F7F4] border-2 border-[#111113] dark:border-[#ea6c1f] shadow-[4px_4px_0px_#d35400] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="font-mono leading-relaxed">
                Database Google Sheet belum dihubungkan. Buka menu Database Google Sheet untuk menyalin Apps Script &amp; menempelkan 1 link Web App tanpa login Google.
              </span>
              <button
                type="button"
                onClick={() => setActiveSection('drive_db')}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-white hover:text-[#111113] transition-colors cursor-pointer whitespace-nowrap"
              >
                Buka Pengaturan Sheet
              </button>
            </div>
          )}

          {!dismissedHrAssessmentBanner &&
            sheetConnected &&
            pendingAssessmentCount > 0 &&
            activeSection !== 'assessment' && (
              <div className="mb-5 p-3.5 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-600 shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[#111113] dark:text-[#F3F1EC]">
                  <BellRing className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
                  <span>
                    <strong>Notifikasi Asesmen Wajib:</strong> {pendingAssessmentCount} dari{' '}
                    {employees.length} pegawai belum mengisi asesmen mandiri.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveSection('assessment')}
                    className="min-h-[38px] px-3 py-1.5 bg-[#d35400] text-white font-display uppercase tracking-wider text-[11px] font-bold hover:bg-[#111113] transition-colors cursor-pointer"
                  >
                    Kelola Status &amp; Soal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedHrAssessmentBanner(true)}
                    className="min-h-[38px] px-2.5 py-1.5 border border-[#111113]/40 dark:border-[#3B4659] font-mono text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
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
                  onStartSelfAssessment={(emp) => setSelfAssessmentEmployeeId(emp.id)}
                  onOpenDiscordForm={(emp) => {
                    setDiscordModalEmployeeId(emp.id);
                    setDiscordModalOpen(true);
                  }}
                />
              )}

              {activeSection === 'leave_requests' && (
                <LeaveRequestsView
                  leaveRequests={leaveRequests}
                  botTokenConfigured={discordBotConfigured}
                  botUsername={discordBotUsername}
                  botInviteUrl={discordBotInviteUrl}
                  discordSynced={discordSynced}
                  missingMessageContentCount={discordMissingContentCount}
                  discordSyncWarning={discordSyncWarning}
                  loading={leaveRequestsLoading}
                  onRefresh={loadLeaveRequests}
                  onSyncToSheet={handleSyncLeaveRequestsToSheet}
                  onDecide={handleLeaveDecision}
                />
              )}

              {activeSection === 'assessment' && (
                <AssessmentView
                  employees={employees}
                  assessments={assessments}
                  competencyQuestions={questionBank.competencyQuestions}
                  discBlocks={questionBank.discBlocks}
                  onSaveAssessment={handleSaveAssessment}
                  onSaveQuestionBank={handleSaveQuestionBank}
                  onToggleEmployeeRetake={handleToggleEmployeeRetake}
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
                  attendanceLogs={attendanceLogs}
                  leaveRequests={leaveRequests}
                  signerName={sessionUser?.displayName || 'HR Pemerintah San Andreas'}
                  onSyncLeaveToSheet={handleSyncLeaveRequestsToSheet}
                  onCreateEmployee={handleCreateEmployee}
                  onUpdateEmployee={handleUpdateEmployee}
                  onDeleteEmployee={handleDeleteEmployee}
                  onBatchImportEmployees={handleBatchImportEmployees}
                  authHeaders={getAuthHeaders(false)}
                  onInspectCareer={(id) => {
                    setSelectedCareerEmployeeId(id);
                    setActiveSection('career');
                  }}
                />
              )}

              {activeSection === 'drive_db' && isAdminSession && (
                <GoogleSheetsDatabaseView
                  sheetConnected={sheetConnected}
                  activeScriptUrl={workspaceConfig?.scriptUrl || sheetScriptUrl}
                  connectorSource={connectorSource}
                  workspaceConfig={workspaceConfig}
                  employees={employees}
                  attendanceLogs={attendanceLogs}
                  assessments={assessments}
                  hrAccounts={hrAccounts}
                  leaveRequests={leaveRequests}
                  syncing={sheetSyncing}
                  hasEnvAdminPasscode={authStatus.hasEnvAdminPasscode}
                  onSyncLeaveRequestsToSheet={handleSyncLeaveRequestsToSheet}
                  onConnectScriptUrl={handleConnectScriptUrl}
                  onDisconnectScriptUrl={handleDisconnectScriptUrl}
                  onRefreshFromSheet={handleRefreshFromSheet}
                  onPushReplaceAllToSheet={handlePushReplaceAllToSheet}
                  onToggleAutoPull={handleToggleAutoPull}
                  onSaveInlineEmployee={handleUpdateEmployee}
                  onCreateHrAccount={handleCreateHrAccount}
                  onToggleEmployeeHrAccess={handleToggleEmployeeHrAccess}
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
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white dark:bg-[#161B22] border-t-2 border-[#111113] dark:border-[#3B4659] grid ${
          isApproverSession ? 'grid-cols-4' : 'grid-cols-5'
        } pb-[env(safe-area-inset-bottom)]`}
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
              : tabId === 'leave_requests'
              ? 'Izin'
              : tabId === 'handbook'
              ? 'Panduan'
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

      {/* Self-Assessment Modal accessible from HR Portal Attendance tab as well */}
      {activeSelfAssessmentEmployee && (
        <SelfAssessmentModal
          employee={activeSelfAssessmentEmployee}
          competencyQuestions={questionBank.competencyQuestions}
          discBlocks={questionBank.discBlocks}
          onClose={() => setSelfAssessmentEmployeeId(null)}
          onSubmitSelfAssessment={handleSubmitSelfAssessment}
        />
      )}

      <DiscordLeaveModal
        open={discordModalOpen}
        onClose={() => {
          setDiscordModalOpen(false);
          setDiscordModalEmployeeId(null);
        }}
        employees={employees}
        initialEmployee={activeDiscordEmployee}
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
