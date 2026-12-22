#!/bin/sh
# Never-shipped IRN correction tests. Private disposable PostgreSQL only.
set -eu
export EVEXIA_ELIGIBILITY_DISPOSABLE=approved-private-fixture
# This existing harness overrides DB URLs/keys, creates a private socket-only
# cluster, migrates only that disposable DB, and destroys it on exit.
unset EVEXIA_TEST_CACHE_ROOT
exec sh "$(dirname "$0")/test-api-foundation.sh" tests/test_order_irn_correction.py "$@"
