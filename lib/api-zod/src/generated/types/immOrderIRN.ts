// Scoped additive declaration; codegen is intentionally not executed for this change.
import type { OrderIRN } from "./orderIRN";
export interface ImmOrderIRN extends OrderIRN {
  correctedAt?: string | null;
  correctedBy?: string | null;
  correctionVersion?: number | null;
  correctedByName?: string | null;
}
