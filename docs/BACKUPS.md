# Backups

Early each morning (UTC), `.github/workflows/backup.yml` copies Clinic Hub to the clinic's own Backblaze account:

- **The database:** everything in `public`, `private`, `auth` and `storage`, in one file each run, read back in full after each upload.
- **Stored files:** letters, lab PDFs, photo ID, signatures, recordings and every other file store. A file changed or removed in Clinic Hub is kept aside under the day it went.

**When it runs:** 02:17, with further tries at 04:47 and 07:23 that stop at once if the day already has its copy. GitHub can start a scheduled run late or drop it: on 2 January 2027 the only run, then set for 02:00, never started.

**If one is missed:** `.github/workflows/backup-check.yml` runs at 10:41 and fails when that day has no successful backup, so GitHub sends an email. Run the backup by hand with Run workflow (not Re-run, which stops if the day already has a copy), then find out why. The check uses GitHub's schedule too, so look at the Actions page now and then. In a public repository, GitHub also switches schedules off after 60 days without any activity.

Copies older than 30 days are removed, and only after that night's copies succeeded. Names and contents are encrypted before they leave GitHub's machine, so Backblaze cannot read them.

**The passphrase is the only way to open a backup.** Keep `BACKUP_PASSPHRASE` in the password manager, with a second copy held by the clinic. If it is lost, every backup is useless. Changing it makes the older copies unreadable with the new one, so keep the old one for 30 days.

## Settings

In GitHub: the repository, Settings, Secrets and variables, Actions, New repository secret.

| Name | Where it comes from |
|---|---|
| `B2_KEY_ID` | Backblaze, Application Keys: keyID |
| `B2_APPLICATION_KEY` | Backblaze: applicationKey (shown once, when the key is made) |
| `B2_BUCKET` | The bucket's name |
| `BACKUP_DATABASE_URL` | Supabase, Connect, Session pooler, with the database password filled in |
| `SUPABASE_S3_ENDPOINT` | Supabase, Storage, S3 settings: endpoint |
| `SUPABASE_S3_REGION` | The same page: region |
| `SUPABASE_S3_ACCESS_KEY_ID` | The same page: a new access key made for backups |
| `SUPABASE_S3_SECRET_ACCESS_KEY` | The same page (shown once) |
| `BACKUP_PASSPHRASE` | A new random passphrase of at least 32 characters, from the password manager |

Then run it once by hand: Actions, Nightly backup, Run workflow, on `main`. GitHub emails the person who last changed the schedule when a run fails.

## Things to know

- The copy passes through a GitHub machine, which may be outside the UK, for the length of the run. List GitHub and Backblaze as suppliers in the clinic's data protection records.
- A removed file stays in the backups for up to 30 days more, including one removed on request.
- The Backblaze key can delete as well as write. Turning on Object Lock for the bucket would stop a stolen key from removing backups, but then the 30-day clear-out must be done by a Backblaze lifecycle rule instead.

- If a file store has lost more than half its files since the last backup, the run stops and copies nothing over the good copy. Find out why, then run it again.
- Anyone who can change workflows in the repository can use these settings. Keep the repository private and the list of people short. With GitHub Pro, move them into an environment limited to `main`.

## Restoring

**Never restore over the live project.** Restore into a new, empty Supabase project, check it, then decide.

1. Make a new Supabase project in London.
2. Set up `rclone` with the same Backblaze key and passphrase, as the workflow does (remote `safe`).
3. Copy the day wanted: `rclone copy safe:database/2027-01-02 ./restore`.
4. Apply the repository's migrations to the new project, then load the data with `pg_restore --data-only`, starting with `auth`.
5. Copy the files back: `rclone sync safe:files/<store> files:<store>`, plus anything needed from `files-removed`.
6. Check the numbers of patients, notes, results and files against the live project, and open one record of each kind.

Restoring has not been rehearsed yet. Do it once before real patients rely on Clinic Hub, then once a quarter, and write the date here.

| Date | Who | Result |
|---|---|---|
