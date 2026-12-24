# Backup and restore

A backup is a PostgreSQL logical dump (`pg_dump -Fc`), encrypted with AES-256-GCM using a key
derived from `BACKUP_ENCRYPTION_PASSPHRASE`. The file format is `ESBK1 | salt | iv | ciphertext | tag`.
Each backup is recorded in the `backup_records` table with its size and SHA-256 checksum.

Uploaded files are **not** inside the database dump. Back up the storage folder, or the S3 bucket,
separately (see below).

## Automatic backups

The worker (`pnpm start:worker`, or the `worker` Docker service) makes a backup every night and deletes
backups older than `BACKUP_RETENTION_DAYS` (14 by default). Backups are written to `BACKUP_DIR`.
Copy that folder off the server regularly, for example with `rclone` or `rsync` to another machine or
cloud storage, because a backup on the same disk does not protect against losing the server.

## Manual backup

- **Dashboard**: Administration → Backups & system → *Back up now*. The page lists every backup, and
  *Verify* checks the checksum, decrypts the file and reads its table of contents.
- **Command line** (on the server, from the project folder; build the API first):

  ```bash
  pnpm backup                                   # create
  pnpm backup:list                              # list with ids
  node infrastructure/scripts/backup.mjs verify <id>
  ```
- **Docker**: `docker compose exec api node infrastructure/scripts/backup.mjs create`. The files are
  in the `backups` volume.

## Restore

Restoring **replaces all data** in the target database. It is only possible from the server
command line, never from the browser.

1. Stop the API and the worker so nothing writes during the restore:
   `docker compose stop api worker`, or stop your systemd/PM2 services.
2. Take a fresh backup of the current state, in case you need to go back.
3. Restore, either into a scratch database to inspect it first (recommended) or into the live database:

   ```bash
   # scratch database first
   createdb -h localhost -U edusphere edusphere_restore
   node infrastructure/scripts/backup.mjs restore backups/edusphere-2026-12-21T04-52-24-411Z.dump.enc \
        --target-url postgresql://edusphere:PASSWORD@localhost:5432/edusphere_restore --yes

   # live database (DATABASE_URL from .env)
   node infrastructure/scripts/backup.mjs restore backups/<file>.dump.enc --yes
   ```
   Without `--yes`, the command only explains what it would do. The restore runs in a single
   transaction, so if it fails, the target database is left unchanged.
4. Start the API again. It applies any migrations that are newer than the backup.

The restore needs the same `BACKUP_ENCRYPTION_PASSPHRASE` that created the backup, and the same
`FIELD_ENCRYPTION_KEY`, or the encrypted CNIC, medical and 2FA fields cannot be read. Keep both
secrets in a password manager, separately from the backup files.

## Files and uploads

| Storage | What to back up |
|---|---|
| `STORAGE_DRIVER=local` | The `storage/` folder (Docker: the `storage` volume), e.g. `tar czf storage-$(date +%F).tgz storage/` |
| `STORAGE_DRIVER=s3` | Turn on bucket versioning or replication with your provider |

## Verification performed

On this build, the following was carried out and checked: a backup was created, verified (checksum,
decryption, 193 tables readable), and restored into a scratch database. The restored database had
identical row counts for students, journal lines, payments and migrations. The API test suite also
restores a backup on every run (`apps/api/test/backup.spec.ts`).

## Disaster-recovery checklist

- [ ] Off-site copies of `backups/` at least daily
- [ ] `storage/` (or S3 bucket) backed up
- [ ] `.env` secrets stored in a password manager, including `FIELD_ENCRYPTION_KEY` and `BACKUP_ENCRYPTION_PASSPHRASE`
- [ ] A restore rehearsed into a scratch database every term
