-- OynaBil çevrimiçi oyun: oyuncular, maç kayıtları (gerçek rakip), düellolar ve lig sıralaması.
--
-- Kişisel veri en azdır: hesap anonimdir (Supabase anonim oturum), oyuncu yalnızca takma ad, sınıf ve
-- renk seçer. E-posta, telefon, konum, gerçek ad tutulmaz. Ayrıntı: docs/CEVRIMICI.md.
--
-- Maç modeli "gerçek rakip"tir: her dereceli maçta oyuncunun hamleleri (cevap süresi, doğru mu, atışın
-- açısı ve gücü…) kaydedilir. Başka bir oyuncu aynı maçı (aynı tohum ve deste) oynadığında rakip bu
-- kayıttır; hamleler birebir tekrarlanır. Böylece az oyuncu varken de her maç gerçek bir insana karşıdır.


-- Oyuncular --------------------------------------------------------------------------------------------

create table public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null check (nickname ~ '^[0-9A-Za-zÇĞİÖŞÜÂÎÛçğıöşüâîû._ -]{2,16}$'),
  grade smallint not null check (grade between 1 and 12),
  color text not null check (color in ('kobalt', 'mercan', 'zumrut', 'kehribar')),
  -- Lig: basamak (Bronz III = 0 … Usta = 15), basamaktaki puan ve gizli beceri puanı.
  step smallint not null default 0 check (step between 0 and 15),
  lp smallint not null default 0 check (lp between 0 and 200),
  mmr integer not null default 1000 check (mmr between 400 and 3000),
  matches integer not null default 0 check (matches >= 0),
  wins integer not null default 0 check (wins >= 0),
  last_match_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.players is 'Anonim oyuncu: takma ad, sınıf, renk ve lig durumu. Kişisel veri yok.';

alter table public.players enable row level security;

-- Takma ad, sınıf ve lig herkese açıktır (sıralama ve eşleşme ekranı); başka bir şey tutulmaz.
-- Yazma yalnızca sync_player ile olur: lig durumu bir maçta ancak bir maçlık değişebilir.
create policy "oyuncular herkese görünür" on public.players for select to authenticated using (true);

-- Maç kayıtları ----------------------------------------------------------------------------------------

create table public.recordings (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  game_id text not null check (game_id in ('basketbol', 'okculuk', 'penalti', 'kule-yikmaca', 'halat-cekme', 'bilgi-yarismasi')),
  subject_id text not null check (length(subject_id) between 1 and 40),
  grade smallint not null check (grade between 1 and 12),
  -- Maçı yeniden kurmak için gerekenler: tohum, deste, üniteler, ayarlar.
  config jsonb not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) < 16000),
  -- Hamleler: { "cevap:0": { "t": 3120, "v": [1, 2] }, "atis:0": … }
  trace jsonb not null check (jsonb_typeof(trace) = 'object' and pg_column_size(trace) < 32000),
  score smallint[] not null check (array_length(score, 1) = 2),
  outcome text not null check (outcome in ('win', 'loss', 'draw')),
  -- Kaydı yapanın o anki beceri puanı ve lig basamağı: eşleşme buna göre yapılır.
  mmr integer not null check (mmr between 400 and 3000),
  step smallint not null check (step between 0 and 15),
  app_version text check (length(app_version) <= 20),
  plays integer not null default 0,
  created_at timestamptz not null default now()
);

create index recordings_match_idx on public.recordings (grade, game_id, mmr, created_at desc);
create index recordings_player_idx on public.recordings (player_id, created_at desc);

alter table public.recordings enable row level security;

-- Oyuncu yalnızca kendi kayıtlarını görür ve ekler; başkasının kaydına eşleşme işleviyle ulaşılır.
create policy "kendi kayıtlarını görür" on public.recordings for select to authenticated using (player_id = auth.uid());
create policy "kendi kaydını ekler" on public.recordings for insert to authenticated
  with check (player_id = auth.uid() and plays = 0);

