// Narrow client contract; does not regenerate unrelated API helpers.
import { customFetch } from "./custom-fetch";
import type {
  ImmIRNCorrectionInput,
  ImmIRNCorrectionReceipt,
  ImmIRNCorrectionRecord,
  KitsRecord,
  LupinRecord,
  SptRecord,
} from "./generated/api.schemas";

export const getCorrectImmunotherapyIRNUrl = (recordId: string) =>
  `/api/v1/admin/immunotherapy-orders/${encodeURIComponent(recordId)}/irn/correct`;

export const correctImmunotherapyIRN = (
  recordId: string,
  data: ImmIRNCorrectionInput,
  options?: Parameters<typeof customFetch>[1],
): Promise<ImmIRNCorrectionRecord> => customFetch<ImmIRNCorrectionRecord>(
  getCorrectImmunotherapyIRNUrl(recordId),
  {
    ...options,
    method: "POST",
    headers: { ...options?.headers, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  },
);

export type KitsIRNCorrectionRecord = KitsRecord & {
  irnCorrection: ImmIRNCorrectionReceipt;
};

export const getCorrectKitsIRNUrl = (recordId: string) =>
  `/api/v1/admin/kits-orders/${encodeURIComponent(recordId)}/irn/correct`;

export const correctKitsIRN = (
  recordId: string,
  data: ImmIRNCorrectionInput,
  options?: Parameters<typeof customFetch>[1],
): Promise<KitsIRNCorrectionRecord> =>
  customFetch<KitsIRNCorrectionRecord>(getCorrectKitsIRNUrl(recordId), {
    ...options,
    method: "POST",
    headers: { ...options?.headers, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

export type SptIRNCorrectionRecord = SptRecord & {
  irnCorrection: ImmIRNCorrectionReceipt;
};

export const getCorrectSptIRNUrl = (recordId: string) =>
  `/api/v1/admin/spt-orders/${encodeURIComponent(recordId)}/irn/correct`;

export const correctSptIRN = (
  recordId: string,
  data: ImmIRNCorrectionInput,
  options?: Parameters<typeof customFetch>[1],
): Promise<SptIRNCorrectionRecord> =>
  customFetch<SptIRNCorrectionRecord>(getCorrectSptIRNUrl(recordId), {
    ...options,
    method: "POST",
    headers: { ...options?.headers, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

export type LupinIRNCorrectionRecord = LupinRecord & {
  irnCorrection: ImmIRNCorrectionReceipt;
};

export const getCorrectLupinIRNUrl = (recordId: string) =>
  `/api/v1/admin/lupin-orders/${encodeURIComponent(recordId)}/irn/correct`;

export const correctLupinIRN = (
  recordId: string,
  data: ImmIRNCorrectionInput,
  options?: Parameters<typeof customFetch>[1],
): Promise<LupinIRNCorrectionRecord> =>
  customFetch<LupinIRNCorrectionRecord>(getCorrectLupinIRNUrl(recordId), {
    ...options,
    method: "POST",
    headers: { ...options?.headers, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
