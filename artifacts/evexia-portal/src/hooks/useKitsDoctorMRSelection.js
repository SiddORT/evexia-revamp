import { useRef, useState } from 'react';
import { currentMRForDoctor, doctorsForMR } from '../components/admin/kitsDoctorAssignments.js';

export default function useKitsDoctorMRSelection({ values, patch, doctor, setDoctor, setMR, requester }) {
  const lookupSequence = useRef(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  async function selectDoctor(id, person) {
    const token = ++lookupSequence.current;
    setDoctor(person);
    setMessage('');
    patch({ doctorId: id, patientId: '', mrId: '' });
    setMR(null);
    if (!id || !person?.mrId) {
      setPending(false);
      if (id) setMessage('No current MR assignment was found. Choose an MR manually.');
      return;
    }

    setPending(true);
    try {
      const assignedMR = await currentMRForDoctor(requester, person);
      if (token !== lookupSequence.current) return;
      patch({ mrId: assignedMR?.id || '' });
      setMR(assignedMR);
      if (!assignedMR) setMessage('The assigned MR is unavailable. Choose an MR manually.');
    } catch {
      if (token !== lookupSequence.current) return;
      setMessage('Could not confirm the assigned MR. Choose an MR manually.');
    } finally {
      if (token === lookupSequence.current) setPending(false);
    }
  }

  async function selectMR(id, person) {
    const token = ++lookupSequence.current;
    const previousDoctorId = values.doctorId;
    const previousPatientId = values.patientId;
    const previousDoctor = doctor;
    setMR(person);
    setMessage('');
    patch({ mrId: id });
    if (!id) {
      patch({ doctorId: '', patientId: '' });
      setDoctor(null);
      setPending(false);
      return;
    }

    setPending(true);
    try {
      const { matches, complete } = await doctorsForMR(requester, id);
      if (token !== lookupSequence.current) return;
      const currentMatch = matches.find((candidate) => candidate.id === previousDoctorId);
      const knownCurrentMatch = previousDoctor?.id === previousDoctorId && previousDoctor.mrId === id
        ? previousDoctor : null;
      const resolvedDoctor = matches.length === 1 && complete
        ? matches[0]
        : currentMatch || knownCurrentMatch;
      patch({
        doctorId: resolvedDoctor?.id || '',
        patientId: resolvedDoctor?.id === previousDoctorId ? previousPatientId : '',
      });
      setDoctor(resolvedDoctor || null);
      if (!resolvedDoctor) {
        setMessage(matches.length > 1 || !complete
          ? 'The Doctor assignment is ambiguous or incomplete. Choose a Doctor manually.'
          : 'No current Doctor assignment was found. Choose a Doctor manually.');
      }
    } catch {
      if (token !== lookupSequence.current) return;
      const knownCurrentMatch = previousDoctor?.id === previousDoctorId && previousDoctor.mrId === id
        ? previousDoctor : null;
      patch({
        doctorId: knownCurrentMatch?.id || '',
        patientId: knownCurrentMatch ? previousPatientId : '',
      });
      setDoctor(knownCurrentMatch);
      setMessage('Could not confirm the Doctor assignment. Choose a Doctor manually.');
    } finally {
      if (token === lookupSequence.current) setPending(false);
    }
  }

  return { selectDoctor, selectMR, pending, message };
}
