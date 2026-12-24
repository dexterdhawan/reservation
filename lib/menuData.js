export const MENU_CATEGORIES = [
  { id: 'all', label: 'All items' },
  { id: 'himachali', label: 'Himachali Specialties' },
  { id: 'snacks', label: 'Snacks & Fast Food' },
  { id: 'sweets', label: 'Traditional Sweets' },
  { id: 'drinks', label: 'Hot & Cold Drinks' }
];

export const MENU_ITEMS = [
  // Himachali Specialties (5)
  {
    id: 'siddu-walnut',
    name: 'Siddu (Steamed)',
    category: 'himachali',
    price: 120,
    serving: '1 piece with ghee',
    description: 'Traditional Himachali steamed wheat bun stuffed with spiced walnut and lentil filling, served warm with pure desi ghee and green chutney.',
    veg: true,
    popular: true
  },
  {
    id: 'kangri-dham-mini',
    name: 'Kangri Dham Mini Thali',
    category: 'himachali',
    price: 240,
    serving: 'Full plate',
    description: 'Festive Kangra-style meal featuring chana madra, dal, khatta, steamed rice, and sweet mittha bhaat.',
    veg: true,
    popular: true
  },
  {
    id: 'chana-madra',
    name: 'Chana Madra',
    category: 'himachali',
    price: 140,
    serving: 'Bowl with rice',
    description: 'Chickpeas slow-simmered in creamy yogurt gravy with whole Kangri spices and ghee.',
    veg: true,
    popular: false
  },
  {
    id: 'babru-plate',
    name: 'Babru',
    category: 'himachali',
    price: 90,
    serving: '2 pieces',
    description: 'Crisp fried Himachali flatbread stuffed with spiced black gram paste, paired with tangy tamarind chutney.',
    veg: true,
    popular: false
  },
  {
    id: 'mittha-bhaat',
    name: 'Mittha Bhaat',
    category: 'himachali',
    price: 100,
    serving: '1 bowl',
    description: 'Fragrant saffron-tinted sweet rice finished with raisins, dry fruits, and pure desi ghee.',
    veg: true,
    popular: false
  },

  // Snacks & Fast Food (5)
  {
    id: 'punjabi-samosa',
    name: 'Punjabi Samosa',
    category: 'snacks',
    price: 50,
    serving: '2 pieces',
    description: 'Golden crisp pastry filled with spiced potato and green peas, served with mint and tamarind chutneys.',
    veg: true,
    popular: true
  },
  {
    id: 'veg-momos',
    name: 'Veg Steamed Momos',
    category: 'snacks',
    price: 80,
    serving: '8 pieces',
    description: 'Soft mountain-style dumplings packed with fresh cabbage, carrot, and mild herbs, served with spicy red chutney.',
    veg: true,
    popular: true
  },
  {
    id: 'chana-bhatura',
    name: 'Chana Bhatura',
    category: 'snacks',
    price: 110,
    serving: '2 bhaturas',
    description: 'Fluffy fried bhaturas served hot with tangy spiced chickpeas, pickled onions, and green chilli.',
    veg: true,
    popular: false
  },
  {
    id: 'aloo-tikki-chaat',
    name: 'Aloo Tikki Chaat',
    category: 'snacks',
    price: 80,
    serving: '1 plate',
    description: 'Crisp potato patties topped with chilled curd, sweet-tangy chutneys, sev, and fresh coriander.',
    veg: true,
    popular: false
  },
  {
    id: 'veg-chowmein',
    name: 'Veg Chowmein',
    category: 'snacks',
    price: 100,
    serving: '1 plate',
    description: 'Wok-tossed noodles with crisp hill vegetables, light soy seasoning, and mild house spices.',
    veg: true,
    popular: false
  },

  // Traditional Sweets / Mithai (5)
  {
    id: 'ras-malai',
    name: 'Ras Malai',
    category: 'sweets',
    price: 90,
    serving: '2 pieces',
    description: 'Soft cottage cheese discs steeped in chilled saffron-cardamom milk and topped with slivered pistachios.',
    veg: true,
    popular: true
  },
  {
    id: 'gulab-jamun',
    name: 'Gulab Jamun',
    category: 'sweets',
    price: 60,
    serving: '2 pieces',
    description: 'Warm khoya dumplings soaked in lightly spiced rose and green cardamom sugar syrup.',
    veg: true,
    popular: false
  },
  {
    id: 'khoya-barfi',
    name: 'Khoya Barfi',
    category: 'sweets',
    price: 160,
    serving: '250g pack',
    description: 'Slow-reduced classic milk fudge prepared fresh daily—a Baijnath favorite for family celebrations.',
    veg: true,
    popular: false
  },
  {
    id: 'besan-ladoo',
    name: 'Besan Ladoo',
    category: 'sweets',
    price: 140,
    serving: '250g pack',
    description: 'Slow-roasted gram flour ladoos bound with pure ghee and a hint of crushed cardamom.',
    veg: true,
    popular: false
  },
  {
    id: 'hot-jalebi',
    name: 'Crisp Jalebi',
    category: 'sweets',
    price: 50,
    serving: '100g',
    description: 'Freshly fried golden spirals dipped in warm saffron sugar syrup, best enjoyed with milk or chai.',
    veg: true,
    popular: false
  },

  // Hot & Cold Drinks (3)
  {
    id: 'kulhad-chai',
    name: 'Kulhad Masala Chai',
    category: 'drinks',
    price: 30,
    serving: '1 cup',
    description: 'Strong Kangra-style tea simmered with crushed ginger, cardamom, and whole milk.',
    veg: true,
    popular: true
  },
  {
    id: 'sweet-lassi',
    name: 'Sweet Punjabi Lassi',
    category: 'drinks',
    price: 70,
    serving: '1 tall glass',
    description: 'Thick, chilled yogurt drink lightly sweetened and finished with fresh malai and cardamom.',
    veg: true,
    popular: false
  },
  {
    id: 'badam-milk',
    name: 'Hot Badam Milk',
    category: 'drinks',
    price: 80,
    serving: '1 cup',
    description: 'Warm saffron almond milk prepared fresh for cool Baijnath mornings and evenings.',
    veg: true,
    popular: false
  }
];

export function filterMenuItems(categoryId = 'all') {
  if (!categoryId || categoryId === 'all') return MENU_ITEMS;
  return MENU_ITEMS.filter((item) => item.category === categoryId);
}
