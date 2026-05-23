// alle Wishlist-Karten werden hier gespeichert
let wishlist = [];
// die Karte die gerade im Detail-Modal offen ist
let detailCard = null;

// Wishlist vom Server laden
async function loadWishlist() {
  const res = await fetch('/api/wishlist');
  wishlist = await res.json();
  renderWishlist();
}

// Karten ins Grid rendern
function renderWishlist() {
  const grid = document.getElementById('wishlistGrid');

  // leerer Zustand wenn keine Karten vorhanden
  if (!wishlist.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">♡</div>
        <div class="empty-title">Keine Wishlist Karten</div>
        <div class="empty-sub">Füge Karten hinzu</div>
      </div>
    `;
    return;
  }

  // für jede Karte eine HTML-Kachel erstellen
  grid.innerHTML = wishlist.map(card => {
    const price = card.current_price || 0;

    return `
      <div class="card" onclick="openDetail('${card.id}')">

        ${card.img_small
          ? `<img class="card-img" src="${card.img_small}">`
          : `<div class="card-img-placeholder">Kein Bild</div>`}

        <div class="card-info">
          <div class="card-name">${card.name}</div>
          <div class="card-set">${card.set_name || ''}</div>

          <div class="card-price-row">
            <div class="card-price">
              ${price ? '€' + Number(price).toFixed(2) : '–'}
            </div>

            <!-- stopPropagation verhindert dass das Detail-Modal sich öffnet beim Löschen -->
            <button class="btn btn-danger"
              onclick="event.stopPropagation(); removeCard('${card.id}')">
              X
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// Karte aus der Wishlist entfernen
async function removeCard(id) {
  await fetch(`/api/wishlist/${id}`, { method: 'DELETE' });
  loadWishlist();
}

// Detail-Modal öffnen und Preisverlauf laden
async function openDetail(id) {
  detailCard = wishlist.find(c => c.id === id);

  // Preisverlauf vom Server holen
  const res = await fetch(`/api/cards/${id}/history`);
  const history = await res.json();

  const current = detailCard.current_price || 0;

  // Trend berechnen basierend auf dem aktuellen Modus (24h / 7d / 30d)
  const view = buildTrendView(history);

  document.getElementById('detailContent').innerHTML = `
    <div class="modal-title">${detailCard.name}</div>

    ${detailCard.img_large
      ? `<img class="detail-img" src="${detailCard.img_large}">`
      : ''}

    <div class="detail-row">
      <span class="detail-label">Aktueller Preis</span>
      <span class="detail-val">€${current.toFixed(2)}</span>
    </div>

    <div class="detail-row">
      <span class="detail-label">Trend</span>
      <span class="detail-val" style="color:${view.color}">
        ${view.text}
      </span>
    </div>

    <div class="detail-row">
      <span class="detail-label">Zeitraum</span>
      <span class="detail-val">
        ${view.rangeLabel}
      </span>
    </div>

    ${buildSparkline(history)}
  `;

  document.getElementById('detailModal').classList.add('open');
}

// aktuell ausgewählter Trend-Zeitraum, Standard ist 7 Tage
let trendMode = '7d';

// Preisveränderung für den gewählten Zeitraum berechnen
function buildTrendView(history) {
  if (!history || history.length < 2) {
    return {
      text: 'Keine Daten',
      color: '#888',
      rangeLabel: '—'
    };
  }

  // neuester Eintrag im Verlauf
  const now = history[history.length - 1].price;
  const nowTime = history[history.length - 1].recorded_at;

  // Anzahl Tage je nach Modus
  let days = 7;
  if (trendMode === '24h') days = 1;
  if (trendMode === '30d') days = 30;

  // Zeitpunkt berechnen bis zu dem zurückgeschaut wird
  const pastTime = nowTime - days * 24 * 60 * 60 * 1000;

  let past = null;

  // den ältesten Eintrag innerhalb des Zeitraums suchen
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].recorded_at <= pastTime) {
      past = history[i].price;
      break;
    }
  }

  if (!past) {
    return {
      text: 'Nicht genug Daten',
      color: '#888',
      rangeLabel: `${days} Tage`
    };
  }

  // prozentuale Veränderung berechnen
  const diff = ((now - past) / past) * 100;

  if (diff > 0) {
    return {
      text: `📈 +${diff.toFixed(1)}%`,
      color: '#16a34a',
      rangeLabel: `${days} Tage`
    };
  } else if (diff < 0) {
    return {
      text: `📉 ${diff.toFixed(1)}%`,
      color: '#e63b3b',
      rangeLabel: `${days} Tage`
    };
  }

  return {
    text: '→ 0%',
    color: '#888',
    rangeLabel: `${days} Tage`
  };
}

