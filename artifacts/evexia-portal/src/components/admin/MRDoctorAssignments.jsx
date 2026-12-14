import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { RefreshCw, UsersRound, Waypoints } from 'lucide-react';
import { mrAssociatedDoctors } from '../../services/serverMRs.js';
import { useMasterActions, useResourceActions } from '../../auth/useMasterActions.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import StatusBadge from './StatusBadge.jsx';
import TablePagination from './TablePagination.jsx';

export default function MRDoctorAssignments({ mr }) {
  const can = useMasterActions('doctor');
  const mapping = useResourceActions('doctor_mapping');
  const canViewMapping = Boolean(mapping.view || mapping.read);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState({ items: [], total: 0, filtered: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setLoading(true);
    mrAssociatedDoctors(mr.id, { limit: pageSize, offset: (page - 1) * pageSize }, controller.signal)
      .then((result) => { guard(); if (!controller.signal.aborted) { setData(result); setError(''); } })
      .catch((cause) => { if (!controller.signal.aborted) { setData({ items: [], total: 0, filtered: 0 }); setError(cause.message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [mr.id, page, pageSize, revision]);
  const pageCount = Math.max(1, Math.ceil(data.filtered / pageSize));
  useEffect(() => { if (!loading && !error && page > pageCount) setPage(pageCount); }, [loading, error, page, pageCount]);
  const hasDoctors = !loading && !error && data.filtered > 0;
  const mappingHref = `/admin/masters/doctor-mr-mapping?${new URLSearchParams({ mr: mr.id })}`;

  return <div className="admin-mr-doctors">
    <div className="admin-mr-doctors-toolbar">
      {hasDoctors ? <p className="admin-mr-doctors-table__count" data-testid="text-mr-doctor-count">{data.filtered} live assigned {data.filtered === 1 ? 'doctor' : 'doctors'}</p> : <span />}
      <div className="admin-mr-doctors-toolbar__actions">
        {hasDoctors && canViewMapping && <Link className="admin-button" href={mappingHref} data-testid="link-mr-doctor-mapping"><Waypoints size={15} aria-hidden="true" /> Manage in Doctor MR Mapping</Link>}
        <button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => setRevision((n) => n + 1)} data-testid="button-refresh-mr-doctors"><RefreshCw size={15} aria-hidden="true" /> Refresh assignments</button>
      </div>
    </div>
    {loading ? <div className="admin-mr-doctors-state" role="status" data-testid="status-mr-doctors-loading"><p>Loading assigned doctors…</p></div>
      : error ? <div className="admin-empty admin-mr-doctors-empty" role="alert" data-testid="status-mr-doctors-error"><strong>Assigned doctors could not be loaded</strong><p>{error}</p></div>
        : data.items.length ? <div className="admin-mr-doctors-table">
          <div className="admin-table-scroll" role="region" aria-label={`Assigned doctors for ${mr.name}`} tabIndex={0}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Doctor</th>
                  <th scope="col">Numbers</th>
                  <th scope="col">Location</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((doctor) => {
                  const location = doctor.zoneId ? [doctor.zoneName, doctor.hqName, doctor.areaName].filter(Boolean).join(' / ') : '';
                  return <tr key={doctor.id} data-testid={`row-mr-doctor-${doctor.id}`}>
                    <td>
                      <div className="admin-mr-doctors-table__doctor">
                        {can.edit ? <Link href={`/admin/masters/doctors/${doctor.id}`}>{doctor.name}</Link> : <strong className="admin-mr-doctors-table__name">{doctor.name}</strong>}
                      </div>
                    </td>
                    <td>
                      <div className="admin-mr-doctors-table__doctor">
                        <span>{doctor.doctorNumber || '—'}</span>
                        <small>Reg: {doctor.registrationNumber || '—'}</small>
                      </div>
                    </td>
                    <td>{location ? location : <span className="admin-mr-doctors-table__muted">Location not set</span>}</td>
                    <td><StatusBadge status={doctor.status} id={doctor.id} kind="mr-doctor" /></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <TablePagination page={page} pageSize={pageSize} pageCount={pageCount} filtered={data.filtered} total={data.filtered} label="assigned doctors" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
        </div>
          : <div className="admin-empty admin-mr-doctors-empty" data-testid="status-mr-doctors-empty">
            <span className="admin-empty__icon"><UsersRound size={21} aria-hidden="true" /></span>
            <strong>No doctors assigned</strong>
            <p>No live doctors are currently assigned to {mr.name}.</p>
          </div>}
  </div>;
}
