-- Yedi Bölge oyununun maç kayıtları da saklanabilsin (kayıtlı rakip).
alter table public.recordings drop constraint recordings_game_id_check;
alter table public.recordings add constraint recordings_game_id_check
  check (game_id in ('basketbol', 'okculuk', 'penalti', 'kule-yikmaca', 'halat-cekme', 'bilgi-yarismasi', 'yedi-bolge'));
