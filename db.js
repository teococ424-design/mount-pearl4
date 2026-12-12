'use strict';
/**
 * SQLite database: schema, migrations and first-run seed data.
 * The database file lives in ./data/mountain-pearl.db (created automatically).
 */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'mountain-pearl.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id            INTEGER PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id            INTEGER PRIMARY KEY,
  slug          TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  name_ro       TEXT DEFAULT '',
  badge         TEXT DEFAULT '',
  badge_ro      TEXT DEFAULT '',
  description   TEXT DEFAULT '',
  description_ro TEXT DEFAULT '',
  amenities     TEXT DEFAULT '[]',        -- JSON array of strings (EN)
  amenities_ro  TEXT DEFAULT '[]',        -- JSON array of strings (RO)
  image         TEXT DEFAULT '',
  capacity      INTEGER NOT NULL DEFAULT 2,
  units         INTEGER NOT NULL DEFAULT 1, -- how many physical rooms of this type
  price         REAL NOT NULL,            -- per night
  weekend_price REAL,                     -- Fri & Sat nights (optional)
  active        INTEGER NOT NULL DEFAULT 1,
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bookings (
  id          INTEGER PRIMARY KEY,
  ref         TEXT UNIQUE NOT NULL,
  room_id     INTEGER NOT NULL REFERENCES rooms(id),
  check_in    TEXT NOT NULL,              -- YYYY-MM-DD
  check_out   TEXT NOT NULL,              -- YYYY-MM-DD (exclusive)
  guests      INTEGER NOT NULL,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'ro',
  phone       TEXT NOT NULL,
  message     TEXT DEFAULT '',
  breakfast   INTEGER NOT NULL DEFAULT 0,
  spa         INTEGER NOT NULL DEFAULT 0,
  total       REAL NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | cancelled | completed
  source      TEXT NOT NULL DEFAULT 'website', -- website | admin
  admin_notes TEXT DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_room_dates ON bookings(room_id, check_in, check_out);

CREATE TABLE IF NOT EXISTS blocks (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,
  reason  TEXT DEFAULT '',
  PRIMARY KEY (room_id, date)
);

CREATE TABLE IF NOT EXISTS content (
  key     TEXT PRIMARY KEY,
  section TEXT NOT NULL,
  label   TEXT NOT NULL,
  type    TEXT NOT NULL DEFAULT 'text', -- text | textarea | image
  value   TEXT NOT NULL DEFAULT '',     -- English (or the image path)
  value_ro TEXT NOT NULL DEFAULT '',    -- Romanian
  sort    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery (
  id       INTEGER PRIMARY KEY,
  src      TEXT NOT NULL,
  title    TEXT DEFAULT '',
  title_ro TEXT DEFAULT '',
  alt      TEXT DEFAULT '',
  alt_ro   TEXT DEFAULT '',
  category TEXT DEFAULT 'Pension',
  visible  INTEGER NOT NULL DEFAULT 1,
  sort     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  message    TEXT NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

/* ------------------------------------------------------------------ */
/* Seed data (only inserted when missing — never overwrites edits)    */
/* ------------------------------------------------------------------ */

const IMG = (f) => '/images/' + encodeURIComponent(f);

const CONTENT = [
  // section, key, label, type, English, Romanian
  ['General', 'seo_title', 'Browser title (SEO)', 'text',
    'Mountain Pearl Guesthouse | Boutique Mountain Retreat in Izvoare, Maramureș',
    'Pensiunea Mountain Pearl | Confort Premium în Izvoare, Maramureș'],
  ['General', 'seo_description', 'Search description (SEO)', 'textarea',
    'A boutique mountain retreat in Izvoare, Maramureș — heated indoor pool, private spa, panoramic terrace, elegant rooms and traditional cuisine. Book direct for the best rate.',
    'Refugiul tău montan de lux în Izvoare, Maramureș. Piscină interioară încălzită, spa privat, terasă panoramică, camere elegante și bucate tradiționale. Rezervă direct la cel mai bun preț.'],
  ['General', 'announcement', 'Announcement bar (leave empty to hide)', 'text', '', ''],

  ['Hero', 'hero_badge', 'Rating badge', 'text', 'Rated 4.9+ · Over 480 guest reviews', 'Evaluare 4.9+ · Peste 480 de recenzii'],
  ['Hero', 'hero_kicker', 'Small heading', 'text', 'Escape to', 'Evadează la'],
  ['Hero', 'hero_title', 'Main heading', 'text', 'Mountain Pearl', 'Mountain Pearl'],
  ['Hero', 'hero_subtitle', 'Subtitle', 'textarea',
    'Refined comfort, breathtaking mountain views and genuine Maramureș hospitality in the heart of the Izvoare resort.',
    'Descoperiți confortul rafinat, vederile montane spectaculoase și ospitalitatea autentică din inima stațiunii Izvoare, Maramureș.'],
  ['Hero', 'hero_image', 'Background image', 'image', IMG('pensiune-terrace-view.jpg'), ''],

  ['About', 'about_eyebrow', 'Eyebrow', 'text', 'Warm Hospitality', 'Ospitalitate Caldă'],
  ['About', 'about_title_1', 'Heading line 1', 'text', 'Where tranquillity meets', 'Unde tihna întâlnește'],
  ['About', 'about_title_2', 'Heading line 2', 'text', 'the majesty of the mountains', 'măreția munților'],
  ['About', 'about_text', 'Paragraph 1', 'textarea',
    'Mountain Pearl Guesthouse sits in the Izvoare tourist area of Desești commune. Our home blends contemporary comfort with the warm hospitality Maramureș is known for, creating a mountain stay that feels truly special.',
    'Pensiunea Mountain Pearl este amplasată în zona turistică Izvoare din comuna Desești. Proprietatea noastră îmbină perfect elementele moderne cu ospitalitatea caldă maramureșeană pentru a vă oferi o experiență montană cu totul deosebită.'],
  ['About', 'about_text_2', 'Paragraph 2', 'textarea',
    'Breathe in the pine-scented air, unwind by the heated indoor pool and end the day on the panoramic terrace as the light fades over the hills. Everything here is designed around one idea: unhurried time well spent.',
    'Respirați aerul cu miros de brad, relaxați-vă la piscina interioară încălzită și încheiați ziua pe terasa panoramică, în lumina apusului peste dealuri. Totul aici e gândit în jurul unei singure idei: timp liniștit, petrecut frumos.'],
  ['About', 'about_image_1', 'Large image', 'image', IMG('857926408.jpg'), ''],
  ['About', 'about_image_2', 'Overlapping image', 'image', IMG('857926406.jpg'), ''],

  ['Rooms', 'rooms_eyebrow', 'Eyebrow', 'text', 'Accommodation', 'Opțiuni de Cazare'],
  ['Rooms', 'rooms_title', 'Heading', 'text', 'Elegant, Comfortable Rooms', 'Camere Elegante și Confortabile'],
  ['Rooms', 'rooms_text', 'Intro text', 'textarea',
    'Every room features a modern private bathroom, central heating, a flat-screen TV, high-speed internet and beautiful views of the surrounding nature.',
    'Fiecare cameră este dotată cu baie proprie modernă, încălzire centrală, televizor cu ecran plat, internet de mare viteză și vederi deosebite spre natură.'],

  ['Wellness', 'spa_eyebrow', 'Eyebrow', 'text', 'Wellness & Spa', 'Wellness & Spa'],
  ['Wellness', 'spa_title', 'Heading', 'text', 'Our Oasis of Relaxation', 'Oaza Noastră de Relaxare'],
  ['Wellness', 'spa_text', 'Intro text', 'textarea',
    'Unwind in an elegant setting where the heated indoor pool, jacuzzi and sauna create the perfect backdrop for quiet, indulgent moments.',
    'Relaxați-vă într-o atmosferă elegantă, unde piscina interioară încălzită, jacuzzi-ul și sauna creează cadrul perfect pentru momente de liniște și răsfăț.'],
  ['Wellness', 'pool_text', 'Pool card', 'textarea',
    'A heated indoor pool, perfect for relaxing in every season.',
    'Piscină interioară încălzită, ideală pentru relaxare în orice anotimp.'],
  ['Wellness', 'jacuzzi_text', 'Jacuzzi card', 'textarea',
    'Enjoy soothing hydromassage and moments of pampering in an intimate atmosphere.',
    'Bucură-te de hidromasaj și momente de răsfăț într-o atmosferă intimă.'],
  ['Wellness', 'sauna_text', 'Sauna card', 'textarea',
    'A space devoted to complete relaxation and renewal after a day spent outdoors.',
    'Un spațiu dedicat revitalizării și relaxării complete după o zi petrecută în natură.'],
  ['Wellness', 'spa_image_1', 'Main image (pool)', 'image', IMG('857925128.jpg'), ''],
  ['Wellness', 'spa_image_2', 'Small image (jacuzzi)', 'image', IMG('857925333.jpg'), ''],
  ['Wellness', 'spa_image_3', 'Small image (sauna)', 'image', IMG('857925287.jpg'), ''],

  ['Restaurant', 'dining_eyebrow', 'Eyebrow', 'text', 'Restaurant', 'Restaurant'],
  ['Restaurant', 'dining_title', 'Heading', 'text', 'An authentic culinary experience', 'O experiență culinară autentică'],
  ['Restaurant', 'dining_local', 'Local cuisine card', 'textarea',
    'Dishes inspired by traditional Maramureș gastronomy, made with fresh ingredients and time-honoured recipes.',
    'Preparate inspirate din gastronomia tradițională a Maramureșului, realizate din ingrediente proaspete și rețete autentice.'],
  ['Restaurant', 'dining_ambience', 'Ambience card', 'textarea',
    'Contemporary design with traditional touches and a warm atmosphere for memorable dinners with loved ones.',
    'Design contemporan cu influențe tradiționale și o atmosferă caldă pentru cine memorabile alături de cei dragi.'],
  ['Restaurant', 'dining_ingredients', 'Ingredients card', 'textarea',
    'Authentic flavour, carefully selected ingredients and dishes served with care for every guest.',
    'Gust autentic, ingrediente atent selecționate și preparate servite cu grijă pentru fiecare oaspete.'],
  ['Restaurant', 'dining_image_main', 'Main image', 'image', IMG('857926235.jpg'), ''],
  ['Restaurant', 'dining_image_1', 'Small image 1 (dishes)', 'image', IMG('857926292.jpg'), ''],
  ['Restaurant', 'dining_image_2', 'Small image 2 (interior)', 'image', IMG('857926376.jpg'), ''],
  ['Restaurant', 'dining_image_3', 'Small image 3 (breakfast)', 'image', IMG('857926295.jpg'), ''],

  ['Gallery', 'gallery_eyebrow', 'Eyebrow', 'text', 'Gallery', 'Galerie'],
  ['Gallery', 'gallery_title', 'Heading', 'text', 'Mountain Pearl Moments', 'Momente Mountain Pearl'],
  ['Gallery', 'gallery_text', 'Intro text', 'textarea',
    'A curated glimpse of the rooms, the spa and the views that define the atmosphere of our guesthouse in Desești.',
    'O selecție de imagini — camerele, spa-ul și priveliștile care definesc atmosfera pensiunii noastre din Desești.'],

  ['Attractions', 'attractions_eyebrow', 'Eyebrow', 'text', 'Explore Maramureș', 'Descoperă Maramureșul'],
  ['Attractions', 'attractions_title', 'Heading', 'text', 'Adventures on Your Doorstep', 'Aventuri la un pas de pensiune'],
  ['Attractions', 'attr_1_title', 'Attraction 1 — title', 'text', 'Igniș Peak', 'Vârful Igniș'],
  ['Attractions', 'attr_1_text', 'Attraction 1 — text', 'textarea',
    'Set off on a memorable hike that starts right at Mountain Pearl and climbs to the high plateau of Igniș Peak for an unforgettable panorama.',
    'Bucurați-vă de o drumeție deosebită ce pornește chiar de la Pensiunea Mountain Pearl și urcă până pe platoul înalt al Vârfului Igniș pentru o panoramă de neuitat.'],
  ['Attractions', 'attr_1_image', 'Attraction 1 — image', 'image', IMG('images.jpeg'), ''],
  ['Attractions', 'attr_2_title', 'Attraction 2 — title', 'text', 'Wooden Church of Desești', 'Biserica de Lemn din Desești'],
  ['Attractions', 'attr_2_text', 'Attraction 2 — text', 'textarea',
    'Visit the UNESCO World Heritage monument in Desești, renowned for its traditional timber architecture and remarkable interior paintings.',
    'Vizitați monumentul istoric inclus în patrimoniul UNESCO din Desești, recunoscut pentru arhitectura sa tradițională din lemn și picturile sale interioare.'],
  ['Attractions', 'attr_2_image', 'Attraction 2 — image', 'image', IMG('biserica desesti.jpg'), ''],
  ['Attractions', 'attr_3_title', 'Attraction 3 — title', 'text', 'Mocănița Steam Train', 'Mocănița de pe Valea Vaserului'],
  ['Attractions', 'attr_3_text', 'Attraction 3 — text', 'textarea',
    'Plan a day trip aboard the famous historic steam train as it winds through the untouched wilderness of the Vaser Valley.',
    'Planificați o excursie de o zi pentru a trăi experiența faimosului tren cu aburi istoric ce șerpuiește prin sălbăticia neatinsă a Văii Vaserului.'],
  ['Attractions', 'attr_3_image', 'Attraction 3 — image', 'image', IMG('mocanita.jpeg'), ''],

  ['Booking', 'booking_eyebrow', 'Eyebrow', 'text', 'Book Direct', 'Rezervare Directă'],
  ['Booking', 'booking_title', 'Heading', 'text', 'Reserve Without Intermediaries', 'Rezervă Fără Intermediari'],
  ['Booking', 'booking_note', 'Note under the total', 'text', 'Best rate guaranteed when you book direct.', 'Cel mai bun preț garantat la rezervarea directă.'],

  ['Contact', 'contact_title', 'Heading', 'text', 'Let’s begin your story', 'Să începem povestea'],
  ['Contact', 'address', 'Address', 'text', 'Izvoare Tourist Area no. 10A, Desești, Maramureș, Romania', 'Zona Turistică Izvoare nr. 10A, Desești, Maramureș, România'],
  ['Contact', 'phone', 'Phone', 'text', '+40 739 866 600', '+40 739 866 600'],
  ['Contact', 'email', 'Email', 'text', 'office@mountainpearl.ro', 'office@mountainpearl.ro'],
  ['Contact', 'map_query', 'Google Maps search', 'text', 'Pensiunea Mountain Pearl, Desesti, Maramures', 'Pensiunea Mountain Pearl, Desesti, Maramures'],

  ['Footer', 'footer_text', 'Footer description', 'textarea',
    'A boutique guesthouse devoted to relaxation and wellness, set in the Izvoare mountain resort, Maramureș.',
    'Pensiune de tip boutique axată pe relaxare și wellness, situată în zona turistică montană Izvoare, Maramureș.'],

  ['Legal', 'privacy_text', 'Privacy policy', 'textarea',
`DRAFT — please review with your legal adviser before publishing.

Who we are
Pensiunea Mountain Pearl, Izvoare Tourist Area no. 10A, Desești, Maramureș, Romania.

What we collect
When you request a booking or send a message we collect your name, email address, phone number, stay details and any message you choose to send.

Why we collect it
Only to handle your reservation request, communicate with you about your stay and meet our legal obligations as an accommodation provider.

How long we keep it
Booking records are kept for as long as required by Romanian accounting and tourism regulations; contact messages are deleted once no longer needed.

Your rights
Under the GDPR you may request access to, correction or deletion of your personal data at any time by writing to office@mountainpearl.ro.`,
`CIORNĂ — vă rugăm să o verificați cu un consultant juridic înainte de publicare.

Cine suntem
Pensiunea Mountain Pearl, Zona Turistică Izvoare nr. 10A, Desești, Maramureș, România.

Ce date colectăm
Când trimiteți o cerere de rezervare sau un mesaj, colectăm numele, adresa de e-mail, numărul de telefon, detaliile sejurului și mesajul pe care alegeți să ni-l transmiteți.

De ce le colectăm
Doar pentru a gestiona cererea de rezervare, pentru a comunica cu dumneavoastră despre sejur și pentru a respecta obligațiile legale ale unei unități de cazare.

Cât timp le păstrăm
Datele rezervărilor sunt păstrate cât timp o cer reglementările contabile și turistice din România; mesajele de contact sunt șterse când nu mai sunt necesare.

Drepturile dumneavoastră
Conform GDPR, puteți solicita oricând accesul la datele personale, rectificarea sau ștergerea lor, scriind la office@mountainpearl.ro.`],
  ['Legal', 'terms_text', 'Terms & conditions', 'textarea',
`DRAFT — please review and complete before publishing.

Reservations
A booking request made on this website is confirmed once you receive confirmation from us by email or phone.

Prices
Prices are shown in euro per room per night. Optional extras (breakfast, private spa slot) are added to the estimated total.

Cancellations
Please contact us as early as possible if your plans change. Our cancellation conditions will be communicated with your confirmation.

House rules
Please respect the quiet hours and the natural surroundings of the guesthouse.`,
`CIORNĂ — vă rugăm să o verificați și completați înainte de publicare.

Rezervări
O cerere de rezervare făcută pe acest site este confirmată în momentul în care primiți confirmarea noastră prin e-mail sau telefon.

Prețuri
Prețurile sunt afișate în euro, per cameră, per noapte. Serviciile opționale (mic dejun, slot privat la spa) se adaugă la totalul estimativ.

Anulări
Vă rugăm să ne contactați cât mai devreme dacă planurile se schimbă. Condițiile de anulare vă vor fi comunicate odată cu confirmarea.

Regulamentul pensiunii
Vă rugăm să respectați orele de liniște și cadrul natural al pensiunii.`],
];

const ROOMS = [
  // slug, [name EN, name RO], [badge EN, badge RO], capacity, price, [desc EN, desc RO], [amenities EN], [amenities RO], image
  ['deluxe-double', ['Deluxe Double Room', 'Cameră Dublă Deluxe'], ['Best Seller', 'Cea mai iubită'], 2, 90,
    ['Our most-loved room: a generous double bed, soft natural tones and a calm, light-filled atmosphere — the perfect retreat after a day in the mountains.',
     'Camera preferată a oaspeților: pat dublu generos, tonuri naturale și o atmosferă liniștită, plină de lumină — refugiul perfect după o zi la munte.'],
    ['Double bed', 'Private bathroom', 'Free Wi-Fi', 'Flat-screen TV'], ['Pat dublu', 'Baie proprie', 'Wi-Fi gratuit', 'TV cu ecran plat'], '857927032.jpg'],
  ['deluxe-double-twin', ['Deluxe Double or Twin Room', 'Cameră Deluxe dublă sau twin'], ['Twin', 'Twin'], 2, 90,
    ['Flexible and elegant, with either one double bed or two singles — ideal for couples, friends or colleagues travelling together.',
     'Flexibilă și elegantă, cu un pat dublu sau două paturi single — ideală pentru cupluri, prieteni sau colegi care călătoresc împreună.'],
    ['Double or twin beds', 'Private bathroom', 'Free Wi-Fi', 'Flat-screen TV'], ['Pat dublu sau twin', 'Baie proprie', 'Wi-Fi gratuit', 'TV cu ecran plat'], '857927093.jpg'],
  ['deluxe-triple', ['Deluxe Triple Room', 'Cameră triplă de lux'], ['Family', 'Familie'], 3, 110,
    ['Spacious and welcoming, with room for three guests — a comfortable base for families exploring Maramureș.',
     'Spațioasă și primitoare, cu loc pentru trei persoane — o bază confortabilă pentru familiile care descoperă Maramureșul.'],
    ['Sleeps 3', 'Private bathroom', 'Free Wi-Fi', 'Flat-screen TV'], ['3 persoane', 'Baie proprie', 'Wi-Fi gratuit', 'TV cu ecran plat'], '857927298.jpg'],
  ['king-balcony', ['King Room with Balcony', 'Cameră King cu balcon'], ['Mountain View', 'Vedere la munte'], 2, 120,
    ['A king-size bed and a private balcony framing the mountains — morning coffee in the fresh air is part of the experience.',
     'Pat king-size și balcon privat cu priveliște spre munți — cafeaua de dimineață în aer curat face parte din experiență.'],
    ['King-size bed', 'Private balcony', 'Mountain view', 'Free Wi-Fi'], ['Pat king-size', 'Balcon privat', 'Vedere la munte', 'Wi-Fi gratuit'], '857926670.jpg'],
  ['triple-balcony', ['Triple Room with Balcony', 'Cameră triplă cu balcon'], ['Family Choice', 'Alegerea familiilor'], 3, 125,
    ['Room for three with a private balcony overlooking the greenery — space to spread out and breathe.',
     'Loc pentru trei persoane și balcon privat cu vedere spre verdeață — spațiu din belșug pentru relaxare.'],
    ['Sleeps 3', 'Private balcony', 'Private bathroom', 'Free Wi-Fi'], ['3 persoane', 'Balcon privat', 'Baie proprie', 'Wi-Fi gratuit'], '857928581.jpg'],
  ['deluxe-twin-balcony', ['Deluxe Double or Twin Room with Balcony', 'Cameră dublă sau twin Deluxe cu balcon'], ['Balcony', 'Balcon'], 2, 115,
    ['Choose a double or twin set-up and enjoy your own balcony — light, airy and wonderfully peaceful.',
     'Alegeți varianta cu pat dublu sau twin și bucurați-vă de propriul balcon — luminoasă, aerisită și minunat de liniștită.'],
    ['Double or twin beds', 'Private balcony', 'Private bathroom', 'Free Wi-Fi'], ['Pat dublu sau twin', 'Balcon privat', 'Baie proprie', 'Wi-Fi gratuit'], '857927681.jpg'],
];

const GALLERY = [
  // file, [title EN, title RO], [alt EN, alt RO], category
  ['857924278.jpg', ['A Refuge Among the Pines', 'Refugiul dintre brazi'], ['Mountain Pearl guesthouse façade at sunset', 'Fațada pensiunii Mountain Pearl la apus'], 'Exterior'],
  ['857926673.jpg', ['Rooms & Suites', 'Camere & Suite'], ['Elegant room with premium linen', 'Cameră elegantă cu lenjerie premium'], 'Rooms'],
  ['857925278.jpg', ['Wellness & Spa', 'Wellness & Spa'], ['Heated indoor swimming pool', 'Piscina interioară încălzită'], 'Wellness'],
  ['450664033.jpg', ['Gastronomy', 'Gastronomie'], ['The guesthouse restaurant with a warm ambience', 'Restaurantul pensiunii, ambianță caldă'], 'Restaurant'],
  ['421327978.jpg', ['Igniș Panorama', 'Panorama Igniș'], ['Mountain view from the terrace', 'Priveliște montană de pe terasă'], 'Surroundings'],
  ['857927022.jpg', ['Refined Details', 'Detalii rafinate'], ['Room detail with golden accents', 'Detaliu de cameră cu accente aurii'], 'Rooms'],
  ['857927033.jpg', ['Restful Nights', 'Odihnă deplină'], ['King-size bed with a view of the forest', 'Pat king-size cu vedere spre pădure'], 'Rooms'],
  ['857927408.jpg', ['Modern Comfort', 'Confort modern'], ['Modern bathroom with premium finishes', 'Baie modernă cu finisaje premium'], 'Rooms'],
  ['857927560.jpg', ['Moments of Calm', 'Momente de tihnă'], ['Relaxation corner in a room', 'Colț de relaxare în cameră'], 'Rooms'],
  ['pensiune-terrace-view.jpg', ['Terrace with a View', 'Terasă cu priveliște'], ['Panoramic terrace overlooking the mountains', 'Terasă panoramică cu vedere spre munți'], 'Exterior'],
  ['pensiune-exterior-front.jpg', ['Welcome Home', 'Bine ați venit'], ['Front view of the guesthouse', 'Vedere frontală a pensiunii'], 'Exterior'],
  ['857926408.jpg', ['The Guesthouse', 'Pensiunea'], ['Exterior façade of Mountain Pearl', 'Fațada exterioară a Pensiunii Mountain Pearl'], 'Exterior'],
  ['857926406.jpg', ['Panoramic Terrace', 'Terasa panoramică'], ['Terrace with a panoramic mountain view', 'Terasă cu vedere panoramică spre munte'], 'Exterior'],
  ['857927032.jpg', ['Deluxe Double Room', 'Cameră Dublă Deluxe'], ['Deluxe Double Room', 'Cameră Dublă Deluxe'], 'Rooms'],
  ['857927093.jpg', ['Deluxe Double or Twin', 'Deluxe dublă sau twin'], ['Deluxe Double or Twin Room', 'Cameră Deluxe dublă sau twin'], 'Rooms'],
  ['857927298.jpg', ['Deluxe Triple Room', 'Cameră triplă de lux'], ['Deluxe Triple Room', 'Cameră triplă de lux'], 'Rooms'],
  ['857926670.jpg', ['King Room with Balcony', 'Cameră King cu balcon'], ['King Room with Balcony', 'Cameră King cu balcon'], 'Rooms'],
  ['857928581.jpg', ['Triple Room with Balcony', 'Cameră triplă cu balcon'], ['Triple Room with Balcony', 'Cameră triplă cu balcon'], 'Rooms'],
  ['857927681.jpg', ['Twin Room with Balcony', 'Cameră twin cu balcon'], ['Deluxe Double or Twin Room with Balcony', 'Cameră dublă sau twin Deluxe cu balcon'], 'Rooms'],
  ['857925128.jpg', ['Indoor Pool', 'Piscina interioară'], ['Heated indoor pool', 'Piscină interioară încălzită'], 'Wellness'],
  ['857925333.jpg', ['Jacuzzi', 'Jacuzzi'], ['Jacuzzi', 'Jacuzzi'], 'Wellness'],
  ['857925287.jpg', ['Sauna', 'Sauna'], ['Sauna', 'Saună'], 'Wellness'],
  ['857926235.jpg', ['The Restaurant', 'Restaurantul'], ['Mountain Pearl restaurant', 'Restaurantul Mountain Pearl'], 'Restaurant'],
  ['857926292.jpg', ['Signature Dishes', 'Preparatele casei'], ['Dishes served at the restaurant', 'Preparate servite la restaurant'], 'Restaurant'],
  ['857926376.jpg', ['Elegant Interior', 'Interior elegant'], ['Restaurant interior', 'Interiorul restaurantului'], 'Restaurant'],
  ['857926295.jpg', ['Breakfast', 'Mic dejun'], ['Traditional breakfast', 'Mic dejun tradițional'], 'Restaurant'],
  ['images.jpeg', ['Igniș Peak', 'Vârful Igniș'], ['Igniș Peak', 'Vârful Igniș'], 'Surroundings'],
  ['biserica desesti.jpg', ['Wooden Church of Desești', 'Biserica de Lemn din Desești'], ['The UNESCO wooden church in Desești', 'Biserica de lemn UNESCO din Desești'], 'Surroundings'],
  ['mocanita.jpeg', ['Mocănița Steam Train', 'Mocănița'], ['The Mocănița steam train in the Vaser Valley', 'Mocănița pe Valea Vaserului'], 'Surroundings'],
];

const SETTINGS = {
  currency_symbol: '€',
  breakfast_price: '15',     // per guest per night
  spa_price: '35',           // flat, private 2-hour slot
  min_nights: '1',
  max_nights: '30',
  checkin_time: '14:00',
  checkout_time: '11:00',
  notify_email: '',          // where new-booking alerts go (needs SMTP, see README)
};

function seed() {
  const insContent = db.prepare('INSERT OR IGNORE INTO content (key, section, label, type, value, value_ro, sort) VALUES (?,?,?,?,?,?,?)');
  CONTENT.forEach(([section, key, label, type, en, ro], i) => insContent.run(key, section, label, type, en, ro, i));

  const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  Object.entries(SETTINGS).forEach(([k, v]) => insSetting.run(k, v));

  if (db.prepare('SELECT COUNT(*) n FROM rooms').get().n === 0) {
    const ins = db.prepare(`INSERT INTO rooms (slug, name, name_ro, badge, badge_ro, capacity, price, description, description_ro, amenities, amenities_ro, image, sort)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    ROOMS.forEach(([slug, name, badge, cap, price, desc, amEn, amRo, img], i) =>
      ins.run(slug, name[0], name[1], badge[0], badge[1], cap, price, desc[0], desc[1], JSON.stringify(amEn), JSON.stringify(amRo), IMG(img), i));
  }

  if (db.prepare('SELECT COUNT(*) n FROM gallery').get().n === 0) {
    const ins = db.prepare('INSERT INTO gallery (src, title, title_ro, alt, alt_ro, category, sort) VALUES (?,?,?,?,?,?,?)');
    GALLERY.forEach(([f, t, a, cat], i) => ins.run(IMG(f), t[0], t[1], a[0], a[1], cat, i));
  }
}
seed();

/* ------------------------------------------------------------------ */
/* Helpers used across the app                                         */
/* ------------------------------------------------------------------ */

const LANGS = ['ro', 'en'];

/** Content for one language; Romanian falls back to English when a field is empty. */
function getContent(lang = 'en') {
  const out = {};
  for (const r of db.prepare('SELECT key, type, value, value_ro FROM content').all()) {
    out[r.key] = (lang === 'ro' && r.type !== 'image' && r.value_ro) ? r.value_ro : r.value;
  }
  return out;
}

function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

function json(s) { try { return JSON.parse(s || '[]'); } catch { return []; } }

/** Full room row for admin (both languages). */
function parseRoom(r) {
  if (!r) return r;
  return { ...r, amenities: json(r.amenities), amenities_ro: json(r.amenities_ro), active: !!r.active };
}

/** Public room view in one language. */
function localRoom(r, lang) {
  const ro = lang === 'ro';
  const amRo = json(r.amenities_ro);
  return {
    id: r.id, slug: r.slug, image: r.image, capacity: r.capacity, units: r.units,
    price: r.price, weekend_price: r.weekend_price,
    name: (ro && r.name_ro) || r.name,
    badge: (ro && r.badge_ro) || r.badge,
    description: (ro && r.description_ro) || r.description,
    amenities: (ro && amRo.length) ? amRo : json(r.amenities),
  };
}

function localGallery(g, lang) {
  const ro = lang === 'ro';
  return { id: g.id, src: g.src, category: g.category, title: (ro && g.title_ro) || g.title, alt: (ro && g.alt_ro) || g.alt };
}

module.exports = { db, LANGS, getContent, getSettings, parseRoom, localRoom, localGallery };
