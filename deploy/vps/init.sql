\set ON_ERROR_STOP on
\getenv app_password APP_PASSWORD
\getenv migrator_password MIGRATOR_PASSWORD
CREATE ROLE vcraft_app LOGIN PASSWORD :'app_password';
CREATE ROLE vcraft_migrator LOGIN PASSWORD :'migrator_password';
\set migration_role vcraft_migrator
\set app_role vcraft_app
\set target_db vcraft
\i /sql/configure-roles.sql
