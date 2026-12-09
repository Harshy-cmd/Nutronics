-- Keep notification history when a public.users account is deleted, and revoke
-- its refresh credentials automatically. Apply to the Supabase project once.
BEGIN;

ALTER TABLE public.notifications
  ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_user_id_fkey;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.refresh_tokens
  DROP CONSTRAINT IF EXISTS refresh_tokens_user_id_fkey;
ALTER TABLE public.refresh_tokens
  ADD CONSTRAINT refresh_tokens_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

COMMIT;
