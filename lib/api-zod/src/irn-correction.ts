import {
  GetImmunotherapyOrderResponse,
  GetKitsOrderResponse,
  GetLupinOrderResponse,
  GetSptOrderResponse,
} from "./generated/api";
import { ImmIRNCorrectionReceiptSchema } from "./order-irn";

export const CorrectImmunotherapyIRNResponse = GetImmunotherapyOrderResponse.extend({
  irnCorrection: ImmIRNCorrectionReceiptSchema,
});

export const CorrectKitsIRNResponse = GetKitsOrderResponse.extend({
  irnCorrection: ImmIRNCorrectionReceiptSchema,
});

export const CorrectSptIRNResponse = GetSptOrderResponse.extend({
  irnCorrection: ImmIRNCorrectionReceiptSchema,
});

export const CorrectLupinIRNResponse = GetLupinOrderResponse.extend({
  irnCorrection: ImmIRNCorrectionReceiptSchema,
});
