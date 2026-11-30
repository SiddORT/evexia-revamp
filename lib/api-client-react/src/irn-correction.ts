// Narrow client contract; does not regenerate unrelated API helpers.
import { customFetch } from "./custom-fetch";
import type { ImmIRNCorrectionInput, ImmIRNCorrectionRecord } from "./generated/api.schemas";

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
