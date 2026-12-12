-- Numéros séquentiels des élèves : chaque enseignant numérote les élèves de SES groupes (sa liste à lui).
-- Attribués automatiquement (ordre alphabétique des initiales) ou à la main dans l'onglet « Élèves » du hub,
-- puis transmis aux applications dans le jeton enseignant (affichage et tri des élèves).
create table numeros (
  enseignant  text not null,
  code        text not null,                 -- code élève ÉCOLE-groupe-INITIALES
  numero      integer not null check (numero between 1 and 999),
  modifie_le  timestamptz not null default now(),
  primary key (enseignant, code)
);
create index numeros_code on numeros (code);