-- Bir oyuncu dakikada en çok 4, günde en çok 60 kayıt ekleyebilir.
create function public.recordings_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.recordings where player_id = new.player_id and created_at > now() - interval '1 minute') >= 4
     or (select count(*) from public.recordings where player_id = new.player_id and created_at > now() - interval '1 day') >= 60 then
    raise exception 'çok sık kayıt' using errcode = 'P0001';
  end if;
  new.created_at := now();
  return new;
end $$;

create trigger recordings_rate before insert on public.recordings
for each row execute function public.recordings_rate();

-- Düellolar: bir oyuncunun başkasının kaydına karşı oynadığı maç -------------------------------------------

create table public.duels (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null references public.recordings (id) on delete cascade,
  owner_id uuid not null references public.players (id) on delete cascade,
  challenger_id uuid not null references public.players (id) on delete cascade,
  -- Sonuç, meydan okuyanın gözünden.
  outcome text not null check (outcome in ('win', 'loss', 'draw')),
  score smallint[] not null check (array_length(score, 1) = 2),
  created_at timestamptz not null default now(),
  unique (recording_id, challenger_id)
);

create index duels_owner_idx on public.duels (owner_id, created_at desc);

alter table public.duels enable row level security;

create policy "kendi düellolarını görür" on public.duels for select to authenticated
  using (owner_id = auth.uid() or challenger_id = auth.uid());

-- İşlevler -----------------------------------------------------------------------------------------------

-- Oyuncu kaydını açar ya da günceller. `p_outcome` verilirse bir maç bitmiştir: maç sayısı artar ve lig
-- durumu yazılır. Lig istemcide hesaplanır; burada yalnızca bir maçlık değişim kabul edilir (bir basamak,
-- 60 beceri puanı) ve iki maç arasında en az 15 saniye olmalıdır. Kaba hileyi önler, tam güvence değildir.
create function public.sync_player(
  p_nickname text, p_grade smallint, p_color text,
  p_step smallint default null, p_lp smallint default null, p_mmr integer default null, p_outcome text default null
) returns public.players
language plpgsql security definer set search_path = public as $$
declare
  v_old public.players;
  v_new public.players;
begin
  if auth.uid() is null then raise exception 'oturum yok' using errcode = '28000'; end if;
  if p_outcome is not null and p_outcome not in ('win', 'loss', 'draw') then raise exception 'geçersiz sonuç'; end if;
  select * into v_old from public.players where id = auth.uid() for update;
  if v_old.id is null then
    insert into public.players (id, nickname, grade, color, step, lp, mmr, matches, wins)
    values (auth.uid(), p_nickname, p_grade, p_color,
            least(greatest(coalesce(p_step, 0), 0), 15), least(greatest(coalesce(p_lp, 0), 0), 200),
            least(greatest(coalesce(p_mmr, 1000), 400), 3000),
            case when p_outcome is null then 0 else 1 end, case when p_outcome = 'win' then 1 else 0 end)
    returning * into v_new;
    return v_new;
  end if;
  if p_outcome is null or v_old.last_match_at > now() - interval '15 seconds' then
    update public.players set nickname = p_nickname, grade = p_grade, color = p_color, updated_at = now()
    where id = auth.uid() returning * into v_new;
    return v_new;
  end if;
  update public.players set
    nickname = p_nickname, grade = p_grade, color = p_color,
    step = case when p_step is not null and abs(p_step - v_old.step) <= 1 then least(greatest(p_step, 0), 15) else v_old.step end,
    lp = case when p_lp is not null and abs(coalesce(p_step, v_old.step) - v_old.step) <= 1 then least(greatest(p_lp, 0), 200) else v_old.lp end,
    mmr = case when p_mmr is not null and abs(p_mmr - v_old.mmr) <= 60 then least(greatest(p_mmr, 400), 3000) else v_old.mmr end,
    matches = v_old.matches + 1,
    wins = v_old.wins + case when p_outcome = 'win' then 1 else 0 end,
    last_match_at = now(),
    updated_at = now()
  where id = auth.uid() returning * into v_new;
  return v_new;
end $$;

