-- Code de classe : l'élève doit l'entrer pour créer son compte (ou rechoisir son NIP) dans un groupe.
-- Un code par groupe (commun à toutes les matières du groupe), créé au besoin par le serveur.
create table codes_classe (
  groupe        text primary key,              -- ÉCOLE-numéro
  code          text not null,
  inscriptions  boolean not null default true, -- false = plus aucun nouveau compte dans ce groupe
  modifie_le    timestamptz not null default now()
);

-- Élèves retirés d'un groupe (départ, inscription par erreur) : le compte ne fonctionne plus et l'élève
-- disparaît des listes et des statistiques des applications, mais rien n'est détruit (restauration possible).
alter table eleves add column retire_le timestamptz;
alter table eleves add column retire_par text not null default '';
