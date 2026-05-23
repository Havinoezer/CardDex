// alle Karten im Portfolio werden hier gespeichert
let portfolio = [];
// aktuell ausgewählter Filter (all, up, down)
let currentFilter = 'all';
// die ID der Karte die gerade im Detail-Modal offen ist
let detailCardId = null;

// Variablen für die Suche
let searchTimeout = null; // verhindert dass bei jedem Tastendruck sofort gesucht wird
let searchQuery = '';     // der aktuelle Suchbegriff
let searchPage = 0;       // für späteres Laden von mehr Ergebnissen
let searchHasMore = false;
let searchLoading = false; // verhindert dass mehrere Anfragen gleichzeitig laufen

// Portfolio vom Server laden
async function loadPortfolio() {
  try {
    const res = await fetch('/api/cards');
    portfolio = await res.json();

    // danach Karten anzeigen und Statistiken aktualisieren
    renderCards();
    updateStats();
  } catch (e) {
    showToast('Server nicht erreichbar');
  }
}

// Statistiken berechnen und anzeigen
function updateStats() {
  let total = 0;   // Gesamtwert aller Karten
  let rising = 0;  // wie viele Karten im Preis gestiegen sind
  let falling = 0; // wie viele gefallen sind
  let count = 0;   // Gesamtanzahl der Karten

  for (const card of portfolio) {
    const price = card.current_price || 0;
    const prev = card.prev_price || 0;
    const qty = card.qty || 1;

    total += price * qty;
    count += qty;

    // nur vergleichen wenn ein Vorpreis vorhanden ist
    if (prev > 0) {
      if (price > prev) rising++;
      else if (price < prev) falling++;
    }
  }

  // Werte in die HTML-Elemente schreiben
  document.getElementById('totalValue').textContent = '€' + total.toFixed(2);
  document.getElementById('totalCards').textContent = count;
  document.getElementById('risingCount').textContent = rising;
  document.getElementById('fallingCount').textContent = falling;

  // Gesamtveränderung berechnen (aktueller Preis minus Vorpreis, für alle Karten)
  const change = portfolio.reduce((acc, c) => {
    const curr = c.current_price || 0;
    const prev = c.prev_price || 0;
    return acc + (curr - prev) * (c.qty || 1);
  }, 0);

  const el = document.getElementById('totalChange');

  // je nach Richtung grün, rot oder grau anzeigen
  if (change > 0) {
    el.textContent = '+€' + change.toFixed(2) + ' heute';
    el.style.color = '#16a34a';
  } else if (change < 0) {
    el.textContent = '€' + change.toFixed(2) + ' heute';
    el.style.color = '#e63b3b';
  } else {
    el.textContent = 'Keine Änderung heute';
    el.style.color = '#888';
  }
}

// Karten ins Grid rendern
function renderCards() {
  const grid = document.getElementById('cardsGrid');

  let filtered = portfolio;

  // Filter anwenden falls nicht "Alle" ausgewählt
  if (currentFilter === 'up') {
    filtered = portfolio.filter(c => c.prev_price > 0 && c.current_price > c.prev_price);
  } else if (currentFilter === 'down') {
    filtered = portfolio.filter(c => c.prev_price > 0 && c.current_price < c.prev_price);
  }

  // leerer Zustand wenn keine Karten vorhanden
  if (!filtered.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⟁</div>
        <div class="empty-title">Keine Karten</div>
      </div>`;
    return;
  }

  // für jede Karte eine HTML-Kachel erstellen
  grid.innerHTML = filtered.map(card => {
    const price = card.current_price || 0;
    const prev = card.prev_price || 0;

    let trendText = '–';
    let trendClass = 'trend-neutral';

    // Preisveränderung in Prozent berechnen
    if (prev > 0) {
      const diff = ((price - prev) / prev) * 100;

      if (diff > 0) {
        trendText = '+' + diff.toFixed(1) + '%';
        trendClass = 'trend-up';
      } else if (diff < 0) {
        trendText = diff.toFixed(1) + '%';
        trendClass = 'trend-down';
      } else {
        trendText = '0%';
      }
    }

    return `
      <div class="card-wrapper">
        <div class="card" data-id="${card.id}">
          ${card.img_small
            ? `<img class="card-img" src="${card.img_small}">`
            : `<div class="card-img-placeholder">Kein Bild</div>`}

          ${(card.qty || 1) > 1 ? `<div class="card-qty">×${card.qty}</div>` : ''}

          <div class="card-info">
            <div class="card-name">${card.name}</div>
            <div class="card-set">${card.set_name || ''}</div>

            <div class="card-price-row">
              <div class="card-price">${price ? '€' + price.toFixed(2) : '–'}</div>
              <div class="trend ${trendClass}">${trendText}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Klick auf Karte öffnet das Detail-Modal
  grid.querySelectorAll('.card').forEach(el => {
    el.onclick = () => {
      const card = portfolio.find(c => c.id === el.dataset.id);
      if (card) openDetail(card);
    };
  });
}

// Detail-Modal öffnen und Preisverlauf laden
async function openDetail(card) {
  detailCardId = card.id;

  // Preisverlauf vom Server holen
  const res = await fetch(`/api/cards/${card.id}/history`);
  const history = await res.json();

  // Modal-Inhalt befüllen
  document.getElementById('detailContent').innerHTML = `
    <div class="modal-title">${card.name}</div>

    ${card.img_large ? `<img class="detail-img" src="${card.img_large}">` : ''}

    <div class="detail-row">
      <span class="detail-label">Preis</span>
      <span class="detail-val">€${(card.current_price || 0).toFixed(2)}</span>
    </div>

    <div class="detail-row">
      <span class="detail-label">Anzahl</span>
      <div class="qty-control">
        <button class="qty-btn" onclick="changeQty('${card.id}', -1)">−</button>
        <span>${card.qty || 1}</span>
        <button class="qty-btn" onclick="changeQty('${card.id}', 1)">+</button>
      </div>
    </div>

    ${buildSparkline(history)}
  `;

  document.getElementById('detailModal').classList.add('open');
}

// kleines Balkendiagramm für den Preisverlauf bauen
function buildSparkline(history) {
  if (!history || history.length < 2) return '';

  const prices = history.map(h => h.price);
  const max = Math.max(...prices);
  const min = Math.min(...prices);
  const range = max - min || 1; // verhindert Division durch 0

  return `
    <div style="margin-top:12px;">
      <div style="font-size:12px;color:#888;margin-bottom:6px;">Verlauf</div>
      <div style="display:flex;gap:2px;height:40px;align-items:flex-end;">
        ${prices.map(p => {
          // Balkenhöhe relativ zum Wertebereich berechnen
          const h = ((p - min) / range) * 40;
          return `<div style="flex:1;height:${h}px;background:#ccc;border-radius:2px"></div>`;
        }).join('')}
      </div>
    </div>
  `;
}

// Anzahl einer Karte ändern und speichern
async function changeQty(id, delta) {
  const card = portfolio.find(c => c.id === id);
  if (!card) return;

  // minimum 1, nicht unter 0
  const qty = Math.max(1, (card.qty || 1) + delta);

  await fetch(`/api/cards/${id}/qty`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qty })
  });

  // Portfolio neu laden und Detail-Modal aktualisieren
  await loadPortfolio();

  const updated = portfolio.find(c => c.id === id);
  if (updated) openDetail(updated);
}