-- Rakip bulur: aynı sınıf, istenirse aynı oyun ve ders, beceri puanı yakın, son 30 gün, kendisi değil,
-- daha önce karşılaşmadığı. En yakın 12 kayıttan biri rastgele seçilir.
create function public.find_rival(p_grade smallint, p_game text default null, p_subject text default null)
returns table (
  recording_id uuid, game_id text, subject_id text, config jsonb, trace jsonb,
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
      and r.created_at > now() - interval '30 days'
      and not exists (select 1 from public.duels d where d.recording_id = r.id and d.challenger_id = auth.uid())
    order by abs(r.mmr - me.mmr), r.plays, r.created_at desc
    limit 12
  )
  select n.id, n.game_id, n.subject_id, n.config, n.trace, n.mmr, p.nickname, p.color, n.step
  from near n join public.players p on p.id = n.player_id
  where auth.uid() is not null
  order by random()
  limit 1
$$;

-- Bir kayda karşı oynanan maçın sonucunu bildirir; aynı kayda ikinci kez sonuç yazılmaz.
create function public.report_duel(p_recording uuid, p_outcome text, p_score smallint[])
returns void
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  if auth.uid() is null then raise exception 'oturum yok' using errcode = '28000'; end if;
  select player_id into v_owner from public.recordings where id = p_recording;
  if v_owner is null or v_owner = auth.uid() then return; end if;
  insert into public.duels (recording_id, owner_id, challenger_id, outcome, score)
  values (p_recording, v_owner, auth.uid(), p_outcome, p_score)
  on conflict (recording_id, challenger_id) do nothing;
  if found then update public.recordings set plays = plays + 1 where id = p_recording; end if;
end $$;

-- Sınıf grubunun sıralaması (1–4, 5–6, 7–8, 9–12) ve çağıranın sırası.
create function public.leaderboard(p_grade smallint, p_limit integer default 50)
returns table (rank bigint, nickname text, color text, grade smallint, step smallint, lp smallint, wins integer, me boolean)
language sql stable security definer set search_path = public as $$
  with band as (
    select case when p_grade <= 4 then 1 when p_grade <= 6 then 5 when p_grade <= 8 then 7 else 9 end as lo,
           case when p_grade <= 4 then 4 when p_grade <= 6 then 6 when p_grade <= 8 then 8 else 12 end as hi
  ),
  ranked as (
    select row_number() over (order by p.step desc, p.lp desc, p.wins desc, p.created_at) as rank,
           p.nickname, p.color, p.grade, p.step, p.lp, p.wins, p.id = auth.uid() as me
    from public.players p, band b
    where p.grade between b.lo and b.hi and p.matches > 0
  )
  select * from ranked where rank <= least(greatest(p_limit, 1), 100) or me order by rank
$$;

-- Oyuncunun kayıtlarına karşı oynanan son maçlar: "Elif.06 kaydına karşı oynadı ve kazandı".
create function public.my_challengers(p_limit integer default 10)
returns table (nickname text, color text, step smallint, outcome text, score smallint[], game_id text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.nickname, p.color, p.step, d.outcome, d.score, r.game_id, d.created_at
  from public.duels d
  join public.players p on p.id = d.challenger_id
  join public.recordings r on r.id = d.recording_id
  where d.owner_id = auth.uid()
  order by d.created_at desc
  limit least(greatest(p_limit, 1), 30)
$$;

-- Bütün çevrimiçi verileri siler (oyuncu, kayıtlar, düellolar) ve anonim hesabı kapatır.
create function public.delete_me()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.players where id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.sync_player(text, smallint, text, smallint, smallint, integer, text) from public, anon;
grant execute on function public.sync_player(text, smallint, text, smallint, smallint, integer, text) to authenticated;
revoke all on function public.find_rival(smallint, text, text) from public, anon;
revoke all on function public.report_duel(uuid, text, smallint[]) from public, anon;
revoke all on function public.leaderboard(smallint, integer) from public, anon;
revoke all on function public.my_challengers(integer) from public, anon;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.find_rival(smallint, text, text) to authenticated;
grant execute on function public.report_duel(uuid, text, smallint[]) to authenticated;
grant execute on function public.leaderboard(smallint, integer) to authenticated;
grant execute on function public.my_challengers(integer) to authenticated;
grant execute on function public.delete_me() to authenticated;
