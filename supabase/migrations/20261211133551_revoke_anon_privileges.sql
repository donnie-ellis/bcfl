-- Supabase's default privileges give anon full grants on every table, view
-- and sequence, and EXECUTE on every function, that postgres creates in
-- public. All policies are TO authenticated, so RLS has been the only thing
-- keeping signed-out callers out, and one permissive policy or definer view
-- (see #38) is enough to expose data. Nothing in the app queries the
-- database as anon: signed-out pages only call Auth. See #39.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- anon also inherits EXECUTE through PUBLIC. authenticated and service_role
-- keep their explicit grants; trigger functions don't need EXECUTE to fire.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;

-- So objects created later don't get anon grants either. The PUBLIC EXECUTE
-- default on functions is global (it can't be revoked per schema), so a new
-- function in public still needs its own REVOKE ... FROM PUBLIC.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
