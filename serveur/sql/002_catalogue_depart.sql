-- Catalogue de départ (comme « 1. Préparer la feuille »). Remplacé par les vraies données lors de la migration.
insert into applications (id, matiere, matiere_nom, nom, description, icone, url, url_ens, active, ordre) values
  ('algebre', 'math', 'Mathématique', 'Algèbre²', 'Entraînement en algèbre — 2e secondaire', '➗', 'https://algebre.ecolenum.ca/', '', true, 1),
  ('plume', 'fr', 'Français', 'Plume', 'Grammaire, conjugaison et accords — 5e année à 2e secondaire', '🪶', 'https://plume.ecolenum.ca/', '', true, 2),
  ('verbes', 'en', 'Anglais', 'Verbes irréguliers', 'Pratique des verbes irréguliers anglais', '🗣️', 'https://verbes.ecolenum.ca/', '', true, 3)
on conflict do nothing;