// Suche: wartet 300ms nach dem letzten Tastendruck bevor sie startet
document.getElementById('searchInput').addEventListener('input', e => {
  clearTimeout(searchTimeout);

  const q = e.target.value.trim();

  if (q.length < 2) {
    document.getElementById('searchResults').innerHTML = '';
    return;
  }

  searchTimeout = setTimeout(() => {
    searchQuery = q;
    searchPage = 0;
    searchCards(true);
  }, 300);
});

// Suchergebnisse vom Server holen und anzeigen
async function searchCards(reset = false) {
  if (searchLoading) return;

  searchLoading = true;

  const res = await fetch(
    `/api/search?q=${encodeURIComponent(searchQuery)}&page=${searchPage}&limit=200`
  );

  const data = await res.json();

  const container = document.getElementById('searchResults');

  // bei neuer Suche alten Inhalt leeren
  if (reset) container.innerHTML = '';

  container.innerHTML += data.results.map(card => {
    const img = card.image ? card.image + '/low.webp' : '';

    return `
      <div class="result-item" onclick="addCard('${card.id}')">
        ${img ? `<img class="result-img" src="${img}">` : `<div class="result-img"></div>`}
        <div>
          <div>${card.name}</div>
          <div style="font-size:12px;color:#888">${card.set?.name || ''}</div>
        </div>
      </div>
    `;
  }).join('');

  searchPage++;
  searchLoading = false;
}

// Karte zum Portfolio hinzufügen
async function addCard(id) {
  // vollständige Kartendaten vom Server holen
  const res = await fetch(`/api/card/${id}`);
  const card = await res.json();

  // Karte in der Datenbank speichern
  await fetch('/api/cards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: card.id,
      name: card.name,
      set_name: card.set?.name,
      number: card.localId,
      rarity: card.rarity,
      type: card.types?.[0],
      img_small: card.image + '/low.webp',
      img_large: card.image + '/high.webp',
      price: card.pricing?.cardmarket?.trend || card.pricing?.cardmarket?.avg
    })
  });

  await loadPortfolio();
}

// Modal zum Hinzufügen öffnen und schließen
document.getElementById('addBtn').onclick = () => {
  document.getElementById('addModal').classList.add('open');
};

document.getElementById('cancelBtn').onclick = () => {
  document.getElementById('addModal').classList.remove('open');
};

// Detail-Modal schließen
document.getElementById('detailCloseBtn').onclick = () => {
  document.getElementById('detailModal').classList.remove('open');
};

// Karte aus dem Portfolio entfernen
document.getElementById('detailRemoveBtn').onclick = async () => {
  await fetch(`/api/cards/${detailCardId}`, { method: 'DELETE' });
  document.getElementById('detailModal').classList.remove('open');
  await loadPortfolio();
};

// Filter-Buttons: aktiven Zustand setzen und Karten neu rendern
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderCards();
  };
});

// Preise manuell aktualisieren
document.getElementById('refreshBtn').onclick = async () => {
  await fetch('/api/update-prices', { method: 'POST' });
  await loadPortfolio();
};

// Modal schließen wenn man daneben klickt
document.addEventListener('click', (e) => {
  const addModal = document.getElementById('addModal');
  const detailModal = document.getElementById('detailModal');

  if (addModal && addModal.classList.contains('open')) {
    if (e.target === addModal) addModal.classList.remove('open');
  }

  if (detailModal && detailModal.classList.contains('open')) {
    if (e.target === detailModal) detailModal.classList.remove('open');
  }
});

// Modal schließen mit Escape-Taste
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal.open').forEach(m => {
      m.classList.remove('open');
    });
  }
});

// kurze Benachrichtigung unten rechts anzeigen
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

// beim Laden der Seite direkt das Portfolio holen
loadPortfolio();