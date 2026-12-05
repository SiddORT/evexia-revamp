import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./run-authenticated-previews.sh', import.meta.url), 'utf8');
test('preview never invokes the production initialization wrapper', () => {
  assert.ok(!source.includes('scripts/initialize-api.sh'));
  assert.ok(source.includes('command.upgrade(config, SCHEMA_REVISION)'));
  assert.ok(!source.includes('upgrade head'));
  assert.ok(source.includes('python3 -B -m app.bootstrap'));
});
test('private database is forced before initialization, empty and graph checked', () => {
  const initialize = source.indexOf("<<'PY_PREVIEW_INITIALIZE'");
  assert.ok(source.indexOf('export DATABASE_URL=') < initialize);
  assert.ok(source.indexOf("listen_addresses=''") < initialize);
  for (const guard of ['url.database != "evexia_auth_preview_test"',
    'url.host not in (None, "")', 'url.query.get("host") != str(socket)',
    'not socket.is_dir()', 'socket.is_symlink()', 'get_table_names()',
    'get_heads()', 'if heads != [SCHEMA_REVISION] and not history_pair:',
    'SCHEMA_REVISION == "0116_achievement_history" and heads == ["0117_history_staged_merge"]',
    'SCHEMA_REVISION == "0124_it_order_documents" and heads == ["0128_allergy_scheduling"]']) {
    assert.ok(source.includes(guard), guard);
  }
  assert.ok(source.indexOf('get_table_names()') < source.indexOf('command.upgrade'));
});
test('later staged templates do not activate during protected preview initialization', () => {
  assert.ok(source.includes('SCHEMA_REVISION == "0124_it_order_documents" and heads == ["0131_it_abroad_letter"]'));
  assert.ok(source.includes('command.upgrade(config, SCHEMA_REVISION)'));
  assert.ok(!source.includes('command.upgrade(config, heads'));
});
test('preview cannot send recovery mail using inherited operator secrets', () => {
  assert.ok(source.includes('export PASSWORD_RECOVERY_URL= SMTP_HOST= SMTP_USERNAME= SMTP_PASSWORD= SMTP_FROM='));
  assert.ok(source.includes('export SMTP_PORT=587 SMTP_IMPLICIT_TLS=false'));
});
test('concurrent-session staff fixtures stay separate from combined directory baselines', () => {
  assert.ok(source.includes('ISOLATE_CONCURRENT_STAFF=0'));
  assert.ok(source.includes('if [ "$SPEC_COUNT" -gt 1 ]; then ISOLATE_CONCURRENT_STAFF=1;'));
  assert.ok(source.includes('if [ "$ISOLATE_CONCURRENT_STAFF" -eq 1 ]; then'));
  assert.ok(source.includes('sh "$ROOT/scripts/run-authenticated-previews.sh" artifacts/evexia-portal/tests/concurrent-staff-sessions.preview.spec.mjs'));
});
test('isolated API and browser fixtures force independent synthetic Communication keys', () => {
  const apiSource = readFileSync(new URL('./test-api-foundation.sh', import.meta.url), 'utf8');
  const synthetic = '{"primary":"RkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkY="}';
  for (const fixture of [source, apiSource]) {
    assert.ok(fixture.includes(`export COMMUNICATION_ENCRYPTION_KEYS='${synthetic}'`));
    assert.ok(fixture.includes('export COMMUNICATION_ENCRYPTION_KEY_ID=primary'));
    assert.ok(!fixture.includes('${COMMUNICATION_ENCRYPTION_KEYS'));
    assert.ok(fixture.indexOf('export COMMUNICATION_ENCRYPTION_KEYS=') > fixture.indexOf('export APP_ENV=test'));
  }
  const material = Buffer.from(JSON.parse(synthetic).primary, 'base64');
  assert.equal(material.length, 32);
  for (const byte of [65, 66, 67, 69]) assert.notDeepEqual(material, Buffer.alloc(32, byte));
});
