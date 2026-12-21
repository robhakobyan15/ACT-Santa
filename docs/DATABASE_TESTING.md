# Isolated database testing

Use only a disposable PostgreSQL/Supabase database. Never point `ACT_TEST_DATABASE_URL` at production.

```sh
export ACT_TEST_DATABASE_URL='postgresql://...isolated-database...'
npm run test:db
```

The runner applies migrations `001` through the latest migration in filename order and executes every `supabase/tests/*.sql` pgTAP file. It returns:

- `PASS` when migrations and SQL tests complete.
- `FAIL` when migration or SQL test execution fails.
- `BLOCKED` when `ACT_TEST_DATABASE_URL` or `psql` is unavailable.

The database must provide Supabase-compatible `auth.users`, `storage.buckets`, and pgTAP. Production migrations and data changes are never attempted by this script.
