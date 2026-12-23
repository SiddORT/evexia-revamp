export async function currentMRForDoctor(requester, doctor) {
  const mrId = doctor?.mrId;
  if (typeof mrId !== 'string' || !mrId) return null;

  const page = await requester('/references/mrs', { params: { selected: mrId, limit: 1 } });
  return page.items?.find((mr) => mr.id === mrId) || null;
}

export async function doctorsForMR(requester, mrId) {
  const page = await requester('/references/doctors', {
    params: { search: mrId, limit: 100 },
  });
  return {
    matches: (page.items || []).filter((doctor) => doctor.mrId === mrId),
    complete: !page.nextCursor,
  };
}
