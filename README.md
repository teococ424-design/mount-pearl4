# Mountain Pearl — website + rezervări + panou de administrare

Site bilingv (română / engleză), sistem de rezervări cu verificarea disponibilității în timp real și panou de administrare securizat cu bază de date.

- **Site:** `/ro/` și `/en/` (adresa `/` alege automat limba după browser)
- **Administrare:** `/admin`
- **Tehnologii:** Node.js + Express, baza de date SQLite (un singur fișier, fără server separat), Alpine.js, GSAP, Tailwind. Bibliotecile și fonturile sunt găzduite local, fără CDN-uri și fără Google Fonts. Asta ajută la GDPR și face site-ul mai rapid.

---

## 1. Pornire rapidă

Ai nevoie de **Node.js 18+**.

```bash
npm install
npm start
```

Deschide http://localhost:3000. La prima pornire se creează contul de administrator. Utilizatorul este `admin`, iar parola apare în consolă și e salvată în `data/FIRST-LOGIN.txt`. Schimb-o din **Setări** și apoi șterge fișierul.

Poți alege parola dinainte:

```bash
ADMIN_USER=admin ADMIN_PASSWORD="o-parola-lunga-si-sigura" npm start
```

## 2. Fotografiile

Copiază fotografiile tale în **`public/images/`**, cu exact aceleași nume de fișiere ca în site-ul original:

```
pensiune-terrace-view.jpg   pensiune-exterior-front.jpg   857926408.jpg   857926406.jpg
857927032.jpg  857927093.jpg  857927298.jpg  857926670.jpg  857928581.jpg  857927681.jpg
857925128.jpg  857925333.jpg  857925287.jpg  857926235.jpg  857926292.jpg  857926376.jpg
857926295.jpg  857924278.jpg  857926673.jpg  857925278.jpg  450664033.jpg  421327978.jpg
857927022.jpg  857927033.jpg  857927408.jpg  857927560.jpg  images.jpeg  "biserica desesti.jpg"  mocanita.jpeg
```

Toate cele 29 de fotografii sunt folosite pe site și apar în galeria completă. Fotografiile noi se pot încărca direct din **Admin → Galerie / Camere / Texte site**. Acestea se salvează în `public/uploads/`.

**transition.js:** dacă ai fișierul `transition.js` din versiunea veche, pune-l în `public/`. Site-ul îl detectează automat și include elementele lui.

## 3. Ce poate face administratorul

| Secțiune | Ce faci acolo |
|---|---|
| **Panou** | Sosiri și plecări azi, oaspeți cazați, cereri de confirmat, încasări pe lună, gradul de ocupare pe 30 de zile |
| **Rezervări** | Căutare și filtrare, vizualizare, editare (cameră, date, oaspeți, servicii, preț), confirmare, anulare, ștergere, rezervări manuale (telefon), export CSV pentru Excel |
| **Disponibilitate** | Calendar lunar pe camere. Închizi sau redeschizi zile (renovare, uz propriu), pentru o cameră sau pentru toate. Apeși pe o rezervare ca s-o deschizi |
| **Camere** | Nume, descriere și dotări în RO și EN, poză, preț pe noapte, preț de weekend (vineri și sâmbătă), capacitate, **numărul de camere de acest tip**, vizibilitate |
| **Galerie** | Încărcare multiplă, titluri și descrieri RO/EN, categorii, ordine, ascundere, ștergere |
| **Texte site** | Toate textele site-ului, în ambele limbi, plus imaginile secțiunilor și politicile legale |
| **Mesaje** | Mesajele din formularul de contact |
| **Setări** | Preț mic dejun și spa, minim și maxim de nopți, orele de check-in și check-out, e-mailul pentru notificări, schimbarea parolei |

> **Important:** în mod implicit, fiecare tip de cameră are **1** cameră fizică. Dacă ai, de exemplu, 3 camere „Deluxe Double”, setează *Nr. camere de acest tip = 3* din **Camere**.

