create table products(id bigint generated always as identity primary key, name text not null, cat text not null,
 price int not null check(price>=0), stock int not null check(stock>=0), sizes text default '', img text default '', active boolean default true);
create table orders(id bigint generated always as identity primary key, uid uuid, items jsonb, total int,
 name text, phone text, address text, pay text, trx text, status text default 'Pending', created_at timestamptz default now());
create table admins(uid uuid primary key);
alter table products enable row level security;
alter table orders enable row level security;
alter table admins enable row level security;

create function is_admin() returns boolean language sql security definer set search_path=public as
$$ select exists(select 1 from admins where uid=auth.uid()) $$;

create policy p_read on products for select using (active or is_admin());
create policy p_admin on products for all to authenticated using (is_admin()) with check (is_admin());
create policy o_read on orders for select to authenticated using (uid=auth.uid() or is_admin());
grant select on products to anon, authenticated;
grant insert, update on products to authenticated;
grant select on orders to authenticated;

create function place_order(cart jsonb, area text, cname text, cphone text, addr text, pay text, trx text)
returns bigint language plpgsql security definer set search_path=public as $$
declare i jsonb; p products; n int; t int; list jsonb:='[]'; oid bigint;
begin
 if jsonb_array_length(cart)=0 or coalesce(cphone,'') !~ '^01[0-9]{9}$' or coalesce(trim(addr),'')='' then raise exception 'তথ্য ঠিক করে দিন'; end if;
 if pay='bKash' and coalesce(trim(trx),'')='' then raise exception 'TrxID দিন'; end if;
 t := case when area='dhaka' then 70 else 130 end;
 for i in select * from jsonb_array_elements(cart) loop
  n := (i->>'qty')::int;
  if n is null or n<1 then raise exception 'পরিমাণ ভুল'; end if;
  update products set stock=stock-n where id=(i->>'id')::bigint and active and stock>=n returning * into p;
  if not found then raise exception 'পণ্য স্টকে নেই'; end if;
  t := t+n*p.price;
  list := list || jsonb_build_object('id',p.id,'name',p.name,'size',i->>'size','qty',n);
 end loop;
 insert into orders(uid,items,total,name,phone,address,pay,trx) values(auth.uid(),list,t,cname,cphone,addr,pay,trx) returning id into oid;
 return oid;
end $$;

create function set_status(o bigint, s text) returns void language plpgsql security definer set search_path=public as $$
declare r orders; i jsonb;
begin
 if not is_admin() then raise exception 'Admin only'; end if;
 select * into r from orders where id=o for update;
 if r.status='Cancelled' then return; end if;
 if s='Cancelled' then
  for i in select * from jsonb_array_elements(r.items) loop
   update products set stock=stock+(i->>'qty')::int where id=(i->>'id')::bigint;
  end loop;
 end if;
 update orders set status=s where id=o;
end $$;
revoke execute on function set_status from public, anon;
grant execute on function set_status to authenticated;
grant execute on function place_order to anon, authenticated;
grant execute on function is_admin to anon, authenticated;

insert into storage.buckets(id,name,public) values('images','images',true);
create policy img_admin on storage.objects for insert to authenticated with check (bucket_id='images' and public.is_admin());
