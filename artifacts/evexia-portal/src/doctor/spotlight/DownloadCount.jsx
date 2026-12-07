export default function DownloadCount({ count }) {
  if (count === null) return null;
  return <span className="spot-help" title="Recorded initiations, not confirmed file saves. Earlier unrecorded downloads are not included.">Downloads: <strong>{count}</strong></span>;
}
