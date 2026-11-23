-- Persist profile destinations and explicit traveler preferences in durable storage.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_destinations TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS explicit_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.profiles.preferred_destinations IS 'User-confirmed preferred travel destinations.';
COMMENT ON COLUMN public.profiles.explicit_preferences IS 'Durable JSON document of user-confirmed travel preferences.';
