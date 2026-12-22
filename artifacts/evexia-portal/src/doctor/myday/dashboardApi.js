import { doctorDashboardRequest } from '../../auth/adminSession.js';

const PERIODS = new Set(['30d', '3m', '12m']);
const DETAILS = new Set(['registrations', 'response', 'followUps', 'allergyTests', 'age', 'gender']);

export function getDoctorDashboard(period = '30d', signal) {
  if (!PERIODS.has(period)) throw new Error('Choose a supported Dashboard period.');
  return doctorDashboardRequest('', { params: { period }, signal });
}

export function getDoctorDashboardDetails(period, kind, bucket, signal) {
  if (!PERIODS.has(period) || !DETAILS.has(kind) || typeof bucket !== 'string' || !bucket) {
    throw new Error('Choose a valid Dashboard detail.');
  }
  return doctorDashboardRequest('/details', { params: { period, kind, bucket }, signal });
}
