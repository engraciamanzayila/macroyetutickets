ALTER TABLE public.ticket_groups
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

COMMENT ON COLUMN public.ticket_groups.archived_at IS
  'Timestamp when a ticket group was retired while preserving ticket and order history.';
