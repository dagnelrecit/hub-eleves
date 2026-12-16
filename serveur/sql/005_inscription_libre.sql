-- Inscription libre : le groupe n'exige pas de code de classe (ex. un groupe ouvert à tous les élèves de l'école).
alter table codes_classe add column libre boolean not null default false;
