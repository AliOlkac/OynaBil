-- OynaBil arkadaşlar: arkadaş kodu, arkadaş ekleme ve arkadaşa meydan okuma.
--
-- Her oyuncunun 6 harflik bir arkadaş kodu vardır; kod yalnızca sahibine görünür. Kodu bilen kişi oyuncuyu
-- arkadaş olarak ekler (iki yönlü). Sohbet yoktur; arkadaşlar yalnızca takma adı, sınıfı, ligi ve aralarındaki
-- maçları görür.
--
-- Meydan okuma: oyuncu arkadaşına meydan okuduğunda arkadaşın bekleyen bir kaydı varsa ona karşı oynar.
-- Yoksa bilgisayara karşı oynar ve maçının kaydı arkadaşına gider (`recordings.for_friend`). Arkadaşa
-- gönderilen kayıt rastgele eşleşmede başkasına çıkmaz. Bir kayda karşı oynanan maçın kaydı
-- (`rematch_of`) aynı soruları içerdiği için ilk kaydın sahibine bir daha rakip olarak gelmez.

-- Arkadaş kodu ------------------------------------------------------------------------------------------

create table public.friend_codes (
  player_id uuid primary key references public.players (id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$')
);

alter table public.friend_codes enable row level security;
create policy "kendi kodunu görür" on public.friend_codes for select to authenticated using (player_id = auth.uid());

-- Karışmasın diye I, O, 0 ve 1 kullanılmaz.
create function public.new_friend_code() returns text
language plpgsql as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v text;
begin
  loop
    v := '';
    for i in 1..6 loop
      v := v || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.friend_codes where code = v);
  end loop;
  return v;
end $$;

create function public.players_friend_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.friend_codes (player_id, code) values (new.id, public.new_friend_code()) on conflict do nothing;
  return new;
end $$;

create trigger players_friend_code after insert on public.players
for each row execute function public.players_friend_code();

insert into public.friend_codes (player_id, code)
select id, public.new_friend_code() from public.players p
where not exists (select 1 from public.friend_codes c where c.player_id = p.id);

-- Arkadaşlıklar (iki yönlü: her arkadaşlık iki satırdır) --------------------------------------------------

