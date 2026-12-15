import { sql } from "drizzle-orm";
import {
  date,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

export const doctors = pgTable("doctors", {
  id: integer("id").primaryKey(), // fixed ids 1..3 from the seed
  name: text("name").notNull(),
  speciality: text("speciality").notNull(),
  aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
  workDays: integer("work_days").array().notNull(), // 1=Mon .. 5=Fri
  startTime: text("start_time").notNull(), // "10:00"
  endTime: text("end_time").notNull(), // "13:00"
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role", { enum: ["PATIENT", "RECEPTION", "DOCTOR"] }).notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id),
});

export const appointments = pgTable(
  "appointments",
  {
    id: serial("id").primaryKey(),
    doctorId: integer("doctor_id").notNull().references(() => doctors.id),
    patientId: integer("patient_id").notNull().references(() => users.id),
    date: date("date", { mode: "string" }).notNull(), // "2026-12-17"
    time: text("time").notNull(), // "11:00"
    status: text("status", { enum: ["BOOKED", "CANCELLED"] }).notNull().default("BOOKED"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // THE double-booking guard: only one BOOKED row per doctor+slot,
    // even if two patients confirm at the same moment.
    uniqueIndex("one_booking_per_slot")
      .on(t.doctorId, t.date, t.time)
      .where(sql`status = 'BOOKED'`),
  ],
);

export const proposals = pgTable("proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  patientId: integer("patient_id").notNull().references(() => users.id),
  action: text("action", { enum: ["BOOK", "RESCHEDULE", "CANCEL"] }).notNull(),
  appointmentId: integer("appointment_id").references(() => appointments.id),
  doctorId: integer("doctor_id").notNull().references(() => doctors.id),
  date: date("date", { mode: "string" }).notNull(),
  time: text("time").notNull(),
  status: text("status", { enum: ["PENDING", "CONFIRMED", "DECLINED", "EXPIRED"] })
    .notNull()
    .default("PENDING"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatMessages = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").notNull().references(() => users.id),
  role: text("role", { enum: ["user", "assistant", "tool"] }).notNull(),
  content: text("content").notNull(),
  proposalId: uuid("proposal_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const changeLogs = pgTable("change_logs", {
  id: serial("id").primaryKey(),
  appointmentId: integer("appointment_id").notNull().references(() => appointments.id),
  action: text("action", { enum: ["BOOKED", "RESCHEDULED", "CANCELLED"] }).notNull(),
  oldDate: date("old_date", { mode: "string" }),
  oldTime: text("old_time"),
  newDate: date("new_date", { mode: "string" }),
  newTime: text("new_time"),
  by: text("by").notNull(), // "patient" | "reception"
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  actor: text("actor").notNull(), // e.g. "user:5" or "mcp:reception"
  channel: text("channel", { enum: ["chat", "mcp", "api"] }).notNull(),
  tool: text("tool").notNull(),
  args: jsonb("args"),
  resultCode: text("result_code"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

// RAG: clinic information chunks (needs `create extension vector`, done by db:push).
export const knowledgeChunks = pgTable("knowledge_chunks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  embedding: vector("embedding", { dimensions: 768 }),
});

// Shared 429-cooldown state for the AI key pool (keyed by a hash, never the key itself).
export const keyCooldowns = pgTable("key_cooldowns", {
  keyHash: text("key_hash").primaryKey(),
  until: timestamp("until", { withTimezone: true }).notNull(),
});
