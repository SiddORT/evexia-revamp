import { GetImmunotherapyOrderResponse } from "./generated/api";
import { ImmIRNCorrectionReceiptSchema } from "./order-irn";

export const CorrectImmunotherapyIRNResponse = GetImmunotherapyOrderResponse.extend({
  irnCorrection: ImmIRNCorrectionReceiptSchema,
});
