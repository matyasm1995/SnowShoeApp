import type { ImageSourcePropType } from 'react-native';

export interface FieldPhoto {
  id: string;
  caption?: string;
  credit?: string;
  image: ImageSourcePropType;
}

export interface FieldCard {
  id: string;
  title: string;
  norwegianName: string | null;
  photos: readonly FieldPhoto[];
  points: readonly string[];
}

export const FIELD_GUIDE: readonly FieldCard[] = [
  {
    id: 'reindeer',
    title: 'Reindeer',
    norwegianName: 'Rein',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: XYZA-2400 (CC0 · Wikimedia Commons)',
        image: require('../../assets/guide/reindeer.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: John Linnell / NINA (CC BY-SA 4.0)',
        image: require('../../assets/guide/reindeer_summer.jpg'),
      },
    ],
    points: [
      'Eyes shift from gold in summer to deep blue in winter, boosting night vision and UV sensitivity to spot lichen and predators.',
      'Hollow, air-filled fur traps heat so well that snow can settle on their backs without melting.',
      'Wide crescent hooves spread weight on powder and act like scoops to dig feeding craters (beitegrop) through crusted snow.',
      'Both males and females grow antlers — bulls shed theirs after autumn rut, while pregnant cows keep antlers all winter to defend food.',
      'Clicking sounds as they walk come from tendons snapping over foot bones, helping the herd stay together in whiteouts.',
      'In Northern Norway, nearly all reindeer are semi-domesticated and herded by Sámi families between coastal summer islands and inland winter tundra.',
    ],
  },
  {
    id: 'ptarmigan',
    title: 'Rock Ptarmigan',
    norwegianName: 'Fjellrype',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: A S Begbie (CC BY-SA 4.0)',
        image: require('../../assets/guide/ptarmigan.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Evgenii Salganik · Kvaløya (CC BY-SA 4.0)',
        image: require('../../assets/guide/ptarmigan_summer.jpg'),
      },
    ],
    points: [
      'Moults three times a year: mottled grey-brown on summer rock, turning pure snow-white in winter with a black tail tip (and black eye stripe on males).',
      'Dense feathers grow right over the toes in winter, acting like natural snowshoes on soft snow.',
      'Sleeps buried inside insulated snow burrows (snøhuler), staying comfortable even below −20°C.',
      'Watch for 3-toed feathered tracks and clusters of small dry cylindrical droppings near willow and birch shoots.',
      'In winter it survives almost entirely on buds and twigs of dwarf birch, willow, and crowberry poking above the snowpack.',
      'Trusts its camouflage completely — birds freeze motionless and often flush only when hikers are a few meters away.',
    ],
  },
  {
    id: 'fox',
    title: 'Arctic Fox',
    norwegianName: 'Fjellrev',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: Jonatan Pie (CC0 · Wikimedia Commons)',
        image: require('../../assets/guide/fox.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Michael Haferkamp (CC BY-SA 3.0)',
        image: require('../../assets/guide/arctic_fox_summer.jpg'),
      },
    ],
    points: [
      'Turns pure snow-white in winter and moults to charcoal-brown and grey in summer (a rare "blue" colour morph stays dark grey year-round).',
      'Has the highest thermal insulation of any mammal — its metabolism doesn’t even speed up for warmth until −40°C.',
      'Compact muzzle, tiny rounded ears, and furred paw pads minimize heat loss and grip wind-packed snow.',
      'Acute hearing pinpoints lemmings and voles moving under up to 1 meter of snow before a steep vertical pounce.',
      'Wraps its thick bushy tail across its nose and face like a scarf while curled up sleeping in Arctic blizzards.',
      'Critically endangered on mainland Norway after historic fur hunting and competition from larger red foxes moving uphill.',
    ],
  },
  {
    id: 'red-fox',
    title: 'Red Fox',
    norwegianName: 'Rødrev',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: ClaudiaTen (CC BY-SA 4.0)',
        image: require('../../assets/guide/red_fox_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Charles J. Sharp (CC BY-SA 4.0)',
        image: require('../../assets/guide/red_fox_summer.jpg'),
      },
    ],
    points: [
      'Keeps its rusty-red coat all year, growing a much thicker winter pelage with black "socks", black ear backs, and a white-tipped tail.',
      'Very common around Tromsøya, Kvaløya, and valley birch woods — often spotted trotting along ski tracks at dawn or dusk.',
      'Leaves neat single-line tracks because hind paws step directly into the front prints ("direct registering") to save energy in deep snow.',
      'True omnivore: hunts voles, hares, and ptarmigan, scavenges shorelines, and feasts on bilberries and crowberries in autumn.',
      'Milder winters and human food scraps let red foxes expand higher onto mountain plateaus, crowding out the smaller Arctic fox.',
    ],
  },
  {
    id: 'mountain-hare',
    title: 'Mountain Hare',
    norwegianName: 'Hare',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: Diego González Dopico (CC BY 4.0)',
        image: require('../../assets/guide/hare_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Evgeny Egoreichenkov (CC BY 4.0)',
        image: require('../../assets/guide/hare_summer.jpg'),
      },
    ],
    points: [
      'Changes from mottled grey-brown in summer to pure snow-white in winter — only the very tips of its ears stay jet-black all year.',
      'Oversized, heavily furred hind feet fan out like built-in snowshoes so it bounds effortlessly over powder where predators sink.',
      'Classic Y-shaped tracks in snow: the two big hind prints land side-by-side ahead of the smaller front prints, pointing where the hare went.',
      'Feeds mostly at dusk and night on birch twigs, willow bark, and heather, resting motionless in a shallow snow hollow by day.',
      'Can sprint up to 60–70 km/h and zig-zag sharply uphill to outrun red foxes, golden eagles, or lynx.',
      'Abundant on Tromsøya and Kvaløya — fresh hare trails crisscrossing the birch forest are one of the easiest wildlife signs to spot.',
    ],
  },
  {
    id: 'stoat',
    title: 'Stoat / Ermine',
    norwegianName: 'Røyskatt',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: McZusatz (CC BY-SA 3.0)',
        image: require('../../assets/guide/stoat_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Marton Berntsen · Norway (CC BY-SA 4.0)',
        image: require('../../assets/guide/stoat_summer.jpg'),
      },
    ],
    points: [
      'Shifts from chestnut-brown with a creamy belly in summer to pure snow-white ("ermine") in winter — keeping a jet-black tail tip all year.',
      'The black tail tip acts as a decoy so raptors and foxes strike at the moving tip instead of the stoat’s head or body.',
      'Fearless hunter capable of taking down prey much larger than itself, including voles, lemmings, ptarmigan, and even mountain hares.',
      'Its pencil-slim body slips straight into subnivean snow tunnels where rodents hide from larger predators.',
      'Leaves bouncy, paired twin-print tracks in snow that often vanish abruptly into a tiny vertical tunnel hole.',
      'A blazing metabolism forces it to eat roughly a quarter of its own body weight daily, stashing extra prey under rocks.',
    ],
  },
  {
    id: 'moose',
    title: 'Moose',
    norwegianName: 'Elg',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: USFWS Mountain-Prairie (Public domain)',
        image: require('../../assets/guide/moose_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Paxson Woelber (CC BY-SA 4.0)',
        image: require('../../assets/guide/moose_summer.jpg'),
      },
    ],
    points: [
      'Called Skogens konge ("King of the Forest") — Europe’s largest land mammal, up to 2 meters at the shoulder and 400–600 kg.',
      'Long stilt-like legs lift its body clear of deep drifts, letting it walk calmly through winter woods where smaller deer bog down.',
      'Only bulls grow wide palmate antlers, shedding them in late autumn/early winter to save energy and regrowing a fresh set each summer.',
      'Winter diet centers on birch twigs, willow shoots, and rowan bark — look for cleanly snapped twigs at shoulder height and woody oval pellets.',
      'Strong swimmers that regularly cross fjords between Kvaløya, Tromsøya, and the mainland, and even dive for aquatic plants in summer.',
      'Always keep respectful distance (especially cows with calves): laid-back ears and raised neck fur mean back away slowly.',
    ],
  },
  {
    id: 'birch',
    title: 'Mountain Birch',
    norwegianName: 'Fjellbjørk',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: ArildV (CC BY-SA 3.0)',
        image: require('../../assets/guide/birch_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Summer',
        credit: 'Photo: Orcaborealis · Norway (CC BY-SA 3.0)',
        image: require('../../assets/guide/birch_summer.jpg'),
      },
    ],
    points: [
      'Forms Norway’s northernmost tree line — multi-stemmed, gnarled trunks flex and bend under heavy snowloads instead of snapping.',
      'Sap concentrates natural anti-freeze sugars in autumn so branches survive months of sub-zero Arctic winds.',
      'Peeling white bark is rich in betulin oils, making dead birch bark the classic traditional Norwegian fire-starter even when wet.',
      'Winter buds and twigs are the lifeline feeding moose, mountain hares, and rock ptarmigan through the polar night.',
      'Once snow melts in May–June, leaves burst out within days to take advantage of 24-hour Midnight Sun photosynthesis.',
      'Look out for grey defoliated patches caused by periodic outbreaks of winter moth caterpillars (fjellbjørkmåler) on Tromsø hillsides.',
    ],
  },
  {
    id: 'twilight',
    title: 'Polar Twilight & Blue Hour',
    norwegianName: 'Mørketid',
    photos: [
      {
        id: 'winter',
        caption: 'Winter',
        credit: 'Photo: Osopolar · Tromsø (CC BY-SA 3.0)',
        image: require('../../assets/guide/twilight.jpg'),
      },
    ],
    points: [
      'From late November to mid-January in Tromsø (69.6°N), the sun never crests the horizon — yet it is never pitch black at midday.',
      'Around 10:30–13:30, sunlight scatters through the upper ozone layer to paint the sky electric pink, violet, and Arctic blue.',
      'Fresh snow reflects 80–90% of ambient twilight, brightening trails enough to snowshoe without headlamps around noon.',
      'Locals call the season Mørketid ("Dark Time"), though clear days deliver hours of continuous sunrise and sunset colours.',
      'The sun officially returns around January 21 (Soldagen), celebrated across Tromsø with sweet solboller (sun buns) and hot cocoa.',
      'On crisp polar-night afternoons, deep blue hour can fade straight into glowing green Northern Lights overhead.',
    ],
  },
  {
    id: 'lyngen-alps',
    title: 'Lyngen Alps & Fjords',
    norwegianName: 'Lyngsalpan · Ittuvárit',
    photos: [
      {
        id: 'winter',
        caption: 'Glacier',
        credit: 'Photo: Evgenii Salganik · Steindalsbreen (CC BY-SA 4.0)',
        image: require('../../assets/guide/lyngen_winter.jpg'),
      },
      {
        id: 'summer',
        caption: 'Blåvatnet',
        credit: 'Photo: Evgenii Salganik · Blåvatnet (CC BY-SA 4.0)',
        image: require('../../assets/guide/lyngen_summer.jpg'),
      },
    ],
    points: [
      'Ancient seafloor in the sky: the razor-sharp central spine is dense dark gabbro (>400M years old, one of Scandinavia’s largest ophiolites), carved by glaciers while softer surrounding rock eroded away.',
      'Holds ~100–140 glaciers crowned by Jiehkkevárri (1,834 m), the highest peak in Troms — first climbed July 4, 1899.',
      'Three official names (since Sept 2024): Lyngsalpan (Norwegian), Ittuvárit (Northern Sámi), and Yykeänvaarat (Kven) — reflecting the historic "Meeting of the Three Tribes".',
      'Lyngen Horse (coat of arms): Norway’s smallest native horse breed (125–145 cm), hardy enough for Arctic winters and saved from near-extinction in the 1930s.',
      'WWII & Jan Baalsrud (1943): sole survivor of the MK Bratholm resistance mission fled down Lyngsdalen past an avalanche into Furuflaten, where locals hid him and rowed him across Lyngenfjorden.',
      'Lyngsalpan Landscape Protection Area (961 km², est. 2004): drones are strictly prohibited to protect wildlife and Sámi summer reindeer pastures.',
    ],
  },
  {
    id: 'lefse',
    title: 'Lefse & Allergens',
    norwegianName: 'Lefser med ost',
    photos: [
      {
        id: 'label',
        caption: 'Ingredients Label',
        credit: 'Lefsekjerringa AS · Tromsdalen',
        image: require('../../assets/guide/lefse_label.jpg'),
      },
    ],
    points: [
      "MAJOR ALLERGENS: Gluten (wheat flour), Milk / Lactose (100% cow's milk — buttermilk, fløtemysost brown cheese, skimmed milk), and Soy (soy lecithin).",
      "Cow's milk brunost: the brown cheese (fløtemysost) is made from cow's milk, whey & cream — NO goat's milk (guests often ask!).",
      'No eggs, tree nuts, or peanuts are listed in the ingredients (advise guests with severe allergies about possible bakery cross-contamination).',
      'Dietary summary: Vegetarian (yes) · Vegan / Dairy-free / Gluten-free / Soy-free (no).',
      "Full ingredients (EN): Wheat flour, cultured buttermilk, fløtemysost brown cheese (cow's milk, whey, cream), margarine (rapeseed oil), coconut oil, salt, skimmed milk, soy lecithin, sugar, ammonium bicarbonate (hornsalt), cinnamon.",
      'Original label (NO): HVETEMEL, KULTURMELK, FLØTEMYSOST (MELK, MYSE, FLØTE), margarin (rapsolje), kokosolje, salt, skummet MELK, SOYALECITIN, sukker, hornsalt, kanel.',
      'Local craft: baked locally in Tromsdalen by Lefsekjerringa AS — a classic Northern Norwegian flatbread paired with sweet caramelized whey cheese.',
    ],
  },
];