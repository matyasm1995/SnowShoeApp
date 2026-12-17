export interface LefseAllergenItem {
  id: string;
  label: string;
  detail: string;
}

export const LEFSE_LABEL_IMAGE = require('../../assets/guide/lefse_label.jpg');

export const LEFSE_INFO = {
  productName: 'Lefser med ost',
  englishTitle: 'Traditional Lefse with Brown Cheese',
  producer: 'Lefsekjerringa AS',
  producerLocation: 'Solstrandvegen 23, 9020 Tromsdalen · lefsekjerringa.no',
  allergens: [
    {
      id: 'gluten',
      label: 'Gluten (Wheat)',
      detail: 'Wheat flour (HVETEMEL)',
    },
    {
      id: 'milk',
      label: "Milk / Lactose (Cow's Milk)",
      detail: 'Cultured buttermilk, fløtemysost brown cheese (milk, whey, cream), skimmed milk',
    },
    {
      id: 'soy',
      label: 'Soy',
      detail: 'Soy lecithin (SOYALECITIN)',
    },
  ] as readonly LefseAllergenItem[],
  quickFacts: [
    "100% cow's milk brunost (fløtemysost) — contains NO goat's milk.",
    'No eggs, tree nuts, or peanuts listed in ingredients (advise guests with severe allergies of possible bakery cross-contamination).',
    'Vegetarian: Yes · Vegan / Dairy-free / Gluten-free / Soy-free: No.',
  ] as readonly string[],
  ingredientsEn:
    "Wheat flour, cultured buttermilk, fløtemysost brown cheese (cow's milk, whey, cream), margarine (rapeseed oil), coconut oil, salt, skimmed milk, soy lecithin, sugar, ammonium bicarbonate (hornsalt), cinnamon.",
  ingredientsNo:
    'HVETEMEL, KULTURMELK, FLØTEMYSOST (MELK, MYSE, FLØTE), margarin (rapsolje), kokosolje, salt, skummet MELK, SOYALECITIN, sukker, hornsalt, kanel',
} as const;
