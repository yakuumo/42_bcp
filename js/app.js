/* ==========================================================================
   42e Bataillon de Chasseurs à Pied (1914–1917) — Logique interactive
   ========================================================================== */

(function () {
  "use strict";

  const STATE = {
    config: null,
    campagnes: [],
    cartes: null,
    composition: null,
    citations: null,
    glossaire: [],
    indexAll: [],
    indexFiltered: [],
    currentPage: 1,
    perPage: 50,
    activeMapId: "global",
    secondaryMapActive: false,
    map: null,
    mapLayerGroup: null,
    mapMarkers: [],
    modalPerson: null
  };

  /* ---------- Utilitaires ---------- */

  function normalize(str) {
    return (str || "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function escapeHtml(str) {
    return (str || "")
      .toString()
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateFr(iso) {
    if (!iso || iso.length < 10) return iso || "—";
    const months = ["janv.", "fév.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const [y, m, d] = iso.split("-");
    const mi = parseInt(m, 10) - 1;
    const di = parseInt(d, 10);
    if (isNaN(mi) || mi < 0 || mi > 11) return iso;
    return `${di === 1 ? "1er" : di} ${months[mi]} ${y}`;
  }

  function statusClass(statut) {
    switch (statut) {
      case "Tué": return "status-tue";
      case "Blessé": return "status-blesse";
      case "Disparu": return "status-disparu";
      case "Intoxiqué": return "status-intoxique";
      case "Évacué malade": return "status-malade";
      case "Cité / Décoré": return "status-cite";
      default: return "status-promu";
    }
  }

  function formatVueLabel(imageName, vueNum) {
    if (vueNum) return `Vue ${vueNum}`;
    const m = (imageName || "").match(/image_0*(\d+)/i);
    return m ? `Vue ${parseInt(m[1], 10)}` : (imageName || "JMO");
  }

  function mdhJmoUrl() {
    return (STATE.config && STATE.config.liens_officiels && STATE.config.liens_officiels.mdh_jmo)
      || "https://www.memoiredeshommes.defense.gouv.fr/conflits-et-operations-2/premiere-guerre-mondiale/journaux-des-unites-engagees-dans-la-premiere-guerre-mondiale/recherche-dans-les-jmo-de-larmee-de-terre";
  }

  function mdhMpfUrl() {
    return (STATE.config && STATE.config.liens_officiels && STATE.config.liens_officiels.mdh_mpf)
      || "https://www.memoiredeshommes.defense.gouv.fr/conflits-et-operations-2/premiere-guerre-mondiale/morts-pour-la-france-de-la-premiere-guerre-mondiale";
  }

  function geneanetSearchUrl(nom) {
    const base = (STATE.config && STATE.config.liens_officiels && STATE.config.liens_officiels.geneanet_recherche_base)
      || "https://www.geneanet.org/fonds/individus/?go=1&nom=";
    return base + encodeURIComponent(nom || "");
  }

  /* ---------- Chargement initial ---------- */

  async function loadAllData() {
    const urls = [
      "data/config.json",
      "data/campagnes.json",
      "data/cartes.json",
      "data/composition.json",
      "data/citations_dossiers.json",
      "data/glossaire.json",
      "data/index_noms.json",
      "data/liens_genealogie.json"
    ];

    const responses = await Promise.all(
      urls.map(u => fetch(u).then(r => {
        if (!r.ok) throw new Error(`Impossible de charger ${u} (${r.status})`);
        return r.json();
      }))
    );

    const [config, campagnesData, cartes, composition, citations, glossaire, indexNoms, liensPerso] = responses;

    STATE.config = config;
    STATE.campagnes = campagnesData.campagnes || [];
    STATE.cartes = cartes;
    STATE.composition = composition;
    STATE.citations = citations;
    STATE.glossaire = glossaire;

    // Fusion des liens généalogiques personnalisés (data/liens_genealogie.json)
    const customMap = (liensPerso && liensPerso.liens) ? liensPerso.liens : {};
    STATE.indexAll = indexNoms.map(entry => {
      const custom = customMap[entry.id];
      if (!custom) return entry;
      return {
        ...entry,
        geneanet_url: custom.geneanet_url || entry.geneanet_url || "",
        mdh_url: custom.mdh_url || entry.mdh_url || "",
        fiche_matricule_url: custom.fiche_matricule_url || entry.fiche_matricule_url || "",
        notes: custom.notes || entry.notes || ""
      };
    });

    STATE.indexFiltered = [...STATE.indexAll];
  }

  /* ---------- Navigation & Hero ---------- */

  function initNavigation() {
    const toggle = document.getElementById("nav-toggle");
    const nav = document.getElementById("main-nav");
    if (toggle && nav) {
      toggle.addEventListener("click", () => {
        const isOpen = nav.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(isOpen));
      });
      nav.querySelectorAll("a").forEach(a => {
        a.addEventListener("click", () => {
          nav.classList.remove("open");
          toggle.setAttribute("aria-expanded", "false");
        });
      });
    }

    const heroLink = document.getElementById("hero-mdh-link");
    if (heroLink) heroLink.href = mdhJmoUrl();

    const metricEl = document.getElementById("metric-index-count");
    if (metricEl) {
      metricEl.innerHTML = `${STATE.indexAll.length.toLocaleString("fr-FR")} <span>entrées indexées</span>`;
    }

    const heroForm = document.getElementById("hero-search-form");
    const heroInput = document.getElementById("hero-search-input");
    if (heroForm && heroInput) {
      heroForm.addEventListener("submit", e => {
        e.preventDefault();
        const q = heroInput.value.trim();
        const idxSearch = document.getElementById("idx-search");
        if (idxSearch) {
          idxSearch.value = q;
          applyIndexFilters();
        }
        document.getElementById("index-nominatif").scrollIntoView({ behavior: "smooth" });
      });
    }
  }

  /* ---------- Cartographie Leaflet ---------- */

  function markerColor(type) {
    switch (type) {
      case "combat": return "#a82929";
      case "tranchee": return "#b88b2e";
      case "cantonnement":
      case "repos": return "#266047";
      case "debarquement":
      case "mobilisation": return "#1e4b7a";
      default: return "#4a5562";
    }
  }

  function createCustomIcon(type, numberLabel) {
    const color = markerColor(type);
    const label = numberLabel ? String(numberLabel) : "";
    return L.divIcon({
      className: "bcp-map-marker",
      html: `<div style="
        width:${numberLabel ? 26 : 16}px;
        height:${numberLabel ? 26 : 16}px;
        border-radius:50%;
        background:${color};
        border:2px solid #fdfcf9;
        box-shadow:0 2px 6px rgba(0,0,0,0.35);
        color:#fdfcf9;
        font-family:'Source Sans 3',sans-serif;
        font-size:11px;
        font-weight:700;
        display:flex;
        align-items:center;
        justify-content:center;
      ">${label}</div>`,
      iconSize: numberLabel ? [26, 26] : [16, 16],
      iconAnchor: numberLabel ? [13, 13] : [8, 8],
      popupAnchor: [0, -10]
    });
  }

  function initMap() {
    if (typeof L === "undefined" || !STATE.cartes) return;

    const planIgn = L.tileLayer(
      "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
      {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.ign.fr/">IGN — Géoplateforme</a>'
      }
    );

    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    });

    const topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      maxZoom: 16,
      attribution: '&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | <a href="https://opentopomap.org">OpenTopoMap</a>'
    });

    const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 17,
      attribution: "Tiles &copy; Esri"
    });

    STATE.map = L.map("leaflet-map", {
      center: STATE.cartes.parcours_global.centre,
      zoom: STATE.cartes.parcours_global.zoom,
      layers: [planIgn],
      scrollWheelZoom: false
    });

    L.control.layers(
      {
        "Plan IGN (France)": planIgn,
        "OpenStreetMap": osm,
        "Relief topographique": topo,
        "Vue satellite": satellite
      },
      null,
      { position: "topright" }
    ).addTo(STATE.map);

    STATE.mapLayerGroup = L.layerGroup().addTo(STATE.map);

    // Onglets de cartes
    const tabsEl = document.getElementById("map-tabs");
    const tabs = [{ id: "global", label: "Parcours général (1914–1917)" }].concat(
      STATE.cartes.batailles.map((b, idx) => ({
        id: b.id,
        label: `${idx + 1}. ${b.titre.replace(/^\d+\.\s*/, "").split("(")[0].trim()}`
      }))
    );

    tabsEl.innerHTML = tabs.map(t =>
      `<button type="button" role="tab" class="map-tab${t.id === "global" ? " active" : ""}" data-map-id="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
    ).join("");

    tabsEl.addEventListener("click", e => {
      const btn = e.target.closest(".map-tab");
      if (!btn) return;
      selectMapView(btn.dataset.mapId);
    });

    document.getElementById("map-reset-btn").addEventListener("click", () => {
      selectMapView(STATE.activeMapId);
    });

    document.getElementById("map-secondary-toggle").addEventListener("click", () => {
      const b = STATE.cartes.batailles.find(x => x.id === STATE.activeMapId);
      if (!b || !b.volet_secondaire) return;
      STATE.secondaryMapActive = !STATE.secondaryMapActive;
      const target = STATE.secondaryMapActive ? b.volet_secondaire : b;
      STATE.map.setView(target.centre, target.zoom, { animate: true });
      const btn = document.getElementById("map-secondary-toggle");
      btn.textContent = STATE.secondaryMapActive ? "Voir la Haute-Alsace" : "Zoom Chemin des Dames";
    });

    selectMapView("global");
  }

  function selectMapView(mapId) {
    STATE.activeMapId = mapId;
    STATE.secondaryMapActive = false;
    STATE.mapLayerGroup.clearLayers();
    STATE.mapMarkers = [];

    document.querySelectorAll(".map-tab").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.mapId === mapId);
    });

    const titleEl = document.getElementById("map-current-title");
    const subEl = document.getElementById("map-current-subtitle");
    const sideTitle = document.getElementById("sidebar-title");
    const sideCount = document.getElementById("sidebar-count");
    const sideList = document.getElementById("waypoint-list");
    const secBtn = document.getElementById("map-secondary-toggle");

    if (mapId === "global") {
      const g = STATE.cartes.parcours_global;
      titleEl.textContent = "Parcours général du 42e BCP (août 1914 – décembre 1917)";
      subEl.textContent = "De la mobilisation à Troyes jusqu'aux tranchées de Haute-Alsace — cliquez sur une étape pour zoomer";
      secBtn.classList.add("hidden");

      g.trajets.forEach(tr => {
        const isRailOrAuto = tr.mode === "rail" || tr.mode === "auto";
        L.polyline([tr.de, tr.vers], {
          color: isRailOrAuto ? "#1e4b7a" : "#7a520c",
          weight: isRailOrAuto ? 2.5 : 2.5,
          dashArray: isRailOrAuto ? "7, 7" : null,
          opacity: 0.8
        })
          .bindTooltip(escapeHtml(tr.label), { sticky: true })
          .addTo(STATE.mapLayerGroup);
      });

      g.etapes.forEach((et, i) => {
        const m = L.marker(et.coords, { icon: createCustomIcon(et.type, et.ordre) })
          .bindPopup(`
            <strong>${et.ordre}. ${escapeHtml(et.lieu)}</strong><br/>
            <span style="color:#4a5562;font-size:12px;">${escapeHtml(et.date)}</span><br/>
            <p style="margin:6px 0 6px;font-size:13px;">${escapeHtml(et.resume)}</p>
            <button type="button" class="btn btn-small btn-outline" onclick="window.__openBattleMap('${escapeHtml(et.campagne_id)}')">Zoomer sur la bataille →</button>
          `)
          .addTo(STATE.mapLayerGroup);
        STATE.mapMarkers.push({ marker: m, coords: et.coords, zoom: 11 });
      });

      STATE.map.setView(g.centre, g.zoom, { animate: true });

      sideTitle.textContent = "12 grandes étapes (1914–1917)";
      sideCount.textContent = `${g.etapes.length} étapes`;
      sideList.innerHTML = g.etapes.map((et, i) => `
        <li class="waypoint-item" data-wp-index="${i}">
          <div class="waypoint-top">
            <span class="waypoint-name">${et.ordre}. ${escapeHtml(et.lieu)}</span>
            <span class="waypoint-date">${escapeHtml(et.date)}</span>
          </div>
          <p class="waypoint-desc">${escapeHtml(et.resume)}</p>
        </li>
      `).join("");
    } else {
      const b = STATE.cartes.batailles.find(x => x.id === mapId);
      if (!b) return;

      titleEl.textContent = b.titre;
      subEl.textContent = b.sous_titre;

      if (b.volet_secondaire) {
        secBtn.classList.remove("hidden");
        secBtn.textContent = "Zoom Chemin des Dames";
      } else {
        secBtn.classList.add("hidden");
      }

      (b.lignes || []).forEach(ln => {
        L.polyline(ln.points, {
          color: ln.style === "combat" ? "#a82929" : "#1e4b7a",
          weight: ln.style === "combat" ? 3 : 2.5,
          dashArray: ln.style === "combat" ? null : "6, 6",
          opacity: 0.85
        })
          .bindTooltip(escapeHtml(ln.label), { sticky: true })
          .addTo(STATE.mapLayerGroup);
      });

      b.points.forEach((pt, i) => {
        const m = L.marker(pt.coords, { icon: createCustomIcon(pt.type, i + 1) })
          .bindPopup(`
            <strong>${escapeHtml(pt.nom)}</strong><br/>
            <span style="color:#4a5562;font-size:12px;">${escapeHtml(pt.date)}</span><br/>
            <p style="margin:6px 0 0;font-size:13px;">${escapeHtml(pt.desc)}</p>
          `)
          .addTo(STATE.mapLayerGroup);
        STATE.mapMarkers.push({ marker: m, coords: pt.coords, zoom: 13 });
      });

      STATE.map.setView(b.centre, b.zoom, { animate: true });

      sideTitle.textContent = "Repères tactiques & cantonnements";
      sideCount.textContent = `${b.points.length} lieux`;
      sideList.innerHTML = b.points.map((pt, i) => `
        <li class="waypoint-item" data-wp-index="${i}">
          <div class="waypoint-top">
            <span class="waypoint-name">${i + 1}. ${escapeHtml(pt.nom)}</span>
            <span class="waypoint-date">${escapeHtml(pt.date)}</span>
          </div>
          <p class="waypoint-desc">${escapeHtml(pt.desc)}</p>
        </li>
      `).join("");
    }

    sideList.querySelectorAll(".waypoint-item").forEach(li => {
      li.addEventListener("click", () => {
        const idx = parseInt(li.dataset.wpIndex, 10);
        const item = STATE.mapMarkers[idx];
        if (!item) return;
        sideList.querySelectorAll(".waypoint-item").forEach(el => el.classList.remove("active"));
        li.classList.add("active");
        STATE.map.setView(item.coords, Math.max(STATE.map.getZoom(), item.zoom), { animate: true });
        item.marker.openPopup();
      });
    });
  }

  window.__openBattleMap = function (campagneId) {
    selectMapView(campagneId);
    document.getElementById("cartographie").scrollIntoView({ behavior: "smooth" });
  };

  /* ---------- Parcours & Campagnes ---------- */

  function renderCampaigns(yearFilter = "all") {
    const container = document.getElementById("campaign-list");
    const list = yearFilter === "all"
      ? STATE.campagnes
      : STATE.campagnes.filter(c => c.annee.includes(yearFilter));

    container.innerHTML = list.map(c => `
      <article class="campaign-card">
        <div class="campaign-head">
          <div>
            <div class="campaign-meta">
              <span class="campaign-period">${escapeHtml(c.periode)}</span>
              <span>·</span>
              <span>${escapeHtml(c.region)}</span>
              <span>·</span>
              <a href="${escapeHtml(mdhJmoUrl())}" target="_blank" rel="noopener noreferrer">JMO (${escapeHtml(c.vues)}) ↗</a>
            </div>
            <h3>${c.ordre}. ${escapeHtml(c.titre)}</h3>
          </div>
          <button type="button" class="btn btn-small btn-outline" data-goto-map="${escapeHtml(c.id)}">Voir la carte détaillée</button>
        </div>
        <p class="campaign-resume">${escapeHtml(c.resume)}</p>
        <ul class="campaign-facts">
          ${c.faits_cles.map(f => `<li>${escapeHtml(f)}</li>`).join("")}
        </ul>
        <div class="campaign-foot">
          <div class="campaign-highlight">
            <strong>Temps fort : ${escapeHtml(c.bataille_phare.titre)}</strong> — ${escapeHtml(c.bataille_phare.pertes_estimees)}.
            <span>Unités voisines : ${escapeHtml(c.bataille_phare.unites_voisines)}.</span>
          </div>
        </div>
      </article>
    `).join("");

    container.querySelectorAll("[data-goto-map]").forEach(btn => {
      btn.addEventListener("click", () => window.__openBattleMap(btn.dataset.gotoMap));
    });
  }

  function initCampaignFilters() {
    const group = document.getElementById("campaign-year-filters");
    group.addEventListener("click", e => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      group.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderCampaigns(btn.dataset.year);
    });
    renderCampaigns("all");
  }

  /* ---------- Composition & Unités ---------- */

  function renderComposition() {
    const comp = STATE.composition;
    if (!comp) return;

    const mob = comp.mobilisation;
    document.getElementById("panel-mobilisation").innerHTML = `
      <h3>Mobilisation à ${escapeHtml(mob.lieu)}</h3>
      <p><strong>${escapeHtml(mob.date)}</strong> — ${escapeHtml(mob.filiation)}</p>
      <p>${escapeHtml(mob.classes)}</p>
      <ul class="kv-list">
        <li><span>Officiers</span><strong>${mob.effectif_initial.officiers}</strong></li>
        <li><span>Hommes de troupe (dont ${mob.effectif_initial.dont_sous_officiers} sous-officiers)</span><strong>${mob.effectif_initial.hommes_troupe.toLocaleString("fr-FR")}</strong></li>
        <li><span>Chevaux (${escapeHtml(mob.effectif_initial.chevaux_detail)})</span><strong>${mob.effectif_initial.chevaux}</strong></li>
        ${mob.repartition_initiale.map(r => `<li><span>${escapeHtml(r.unite)}</span><strong>${escapeHtml(r.effectif)}</strong></li>`).join("")}
      </ul>
    `;

    document.getElementById("panel-rattachements").innerHTML = `
      <h3>Rattachements organiques</h3>
      ${comp.rattachements.map(r => `
        <div class="rattachement-item">
          <div class="rattachement-label">${escapeHtml(r.echelon)}</div>
          <div class="rattachement-title">${escapeHtml(r.unite)}</div>
          <p>${escapeHtml(r.details)}</p>
        </div>
      `).join("")}
    `;

    document.querySelector("#initial-officers-table tbody").innerHTML = comp.encadrement_initial.map(row => `
      <tr>
        <td><strong>${escapeHtml(row.unite)}</strong></td>
        <td>${escapeHtml(row.cadres)}</td>
      </tr>
    `).join("");

    document.getElementById("commanders-timeline").innerHTML = comp.chefs_de_bataillon.map(c => `
      <article class="commander-card">
        <div class="commander-period">${escapeHtml(c.periode)}</div>
        <h4>${escapeHtml(c.nom)}</h4>
        <p>${escapeHtml(c.notes)}</p>
      </article>
    `).join("");

    document.getElementById("reorg-grid").innerHTML = comp.evolutions_organiques.map(ev => `
      <article class="reorg-item">
        <div class="reorg-date">${escapeHtml(ev.date)} · ${escapeHtml(formatVueLabel(ev.vue))}</div>
        <h4>${escapeHtml(ev.titre)}</h4>
        <p>${escapeHtml(ev.detail)}</p>
      </article>
    `).join("");

    document.getElementById("units-grid").innerHTML = comp.unites_equilibrees.map(u => `
      <article class="unit-card">
        <div class="unit-head">
          <h4>${escapeHtml(u.nom)}</h4>
          <span class="unit-status">${escapeHtml(u.statut)}</span>
        </div>
        <p><strong>Encadrement principal :</strong> ${escapeHtml(u.commandants)}</p>
        <p>${escapeHtml(u.faits_marquants)}</p>
      </article>
    `).join("");
  }

  /* ---------- Index Nominatif ---------- */

  function applyIndexFilters() {
    const q = normalize(document.getElementById("idx-search").value);
    const statut = document.getElementById("idx-statut").value;
    const cie = document.getElementById("idx-compagnie").value;
    const annee = document.getElementById("idx-annee").value;

    STATE.indexFiltered = STATE.indexAll.filter(item => {
      if (statut !== "all" && item.statut !== statut) return false;
      if (cie !== "all" && item.compagnie !== cie) return false;
      if (annee !== "all" && !(item.date || "").startsWith(annee)) return false;
      if (q) {
        const hay = normalize(
          `${item.nom} ${item.prenom} ${item.matricule} ${item.grade} ${item.compagnie} ${item.detail} ${item.campagne} ${item.date} vue ${item.vue || ""} ${item.notes || ""}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    STATE.currentPage = 1;
    renderIndexTable();
  }

  function renderIndexTable() {
    const tbody = document.getElementById("index-tbody");
    const countEl = document.getElementById("idx-results-count");
    const total = STATE.indexFiltered.length;
    const totalAll = STATE.indexAll.length;

    countEl.innerHTML = `<strong>${total.toLocaleString("fr-FR")}</strong> mention${total > 1 ? "s" : ""} affichée${total > 1 ? "s" : ""} sur ${totalAll.toLocaleString("fr-FR")}`;

    if (total === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="loading-cell">Aucune mention ne correspond aux filtres sélectionnés.</td></tr>`;
      document.getElementById("idx-pagination").innerHTML = "";
      return;
    }

    const totalPages = Math.ceil(total / STATE.perPage);
    if (STATE.currentPage > totalPages) STATE.currentPage = totalPages;
    const start = (STATE.currentPage - 1) * STATE.perPage;
    const slice = STATE.indexFiltered.slice(start, start + STATE.perPage);
    const jmoUrl = mdhJmoUrl();
    const mpfUrl = mdhMpfUrl();

    tbody.innerHTML = slice.map(item => {
      const fullName = item.prenom ? `${item.nom} ${item.prenom}` : item.nom;
      const subParts = [];
      if (item.matricule) subParts.push(`Mle ${item.matricule}`);
      if (item.notes) subParts.push(item.notes);
      const subHtml = subParts.length ? `<span class="person-sub">${escapeHtml(subParts.join(" · "))}</span>` : "";

      const links = [];
      if (item.geneanet_url) {
        links.push(`<a class="ext-chip ext-chip-direct" href="${escapeHtml(item.geneanet_url)}" target="_blank" rel="noopener noreferrer" title="Fiche Geneanet enregistrée">Geneanet ↗</a>`);
      } else {
        links.push(`<a class="ext-chip" href="${escapeHtml(geneanetSearchUrl(item.nom))}" target="_blank" rel="noopener noreferrer" title="Rechercher ce patronyme sur Geneanet">Geneanet</a>`);
      }

      if (item.mdh_url) {
        links.push(`<a class="ext-chip ext-chip-direct" href="${escapeHtml(item.mdh_url)}" target="_blank" rel="noopener noreferrer" title="Fiche Mémoire des Hommes enregistrée">MDH ↗</a>`);
      } else {
        links.push(`<a class="ext-chip" href="${escapeHtml(mpfUrl)}" target="_blank" rel="noopener noreferrer" title="Portail Morts pour la France (Mémoire des Hommes)">MDH</a>`);
      }

      if (item.fiche_matricule_url) {
        links.push(`<a class="ext-chip ext-chip-direct" href="${escapeHtml(item.fiche_matricule_url)}" target="_blank" rel="noopener noreferrer">Matricule ↗</a>`);
      }

      links.push(`<button type="button" class="ext-chip" data-link-id="${escapeHtml(item.id)}" title="Préparer un lien Geneanet / MDH permanent">+ Lien</button>`);

      return `
        <tr>
          <td><span class="person-name">${escapeHtml(fullName)}</span>${subHtml}</td>
          <td>${escapeHtml(item.grade || "—")}</td>
          <td>${escapeHtml(item.compagnie || "—")}</td>
          <td class="mono-cell">${escapeHtml(formatDateFr(item.date))}</td>
          <td><span class="status-badge ${statusClass(item.statut)}">${escapeHtml(item.statut)}</span></td>
          <td>${escapeHtml(item.detail || item.campagne || "—")}</td>
          <td class="mono-cell">
            <a href="${escapeHtml(jmoUrl)}" target="_blank" rel="noopener noreferrer" title="Consulter sur le portail JMO Mémoire des Hommes">${escapeHtml(formatVueLabel(item.image, item.vue))} ↗</a>
          </td>
          <td><div class="genealogy-links">${links.join("")}</div></td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-link-id]").forEach(btn => {
      btn.addEventListener("click", () => openLinkModal(btn.dataset.linkId));
    });

    renderPagination(totalPages);
  }

  function renderPagination(totalPages) {
    const nav = document.getElementById("idx-pagination");
    if (totalPages <= 1) {
      nav.innerHTML = "";
      return;
    }

    const cur = STATE.currentPage;
    const pages = [];
    pages.push(1);
    for (let p = Math.max(2, cur - 2); p <= Math.min(totalPages - 1, cur + 2); p++) {
      pages.push(p);
    }
    if (totalPages > 1) pages.push(totalPages);

    const uniquePages = [...new Set(pages)].sort((a, b) => a - b);
    let html = `<button type="button" class="page-btn" data-page="${cur - 1}" ${cur === 1 ? "disabled" : ""}>← Préc.</button>`;

    let prev = 0;
    uniquePages.forEach(p => {
      if (prev && p - prev > 1) html += `<span class="page-ellipsis">…</span>`;
      html += `<button type="button" class="page-btn${p === cur ? " active" : ""}" data-page="${p}">${p}</button>`;
      prev = p;
    });

    html += `<button type="button" class="page-btn" data-page="${cur + 1}" ${cur === totalPages ? "disabled" : ""}>Suiv. →</button>`;
    nav.innerHTML = html;

    nav.querySelectorAll("[data-page]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = parseInt(btn.dataset.page, 10);
        if (target >= 1 && target <= totalPages) {
          STATE.currentPage = target;
          renderIndexTable();
          document.getElementById("index-nominatif").scrollIntoView({ behavior: "smooth" });
        }
      });
    });
  }

  function exportFilteredCsv() {
    const headers = ["id", "nom", "prenom", "matricule", "grade", "compagnie", "date", "statut", "detail", "campagne", "vue_jmo", "geneanet_url", "mdh_url", "notes"];
    const csvEscape = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [headers.join(";")].concat(
      STATE.indexFiltered.map(x => [
        x.id, x.nom, x.prenom, x.matricule, x.grade, x.compagnie, x.date, x.statut, x.detail, x.campagne, formatVueLabel(x.image, x.vue), x.geneanet_url, x.mdh_url, x.notes
      ].map(csvEscape).join(";"))
    );
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "42e_bcp_index_nominatif.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function initIndexControls() {
    let debounceTimer = null;
    document.getElementById("idx-search").addEventListener("input", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applyIndexFilters, 160);
    });
    ["idx-statut", "idx-compagnie", "idx-annee"].forEach(id => {
      document.getElementById(id).addEventListener("change", applyIndexFilters);
    });
    document.getElementById("idx-reset").addEventListener("click", () => {
      document.getElementById("idx-search").value = "";
      document.getElementById("idx-statut").value = "all";
      document.getElementById("idx-compagnie").value = "all";
      document.getElementById("idx-annee").value = "all";
      applyIndexFilters();
    });
    document.getElementById("idx-export-csv").addEventListener("click", exportFilteredCsv);
    renderIndexTable();
  }

  /* ---------- Modale Lien Généalogique ---------- */

  function updateModalSnippet() {
    const p = STATE.modalPerson;
    if (!p) return;
    const gUrl = document.getElementById("modal-geneanet-input").value.trim();
    const mUrl = document.getElementById("modal-mdh-input").value.trim();
    const notes = document.getElementById("modal-notes-input").value.trim();
    const obj = {
      [p.id]: {
        geneanet_url: gUrl,
        mdh_url: mUrl,
        fiche_matricule_url: p.fiche_matricule_url || "",
        notes: notes
      }
    };
    const raw = JSON.stringify(obj, null, 2);
    // Retirer les accolades externes pour un collage direct dans "liens": { ... }
    const inner = raw.slice(1, -1).trim();
    document.getElementById("modal-json-snippet").textContent = inner;
  }

  function openLinkModal(personId) {
    const p = STATE.indexAll.find(x => x.id === personId);
    if (!p) return;
    STATE.modalPerson = p;
    const fullName = p.prenom ? `${p.nom} ${p.prenom}` : p.nom;
    document.getElementById("link-modal-person").innerHTML =
      `<strong>${escapeHtml(fullName)}</strong> — ${escapeHtml(p.grade || "Chasseur")}, ${escapeHtml(p.compagnie)}, ${escapeHtml(formatDateFr(p.date))} (${escapeHtml(p.statut)}) · ID : <code>${escapeHtml(p.id)}</code>`;
    document.getElementById("modal-geneanet-input").value = p.geneanet_url || "";
    document.getElementById("modal-mdh-input").value = p.mdh_url || "";
    document.getElementById("modal-notes-input").value = p.notes || "";
    document.getElementById("modal-copy-feedback").textContent = "";
    updateModalSnippet();
    document.getElementById("link-modal").classList.remove("hidden");
  }

  function initLinkModal() {
    const modal = document.getElementById("link-modal");
    const closeBtn = document.getElementById("link-modal-close");
    closeBtn.addEventListener("click", () => modal.classList.add("hidden"));
    modal.addEventListener("click", e => {
      if (e.target === modal) modal.classList.add("hidden");
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") modal.classList.add("hidden");
    });
    ["modal-geneanet-input", "modal-mdh-input", "modal-notes-input"].forEach(id => {
      document.getElementById(id).addEventListener("input", updateModalSnippet);
    });
    document.getElementById("modal-copy-btn").addEventListener("click", async () => {
      const txt = document.getElementById("modal-json-snippet").textContent;
      try {
        await navigator.clipboard.writeText(txt);
        document.getElementById("modal-copy-feedback").textContent = "Copié dans le presse-papiers !";
      } catch {
        document.getElementById("modal-copy-feedback").textContent = "Sélectionnez et copiez le texte ci-dessus.";
      }
    });
  }

  /* ---------- Statistiques & Graphiques ---------- */

  function renderStatistics() {
    const lossStatuses = new Set(["Tué", "Blessé", "Disparu", "Intoxiqué"]);
    const counts = { "Tué": 0, "Blessé": 0, "Disparu": 0, "Intoxiqué": 0, "Cité / Décoré": 0 };
    STATE.indexAll.forEach(x => {
      if (counts[x.statut] !== undefined) counts[x.statut]++;
    });
    const totalRenforts = (STATE.composition.renforts || []).reduce((acc, r) => acc + r.nombre, 0);

    document.getElementById("stats-kpi-row").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Tués (nominatifs)</div><div class="kpi-value">${counts["Tué"]}</div><div class="kpi-sub">Hors bilans chiffrés 1914</div></div>
      <div class="kpi-card"><div class="kpi-label">Blessés (nominatifs)</div><div class="kpi-value">${counts["Blessé"].toLocaleString("fr-FR")}</div><div class="kpi-sub">Toutes compagnies confondues</div></div>
      <div class="kpi-card"><div class="kpi-label">Disparus (nominatifs)</div><div class="kpi-value">${counts["Disparu"]}</div><div class="kpi-sub">+ 232 disparus non nommés oct. 1914</div></div>
      <div class="kpi-card"><div class="kpi-label">Intoxiqués par gaz</div><div class="kpi-value">${counts["Intoxiqué"]}</div><div class="kpi-sub">+ groupes pionniers/8e Cie</div></div>
      <div class="kpi-card"><div class="kpi-label">Renforts chiffrés</div><div class="kpi-value">${totalRenforts.toLocaleString("fr-FR")}</div><div class="kpi-sub">${STATE.composition.renforts.length} arrivages recensés</div></div>
    `;

    if (typeof Chart === "undefined") return;

    // 1. Pertes par trimestre
    const quarters = [
      "1914 T3", "1914 T4",
      "1915 T1", "1915 T2", "1915 T3", "1915 T4",
      "1916 T1", "1916 T2", "1916 T3", "1916 T4",
      "1917 T1", "1917 T2", "1917 T3", "1917 T4"
    ];
    const qData = {};
    quarters.forEach(q => { qData[q] = { "Tué": 0, "Blessé": 0, "Disparu": 0, "Intoxiqué": 0 }; });

    STATE.indexAll.forEach(x => {
      if (!lossStatuses.has(x.statut) || !x.date || x.date.length < 7) return;
      const y = x.date.slice(0, 4);
      const m = parseInt(x.date.slice(5, 7), 10);
      const q = `${y} T${Math.ceil(m / 3)}`;
      if (qData[q]) qData[q][x.statut]++;
    });

    new Chart(document.getElementById("chart-losses-time"), {
      type: "bar",
      data: {
        labels: quarters,
        datasets: [
          { label: "Tués", data: quarters.map(q => qData[q]["Tué"]), backgroundColor: "#9c2b2b" },
          { label: "Blessés", data: quarters.map(q => qData[q]["Blessé"]), backgroundColor: "#c89b3c" },
          { label: "Disparus", data: quarters.map(q => qData[q]["Disparu"]), backgroundColor: "#5a4b73" },
          { label: "Intoxiqués", data: quarters.map(q => qData[q]["Intoxiqué"]), backgroundColor: "#4d7845" }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
        plugins: { legend: { position: "bottom" } }
      }
    });

    // 2. Pertes par unité
    const unitOrder = ["7e Cie", "8e Cie", "9e Cie", "10e Cie", "S.M. / P.M. / C.M.", "S.H.R.", "E.M."];
    const uCounts = {};
    unitOrder.forEach(u => { uCounts[u] = 0; });
    STATE.indexAll.forEach(x => {
      if (!lossStatuses.has(x.statut)) return;
      let key = x.compagnie;
      if (key === "S.M. / P.M." || key === "C.M.") key = "S.M. / P.M. / C.M.";
      if (uCounts[key] !== undefined) uCounts[key]++;
    });

    new Chart(document.getElementById("chart-losses-unit"), {
      type: "bar",
      data: {
        labels: unitOrder,
        datasets: [{
          label: "Pertes nominatives",
          data: unitOrder.map(u => uCounts[u]),
          backgroundColor: "#172738"
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } }
      }
    });

    // 3. Flux des renforts par semestre
    const semesters = ["1914 S2", "1915 S1", "1915 S2", "1916 S1", "1916 S2", "1917 S1", "1917 S2"];
    const sCounts = {};
    semesters.forEach(s => { sCounts[s] = 0; });
    (STATE.composition.renforts || []).forEach(r => {
      const y = r.date.slice(0, 4);
      const m = parseInt(r.date.slice(5, 7), 10);
      const s = `${y} S${m <= 6 ? 1 : 2}`;
      if (sCounts[s] !== undefined) sCounts[s] += r.nombre;
    });

    new Chart(document.getElementById("chart-reinforcements"), {
      type: "bar",
      data: {
        labels: semesters,
        datasets: [{
          label: "Hommes de renfort reçus",
          data: semesters.map(s => sCounts[s]),
          backgroundColor: "#1e3a2f"
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } }
      }
    });
  }

  /* ---------- Citations, Décorations & Vie au Front ---------- */

  function renderCitationsAndDossiers() {
    const data = STATE.citations;
    if (!data) return;
    const jmoUrl = mdhJmoUrl();

    document.getElementById("citations-grid").innerHTML = data.citations.map(c => `
      <article class="citation-card">
        <div class="citation-level">${escapeHtml(c.niveau)}</div>
        <h4>${escapeHtml(c.beneficiaire)}</h4>
        <div class="citation-meta">${escapeHtml(c.date_affiche)} · ${escapeHtml(c.lieu)} · <a href="${escapeHtml(jmoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatVueLabel(c.vue_jmo))} ↗</a></div>
        <blockquote class="citation-quote">${escapeHtml(c.extrait)}</blockquote>
        <p>${escapeHtml(c.resume)}</p>
      </article>
    `).join("");

    document.querySelector("#decorations-table tbody").innerHTML = data.decorations_notables.map(d => `
      <tr>
        <td class="mono-cell">${escapeHtml(d.date)}</td>
        <td><strong>${escapeHtml(d.nom)}</strong></td>
        <td>${escapeHtml(d.unite)}</td>
        <td>${escapeHtml(d.decoration)}</td>
        <td>${escapeHtml(d.lieu)}</td>
        <td class="mono-cell"><a href="${escapeHtml(jmoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatVueLabel(d.vue_jmo))} ↗</a></td>
      </tr>
    `).join("");

    document.getElementById("dossiers-grid").innerHTML = data.dossiers_vie_front.map(dos => `
      <article class="dossier-card">
        <div class="dossier-period">${escapeHtml(dos.periode)}</div>
        <h4>${escapeHtml(dos.titre)}</h4>
        <p>${escapeHtml(dos.texte)}</p>
        <div class="dossier-vues">Références JMO : ${escapeHtml(dos.vues)}</div>
      </article>
    `).join("");
  }

  /* ---------- Glossaire & Sources ---------- */

  function renderGlossary(query = "") {
    const q = normalize(query);
    const items = q
      ? STATE.glossaire.filter(g => normalize(`${g.terme} ${g.categorie} ${g.definition}`).includes(q))
      : STATE.glossaire;

    document.getElementById("glossary-grid").innerHTML = items.map(g => `
      <div class="glossary-entry">
        <dt><span>${escapeHtml(g.terme)}</span><span class="glossary-cat">${escapeHtml(g.categorie)}</span></dt>
        <dd>${escapeHtml(g.definition)}</dd>
      </div>
    `).join("");
  }

  function renderSources() {
    const links = STATE.config && STATE.config.liens_officiels ? STATE.config.liens_officiels : {};
    document.getElementById("sources-links").innerHTML = `
      <a href="${escapeHtml(links.mdh_jmo || mdhJmoUrl())}" target="_blank" rel="noopener noreferrer">Consulter les JMO sur Mémoire des Hommes ↗</a>
      <a href="${escapeHtml(links.mdh_mpf || mdhMpfUrl())}" target="_blank" rel="noopener noreferrer">Base Morts pour la France (1914–1918) ↗</a>
      <a href="${escapeHtml(links.shd_42bcp || "https://www.servicehistorique.sga.defense.gouv.fr/ark/1121934")}" target="_blank" rel="noopener noreferrer">Notice 42e BCP au SHD ↗</a>
      <a href="https://www.geneanet.org/" target="_blank" rel="noopener noreferrer">Recherches généalogiques sur Geneanet ↗</a>
    `;
  }

  /* ---------- Bootstrap ---------- */

  document.addEventListener("DOMContentLoaded", async () => {
    try {
      await loadAllData();
      initNavigation();
      initMap();
      initCampaignFilters();
      renderComposition();
      initIndexControls();
      initLinkModal();
      renderStatistics();
      renderCitationsAndDossiers();
      renderGlossary();
      renderSources();

      document.getElementById("glossary-search").addEventListener("input", e => {
        renderGlossary(e.target.value);
      });
    } catch (err) {
      console.error(err);
      const tbody = document.getElementById("index-tbody");
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="8" class="loading-cell">Erreur de chargement des données : ${escapeHtml(err.message)}. Si vous ouvrez ce fichier localement, lancez un petit serveur HTTP (ex. <code>python3 -m http.server</code>).</td></tr>`;
      }
    }
  });
})();
