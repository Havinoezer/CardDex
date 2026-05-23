const express = require('express');
const cors = require('cors');
const cron = require('node-cron'); // für automatische Aufgaben zu bestimmten Zeiten
const path = require('path');
const Fuse = require('fuse.js'); // für unscharfe Suche (findet auch ähnliche Begriffe)

const db = require('./database');

const app = express();

// Middleware: erlaubt Anfragen von anderen Domains, JSON-Daten und statische Dateien
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// alle Karten werden beim Start einmalig geladen und hier zwischengespeichert
let cardCache = [];
let fuse = null;        // Fuse-Instanz für die unscharfe Suche
let cacheReady = false; // wird true sobald der Cache fertig geladen ist

// alle Pokémon-Karten von der API laden und für die Suche vorbereiten
async function loadCardCache() {
  console.log('Loading card cache...');

  // englische und deutsche Karten gleichzeitig laden
  const [enRes, deRes] = await Promise.all([
    fetch('https://api.tcgdex.net/v2/en/cards'),
    fetch('https://api.tcgdex.net/v2/de/cards')
  ]);

  const en = await enRes.json();
  const de = await deRes.json();

  // beide Listen zusammenführen
  const merged = [...en, ...de];

  // Karten auf die wichtigsten Felder reduzieren und Kleinbuchstaben für Suche vorbereiten
  cardCache = merged.map(c => ({
    id: c.id,
    name: c.name || '',
    nameLower: (c.name || '').toLowerCase(),
    set: c.set?.name || '',
    setLower: (c.set?.name || '').toLowerCase(),
    localId: (c.localId || '').toLowerCase(),
    image: c.image || null
  }));

  // Fuse mit den gecachten Karten initialisieren
  fuse = new Fuse(cardCache, {
    keys: ['name', 'set', 'localId'],
    threshold: 0.4,    // wie ungenau die Suche sein darf (0 = exakt, 1 = alles)
    ignoreLocation: true
  });

  cacheReady = true;

  console.log('Cache ready:', cardCache.length);
}

// API-ROUTEN: PORTFOLIO

// alle Portfolio-Karten zurückgeben
app.get('/api/cards', (req, res) => {
  res.json(db.getCards());
});

// neue Karte zum Portfolio hinzufügen
app.post('/api/cards', (req, res) => {
  db.addCard(req.body);
  res.json({ success: true });
});

// Anzahl einer Karte aktualisieren
app.patch('/api/cards/:id/qty', (req, res) => {
  db.updateQty(req.params.id, req.body.qty);
  res.json({ success: true });
});

// Karte aus dem Portfolio löschen
app.delete('/api/cards/:id', (req, res) => {
  db.removeCard(req.params.id);
  res.json({ success: true });
});

// Preisverlauf einer bestimmten Karte holen
app.get('/api/cards/:id/history', (req, res) => {
  res.json(db.getPriceHistory(req.params.id));
});

// API-ROUTEN: WISHLIST

// alle Wishlist-Karten zurückgeben
app.get('/api/wishlist', (req, res) => {
  res.json(db.getWishlist());
});

// Karte zur Wishlist hinzufügen
app.post('/api/wishlist', (req, res) => {
  db.addWishlistCard(req.body);
  res.json({ success: true });
});

// Karte aus der Wishlist löschen
app.delete('/api/wishlist/:id', (req, res) => {
  db.removeWishlistCard(req.params.id);
  res.json({ success: true });
});

// API-ROUTE: SUCHE

app.get('/api/search', async (req, res) => {
  try {
    const query = (req.query.q || '').toLowerCase().trim();
    const page = parseInt(req.query.page || '0');
    const limit = parseInt(req.query.limit || '20');

    if (!query) return res.json({ results: [], hasMore: false });

    let results = [];

    // zuerst direkte Textsuche im Cache
    if (cacheReady) {
      results = cardCache.filter(card =>
        card.nameLower.includes(query) ||
        card.setLower.includes(query) ||
        card.localId.includes(query)
      );
    }

    // falls zu wenig Ergebnisse: zusätzlich unscharfe Suche mit Fuse
    if (results.length < 10 && fuse) {
      const fuzzy = fuse.search(query).map(r => r.item);
      results = [...results, ...fuzzy];
    }

    // doppelte Karten entfernen (können durch Zusammenführen entstehen)
    const unique = Array.from(new Map(results.map(c => [c.id, c])).values());

    // nur den angeforderten Seitenabschnitt zurückgeben
    const start = page * limit;
    const paged = unique.slice(start, start + limit);

    res.json({
      results: paged,
      hasMore: start + limit < unique.length
    });

  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// API-ROUTE: EINZELNE KARTE

// vollständige Kartendaten direkt von der TCG-API holen
app.get('/api/card/:id', async (req, res) => {
  const response = await fetch(
    `https://api.tcgdex.net/v2/en/cards/${req.params.id}`
  );

  res.json(await response.json());
});

// PREISE AKTUALISIEREN

// für alle Portfolio-Karten den aktuellen Preis von der API holen und speichern
async function updatePrices() {
  const cards = db.getCards();

  for (const card of cards) {
    try {
      const res = await fetch(
        `https://api.tcgdex.net/v2/en/cards/${card.id}`
      );

      const data = await res.json();

      // Trendpreis bevorzugen, sonst Durchschnittspreis nehmen
      const price =
        data.pricing?.cardmarket?.trend ||
        data.pricing?.cardmarket?.avg ||
        null;

      if (price) db.addPriceHistory(card.id, price);

    } catch {} // Fehler bei einzelnen Karten überspringen
  }

  console.log('Prices updated');
}

// Preise manuell über die API aktualisieren
app.post('/api/update-prices', async (req, res) => {
  await updatePrices();
  res.json({ success: true });
});

// Preise automatisch jeden Tag um 8 Uhr morgens aktualisieren
cron.schedule('0 8 * * *', updatePrices);

// SERVER STARTEN

async function start() {
  await db.initDB();

  app.listen(3000, () => {
    console.log('Server running on http://localhost:3000');
  });

  // Kartencache im Hintergrund laden (dauert etwas)
  loadCardCache();
}

start();