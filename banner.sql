create table banners(id bigint generated always as identity primary key, img text not null);
alter table banners enable row level security;
create policy b_read on banners for select using (true);
create policy b_admin on banners for all to authenticated using (is_admin()) with check (is_admin());
grant select on banners to anon, authenticated;
grant insert, delete on banners to authenticated;
