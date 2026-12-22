// Focused contract additions maintained without executing codegen/checks.
import { z } from "zod";

export const ImmOrderIRNSchema = z.object({
  number: z.string(),
  recordedAt: z.string(),
  recordedBy: z.string().uuid(),
  recordVersion: z.number().int(),
  correctedAt: z.string().nullable().optional(),
  correctedBy: z.string().uuid().nullable().optional(),
  correctionVersion: z.number().int().nullable().optional(),
  correctedByName: z.string().nullable().optional(),
});

export const ImmIRNCorrectionReceiptSchema = z.object({
  operationId: z.string().uuid(),
  number: z.string(),
  correctedAt: z.string(),
  correctedBy: z.string().uuid(),
  correctionVersion: z.number().int(),
});

export const CorrectImmunotherapyIRNBody = z.object({
  expected_version: z.number().int().min(1),
  idempotencyKey: z.string().uuid(),
  number: z.string().min(1).max(256),
}).strict();

export const CorrectImmunotherapyIRNParams = z.object({ record_id: z.string().uuid() });

export const CorrectKitsIRNBody = CorrectImmunotherapyIRNBody;
export const CorrectKitsIRNParams = CorrectImmunotherapyIRNParams;

export const CorrectSptIRNBody = CorrectImmunotherapyIRNBody;
export const CorrectSptIRNParams = CorrectImmunotherapyIRNParams;

export const CorrectLupinIRNBody = CorrectImmunotherapyIRNBody;
export const CorrectLupinIRNParams = CorrectImmunotherapyIRNParams;
