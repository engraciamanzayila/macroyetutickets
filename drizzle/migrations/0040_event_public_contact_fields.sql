-- Public event profile fields managed by the assigned promoter.
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS organizer_name text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS whatsapp_phone text,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS instagram_url text,
  ADD COLUMN IF NOT EXISTS facebook_url text,
  ADD COLUMN IF NOT EXISTS tiktok_url text;

COMMENT ON COLUMN public.events.organizer_name IS 'Public organizer or producer name for the event.';
COMMENT ON COLUMN public.events.contact_email IS 'Public contact email shown on the event store page.';
COMMENT ON COLUMN public.events.contact_phone IS 'Public contact phone shown on the event store page.';
COMMENT ON COLUMN public.events.whatsapp_phone IS 'Public WhatsApp contact number shown on the event store page.';
COMMENT ON COLUMN public.events.website_url IS 'Public event or organizer website.';
COMMENT ON COLUMN public.events.instagram_url IS 'Public Instagram profile or event page.';
COMMENT ON COLUMN public.events.facebook_url IS 'Public Facebook profile or event page.';
COMMENT ON COLUMN public.events.tiktok_url IS 'Public TikTok profile or event page.';
