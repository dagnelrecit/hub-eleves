-- Hub du secondaire — schéma initial. Chaque table reflète un onglet de l'ancienne feuille Google.
-- « rang » garde l'ordre des lignes de la feuille (et l'ordre d'ajout ensuite).

create table applications (                 -- onglet « Applications » (catalogue)
  rang         bigint generated always as identity,
  id           text primary key,
  matiere      text not null default '',
  matiere_nom  text not null default '',
  nom          text not null default '',
  description  text not null default '',
  icone        text not null default '',
  url          text not null default '',
  url_ens      text not null default '',
  active       boolean not null default true,
  ordre        numeric
);

create table ecoles (                       -- onglet « Écoles »
  rang       bigint generated always as identity,
  id         text primary key,
  nom        text not null default '',
  active     boolean not null default true,
  creee_le   timestamptz
);

create table groupes (                      -- onglet « Groupes » (un enseignant par matière)
  rang          bigint generated always as identity,
  groupe        text not null,
  matiere       text not null,
  enseignant    text not null,
  applications  text[],                     -- null = « * » (toutes celles de la matière)
  cree_le       timestamptz,
  primary key (groupe, matiere)
);

create table enseignants (                  -- onglet « Enseignants »
  rang            bigint generated always as identity,
  identifiant     text primary key,
  nom             text not null default '',
  nip_hash        text not null default '',  -- base64(SHA-256(sel + NIP)), identique au script Google
  nip_sel         text not null default '',
  actif           boolean not null default false,
  cree_le         timestamptz,
  demande         text not null default '',
  ecole_indiquee  text not null default '',
  courriel        text not null default '',
  matieres        text[] not null default '{}'
);

create table eleves (                       -- onglet « Élèves » (aucun nom : code ÉCOLE-groupe-INITIALES)
  rang                bigint generated always as identity,
  code                text primary key,
  nip_hash            text not null default '',
  nip_sel             text not null default '',
  jetons              jsonb not null default '[]',  -- jetons d'appareil : [{ h: hacher(jeton), e: expiration ms }], 3 au plus
  derniere_connexion  timestamptz,
  cree_le             timestamptz
);

create table parametres (                   -- remplace les « propriétés du script » (NIP admin, courriel)
  cle     text primary key,
  valeur  text not null
);

create table cache (                        -- remplace CacheService (sessions, essais de NIP)
  cle     text primary key,
  valeur  text not null,
  expire  timestamptz not null
);
create index cache_expire on cache (expire);
