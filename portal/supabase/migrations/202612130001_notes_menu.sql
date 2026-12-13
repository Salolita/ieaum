begin;
set local lock_timeout = '3s';
alter table public.portal_bot_preferences
  add column if not exists notes_message text check (char_length(notes_message) between 1 and 2000),
  add column if not exists notes_link_title text check (char_length(notes_link_title) between 1 and 64);
commit;
