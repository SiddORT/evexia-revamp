import TableSkeleton, { TableLoadingStatus } from './TableSkeleton.jsx';
import { Link, useLocation } from 'wouter';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { MASTER_CATALOGUE, canViewMaster, hasMasterPermission, isStaffIdentity } from '../../auth/capabilities.js';

export default function DataTable({ columns, rows = [], rowKey, rowClassName, tableClassName, empty, label = 'Zone records', testIdPrefix = 'zone', rowOffset = 0, loading = false, loadingLabel = `Loading ${label}…`, skeletonRows = 5 }) {
  const [path] = useLocation();
  const { user } = useAdminSession();
  const master = MASTER_CATALOGUE.find((item) => path === `/admin/masters/${item.path}` || (item.key === 'language' && path === '/admin/languages'));
  if (isStaffIdentity(user) && master && canViewMaster(user, master.key) && !hasMasterPermission(user, master.key, 'edit')) {
    columns = [...columns, { key: 'readOnlyDetails', label: 'Details', render: (row) => row.id
      ? <Link className="admin-button admin-button--secondary" href={`/admin/masters/${master.path}/${row.id}`}>View details</Link> : null }];
  }
  if (!loading && !rows.length) return empty;
  // Consecutive columns sharing `group` get a spanning heading above their own.
  const grouped = columns.some((column) => column.group);
  const heading = (column, rowSpan) => <th
    scope="col"
    key={column.key}
    rowSpan={rowSpan}
    data-col={column.key}
    data-align={column.align || undefined}
    className={column.headerClassName || column.className || undefined}
  >
    {column.label}
  </th>;
  return (
    <>
    {loading && <TableLoadingStatus label={loadingLabel} />}
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className={tableClassName ? `admin-table ${tableClassName}` : 'admin-table'} aria-busy={loading}>
        <thead>
          <tr>{columns.map((column, index) => {
            if (!column.group) return heading(column, grouped ? 2 : undefined);
            if (columns[index - 1]?.group === column.group) return null;
            const span = columns.filter((item) => item.group === column.group).length;
            return <th scope="colgroup" key={`group-${column.group}`} colSpan={span} data-col-group>{column.group}</th>;
          })}</tr>
          {grouped && <tr>{columns.filter((column) => column.group).map((column) => heading(column))}</tr>}
        </thead>
        {loading ? <TableSkeleton columns={columns} rowCount={skeletonRows} /> : <tbody>
          {rows.map((row, index) => {
            const key = rowKey(row);
            return <tr key={key} className={rowClassName?.(row)} data-testid={`row-${testIdPrefix}-${key}`}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  data-col={column.key}
                  data-align={column.align || undefined}
                  className={column.cellClassName || column.className || undefined}
                >
                  {column.render(row, index + rowOffset)}
                </td>
              ))}
            </tr>;
          })}
        </tbody>}
      </table>
    </div>
    </>
  );
}