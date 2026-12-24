export type DISCDimension = 'D' | 'I' | 'S' | 'C';

export type RankId =
  | 'inspector_general'
  | 'deputy_inspector_general'
  | 'president'
  | 'vice_president'
  | 'executive_secretary'
  | 'deputy_executive_secretary'
  | 'director_hr'
  | 'deputy_hr'
  | 'head_of_ministry'
  | 'deputy_of_ministry'
  | 'secretary_department'
  | 'chief_executive'
  | 'senior_staff'
  | 'staff_office'
  | 'intern';

export type DepartmentId =
  | 'executive_secretary'
  | 'human_resources'
  | 'social_affair'
  | 'finance'
  | 'public_safety'
  | 'civil_affairs'
  | 'health_service';

export type CompetencyCategory =
  | 'pemahaman_dasar'
  | 'sop_pelayanan'
  | 'etika_disiplin'
  | 'pengetahuan_divisi';

export type FitAndProperStatus =
  | 'Belum Tes'
  | 'Lulus'
  | 'Lulus Bersyarat'
  | 'Tidak Lulus';

export type SPStatus = 'None' | 'SP1' | 'SP2' | 'SP3';

export type HOMRecommendationStatus =
  | 'Belum Ada'
  | 'Direkomendasikan'
  | 'Revisi Proker';

export interface DISCScores {
  D: number;
  I: number;
  S: number;
  C: number;
}

export interface DISCBlockAnswer {
  blockId: string;
  most: DISCDimension;
  least: DISCDimension;
}

export interface DISCProfileResult {
  scores: DISCScores;
  adaptedScores: DISCScores;
  naturalScores: DISCScores;
  primaryType: DISCDimension;
  secondaryType: DISCDimension | null;
  profileCode: string;
  archetypeTitle: string;
  summary: string;
  communicationStyle: string;
  idealEnvironment: string;
  stressBehavior: string;
  strengths: string[];
  developmentAreas: string[];
  supervisionTips: string[];
}

export interface CompetencyScores {
  pemahaman_dasar: number;
  sop_pelayanan: number;
  etika_disiplin: number;
  pengetahuan_divisi: number;
  overall: number;
}

export interface InfractionItem {
  id: string;
  date: string;
  category: 'Ringan' | 'Sedang' | 'Berat';
  description: string;
  pointsDeducted: number;
  pasalRef: string;
  clearedViaApresiasi: boolean;
}

export interface EmployeeRecord {
  id: string;
  nip: string;
  citizenId?: string;
  fullName: string;
  rankId: RankId;
  departmentId: DepartmentId | null;
  employmentStatus?: 'AKTIF' | 'NON AKTIF';
  joinDate: string;
  activeDaysInRank: number;
  weeklyDutyHours: number;
  ethicsDeductionPoints: number;
  activeSP: SPStatus;
  fitAndProperStatus: FitAndProperStatus;
  prokerPresented: boolean;
  homRecommendation: HOMRecommendationStatus;
  discResult: DISCProfileResult | null;
  competencyScores: CompetencyScores;
  recommendedDepartmentId: DepartmentId | null;
  infractionHistory: InfractionItem[];
  notes: string;
  assessmentCompletedCount?: number;
  assessmentRetakeAllowed?: boolean;
  lastAssessmentAt?: string | null;
  syncKey?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RankDefinition {
  id: RankId;
  level: number;
  title: string;
  tieColor: string;
  tieSwatchHex: string;
  category: 'Pimpinan Tertinggi & Pengawas' | 'Manajemen Eksekutif & Kementerian' | 'Operasional & Pelatihan';
  summary: string;
  duties: string[];
  brankasAccess: boolean;
  resignNotice: string;
  earlyResignFine: string;
  nextRankIds: RankId[];
}

export interface DepartmentDefinition {
  id: DepartmentId;
  name: string;
  shortName: string;
  indonesianTitle: string;
  plateCode: string;
  mandate: string;
  coreDuties: string[];
  keyCompetencies: string[];
  idealDISC: DISCScores;
  preferredCodes: string[];
  discFitRationale: string;
  primaryPillar: CompetencyCategory;
}

export interface DISCBlock {
  id: string;
  context: string;
  items: {
    dimension: DISCDimension;
    statement: string;
  }[];
}

export interface CompetencyQuestion {
  id: string;
  category: CompetencyCategory;
  targetStage: 'Onboarding / Intern' | 'Staff Office → Senior Staff' | 'Semua Jenjang';
  question: string;
  options: string[];
  correctIndex: number;
  handbookRef: string;
  explanation: string;
}

export interface AssessmentQuestionBank {
  competencyQuestions: CompetencyQuestion[];
  discBlocks: DISCBlock[];
  updatedAt?: string | null;
}

export interface DivisionFitScore {
  department: DepartmentDefinition;
  overallFit: number;
  discFit: number;
  competencyFit: number;
  matchReasons: string[];
  developmentGap: string;
}

export interface PromotionGateCheck {
  label: string;
  passed: boolean;
  currentValue: string;
  requiredValue: string;
}

export interface PromotionReadiness {
  currentRank: RankDefinition;
  nextRank: RankDefinition | null;
  isReady: boolean;
  readinessPercentage: number;
  gateTitle: string;
  handbookRef: string;
  checks: PromotionGateCheck[];
  hrActionNote: string;
}

export type AttendanceMethod = 'copy_paste' | 'camera' | 'upload' | 'manual_hr';

export type AttendanceStatus = 'on_duty' | 'completed';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  nip: string;
  employeeName: string;
  departmentId: DepartmentId | null;
  rankId: RankId;
  date: string;
  clockInIso: string;
  clockOutIso: string | null;
  durationHours: number;
  status: AttendanceStatus;
  tapMethod: AttendanceMethod;
  rawTapSummary: string;
  syncKey?: string;
  visibility?: 'public';
  reconciled?: boolean;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkspaceSheetConfig {
  id: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  scriptUrl?: string;
  source?: 'env' | 'server' | 'client' | 'none';
  autoPullEnabled: boolean;
  supportsSplitLeaveTabs?: boolean;
  lastSyncedAt: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PortalUserRole = 'admin' | 'hr' | 'approver';

export interface HrAccountCredential {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  passwordHash: string;
  active: boolean;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuthSessionUser {
  id: string;
  username: string;
  displayName: string;
  role: PortalUserRole;
  approverTitle?: string;
}

export type LeaveRequestType = 'izin' | 'dinas_luar';

export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequestRecord {
  id: string;
  type: LeaveRequestType;
  employeeName: string;
  jobTitle: string;
  startDate: string;
  endDate?: string;
  reasonIc: string;
  reasonOoc?: string;
  location?: string;
  notes?: string;
  discordUserId: string;
  discordUsername: string;
  discordDisplayName: string;
  discordAvatarUrl?: string | null;
  discordMessageId?: string | null;
  discordChannelId?: string | null;
  status: LeaveRequestStatus;
  decisionBy?: string | null;
  decisionAt?: string | null;
  decisionNote?: string | null;
  discordSyncMode?: 'reaction' | 'message_edit' | 'none';
  source?: 'web' | 'discord';
  dateLabel?: string;
  rawContent?: string;
  submittedAt: string;
}


