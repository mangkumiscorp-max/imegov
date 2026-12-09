import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  CompetencyScores,
  DISCProfileResult,
  InfractionItem,
} from '../types/hr.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const employees = pgTable('employees', {
  id: text('id').primaryKey(),
  nip: text('nip').notNull().unique(),
  fullName: text('full_name').notNull(),
  rankId: text('rank_id').notNull(),
  departmentId: text('department_id'),
  joinDate: text('join_date').notNull(),
  activeDaysInRank: integer('active_days_in_rank').notNull().default(0),
  weeklyDutyHours: doublePrecision('weekly_duty_hours').notNull().default(0),
  ethicsDeductionPoints: integer('ethics_deduction_points').notNull().default(0),
  activeSP: text('active_sp').notNull().default('None'),
  fitAndProperStatus: text('fit_and_proper_status').notNull().default('Belum Tes'),
  prokerPresented: boolean('proker_presented').notNull().default(false),
  homRecommendation: text('hom_recommendation').notNull().default('Belum Ada'),
  discResult: jsonb('disc_result').$type<DISCProfileResult | null>(),
  competencyScores: jsonb('competency_scores').$type<CompetencyScores>().notNull(),
  recommendedDepartmentId: text('recommended_department_id'),
  infractionHistory: jsonb('infraction_history').$type<InfractionItem[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  employeeId: text('employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  employeeName: text('employee_name').notNull(),
  nip: text('nip').notNull(),
  discResult: jsonb('disc_result').$type<DISCProfileResult>().notNull(),
  competencyScores: jsonb('competency_scores').$type<CompetencyScores>().notNull(),
  recommendedDepartmentId: text('recommended_department_id'),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendanceLogs = pgTable('attendance_logs', {
  id: text('id').primaryKey(),
  employeeId: text('employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  nip: text('nip').notNull(),
  employeeName: text('employee_name').notNull(),
  departmentId: text('department_id'),
  rankId: text('rank_id').notNull(),
  date: text('date').notNull(),
  clockInIso: text('clock_in_iso').notNull(),
  clockOutIso: text('clock_out_iso'),
  durationHours: doublePrecision('duration_hours').notNull().default(0),
  status: text('status').notNull().default('on_duty'),
  tapMethod: text('tap_method').notNull().default('upload'),
  rawTapSummary: text('raw_tap_summary').notNull().default(''),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const hrAccounts = pgTable('hr_accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('hr'),
  passwordHash: text('password_hash').notNull(),
  active: boolean('active').notNull().default(true),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaceConfigs = pgTable('workspace_configs', {
  id: text('id').primaryKey(),
  spreadsheetId: text('spreadsheet_id').notNull(),
  spreadsheetTitle: text('spreadsheet_title').notNull(),
  spreadsheetUrl: text('spreadsheet_url').notNull(),
  autoPullEnabled: boolean('auto_pull_enabled').notNull().default(true),
  lastSyncedAt: text('last_synced_at').notNull().default(''),
  ownerUid: text('owner_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const portalSettings = pgTable('portal_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const employeesRelations = relations(employees, ({ many }) => ({
  assessments: many(assessments),
  attendanceLogs: many(attendanceLogs),
}));

export const assessmentsRelations = relations(assessments, ({ one }) => ({
  employee: one(employees, {
    fields: [assessments.employeeId],
    references: [employees.id],
  }),
}));

export const attendanceLogsRelations = relations(attendanceLogs, ({ one }) => ({
  employee: one(employees, {
    fields: [attendanceLogs.employeeId],
    references: [employees.id],
  }),
}));
