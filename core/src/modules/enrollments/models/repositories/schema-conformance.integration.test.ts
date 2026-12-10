import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test-support/test-database';

let database: TestDatabase;
beforeAll(async () => { database = await createTestDatabase(); });
afterAll(async () => database?.dispose());

it('matches the enrollment tables, enums and partial indexes in the DDL', async () => {
  const { rows } = await database.pool.query<{ table_name: string; column_name: string; udt_name: string; is_nullable: string }>(
    "select table_name, column_name, udt_name, is_nullable from information_schema.columns where table_schema = 'public' and table_name in ('enrollments', 'enrollment_events') order by table_name, ordinal_position",
  );
  const names = (table: string) => rows.filter((row) => row.table_name === table)
    .map((row) => [row.column_name, row.udt_name, row.is_nullable === 'YES']);
  expect(names('enrollments')).toEqual([
    ['enrollment_id', 'uuid', false], ['status', 'enrollment_status', false], ['student_id', 'uuid', false],
    ['course_id', 'uuid', false], ['classroom_group_id', 'uuid', false], ['subject_ids', '_uuid', false], ['sort_key', 'int4', false],
    ['status_reason', 'text', true], ['lock_request_status', 'enrollment_lock_request_status', true], ['lock_request_reason', 'text', true],
    ['lock_request_response', 'text', true], ['lock_requested_at', 'timestamptz', true], ['lock_request_decided_at', 'timestamptz', true],
    ['lock_request_decided_by_id', 'uuid', true], ['idempotency_key', 'uuid', true], ['created_at', 'timestamptz', false],
    ['updated_at', 'timestamptz', false],
  ]);
  expect(names('enrollment_events')).toEqual([
    ['event_id', 'uuid', false], ['enrollment_id', 'uuid', false], ['event_type', 'varchar', false],
    ['previous_status', 'enrollment_status', true], ['new_status', 'enrollment_status', false], ['status_reason', 'text', true],
    ['actor_id', 'uuid', false], ['correlation_id', 'uuid', false], ['idempotency_key', 'uuid', false],
    ['command_type', 'varchar', false], ['command_event', 'bool', false], ['replay_result', 'jsonb', true], ['occurred_at', 'timestamptz', false],
  ]);
  const indexes = await database.pool.query<{ indexname: string; indexdef: string }>(
    "select indexname, indexdef from pg_indexes where tablename in ('enrollments', 'enrollment_events')",
  );
  expect(indexes.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ indexname: 'uq_enrollments_active_or_pending_per_term', indexdef: expect.stringContaining('WHERE') }),
    expect.objectContaining({ indexname: 'uq_enrollment_events_idempotency_key', indexdef: expect.stringContaining('WHERE command_event') }),
    expect.objectContaining({ indexname: 'uq_enrollment_events_key_type', indexdef: expect.stringContaining('(idempotency_key, event_type)') }),
  ]));
});
