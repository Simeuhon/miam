// Miam — données de démonstration (fictives mais réalistes)
// En V1, ces données seront remplacées par vos vrais plans et recettes.

window.MIAM_SEED = (function () {
  // Rayons du magasin (ordre de parcours)
  const RAYONS = {
    FL: 'Fruits & légumes',
    BO: 'Boulangerie',
    BP: 'Boucherie & poissonnerie',
    CF: 'Crèmerie & frais',
    EP: 'Épicerie',
    SG: 'Surgelés',
    HY: 'Hygiène & beauté',
    EN: 'Entretien & maison',
    AU: 'Autre',
  };
  // Rayons non alimentaires (proposés seulement pour les produits ajoutés à la main)
  const NON_FOOD = ['HY', 'EN', 'AU'];

  // Catégories des plans diététiques (grammes par repas)
  const CATS = {
    proteine: { label: 'Protéines', emoji: '🥩' },
    feculent: { label: 'Féculents (cru)', emoji: '🍚' },
    legume: { label: 'Légumes', emoji: '🥦' },
    laitier: { label: 'Laitages', emoji: '🥛' },
    fruit: { label: 'Fruits', emoji: '🍎' },
    mg: { label: 'Mat. grasses', emoji: '🫒' },
  };

  // I(nom, catégorie, part de la catégorie, rayon, options)
  //  - catégorie proteine/feculent/legume/mg : quantité = besoin de la personne × part × facteur
  //  - "fixe" : quantité fixe par portion (qty + unit)
  //  - "placard" : à vérifier dans les placards, sans quantité
  //  - facteur : équivalence (ex. pommes de terre ≈ ×3,5 le poids de féculents secs)
  //  - unitWeight/unitLabel : produit vendu à la pièce (œufs, steaks)
  //  - approx : poids moyen d'une pièce, pour afficher « ≈ 3 poivrons »
  const I = (name, cat, share, rayon, o = {}) => ({ name, cat, share: share ?? 1, rayon: rayon || 'EP', factor: 1, ...o });
  const F = (name, qty, unit, rayon) => ({ name, cat: 'fixe', qty, unit, rayon, share: 1, factor: 1 });
  const PL = (name) => ({ name, cat: 'placard', share: 1, factor: 1, rayon: 'EP' });

  const recipes = [
    { id: 'r1', emoji: '🍗', name: 'Poulet basquaise & riz', tags: ['Mijoté', 'Se réchauffe bien'], ingredients: [
      I('Blanc de poulet', 'proteine', 1, 'BP'),
      I('Riz basmati', 'feculent', 1, 'EP'),
      I('Poivrons', 'legume', 0.5, 'FL', { approx: 150 }),
      I('Tomates concassées', 'legume', 0.3, 'EP'),
      I('Oignons', 'legume', 0.2, 'FL', { approx: 100 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL("Piment d'Espelette"),
    ] },
    { id: 'r2', emoji: '🐟', name: 'Saumon en papillote, quinoa & haricots verts', tags: ['Rapide', 'Four'], ingredients: [
      I('Pavé de saumon', 'proteine', 1, 'BP'),
      I('Quinoa', 'feculent', 1, 'EP'),
      I('Haricots verts', 'legume', 0.85, 'SG'),
      F('Citrons', 0.25, 'pièce', 'FL'),
      I("Huile d'olive", 'mg', 0.5, 'EP', { unit: 'ml' }),
      PL('Aneth'),
    ] },
    { id: 'r3', emoji: '🥗', name: 'Salade de pâtes au thon', tags: ['Froid', 'À emporter'], ingredients: [
      I('Thon au naturel', 'proteine', 1, 'EP'),
      I('Pâtes complètes', 'feculent', 1, 'EP'),
      I('Tomates cerises', 'legume', 0.5, 'FL'),
      I('Concombre', 'legume', 0.3, 'FL', { approx: 300 }),
      I('Maïs doux', 'legume', 0.2, 'EP'),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL('Vinaigre balsamique'),
    ] },
    { id: 'r4', emoji: '🌿', name: 'Taboulé au poulet', tags: ['Froid', 'À emporter'], ingredients: [
      I('Blanc de poulet', 'proteine', 1, 'BP'),
      I('Semoule complète', 'feculent', 1, 'EP'),
      I('Tomates', 'legume', 0.4, 'FL', { approx: 120 }),
      I('Concombre', 'legume', 0.4, 'FL', { approx: 300 }),
      F('Menthe fraîche', 0.15, 'botte', 'FL'),
      F('Citrons', 0.5, 'pièce', 'FL'),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
    ] },
    { id: 'r5', emoji: '🌶️', name: 'Chili con carne', tags: ['Mijoté', 'Batch cooking'], ingredients: [
      I('Bœuf haché 5 %', 'proteine', 1, 'BP'),
      I('Riz basmati', 'feculent', 0.6, 'EP'),
      I('Haricots rouges (égouttés)', 'feculent', 0.4, 'EP', { factor: 2.5 }),
      I('Tomates concassées', 'legume', 0.6, 'EP'),
      I('Poivrons', 'legume', 0.2, 'FL', { approx: 150 }),
      I('Oignons', 'legume', 0.2, 'FL', { approx: 100 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL('Cumin'),
    ] },
    { id: 'r6', emoji: '🍳', name: 'Omelette aux légumes & pommes de terre', tags: ['Rapide', 'Végétarien'], ingredients: [
      I('Œufs', 'proteine', 1, 'CF', { unitWeight: 55, unitLabel: 'œufs' }),
      I('Pommes de terre', 'feculent', 1, 'FL', { factor: 3.5 }),
      I('Courgettes', 'legume', 0.5, 'FL', { approx: 200 }),
      I('Champignons de Paris', 'legume', 0.3, 'FL'),
      I('Oignons', 'legume', 0.2, 'FL', { approx: 100 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
    ] },
    { id: 'r7', emoji: '🥦', name: 'Wok de bœuf aux brocolis', tags: ['Rapide', 'Wok'], ingredients: [
      I('Bœuf émincé', 'proteine', 1, 'BP'),
      I('Riz basmati', 'feculent', 1, 'EP'),
      I('Brocolis', 'legume', 0.7, 'SG'),
      I('Carottes', 'legume', 0.3, 'FL', { approx: 100 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL('Sauce soja'),
      PL('Gingembre'),
    ] },
    { id: 'r8', emoji: '🍠', name: 'Cabillaud, purée de patate douce & épinards', tags: ['Four', 'Doux'], ingredients: [
      I('Dos de cabillaud', 'proteine', 1, 'SG'),
      I('Patates douces', 'feculent', 1, 'FL', { factor: 3.5, approx: 250 }),
      I('Épinards en branches', 'legume', 1, 'SG'),
      I('Beurre', 'mg', 1, 'CF'),
      PL('Muscade'),
    ] },
    { id: 'r9', emoji: '🍛', name: 'Curry de lentilles corail & tofu', tags: ['Végétarien', 'Batch cooking'], ingredients: [
      I('Tofu ferme', 'proteine', 1, 'CF'),
      I('Lentilles corail', 'feculent', 1, 'EP'),
      I('Lait de coco léger', 'mg', 1, 'EP', { unit: 'ml', factor: 3 }),
      I('Épinards en branches', 'legume', 0.4, 'SG'),
      I('Tomates concassées', 'legume', 0.4, 'EP'),
      I('Oignons', 'legume', 0.2, 'FL', { approx: 100 }),
      PL('Curry en poudre'),
    ] },
    { id: 'r10', emoji: '🦃', name: 'Dinde, courgettes & boulgour', tags: ['Rapide'], ingredients: [
      I('Escalopes de dinde', 'proteine', 1, 'BP'),
      I('Boulgour', 'feculent', 1, 'EP'),
      I('Courgettes', 'legume', 0.7, 'FL', { approx: 200 }),
      I('Tomates', 'legume', 0.3, 'FL', { approx: 120 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL('Herbes de Provence'),
    ] },
    { id: 'r11', emoji: '🥩', name: 'Steak haché, haricots verts & pommes de terre', tags: ['Classique'], ingredients: [
      I('Steaks hachés 5 %', 'proteine', 1, 'BP', { unitWeight: 100, unitLabel: 'steaks' }),
      I('Pommes de terre', 'feculent', 1, 'FL', { factor: 3.5 }),
      I('Haricots verts', 'legume', 1, 'SG'),
      I('Beurre', 'mg', 1, 'CF'),
    ] },
    { id: 'r12', emoji: '🍤', name: 'Crevettes sautées, nouilles de riz & poivrons', tags: ['Wok', 'Rapide'], ingredients: [
      I('Crevettes décortiquées', 'proteine', 1, 'SG'),
      I('Nouilles de riz', 'feculent', 1, 'EP'),
      I('Poivrons', 'legume', 0.6, 'FL', { approx: 150 }),
      I('Carottes', 'legume', 0.4, 'FL', { approx: 100 }),
      I("Huile d'olive", 'mg', 1, 'EP', { unit: 'ml' }),
      PL('Sauce soja'),
    ] },
    { id: 'r13', emoji: '🥬', name: 'Endives à la crème, jambon & pâtes', tags: ['Hiver', 'Gratin'], ingredients: [
      I('Jambon blanc', 'proteine', 1, 'BP'),
      I('Pâtes complètes', 'feculent', 1, 'EP'),
      I('Endives', 'legume', 1, 'FL', { approx: 150 }),
      I('Crème fraîche légère', 'mg', 1.5, 'CF'),
      PL('Muscade'),
    ] },
    // ----- Petits-déjeuners -----
    { id: 'b1', type: 'matin', emoji: '🥣', name: 'Porridge flocons d’avoine & fruits rouges', tags: ['Matin', 'Se prépare la veille'], ingredients: [
      I('Flocons d’avoine', 'feculent', 1, 'EP'),
      I('Fromage blanc 0 %', 'laitier', 1, 'CF'),
      I('Fruits rouges surgelés', 'fruit', 1, 'SG'),
      I('Amandes', 'mg', 1, 'EP', { factor: 1.5 }),
      PL('Cannelle'),
    ] },
    { id: 'b2', type: 'matin', emoji: '🍳', name: 'Œufs brouillés, pain complet & pomme', tags: ['Matin', 'Salé'], ingredients: [
      I('Œufs', 'proteine', 1, 'CF', { unitWeight: 55, unitLabel: 'œufs' }),
      I('Pain complet', 'feculent', 1, 'BO', { factor: 1.5 }),
      I('Yaourt nature', 'laitier', 1, 'CF', { unitWeight: 125, unitLabel: 'yaourts' }),
      I('Pommes', 'fruit', 1, 'FL', { approx: 150 }),
      I('Beurre', 'mg', 1, 'CF'),
    ] },
    { id: 'b3', type: 'matin', emoji: '🍌', name: 'Skyr, granola & banane', tags: ['Matin', 'Rapide'], ingredients: [
      I('Skyr nature', 'laitier', 1, 'CF'),
      I('Granola peu sucré', 'feculent', 1, 'EP'),
      I('Bananes', 'fruit', 1, 'FL', { approx: 120 }),
      I('Purée d’amande', 'mg', 1, 'EP'),
    ] },
    { id: 'b4', type: 'matin', emoji: '🥝', name: 'Tartines jambon, fromage frais & kiwis', tags: ['Matin', 'Salé'], ingredients: [
      I('Jambon blanc', 'proteine', 1, 'BP'),
      I('Pain complet', 'feculent', 1, 'BO', { factor: 1.5 }),
      I('Fromage frais léger', 'laitier', 1, 'CF', { factor: 0.4 }),
      I('Kiwis', 'fruit', 1, 'FL', { approx: 90 }),
    ] },
    // ----- Collations -----
    { id: 'c1', type: 'collation', emoji: '🍏', name: 'Pomme & amandes', tags: ['Collation', 'À emporter'], ingredients: [
      I('Pommes', 'fruit', 1, 'FL', { approx: 150 }),
      I('Amandes', 'mg', 1, 'EP', { factor: 1.5 }),
    ] },
    { id: 'c2', type: 'collation', emoji: '🥝', name: 'Fromage blanc & kiwi', tags: ['Collation', 'Frais'], ingredients: [
      I('Fromage blanc 0 %', 'laitier', 1, 'CF'),
      I('Kiwis', 'fruit', 1, 'FL', { approx: 90 }),
    ] },
    { id: 'c3', type: 'collation', emoji: '🌰', name: 'Compote sans sucre & noix', tags: ['Collation', 'À emporter'], ingredients: [
      I('Compotes sans sucre ajouté', 'fruit', 1, 'EP', { unitWeight: 90, unitLabel: 'gourdes' }),
      I('Cerneaux de noix', 'mg', 1, 'EP', { factor: 1.5 }),
    ] },
    { id: 'c4', type: 'collation', emoji: '🥛', name: 'Yaourt grec & fruits rouges', tags: ['Collation', 'Frais'], ingredients: [
      I('Yaourt grec 2 %', 'laitier', 1, 'CF'),
      I('Fruits rouges surgelés', 'fruit', 1, 'SG'),
    ] },
  ];
  recipes.forEach((r) => { r.type = r.type || 'repas'; });

  // Besoins par repas (grammes) — valeurs FICTIVES
  const N = (proteine, feculent, legume, laitier, fruit, mg) => ({ proteine, feculent, legume, laitier, fruit, mg });
  const profiles = {
    sim: { name: 'Sim', color: '#2F7D5B', needs: {
      matin: N(50, 60, 0, 150, 150, 10),
      midi: N(150, 80, 250, 0, 0, 10),
      soir: N(130, 60, 300, 0, 0, 10),
      collation: N(0, 0, 0, 125, 150, 10),
    } },
    man: { name: 'Man', color: '#C2497A', needs: {
      matin: N(30, 40, 0, 125, 120, 5),
      midi: N(100, 60, 200, 0, 0, 10),
      soir: N(90, 40, 250, 0, 0, 5),
      collation: N(0, 0, 0, 100, 120, 10),
    } },
    invite: { name: 'Invité', color: '#8A7F72', needs: {
      matin: N(40, 50, 0, 125, 150, 10),
      midi: N(120, 70, 200, 0, 0, 10),
      soir: N(120, 70, 200, 0, 0, 10),
      collation: N(0, 0, 0, 125, 150, 10),
    } },
  };

  // Suggestions quand on remplace un élément pour une seule personne
  const commonSwaps = ['Filets de maquereau', 'Sardines à l’huile d’olive', 'Jambon blanc', 'Blanc de dinde', 'Œufs', 'Tofu ferme', 'Thon au naturel', 'Riz complet', 'Pain complet', 'Haricots verts', 'Courgettes'];

  // Produits fréquents proposés dans « Ajouter un produit »
  const frequentExtras = [
    { name: 'Papier toilette', rayon: 'HY' }, { name: 'Dentifrice', rayon: 'HY' }, { name: 'Gel douche', rayon: 'HY' },
    { name: 'Liquide vaisselle', rayon: 'EN' }, { name: 'Éponges', rayon: 'EN' }, { name: 'Sacs poubelle', rayon: 'EN' },
    { name: 'Café', rayon: 'EP' }, { name: 'Thé', rayon: 'EP' }, { name: 'Eau gazeuse', rayon: 'EP' },
  ];

  // Recettes gardées en sortant de la démo
  const realRecipes = [{"id": "sim-mugcake", "type": "matin", "emoji": "🧁", "name": "Mug cake banane & chocolat", "tags": ["Matin", "Rapide"], "ingredients": [{"name": "Bananes", "cat": "fruit", "share": 1, "factor": 1, "rayon": "FL", "approx": 120}, {"name": "Flocons d’avoine", "cat": "feculent", "share": 1, "factor": 1, "rayon": "EP"}, {"name": "Œufs", "cat": "proteine", "share": 1, "factor": 1, "rayon": "CF", "unitWeight": 55, "unitLabel": "œufs"}, {"name": "Chocolat noir", "cat": "fixe", "qty": 10, "unit": "g", "share": 1, "factor": 1, "rayon": "EP"}]}];
  return { RAYONS, NON_FOOD, CATS, recipes, realRecipes, profiles, frequentExtras, commonSwaps, defaultIdeas: ['r13', 'r1', 'r3', 'r2', 'r5', 'r6', 'r9', 'r7', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'] };
})();
