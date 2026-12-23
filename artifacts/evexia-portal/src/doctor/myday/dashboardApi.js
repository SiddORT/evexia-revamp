import { doctorDashboardRequest } from '../../auth/adminSession.js';

const PERIODS = new Set(['30d', '3m', '12m', 'custom']);
const DETAILS = new Set(['registrations', 'response', 'followUps', 'allergyTests', 'age', 'gender']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function periodParams(period, range) {
  if (!PERIODS.has(period)) throw new Error('Choose a supported Dashboard period.');
  if (period !== 'custom') return { period };
  const start = range?.start;
  const end = range?.end;
  if (typeof start !== 'string' || !ISO_DATE.test(start) || typeof end !== 'string' || !ISO_DATE.test(end)) {
    throw new Error('Choose both a start date and an end date.');
  }
  if (start > end) {
    throw new Error('Start date must be on or before the end date.');
  }
  return { period, start, end };
}

function unpack(signalOrOptions, rangeArg) {
  const isSignal = signalOrOptions && typeof signalOrOptions === 'object' && 'aborted' in signalOrOptions;
  return {
    signal: isSignal ? signalOrOptions : signalOrOptions?.signal,
    range: isSignal ? rangeArg : signalOrOptions,
  };
}

export function getDoctorDashboard(period = '30d', signalOrOptions, rangeArg) {
  const { signal, range } = unpack(signalOrOptions, rangeArg);
  const params = periodParams(period, range);
  return doctorDashboardRequest('', { params, signal });
}

export function getDoctorDashboardDetails(period, kind, bucket, signalOrOptions, rangeArg) {
  if (!DETAILS.has(kind) || typeof bucket !== 'string' || !bucket) {
    throw new Error('Choose a valid Dashboard detail.');
  }
  const { signal, range } = unpack(signalOrOptions, rangeArg);
  const params = { ...periodParams(period, range), kind, bucket };
  return doctorDashboardRequest('/details', { params, signal });
}
