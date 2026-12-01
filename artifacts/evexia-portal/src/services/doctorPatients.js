import { doctorPatientFormRequest } from '../auth/adminSession.js';
import { patientLanguageChoices } from './serverPatients.js';

export const doctorPatientLanguages = (params, signal) => patientLanguageChoices(params, signal, doctorPatientFormRequest);
export const doctorPatientPIN = (pin, signal) => doctorPatientFormRequest(`/postal/${pin}`, { signal });
export const createDoctorPatient = (body) => doctorPatientFormRequest('', { body });
