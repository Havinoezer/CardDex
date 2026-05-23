const path = require('path');
const fs = require('fs');

// Datenbank- und SQL-Objekt werden hier gespeichert
let db;
let SQL;

// Datenbank initialisieren und Tabellen erstellen falls sie noch nicht existieren
async function initDB() {
  const initSqlJs = require('sql.js');
  SQL = await initSqlJs();

  const dbPath = path.join(__dirname, 'portfolio.db');

  // falls eine gespeicherte Datenbank existiert, diese laden — sonst neu erstellen
  if (fs.existsSync(dbPath)) {
    db = new SQL.Database(fs.readFileSync(dbPath));
  } else {
    db = new SQL.Database();
  }

  // Tabelle für Portfolio-Karten
  db.run(`CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, set_name TEXT,
    number TEXT, rarity TEXT, type TEXT,
    img_small TEXT, img_large TEXT, qty INTEGER DEFAULT 1, added_at INTEGER
  )`);

  // Tabelle für den Preisverlauf jeder Karte
  db.run(`CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id TEXT NOT NULL, price REAL NOT NULL, recorded_at INTEGER NOT NULL
  )`);

  // Tabelle für die Wishlist
  db.run(`CREATE TABLE IF NOT EXISTS wishlist (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, set_name TEXT,
    number TEXT, rarity TEXT, img_small TEXT, img_large TEXT,
    threshold REAL, current_price REAL, added_at INTEGER
  )`);

  // Tabelle für Preisalarme
  db.run(`CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_name TEXT, price REAL, threshold REAL, triggered_at INTEGER
  )`);

  saveDB();
}

// Datenbank als Datei auf der Festplatte speichern
function saveDB() {
  fs.writeFileSync(
    path.join(__dirname, 'portfolio.db'),
    Buffer.from(db.export())
  );
}

// PORTFOLIO KARTEN

// alle Karten aus dem Portfolio holen, inkl. aktuellem und vorherigem Preis
function getCards() {
  const result = db.exec(`
    SELECT c.*,
      (SELECT price FROM price_history WHERE card_id = c.id ORDER BY recorded_at DESC LIMIT 1) as current_price,
      (SELECT price FROM price_history WHERE card_id = c.id ORDER BY recorded_at DESC LIMIT 1 OFFSET 1) as prev_price
    FROM cards c ORDER BY c.added_at DESC
  `);

  if (!result.length) return [];

  const cols = result[0].columns;

  // Ergebnis in normale JavaScript-Objekte umwandeln
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

// Karte zum Portfolio hinzufügen und ersten Preis speichern
function addCard(card) {
  db.run(`INSERT OR REPLACE INTO cards (
    id, name, set_name, number, rarity, type,
    img_small, img_large, qty, added_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    card.id,
    card.name,
    card.set_name,
    card.number,
    card.rarity,
    card.type,
    card.img_small,
    card.img_large,
    card.qty || 1,
    Date.now()
  ]);

  // ersten Preis in den Verlauf eintragen falls vorhanden
  if (card.price) {
    db.run(`INSERT INTO price_history (card_id, price, recorded_at)
      VALUES (?, ?, ?)`,
      [card.id, card.price, Date.now()]
    );
  }

  saveDB();
}

// Anzahl einer Karte aktualisieren
function updateQty(id, qty) {
  db.run(`UPDATE cards SET qty = ? WHERE id = ?`, [qty, id]);
  saveDB();
}

// Karte und ihren kompletten Preisverlauf löschen
function removeCard(id) {
  db.run(`DELETE FROM cards WHERE id = ?`, [id]);
  db.run(`DELETE FROM price_history WHERE card_id = ?`, [id]);
  saveDB();
}

// neuen Preis in den Verlauf einer Karte eintragen
function addPriceHistory(cardId, price) {
  db.run(`INSERT INTO price_history (card_id, price, recorded_at)
    VALUES (?, ?, ?)`,
    [cardId, price, Date.now()]
  );
  saveDB();
}

// kompletten Preisverlauf einer Karte holen (ältestes zuerst)
function getPriceHistory(cardId) {
  const result = db.exec(
    `SELECT price, recorded_at FROM price_history
     WHERE card_id = ? ORDER BY recorded_at ASC`,
    [cardId]
  );

  if (!result.length) return [];

  return result[0].values.map(row => ({
    price: row[0],
    recorded_at: row[1]
  }));
}

// WISHLIST

// alle Wishlist-Karten holen
function getWishlist() {
  const result = db.exec(`SELECT * FROM wishlist ORDER BY added_at DESC`);

  if (!result.length) return [];

  const cols = result[0].columns;

  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

// Karte zur Wishlist hinzufügen
function addWishlistCard(card) {
  db.run(`INSERT OR REPLACE INTO wishlist (
    id, name, set_name, number, rarity,
    img_small, img_large, threshold, current_price, added_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    card.id,
    card.name,
    card.set_name,
    card.number,
    card.rarity,
    card.img_small,
    card.img_large,
    card.threshold || null,
    card.current_price || null,
    Date.now()
  ]);

  saveDB();
}

// Karte aus der Wishlist entfernen
function removeWishlistCard(id) {
  db.run(`DELETE FROM wishlist WHERE id = ?`, [id]);
  saveDB();
}

// die folgenden Funktionen waren für eine geplante Benachrichtigungsfunktion gedacht
// (Alarm wenn eine Karte einen bestimmten Preis erreicht) — noch nicht vollständig umgesetzt

// Preisalarm-Schwelle für eine Wishlist-Karte setzen
function updateWishlistThreshold(id, threshold) {
  db.run(`UPDATE wishlist SET threshold = ? WHERE id = ?`, [threshold, id]);
  saveDB();
}

// aktuellen Preis einer Wishlist-Karte aktualisieren
function updateWishlistPrice(id, price) {
  db.run(`UPDATE wishlist SET current_price = ? WHERE id = ?`, [price, id]);
  saveDB();
}

// ALERTS

// mehrere Preisalarme auf einmal speichern
function addAlerts(alerts) {
  for (const a of alerts) {
    db.run(`INSERT INTO alerts (card_name, price, threshold, triggered_at)
      VALUES (?, ?, ?, ?)`,
      [a.name, a.price, a.threshold, Date.now()]
    );
  }
  saveDB();
}

// die letzten 50 Alarme holen
function getAlerts() {
  const result = db.exec(`SELECT * FROM alerts ORDER BY triggered_at DESC LIMIT 50`);

  if (!result.length) return [];

  const cols = result[0].columns;

  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((col, i) => obj[col] = row[i]);
    return obj;
  });
}

// alle Alarme löschen
function clearAlerts() {
  db.run(`DELETE FROM alerts`);
  saveDB();
}

// alle Funktionen exportieren damit server.js sie nutzen kann
module.exports = {
  initDB,
  getCards,
  addCard,
  updateQty,
  removeCard,
  addPriceHistory,
  getPriceHistory,
  getWishlist,
  addWishlistCard,
  removeWishlistCard,
  updateWishlistThreshold,
  updateWishlistPrice,
  addAlerts,
  getAlerts,
  clearAlerts
};