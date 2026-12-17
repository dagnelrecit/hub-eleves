-- Statistiques d'utilisation par jour (administrateur), sans changer le code des actions :
-- un déclencheur note chaque jour (heure du Québec) les élèves actifs (connexion ou temps actif).
-- activite_jour (code par jour) est effacée après 35 jours; stats_jour ne garde que des totaux.
create table activite_jour (
  jour      date not null,
  code      text not null,
  secondes  integer not null default 0,
  primary key (jour, code)
);
create table stats_jour (
  jour      date primary key,
  eleves    integer not null default 0,
  secondes  integer not null default 0
);
create function noter_activite_jour() returns trigger language plpgsql as $$
declare
  j date := (now() at time zone 'America/Toronto')::date;
  s integer := 0;
  nouveau boolean;
begin
  if new.derniere_connexion is not distinct from old.derniere_connexion and s = 0 then return new; end if;
  insert into activite_jour (jour, code, secondes) values (j, new.code, s)
    on conflict (jour, code) do update set secondes = activite_jour.secondes + excluded.secondes
    returning (xmax = 0) into nouveau;
  insert into stats_jour (jour, eleves, secondes) values (j, case when nouveau then 1 else 0 end, s)
    on conflict (jour) do update set eleves = stats_jour.eleves + excluded.eleves, secondes = stats_jour.secondes + excluded.secondes;
  if random() < 0.01 then delete from activite_jour where jour < j - 35; end if;
  return new;
end $$;
create trigger eleves_activite_jour after update of derniere_connexion on eleves
  for each row execute function noter_activite_jour();