create table public.friendships (
  player_id uuid not null references public.players (id) on delete cascade,
  friend_id uuid not null references public.players (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (player_id, friend_id),
  check (player_id <> friend_id)
);

alter table public.friendships enable row level security;
create policy "kendi arkadaşlarını görür" on public.friendships for select to authenticated using (player_id = auth.uid());

-- Kod denemeleri: tahminle kod bulmayı zorlaştırmak için saatte en çok 20 deneme.
create table public.friend_attempts (
  player_id uuid not null references public.players (id) on delete cascade,
  at timestamptz not null default now()
);
create index friend_attempts_idx on public.friend_attempts (player_id, at desc);
alter table public.friend_attempts enable row level security;

-- Meydan okuma kayıtları ---------------------------------------------------------------------------------

alter table public.recordings
  add column for_friend uuid references public.players (id) on delete set null,
  add column rematch_of uuid references public.recordings (id) on delete set null;

create index recordings_for_friend_idx on public.recordings (for_friend, created_at desc) where for_friend is not null;

-- Kayıt yalnızca bir arkadaşa gönderilebilir; arkadaş değilse alan boşaltılır.
create function public.recordings_friend() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.for_friend is not null and not exists (
    select 1 from public.friendships f where f.player_id = new.player_id and f.friend_id = new.for_friend
  ) then
    new.for_friend := null;
  end if;
  return new;
end $$;

create trigger recordings_friend before insert on public.recordings
for each row execute function public.recordings_friend();

-- İşlevler -----------------------------------------------------------------------------------------------

-- Oyuncunun kendi arkadaş kodu.
create function public.my_friend_code() returns text
language sql stable security definer set search_path = public as $$
  select code from public.friend_codes where player_id = auth.uid()
$$;

-- Kodla arkadaş ekler (iki yönlü). Döndürdüğü: eklenen arkadaşın takma adı; kod yoksa boş (deneme yine sayılır).
create function public.add_friend(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_friend uuid;
  v_name text;
begin
  if auth.uid() is null or not exists (select 1 from public.players where id = auth.uid()) then
    raise exception 'oturum yok' using errcode = '28000';
  end if;
  if (select count(*) from public.friend_attempts where player_id = auth.uid() and at > now() - interval '1 hour') >= 20 then
    raise exception 'çok deneme' using errcode = 'P0001';
  end if;
  insert into public.friend_attempts (player_id) values (auth.uid());
  select player_id into v_friend from public.friend_codes where code = upper(trim(p_code));
  if v_friend is null then return null; end if;
  if v_friend = auth.uid() then raise exception 'kendi kodun' using errcode = 'P0003'; end if;
  if (select count(*) from public.friendships where player_id = auth.uid()) >= 50 then
    raise exception 'çok arkadaş' using errcode = 'P0004';
  end if;
  insert into public.friendships (player_id, friend_id) values (auth.uid(), v_friend), (v_friend, auth.uid())
  on conflict do nothing;
  select nickname into v_name from public.players where id = v_friend;
  return v_name;
end $$;

-- Arkadaşlıktan çıkarır (iki yönlü).
create function public.remove_friend(p_friend uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.friendships
  where (player_id = auth.uid() and friend_id = p_friend) or (player_id = p_friend and friend_id = auth.uid())
$$;

-- Arkadaş listesi: aradaki maçlar (oyuncunun gözünden) ve arkadaşın bekleyen meydan okumaları.
create function public.my_friends()
returns table (friend_id uuid, nickname text, color text, grade smallint, step smallint, wins bigint, losses bigint, draws bigint, waiting bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.nickname, p.color, p.grade, p.step,
    (select count(*) from public.duels d where (d.challenger_id = auth.uid() and d.owner_id = p.id and d.outcome = 'win')
                                           or (d.challenger_id = p.id and d.owner_id = auth.uid() and d.outcome = 'loss')),
    (select count(*) from public.duels d where (d.challenger_id = auth.uid() and d.owner_id = p.id and d.outcome = 'loss')
                                           or (d.challenger_id = p.id and d.owner_id = auth.uid() and d.outcome = 'win')),
    (select count(*) from public.duels d where d.outcome = 'draw' and ((d.challenger_id = auth.uid() and d.owner_id = p.id)
                                           or (d.challenger_id = p.id and d.owner_id = auth.uid()))),
    (select count(*) from public.recordings r where r.player_id = p.id and r.for_friend = auth.uid()
       and not exists (select 1 from public.duels d where d.recording_id = r.id and d.challenger_id = auth.uid()))
  from public.friendships f join public.players p on p.id = f.friend_id
  where f.player_id = auth.uid()
  order by p.nickname
$$;

-- Oyuncuya gönderilmiş ve henüz oynanmamış meydan okumalar.
create function public.my_challenges()
returns table (recording_id uuid, friend_id uuid, nickname text, color text, game_id text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, p.id, p.nickname, p.color, r.game_id, r.created_at
  from public.recordings r
  join public.players p on p.id = r.player_id
  join public.friendships f on f.player_id = auth.uid() and f.friend_id = r.player_id
  where r.for_friend = auth.uid()
    and r.created_at > now() - interval '30 days'
    and not exists (select 1 from public.duels d where d.recording_id = r.id and d.challenger_id = auth.uid())
  order by r.created_at desc
  limit 20
$$;

-- Arkadaşın, oyuncunun karşı oynayabileceği kaydı: önce ona gönderilenler, sonra en yenisi. Oyuncunun
-- kendi kaydına karşı oynanmış (aynı soruları içeren) kayıtlar gelmez. Sınıf ve oyun ne olursa olsun.
create function public.friend_rival(p_friend uuid)
returns table (
  recording_id uuid, game_id text, subject_id text, grade smallint, config jsonb, trace jsonb,
  mmr integer, nickname text, color text, step smallint
)
language sql stable security definer set search_path = public as $$
  select r.id, r.game_id, r.subject_id, r.grade, r.config, r.trace, r.mmr, p.nickname, p.color, r.step
  from public.recordings r
  join public.players p on p.id = r.player_id
  join public.friendships f on f.player_id = auth.uid() and f.friend_id = r.player_id
  where r.player_id = p_friend
    and (r.for_friend is null or r.for_friend = auth.uid())
    and r.created_at > now() - interval '30 days'
    and not exists (select 1 from public.duels d where d.recording_id = r.id and d.challenger_id = auth.uid())
    and not exists (select 1 from public.recordings mine where mine.id = r.rematch_of and mine.player_id = auth.uid())
  order by (r.for_friend = auth.uid()) desc nulls last, r.created_at desc
  limit 1
$$;

-- Rastgele eşleşme: arkadaşa gönderilmiş kayıtlar başkasına çıkmaz, oyuncunun kendi kaydına karşı
-- oynanmış kayıtlar ona gelmez. Sınıf da döndürülür (arkadaş eşleşmesiyle aynı biçim).
drop function public.find_rival(smallint, text, text);
create function public.find_rival(p_grade smallint, p_game text default null, p_subject text default null)
returns table (
  recording_id uuid, game_id text, subject_id text, grade smallint, config jsonb, trace jsonb,
  mmr integer, nickname text, color text, step smallint
)
language sql stable security definer set search_path = public as $$
  with me as (select coalesce((select p.mmr from public.players p where p.id = auth.uid()), 1000) as mmr),
  near as (
    select r.*
    from public.recordings r, me
    where r.grade = p_grade
      and r.player_id <> auth.uid()
      and (p_game is null or r.game_id = p_game)
      and (p_subject is null or r.subject_id = p_subject)
      and (r.for_friend is null or r.for_friend = auth.uid())
      and r.created_at > now() - interval '30 days'
      and not exists (select 1 from public.duels d where d.recording_id = r.id and d.challenger_id = auth.uid())
      and not exists (select 1 from public.recordings mine where mine.id = r.rematch_of and mine.player_id = auth.uid())
    order by abs(r.mmr - me.mmr), r.plays, r.created_at desc
    limit 12
  )
  select n.id, n.game_id, n.subject_id, n.grade, n.config, n.trace, n.mmr, p.nickname, p.color, n.step
  from near n join public.players p on p.id = n.player_id
  where auth.uid() is not null
  order by random()
  limit 1
$$;

revoke all on function public.new_friend_code() from public, anon, authenticated;
revoke all on function public.my_friend_code() from public, anon;
revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.my_friends() from public, anon;
revoke all on function public.my_challenges() from public, anon;
revoke all on function public.friend_rival(uuid) from public, anon;
revoke all on function public.find_rival(smallint, text, text) from public, anon;
grant execute on function public.my_friend_code() to authenticated;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.my_friends() to authenticated;
grant execute on function public.my_challenges() to authenticated;
grant execute on function public.friend_rival(uuid) to authenticated;
grant execute on function public.find_rival(smallint, text, text) to authenticated;
