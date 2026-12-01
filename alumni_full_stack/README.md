# Coug Alumni

A local WSU alumni directory using Next.js 16, React, TypeScript, and PostgreSQL.

For a code-level explanation of the query flow, CSV import, profile editing, authentication, and file responsibilities, read [the architecture walkthrough](ARCHITECTURE_WALKTHROUGH.md).

## Features

- Search permitted profile fields and filter by education, professional background, support, and privacy preferences.
- Match any or all interests, sort by name or graduation year, and paginate results.
- Quick searches for Microsoft internship partners, guest lecturers, capstone mentors, and company visits.
- Shareable filter URLs and browser back/forward support.
- Members search permitted profiles; admins also import CSVs and add/edit profiles; the super admin creates member and admin accounts.
- CSV validation and preview, email-based updates, atomic imports, and import history.
- Scrypt password hashes, expiring database sessions, sign-in throttling, same-origin mutation checks, and server-enforced roles.

## Local development

Requires Node.js 22 or newer, npm, and PostgreSQL (locally installed or through Docker Desktop).

1. `npm install`
2. Copy `.env.example` to `.env` (`Copy-Item .env.example .env` in PowerShell).
3. Set your super admin email and a password of at least 12 characters in `.env`.
4. Start the database: `docker compose up -d db`.
5. `npm run db:init`
6. `npm run dev`
7. Open http://localhost:3000 and sign in using the credentials from `.env`.

A private `.env` with a generated password may already exist if Codex initialized this workspace. Its values are never committed. The Docker database uses host port **5433**, avoiding a conflict with local PostgreSQL on 5432. To use existing PostgreSQL, create a dedicated database and role and set `DATABASE_URL` to its connection string. Percent-encode special characters in connection-string credentials.

`db:init` is repeatable: it creates missing tables and the initial super admin only if its email is new. It never resets an existing password or elevates an existing account. Choose credentials before the first initialization. Public registration is disabled; the super admin creates accounts under **Manage accounts**.

## Docker

For deployment on a Rocky Linux VM with the existing Let's Encrypt certificate, follow [DOCKER_NGINX_DEPLOYMENT.md](DOCKER_NGINX_DEPLOYMENT.md). It adds Nginx as a Docker Compose reverse proxy and leaves local development unchanged.

After creating `.env` and choosing credentials:

```sh
docker compose up --build -d
```

Compose starts PostgreSQL, initializes the schema and super admin, then runs the production app at http://localhost:3000. Database data persists in the `postgres_data` volume. `docker compose down` stops services without deleting data. Stop the Docker app before `npm run dev` to free port 3000: `docker compose stop app`.

For production outside Docker: `npm run build`, then `npm start`.

## CSV imports

Admins and super admins can use **Export CSV** in the directory to download every matching alumni profile across all pages. Members cannot export, including through the API. Current filters and sorting apply. Education is exported as three single-value fields, and expertise/support choices retain their semicolon separators. Formula-like text is prefixed with an apostrophe for spreadsheet safety.

Every signed-in user can open **Change password** in the sidebar. Enter the current password and a different new password of 12–200 characters. Successful changes keep the current session active and sign out other sessions.

Download the expanded blank template from the import screen. Required columns: `first_name`, `last_name`, `email`, and `storage_consent`. Original optional columns remain supported (see **Expanded alumni form** below for all new fields):

```text
current_company,graduation_year,major,linked_in,
q_internship,q_guest_lecture,q_capstone_mentor,q_company_visits
```

Legacy `q_*` opportunity columns accept yes/no, true/false, 1/0, or y/n, case-insensitively. Blank, unknown, and n/a remain unanswered; positive answers become searchable opportunity text. The new `opportunities` column accepts free text. Graduation years must be integers from 1900 to 2100. LinkedIn links must start with `https://linkedin.com/` or `https://www.linkedin.com/`. Emails are normalized to lowercase. For template CSVs, invalid rows, duplicate emails, malformed CSVs, and unsupported headers reject the entire import. Forms CSV conversion reports skipped rows and unmapped fields as described below.

An existing email **replaces the matching record's fields**. Missing optional columns clear those fields. Validate and preview before confirming. All rows and the import history entry are committed in a single transaction. Maximum: 2 MB and 5,000 records.

`db/demo-alumni.csv` contains 45 fictional alumni with revised supporting WSU answers and at most one education record each. The removed duplicate support question is omitted. Import it through the admin screen. For pgAdmin, run `db/schema.sql` first, then execute the entire `db/demo-alumni.sql` file in Query Tool. Both sample files contain the same profiles and update matching example.com emails when loaded again; neither runs automatically. See `db/README.md` for sample coverage and expected visibility. Legacy yes/no opportunity answers remain supported by imports.

## Organization

```text
app/api/       Separate authentication, directory, imports, and account endpoints
app/ui/        Separate login, sidebar, directory, import, and account components
app/hooks/     Workspace state and asynchronous request handling
app/styles/    Styles grouped by UI functionality
lib/           Shared types, API helper, database, auth, CSV, password modules
 db/           PostgreSQL schema and optional fictional CSV
scripts/       Database initialization
 tests/        CSV edge cases and password verification
Dockerfile     Multi-stage production image
compose.yaml   Database, initialization, and app services
```

## Checks

