# TDAHouse Labs

Work only within this repository. Stage web changes in app-public. By default, once web changes are validated, publish them to public and verify the live deployment unless the user asks to hold the release. Commit validated changes to Git. The administrator approved the existing shared Apache/mod_php runtime. Preserve the targeted www-data ACLs and keep credentials and runtime storage outside the web root. Do not use sudo, change server services or configuration, access other sites or databases, or run destructive database resets. Keep secrets and runtime data untracked. Use PHP 8.3, native browser APIs and versioned MySQL migrations.

## Test accounts and authors

Use the local development instance for authenticated test data when possible. For production checks that require sign-in, reuse the reserved `tdahouse-agent` account. Its `hidden_from_authors` flag must stay enabled. Keep the account disabled between checks and use temporary credentials kept outside the web root and Git. Rotate the password before enabling it with `cli/users.php`, then remove only the fixtures you created and disable the account after the check. Avoid creating additional production test accounts.

Treat human accounts and contributions as user data. Preserve `masterloveclub`, `unas`, `bobby` and any other human account. Keep disabled test identities in the database when they are needed for activity history.

The initial production administrator is `masterloveclub`. Keep the reserved agent account out of the admin role. Account roles are `admin`, `house`, `editeur`, `auditeur` and `guest`.