### Cum funcționează rezervările

1. Oaspetele alege datele și numărul de persoane. Site-ul arată instant ce camere sunt libere și prețul total.
2. Trimite cererea și primește un cod de rezervare (ex. `MP-7KQ2XD`). Rezervările *în așteptare* blochează deja camera, așa că nu pot apărea suprapuneri.
3. Tu o confirmi sau o anulezi din admin. Dacă e-mailul este configurat, oaspetele primește automat un mesaj în limba lui.

Prețul este calculat întotdeauna pe server. Totalul afișat în browser nu poate fi modificat de vizitator.

## 4. E-mailuri (opțional)

Fără configurare site-ul funcționează normal, doar că nu trimite e-mailuri. Pentru notificări, copiază `.env.example` în `.env` și completează datele SMTP. Poți folosi serverul de mail al domeniului, Gmail cu „App password”, Brevo, Mailgun etc. Apoi pornește cu:

```bash
node --env-file=.env server.js
```

## 5. Publicare online

Ai nevoie de o găzduire care rulează **Node.js**: un VPS (de ex. Hetzner, DigitalOcean), Render, Railway sau cPanel cu „Setup Node.js App”.

- Setează `NODE_ENV=production`, `BASE_URL=https://domeniul-tau.ro` și, dacă site-ul e în spatele Nginx sau Cloudflare, `TRUST_PROXY=1`.
- Folderele `data/` (baza de date) și `public/uploads/` trebuie să fie **persistente** și incluse în backup.
- Pe un VPS: `npm install --omit=dev`, apoi rulezi cu `pm2 start server.js --name mountain-pearl` în spatele Nginx, cu HTTPS (Let’s Encrypt).
- **Backup:** copiază zilnic `data/mountain-pearl.db` și `public/uploads/`.

## 6. Modificări de cod

Dacă schimbi clase Tailwind în `views/`, `public/js/` sau `public/admin/`, rulează din nou:

```bash
npm install        # include și Tailwind (dev)
npm run build      # copiază bibliotecile în public/vendor și compilează public/css/tw.css
```

Structura proiectului:

```
server.js            serverul web, paginile și API-ul public
src/db.js            baza de date și datele inițiale (texte RO/EN, camere, galerie)
src/booking.js       disponibilitate și calcul de preț
src/admin-api.js     API-ul panoului de administrare
src/auth.js          autentificare (bcrypt, sesiuni securizate)
src/i18n.js          textele fixe ale interfeței (RO/EN)
views/               șabloanele HTML (pagina principală, pagini legale, 404)
public/              CSS, JS, imagini, panoul de administrare
```

## 7. Securitate

- Parolele sunt salvate cu bcrypt. Sesiunea folosește un cookie `HttpOnly` + `SameSite=Strict`, valabil 12 ore. La schimbarea parolei se închid toate sesiunile.
- Login-ul e limitat la 10 încercări la 15 minute. Formularele publice au limită de trimiteri și protecție anti-spam (honeypot).
- Se verifică originea pentru toate modificările din admin, iar antetele de securitate (CSP, X-Frame-Options etc.) sunt setate prin Helmet.
- La încărcare se acceptă doar imagini (JPG, PNG, WebP, AVIF; maximum 12 MB), salvate cu nume aleatorii.

## 8. De verificat înainte de lansare

- [ ] Textele **Politică de confidențialitate** și **Termeni și condiții** (Admin → Texte site → Legal) sunt doar ciorne. Verifică-le cu un jurist.
- [ ] Descrierile camerelor au fost scrise pe baza denumirilor. Ajustează-le după realitate.
- [ ] Orele de check-in și check-out (14:00 / 11:00) sunt valori implicite. Modifică-le din Setări.
- [ ] Setează numărul real de camere pentru fiecare tip.
- [ ] Schimbă parola de administrator.
