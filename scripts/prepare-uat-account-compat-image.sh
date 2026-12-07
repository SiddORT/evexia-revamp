#!/usr/bin/env bash
# Incident-specific, operator-approved IMAGE PREPARATION ONLY.
# Never invoke through deployment, startup, bootstrap or release wrappers.
# Does not create/start/stop/restart/replace application containers or access DB.
set -euo pipefail
umask 077

# Current operator-observed stable target; retired images are not reused.
container='b96b4d3c2a68e75aac23ae648857100af496d8e56912260c633e7d27eb7588bb'
base='sha256:5eb666f5de2298e9b3f30943b099b99a635f169ea50e2efad8ca92935eb02b3f'
expected="$container|$base|true|2026-12-07T10:13:06.450607228Z|/evexia-backend"
runtime_identity() {
  docker inspect --format '{{.Id}}|{{.Image}}|{{.State.Running}}|{{.State.StartedAt}}|{{.Name}}' "$container"
}
if [ "$(runtime_identity)" != "$expected" ]; then
  printf '%s\n' 'BLOCKED: the pinned UAT runtime changed'
  exit 1
fi
# ONBUILD can execute inherited build instructions even in a COPY-only child.
case "$(docker image inspect --format '{{json .Config.OnBuild}}' "$base")" in
  null|'[]') ;;
  *) printf '%s\n' 'BLOCKED: base image has unreviewed ONBUILD instructions'; exit 1 ;;
esac

stage=$(mktemp -d /var/tmp/evexia-uat-account-compat.XXXXXXXX)
docker cp -a "$container:/app/app/services/account_crypto.py" "$stage/account_crypto.py" >/dev/null
docker cp -a "$container:/app/app/api/v1/system.py" "$stage/system.py" >/dev/null
python3 -B - "$stage" <<'PY'
import hashlib
import sys
from pathlib import Path

root = Path(sys.argv[1])
account_marker = '    revisions = db.execute(text("SELECT version_num FROM alembic_version")).scalars().all()\n'
account_addition = '''    # Exact reviewed successors only; the merge must prove BOTH independent
    # branches before inheriting consent, Allergy Results and all account probes.
    # Runtime compatibility never advances a migration/feature activation target.
    if revisions == ["0138_reporting_spotlight_merge"]:
        from app.services.mr_admin_references import ready as reporting_ready
        reporting_ready(db)
        revisions = ["0137_spotlight_revisions_downloads"]
    if revisions == ["0137_spotlight_revisions_downloads"]:
        from app.services.spotlight_capability import require_revisions
        require_revisions(db)
        revisions = ["0136_allergy_consent_merge"]
'''
accepted_marker = '        accepted = [[SCHEMA_REVISION]]\n'
accepted_addition = '''        if SCHEMA_REVISION == "0136_allergy_consent_merge":
            # Compatibility with these reviewed installed successors is not
            # authorization to migrate or advance the coordinated source target.
            accepted.extend([
                ["0137_spotlight_revisions_downloads"],
                ["0138_reporting_spotlight_merge"],
            ])
'''
system_marker = '        # accounts_ready above also verifies the exact new successor fields.\n'
system_addition = '''        if revisions == ["0138_reporting_spotlight_merge"]:
            from app.services.mr_admin_references import ready as reporting_ready
            reporting_ready(db)
            revisions = ["0137_spotlight_revisions_downloads"]
        if revisions == ["0137_spotlight_revisions_downloads"]:
            from app.services.spotlight_capability import require_revisions
            require_revisions(db)
            revisions = ["0136_allergy_consent_merge"]
'''
files = (
    (
        "account_crypto.py",
        "20260e3fc65e65a1a1a3e55b15fe7abc44b2b781447ae288d2c6943fca23e617",
        "a71ef1f1c67d3a8ca310b97db8d3953f0a96fab0a946c1d1def4a8f19d20a4e8",
        ((account_marker, account_addition),),
    ),
    (
        "system.py",
        "59330d3eaf6aeb3a5af12211c4a1ae2de9d74e9ac189f622d44054d97db22d53",
        "a12f7142d3f8f680c428e99ea87f2e0d4bd4f5226b19c38ec26eb690d447c6d6",
        ((accepted_marker, accepted_addition), (system_marker, system_addition)),
    ),
)
prepared = []
for name, original, corrected, replacements in files:
    path = root / name
    if path.is_symlink() or not path.is_file():
        raise SystemExit("BLOCKED: source must be a regular file")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != original:
        raise SystemExit("BLOCKED: original source fingerprint differs")
    source = raw.decode("utf-8")
    for marker, addition in replacements:
        if source.count(marker) != 1:
            raise SystemExit("BLOCKED: source replacement is not unique")
        source = source.replace(marker, marker + addition, 1)
    raw = source.encode("utf-8")
    if hashlib.sha256(raw).hexdigest() != corrected:
        raise SystemExit("BLOCKED: corrected source fingerprint differs")
    prepared.append((path, raw, corrected))
for path, raw, corrected in prepared:
    path.write_bytes(raw)
    print(f"SOURCE_READY: {path.name} SHA256={corrected}")
PY

if [ "$(runtime_identity)" != "$expected" ]; then
  printf '%s\n' 'BLOCKED: UAT runtime changed during source preparation'
  exit 1
fi
suffix=${stage##*.}
base_tag="evexia-uat-account-base:$suffix"
candidate="evexia-uat-account-compat:$suffix"
for tag in "$base_tag" "$candidate"; do
  if docker image inspect "$tag" >/dev/null 2>&1; then
    printf '%s\n' 'BLOCKED: generated image tag already exists'
    exit 1
  fi
done
docker image tag "$base" "$base_tag"
account_owner=$(stat -c '%u:%g' "$stage/account_crypto.py")
system_owner=$(stat -c '%u:%g' "$stage/system.py")
printf 'FROM %s\nCOPY --chown=%s account_crypto.py /app/app/services/account_crypto.py\nCOPY --chown=%s system.py /app/app/api/v1/system.py\n' "$base_tag" "$account_owner" "$system_owner" > "$stage/Dockerfile"
# No RUN, dependency installation, application startup or automated checks.
# No registry push; the serving image tag is never modified.
docker build --pull=false --network=none --tag "$candidate" "$stage"
image=$(docker image inspect --format '{{.Id}}' "$candidate")
printf 'CANDIDATE_TAG=%s\nCANDIDATE_IMAGE=%s\nSTAGING_DIRECTORY=%s\n' "$candidate" "$image" "$stage"
if [ "$(runtime_identity)" != "$expected" ]; then
  printf '%s\n' 'BLOCKED: runtime changed externally; do not activate this candidate'
  exit 1
fi
printf '%s\n' 'IMAGE_PREPARED_ONLY: serving runtime unchanged; activation NOT authorized'
