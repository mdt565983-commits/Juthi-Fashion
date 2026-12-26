alter table orders alter column uid drop not null;
create or replace function place_order(cart jsonb, area text, cname text, cphone text, addr text, pay text, trx text)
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

grant execute on function place_order to anon, authenticated;