See [TESTING.md](TESTING.md) for unit, integration, functional, browser system, and performance tests, including setup, isolation, reports, and performance budgets. Run all five categories with `npm run test:all`.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run test:integration` tests real PostgreSQL persistence and query behavior in a temporary schema. `npm run test:functional` starts an isolated app and tests API behavior; `npm run test:system` tests browser workflows; `npm run test:performance` measures parsing, import, and concurrent directory requests. These commands create and clean up their own test data and do not require an already-running app. The original externally targeted script remains available as `npm run test:smoke`.

Production dependencies currently pass `npm audit --omit=dev`. The starter's ESLint development dependency chain has five high-severity audit findings rooted in `braces`; its latest published version has no patched release. Avoid the audit tool's suggested Next.js ESLint downgrade. Recheck when an upstream patch is available.

Keep `.env` private. `COOKIE_SECURE=false` supports local HTTP; use true when serving over HTTPS. This local app does not include password recovery, email invitations, or account deletion.

## Expanded alumni form

Run `npm run db:init` before running the updated app. The repeatable migration preserves existing alumni profiles and keeps the latest qualification for each alumnus. It removes redundant legacy education columns after transferring their values. It uses a migration marker so running initialization again cannot restore stale legacy answers.

The five profile entities are:

| Table                        | Purpose                                                                                          | Relationship                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| `alumni`                     | Name, email, LinkedIn                                                                            | One person; email is the import match key |
| `alumni_education`           | Degree, major / academic program, graduation year                                                | At most one qualification per person            |
| `alumni_professional`        | Employment status, title, company, industry, location, expertise                                 | One current professional profile          |
| `alumni_support_preferences` | Opportunities, organization support interests, participation format, contact frequency, comments | One per person                            |
| `alumni_privacy_preferences` | Storage permission, profile audience, contact visibility, student contact, news preferences      | One per person                            |

`users` continues to mean application sign-in accounts, separate from alumni. `alumni_directory` is a read-only joined view. Legacy company/opportunity columns on `alumni` are retained only as migration backups; the application reads and writes the normalized entities. Use the view for reporting.

### New CSV columns

In addition to the original columns, imports accept:

```text
degree,employment_status,job_title,industry,professional_location,expertise,
opportunities,participation_format,contact_frequency,
additional_comments,storage_consent,profile_visibility,contact_visibility,
student_contact,alumni_updates,q_resume_help,q_career_fair
```

All new response fields are free text, including privacy preferences. No fixed industry, degree, job, or support category is required. Only `expertise` (Areas of Professional Expertise or Interest) and `opportunities` (Supporting WSU) accept multiple answers separated by semicolons. Examples: `Software Engineering; Cybersecurity; Web development` and `Sponsor a Senior Design or Capstone project; Participate in a career fair`. Semicolons in other columns remain punctuation within one answer. Dedicated opportunity checkboxes find common phrases; use the free-text opportunity filter for custom answers. The removed duplicate `support_interests` question is omitted from the template; legacy imports still accept it as a single text answer. Blank responses remain unanswered. The legacy `q_*` columns still accept nullable yes/no values; when `opportunities` is blank, positive legacy answers are converted to opportunity text. An explicit nonblank `opportunities` answer takes precedence.

Use one `degree`, one `major`, and one `graduation_year` per alumnus. The migration keeps the latest known graduation year, breaking ties by the existing education row ID. Fields allow up to 10,000 characters. An existing email replaces the profile, and missing optional columns clear those answers.

Before uploading, process the form responses into the CSV template and exclude responses without affirmative storage consent. Imports and profile edits require affirmative storage consent. The directory still protects legacy records with unverified consent.

### Import Microsoft Forms responses

Upload a Microsoft Forms `.xlsx` workbook directly, or export it as **CSV UTF-8** and upload the CSV. Excel workbooks must contain exactly one worksheet. Files must be under 2 MB, and workbooks must expand to no more than 50 MB. Microsoft Forms column headings are converted automatically during preview and import; standard template CSV and XLSX files continue to use strict validation.

The converter maps recognized Forms questions to the current template, uses the separate First Name and Last Name fields, and ignores the combined Name and Forms metadata email when `Email2` is present. Responses with missing affirmative storage consent, invalid required fields, or duplicate emails are skipped and displayed by data-row number in the preview. Populated columns that cannot be mapped are also listed; review those answers in the original file. Additional degree/program fields are combined in the single `major` field for review. You must acknowledge any skipped rows or unmapped columns before importing the remaining responses. If no rows qualify, no import is allowed.

Keep the source CSV private and review the preview before confirming: importing an existing email replaces the profile, and missing optional answers clear existing values. The `npm run convert:forms` command remains available for preparing a separate CSV locally.

### Directory and permissions

Admins can add or edit profiles directly and review all responses. The editor uses suggestions but accepts custom text. Email identifies the record and is read-only during editing; a new email creates a new person. Search covers all permitted profile text. Grouped filters support professional, education, support, and privacy answers using case-insensitive partial matching. All selected education criteria must match the same qualification. URLs preserve filters, sorting, and pagination.

Member accounts are conservatively treated as potentially including students. Members see a profile only when storage permission is explicitly `Yes` (also `true`, `1`, `y`, or `I agree`) and profile visibility is `Authorized WSU EECS faculty, staff, and students`. Contact links additionally require the corresponding `contact_visibility` and `student_contact` answers offered in the editor. Matching is case-insensitive and ignores leading/trailing spaces. Both-contact visibility also recognizes the form's wording `both email and address and linked in profile`. Unknown, custom, blank, staff-only, permission-first, and do-not-display responses grant no member access. Administrators can review these responses for authorized departmental work; the app does not send messages. Support comments are departmental-only because they may contain additional contact details. Member search, counts, and major suggestions use the same restricted/redacted dataset and cannot match hidden contact fields.

Profile visibility is separate from permission to send messages. Review engagement frequency, selected interests, student contact permission, and news preferences before outreach. The app has no automated outreach. Legacy alumni remain visible to admins but are hidden from members until explicit permissions are recorded.
