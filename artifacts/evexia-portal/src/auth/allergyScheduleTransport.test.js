import test from 'node:test';
import assert from 'node:assert/strict';

const APPT = '00000000-0000-4000-8000-000000000001';
const REPORT = '00000000-0000-4000-8000-000000000002';
const doctor = { id: APPT, doctor_id: APPT, identity_kind: 'doctor', system_role: 'doctor', permissions: [],
  email: 'synthetic-doctor@example.test', display_name: 'Synthetic Doctor', doctor_number: 'DOC-TEST' };
const mr = { id: REPORT, mr_id: REPORT, identity_kind: 'mr', system_role: 'mr', permissions: [] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let index = 0;
async function setup(identity, handler) {
  globalThis.BroadcastChannel = undefined;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: (_name, work) => work() } } });
  globalThis.fetch = (url, options) => {
    if (url.endsWith('/me')) return json(identity);
    if (url.endsWith('/login')) return json({ access_token: 'synthetic-token', expires_in: 900 });
    if (url.endsWith('/logout')) return new Response(null, { status: 204 });
    return handler(url, options);
  };
  const api = await import(`./adminSession.js?allergy-transport=${++index}`);
  await (identity.identity_kind === 'doctor' ? api.loginDoctor : api.loginMr)('synthetic', 'synthetic-only', false);
  return api;
}

test('appointment transport admits narrow operations and raw PDF but never generic files or Doctor confirmation', async () => {
  const requests = [];
  const api = await setup(doctor, async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/source') || url.endsWith('/pdf')) return new Response('%PDF-synthetic', { headers: { 'Content-Type': 'application/pdf' } });
    return json({ revision: 1 });
  });
  try {
    await api.allergyScheduleRequest(`/${APPT}`);
    const file = new Blob(['%PDF-synthetic'], { type: 'application/pdf' });
    await api.allergyScheduleRequest(`/${APPT}/reports`, { method: 'POST', file, params: { request_id: REPORT } });
    assert.equal(requests[1].options.body, file);
    assert.equal(requests[1].options.headers['Content-Type'], 'application/pdf');
    assert.match(requests[1].url, /request_id=/);
    assert.ok((await api.allergyScheduleRequest(`/${APPT}/reports/${REPORT}/source`, { binary: true })) instanceof Blob);
    assert.ok((await api.allergyScheduleRequest(`/${APPT}/templates/${REPORT}/versions/1/pdf`, { binary: true })) instanceof Blob);
    await api.allergyScheduleRequest(`/${APPT}/results`, { method: 'POST', body: { reviewed: true } });
    for (const [path, options] of [
      [`/${APPT}/confirm`, { method: 'POST', body: { expected_version: 1 } }],
      [`/${APPT}/reject`, { method: 'POST', body: { expected_version: 1 } }],
      [`/${APPT}/templates/${REPORT}/versions/1/pdf`, {}],
      [`/${APPT}/templates/${REPORT}/versions/2147483648/pdf`, { binary: true }],
      [`/${APPT}/reports/${REPORT}/source/delete`, {}],
      [`/${APPT}/reports`, { method: 'POST', body: { file_id: REPORT } }],
      [`/${APPT}/results`, { method: 'POST', file }],
      ['/files/' + REPORT, {}],
    ]) await assert.rejects(api.allergyScheduleRequest(path, options), /Unsupported/);
    assert.equal(requests.length, 5);
    assert.ok(requests.every(r => r.options.credentials === 'same-origin' && r.options.cache === 'no-store'));
  } finally { await api.logoutAdmin(); }
});

test('MR can reject pending appointments and download ready template PDFs', async () => {
  const requests = [];
  const api = await setup(mr, async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/pdf')) return new Response('%PDF-synthetic', { headers: { 'Content-Type': 'application/pdf' } });
    return json({ id: APPT, status: 'rejected', version: 2 });
  });
  try {
    const rejected = await api.allergyScheduleRequest(`/${APPT}/reject`, { method: 'POST', body: { expected_version: 1 } });
    assert.equal(rejected.status, 'rejected');
    assert.ok((await api.allergyScheduleRequest(`/${APPT}/templates/${REPORT}/versions/2/pdf`, { binary: true })) instanceof Blob);
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, new RegExp(`/${APPT}/reject$`));
    assert.match(requests[1].url, new RegExp(`/${APPT}/templates/${REPORT}/versions/2/pdf$`));
  } finally { await api.logoutAdmin(); }
});

test('MR cannot issue clinical review, uncertain saves are not replayed and late decoded reports are discarded', async () => {
  let calls = 0, release, started;
  const decoding = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { started = resolve; });
  const api = await setup(mr, async (url) => {
    calls++;
    if (url.endsWith('/results')) throw new Error('synthetic connection failure');
    started();
    return { ok: true, status: 200, json: () => decoding };
  });
  try {
    await assert.rejects(api.allergyScheduleRequest(`/${APPT}/review`, { method: 'POST', body: { expected_revision: 1 } }), /Unsupported/);
    await assert.rejects(api.allergyScheduleRequest(`/${APPT}/results`, { method: 'POST', body: { reviewed: true } }), e => e.ambiguous);
    assert.equal(calls, 1);
    const pending = api.allergyScheduleRequest(`/${APPT}`);
    await waiting;
    await api.logoutAdmin();
    release({ private: 'synthetic late results' });
    await assert.rejects(pending, /session changed/);
  } finally { await api.logoutAdmin(); }
});
