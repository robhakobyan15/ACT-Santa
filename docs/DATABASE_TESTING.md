# Isolated database testing

`npm run test:db` creates a separate temporary Supabase project under the system temp directory, assigns it a random project ID and database ports, copies only the repository migrations and SQL tests, applies the migrations, and runs pgTAP serially.

```sh
npm run test:db
```

The runner requires the Supabase CLI and a running Docker daemon. It never links a project, supplies a remote target, reads database credentials, or uses the production Supabase project ID. It removes only its random temporary project and container volume after the test. Other local Supabase stacks are left untouched.

It returns `PASS` after all migrations and SQL test files pass, `FAIL` on setup/migration/test/cleanup failure, and `BLOCKED` when the CLI or Docker daemon is unavailable. A blocked or failed command is never reported as a database pass.

The script runs the pgTAP suite with one worker because the test files use shared fixed fixture IDs. It does not test production migration history, provider secrets, OAuth, or hosted RLS behavior.
