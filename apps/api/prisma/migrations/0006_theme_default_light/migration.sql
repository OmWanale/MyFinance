-- Change default theme for new UserPreferences rows from 'system' to 'light'.
-- Does not modify any existing user's saved theme preference.
ALTER TABLE "user_preferences" ALTER COLUMN "theme" SET DEFAULT 'light';