// Balkendiagramm für den Preisverlauf + Zeitraum-Buttons bauen
function buildSparkline(history) {
  if (!history || history.length < 2) return '';

  const prices = history.map(h => h.price);
  const max = Math.max(...prices);
  const min = Math.min(...prices);
  const range = max - min || 1; // verhindert Division durch 0

  return `
    <div style="margin-top:12px;">
      <div style="font-size:12px;color:#888;margin-bottom:6px;">
        Verlauf
      </div>

      <div style="display:flex;gap:2px;height:40px;align-items:flex-end;">
        ${prices.map(p => {
          // Balkenhöhe relativ zum Wertebereich berechnen
          const h = ((p - min) / range) * 40;
          return `<div style="flex:1;height:${h}px;background:#ccc;border-radius:2px"></div>`;
        }).join('')}
      </div>

      <!-- Buttons um den Zeitraum zu wechseln -->
      <div style="margin-top:10px;display:flex;gap:6px;">
        <button class="btn" onclick="setTrend('24h')">24h</button>
        <button class="btn" onclick="setTrend('7d')">7d</button>
        <button class="btn" onclick="setTrend('30d')">30d</button>
      </div>
    </div>
  `;
}

// Zeitraum wechseln und Detail neu laden
function setTrend(mode) {
  trendMode = mode;
  if (detailCard) openDetail(detailCard.id);
}

// Modal zum Hinzufügen öffnen und schließen
function openModal() {
  document.getElementById('addModal').classList.add('open');
}

function closeModal() {
  document.getElementById('addModal').classList.remove('open');
}

// Suche: wartet 300ms nach dem letzten Tastendruck
let timeout;

document.getElementById('searchInput').addEventListener('input', e => {
  clearTimeout(timeout);

  const q = e.target.value.trim();

  if (q.length < 2) {
    document.getElementById('searchResults').innerHTML = '';
    return;
  }

  timeout = setTimeout(() => search(q), 300);
});

// Suchergebnisse vom Server holen und anzeigen
async function search(q) {
  const res = await fetch(`/api/search?q=${q}&page=0&limit=20`);
  const data = await res.json();

  document.getElementById('searchResults').innerHTML =
    data.results.map(card => `
      <div class="result-item" onclick="addCard('${card.id}')">
        <img class="result-img" src="${card.image}/low.webp">
        <div>
          <div>${card.name}</div>
          <div style="font-size:12px;color:#888">${card.set?.name || ''}</div>
        </div>
      </div>
    `).join('');
}

// Karte zur Wishlist hinzufügen
async function addCard(id) {
  // vollständige Kartendaten vom Server holen
  const res = await fetch(`/api/card/${id}`);
  const card = await res.json();

  // Karte in der Datenbank speichern
  await fetch('/api/wishlist', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      id: card.id,
      name: card.name,
      set_name: card.set?.name,
      number: card.localId,
      rarity: card.rarity,
      img_small: card.image + '/low.webp',
      img_large: card.image + '/high.webp',
      current_price: card.pricing?.cardmarket?.trend || card.pricing?.cardmarket?.avg
    })
  });

  loadWishlist();
}

// Modal schließen wenn man daneben klickt
document.addEventListener('click', (e) => {
  const addModal = document.getElementById('addModal');
  const detailModal = document.getElementById('detailModal');

  if (addModal && addModal.classList.contains('open')) {
    if (e.target === addModal) {
      addModal.classList.remove('open');
    }
  }

  if (detailModal && detailModal.classList.contains('open')) {
    if (e.target === detailModal) {
      detailModal.classList.remove('open');
    }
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

// beim Laden der Seite direkt die Wishlist holen
loadWishlist();