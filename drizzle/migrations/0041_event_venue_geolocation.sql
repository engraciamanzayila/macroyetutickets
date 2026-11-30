-- Store the selected map location for event venues.
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS venue_latitude double precision,
  ADD COLUMN IF NOT EXISTS venue_longitude double precision,
  ADD COLUMN IF NOT EXISTS venue_place_id text;

COMMENT ON COLUMN public.events.venue_latitude IS 'Latitude selected from the event venue map search.';
COMMENT ON COLUMN public.events.venue_longitude IS 'Longitude selected from the event venue map search.';
COMMENT ON COLUMN public.events.venue_place_id IS 'OpenStreetMap feature identifier for the selected event venue.';
