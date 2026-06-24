// Global application state
const appState = {
  map: null,
  vehicleMarker: null,
  routeLine: null,      // Dashed polyline for the entire path
  routeLineGlow: null,  // Glowing background polyline
  travelLine: null,     // Solid polyline for the traveled path
  startMarker: null,    // Marker at the start of the route
  endMarker: null,      // Marker at the destination
  stopMarkers: [],      // Array of bus stop L.Marker objects on the map
  routes: [],           // Available routes metadata
  activeRoute: null,    // Full details of current active route
  lastVisitedStopIdx: -1, // Track which stop was last announced (prevents duplicate toasts)

  // Interpolation properties for 60fps smooth movement
  animationFrameId: null,
  lastUpdateTimestamp: null,
  interpolationDuration: 3000, // Duration in ms to move between points (corresponds to 3s data interval)
  
  prevLatLng: null,
  targetLatLng: null,
  prevBearing: 0,
  targetBearing: 0,
  
  currentSpeed: 0,
  speedMultiplier: 1,
  
  // Settings
  autoCenter: true,
  isPollingActive: true,
  
  // Environment Upgrades
  rainSystem: null,
  activeTraffic: 'clear',
  activeWeather: 'sunny'
};

// ─── Bus Stop Icon Factory ────────────────────────────────────────────────────
function makeBusStopIcon(state = 'upcoming') {
  const colors = {
    visited:  { bg: '#10b981', border: '#059669', glow: '16,185,129' },
    current:  { bg: '#06b6d4', border: '#0891b2', glow: '6,182,212'  },
    upcoming: { bg: '#1e293b', border: '#6366f1', glow: '99,102,241' }
  };
  const c = colors[state] || colors.upcoming;
  return L.divIcon({
    className: 'bus-stop-icon',
    html: `
      <div style="
        width: 28px; height: 28px;
        display: flex; align-items: center; justify-content: center;
        background: ${c.bg};
        border: 2px solid ${c.border};
        border-radius: 6px;
        box-shadow: 0 0 10px rgba(${c.glow}, 0.6), 0 2px 6px rgba(0,0,0,0.4);
        transition: all 0.3s ease;
      ">
        <svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='15' height='15'>
          <rect x='4' y='3' width='16' height='13' rx='2' fill='white' opacity='0.95'/>
          <rect x='6' y='5' width='12' height='4' rx='0.5' fill='${c.bg}' opacity='0.7'/>
          <rect x='6' y='10' width='4' height='3' rx='0.5' fill='${c.bg}' opacity='0.5'/>
          <rect x='14' y='10' width='4' height='3' rx='0.5' fill='${c.bg}' opacity='0.5'/>
          <circle cx='8' cy='18' r='2' fill='white' stroke='${c.border}' stroke-width='1.2'/>
          <circle cx='16' cy='18' r='2' fill='white' stroke='${c.border}' stroke-width='1.2'/>
          <rect x='11' y='16' width='2' height='4' rx='0.5' fill='white'/>
        </svg>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

// ─── Clear all stop markers from map ─────────────────────────────────────────
function clearStopMarkers() {
  appState.stopMarkers.forEach(m => m.remove());
  appState.stopMarkers = [];
}

// ─── Render bus stop markers on the map ──────────────────────────────────────
function renderStopMarkers(stops, currentIndex = -1) {
  clearStopMarkers();
  if (!stops || stops.length === 0) return;
  stops.forEach((stop, i) => {
    let state = 'upcoming';
    if (currentIndex >= stop.index) state = 'visited';
    // "current" = last visited stop that hasn't been passed long ago
    const nextStop = stops[i + 1];
    if (nextStop && currentIndex >= stop.index && currentIndex < nextStop.index) {
      state = 'current';
    }
    const marker = L.marker([stop.latitude, stop.longitude], {
      icon: makeBusStopIcon(state),
      zIndexOffset: 500
    });
    marker.bindTooltip(
      `<b>Stop ${i + 1}:</b> ${stop.name}`,
      { direction: 'top', offset: [0, -12], className: 'stop-tooltip' }
    );
    marker.addTo(appState.map);
    appState.stopMarkers.push(marker);
  });
}

// ─── Toast notification helper ────────────────────────────────────────────────
function showToast(title, message, icon = 'fa-bus-simple', duration = 4000) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <div class="toast-icon"><i class="fa-solid ${icon}"></i></div>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      <div class="toast-msg">${message}</div>
    </div>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

// SVG vehicle icon definition (custom top-down red bus)
const vehicleIcon = L.divIcon({
  className: 'vehicle-marker-icon',
  html: `
    <div class="bus-icon-wrapper" style="width: 40px; height: 60px; display: flex; align-items: center; justify-content: center; filter: drop-shadow(0 4px 8px rgba(0,0,0,0.5));">
      <svg id="vehicle-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48" width="40" height="60" style="transition: transform 0.1s linear;">
        <!-- Left and Right side mirrors -->
        <rect x="3" y="10" width="1.2" height="4" rx="0.5" fill="#1e293b" />
        <rect x="27.8" y="10" width="1.2" height="4" rx="0.5" fill="#1e293b" />
        <path d="M 4 11 L 6 12" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M 28 11 L 26 12" stroke="#1e293b" stroke-width="1.2"/>

        <!-- Wheels (top-down tire projections) -->
        <rect x="3.5" y="9" width="2" height="6" rx="1" fill="#0f172a" />
        <rect x="26.5" y="9" width="2" height="6" rx="1" fill="#0f172a" />
        <rect x="3.5" y="33" width="2" height="6" rx="1" fill="#0f172a" />
        <rect x="26.5" y="33" width="2" height="6" rx="1" fill="#0f172a" />

        <!-- Main Bus Body -->
        <rect x="5.5" y="4" width="21" height="40" rx="3.5" fill="#ef4444" stroke="#b91c1c" stroke-width="1.5"/>
        <!-- Inner highlight stroke to add volume -->
        <rect x="6.5" y="5" width="19" height="38" rx="2.5" fill="none" stroke="#fca5a5" stroke-width="0.75" style="opacity: 0.5;"/>
        
        <!-- Front & Rear Bumpers -->
        <rect x="7" y="2" width="18" height="2" rx="0.5" fill="#334155"/>
        <rect x="7" y="44" width="18" height="2" rx="0.5" fill="#334155"/>

        <!-- Windshield -->
        <path d="M 7.5 8 Q 16 6.5 24.5 8 L 24.5 12 L 7.5 12 Z" fill="#0f172a" stroke="#94a3b8" stroke-width="0.75"/>
        <!-- Wipers -->
        <line x1="11" y1="12" x2="13" y2="9.5" stroke="#e2e8f0" stroke-width="0.8"/>
        <line x1="21" y1="12" x2="23" y2="9.5" stroke="#e2e8f0" stroke-width="0.8"/>

        <!-- Headlights -->
        <circle cx="8.5" cy="3.5" r="1.2" fill="#fef08a"/>
        <circle cx="23.5" cy="3.5" r="1.2" fill="#fef08a"/>
        <!-- Visual beam lines casting forward -->
        <polygon class="headlight-beam" points="8.5,3.5 0,0 12,0" fill="rgba(254, 240, 138, 0.25)" style="pointer-events: none;"/>
        <polygon class="headlight-beam" points="23.5,3.5 20,0 32,0" fill="rgba(254, 240, 138, 0.25)" style="pointer-events: none;"/>

        <!-- Passenger Windows (top-down view cuts) -->
        <rect x="6.5" y="14" width="1.5" height="5" rx="0.5" fill="#1e293b"/>
        <rect x="24" y="14" width="1.5" height="5" rx="0.5" fill="#1e293b"/>
        <rect x="6.5" y="20.5" width="1.5" height="5" rx="0.5" fill="#1e293b"/>
        <rect x="24" y="20.5" width="1.5" height="5" rx="0.5" fill="#1e293b"/>
        <rect x="6.5" y="27" width="1.5" height="5" rx="0.5" fill="#1e293b"/>
        <rect x="24" y="27" width="1.5" height="5" rx="0.5" fill="#1e293b"/>

        <!-- Roof A/C Unit (adds depth) -->
        <rect x="9" y="16" width="14" height="9" rx="1.5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
        <line x1="12" y1="18" x2="20" y2="18" stroke="#94a3b8" stroke-width="0.75"/>
        <line x1="12" y1="20" x2="20" y2="20" stroke="#94a3b8" stroke-width="0.75"/>
        <line x1="12" y1="22" x2="20" y2="22" stroke="#94a3b8" stroke-width="0.75"/>
        <circle cx="16" cy="22" r="1.5" fill="#64748b"/>

        <!-- Orange Side Marker Indicators -->
        <rect x="5" y="15" width="0.5" height="2" rx="0.25" fill="#f97316"/>
        <rect x="26.5" y="15" width="0.5" height="2" rx="0.25" fill="#f97316"/>
        <rect x="5" y="35" width="0.5" height="2" rx="0.25" fill="#f97316"/>
        <rect x="26.5" y="35" width="0.5" height="2" rx="0.25" fill="#f97316"/>

        <!-- Tail Lights (glowing red) -->
        <rect x="7.5" y="43.5" width="2.5" height="1" fill="#ef4444" stroke="#fca5a5" stroke-width="0.5"/>
        <rect x="22" y="43.5" width="2.5" height="1" fill="#ef4444" stroke="#fca5a5" stroke-width="0.5"/>
      </svg>
    </div>
  `,
  iconSize: [40, 60],
  iconAnchor: [20, 30]
});

// ─── Rain Animation Overlay System ────────────────────────────────────────────
class RainSystem {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.drops = [];
    this.maxDrops = 150;
    this.animationId = null;
    this.isActive = false;

    // Bind resize event
    window.addEventListener('resize', () => this.resizeCanvas());
    this.resizeCanvas();
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    if (parent) {
      this.canvas.width = parent.clientWidth;
      this.canvas.height = parent.clientHeight;
    }
  }

  createDrops() {
    this.drops = [];
    for (let i = 0; i < this.maxDrops; i++) {
      this.drops.push({
        x: Math.random() * this.canvas.width,
        y: Math.random() * this.canvas.height - this.canvas.height,
        len: Math.random() * 20 + 10,
        yspeed: Math.random() * 8 + 6,
        opacity: Math.random() * 0.3 + 0.1
      });
    }
  }

  draw() {
    if (!this.canvas || !this.ctx) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    this.ctx.strokeStyle = 'rgba(174, 194, 224, 0.45)';
    this.ctx.lineWidth = 1.2;
    this.ctx.lineCap = 'round';

    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      
      // Drawing diagonal lines for wind effect
      this.ctx.beginPath();
      this.ctx.moveTo(d.x, d.y);
      this.ctx.lineTo(d.x - 3, d.y + d.len);
      this.ctx.stroke();

      // Update position
      d.y += d.yspeed;
      d.x -= 1; // drift left

      // Recycle drops
      if (d.y > this.canvas.height) {
        d.y = -d.len;
        d.x = Math.random() * this.canvas.width;
      }
    }
  }

  animate() {
    if (!this.isActive) return;
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  start() {
    if (!this.canvas || this.isActive) return;
    this.isActive = true;
    this.canvas.style.display = 'block';
    this.resizeCanvas();
    this.createDrops();
    this.animate();
  }

  stop() {
    this.isActive = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (this.canvas) {
      this.canvas.style.display = 'none';
    }
  }
}

// Initialize Leaflet Map
function initMap() {
  // Tile layer instances
  const darkMatter = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 20
  });

  const voyager = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 20
  });

  const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    maxZoom: 19
  });

  // Center map on Hyderabad initially
  appState.map = L.map('map', {
    zoomControl: false,
    layers: [darkMatter] // Default layer
  }).setView([17.385044, 78.486671], 14);

  // Position custom zoom control on top right
  L.control.zoom({
    position: 'topright'
  }).addTo(appState.map);

  // Add layer controls for base maps selector
  const baseMaps = {
    "Sleek Dark Mode": darkMatter,
    "Vibrant Streets": voyager,
    "Satellite Imagery": satellite
  };
  L.control.layers(baseMaps, null, { position: 'topright' }).addTo(appState.map);

  // Create route lines: glowing background and dashed foreground
  appState.routeLineGlow = L.polyline([], {
    color: '#6366f1',
    weight: 8,
    opacity: 0.25
  }).addTo(appState.map);

  appState.routeLine = L.polyline([], {
    color: '#818cf8',
    weight: 4,
    opacity: 0.8,
    dashArray: '8, 8'
  }).addTo(appState.map);

  appState.travelLine = L.polyline([], {
    color: '#06b6d4',
    weight: 5,
    opacity: 0.95
  }).addTo(appState.map);

  // Instantiating start & end pin markers
  appState.startMarker = L.marker([17.385044, 78.486671], {
    icon: L.divIcon({
      className: 'start-marker-icon',
      html: '<div style="width: 14px; height: 14px; background: #10b981; border: 2.5px solid #fff; border-radius: 50%; box-shadow: 0 0 10px rgba(16,185,129,0.7); pointer-events: none;"></div>',
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    })
  });

  appState.endMarker = L.marker([17.385044, 78.486671], {
    icon: L.divIcon({
      className: 'end-marker-icon',
      html: '<div style="width: 14px; height: 14px; background: #ef4444; border: 2.5px solid #fff; border-radius: 50%; box-shadow: 0 0 10px rgba(239,68,68,0.7); pointer-events: none;"></div>',
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    })
  });

  // Create vehicle marker at a default position
  appState.vehicleMarker = L.marker([17.385044, 78.486671], {
    icon: vehicleIcon,
    zIndexOffset: 1000 // Keep bus on top
  }).addTo(appState.map);
}

// Distance helper using Haversine formula
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// Calculate cumulative distances for the entire route
function getRouteCumulativeDistances(points) {
  const distances = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i - 1];
    const p2 = points[i];
    total += calculateDistance(p1[0], p1[1], p2[0], p2[1]);
    distances.push(total);
  }
  return { distances, total };
}

// Log utility to update UI telemetry log panel
function addLog(message, type = 'info') {
  const container = document.getElementById('logs-container');
  const log = document.createElement('div');
  log.className = `log-entry ${type}`;
  
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  log.textContent = `[${timeStr}] ${message}`;
  
  container.appendChild(log);
  container.scrollTop = container.scrollHeight;
  
  // Keep logs list small
  while (container.childNodes.length > 50) {
    container.removeChild(container.firstChild);
  }
}

// Smooth marker movement animation loop (60fps interpolation)
function animateMarker() {
  if (!appState.prevLatLng || !appState.targetLatLng) {
    appState.animationFrameId = requestAnimationFrame(animateMarker);
    return;
  }

  const now = Date.now();
  const elapsed = now - appState.lastUpdateTimestamp;
  const progress = Math.min(elapsed / appState.interpolationDuration, 1.0);

  // Linear interpolation of coordinates
  const currentLat = appState.prevLatLng[0] + (appState.targetLatLng[0] - appState.prevLatLng[0]) * progress;
  const currentLon = appState.prevLatLng[1] + (appState.targetLatLng[1] - appState.prevLatLng[1]) * progress;
  
  // Update marker location
  appState.vehicleMarker.setLatLng([currentLat, currentLon]);

  // Interpolate bearing angle (handling angle wrapping 0-360)
  let diff = appState.targetBearing - appState.prevBearing;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  const currentBearing = (appState.prevBearing + diff * progress + 360) % 360;

  // Apply rotation to SVG element
  const markerEl = appState.vehicleMarker.getElement();
  if (markerEl) {
    const svgEl = markerEl.querySelector('#vehicle-svg');
    if (svgEl) {
      svgEl.style.transform = `rotate(${currentBearing}deg)`;
    }
  }

  // Handle map auto centering
  if (appState.autoCenter && progress < 1.0) {
    appState.map.panTo([currentLat, currentLon], { animate: false });
  }

  if (progress < 1.0) {
    appState.animationFrameId = requestAnimationFrame(animateMarker);
  } else {
    // Animation complete for this segment
    appState.animationFrameId = requestAnimationFrame(animateMarker);
  }
}

// API Call: Fetch available routes
async function fetchRoutes() {
  try {
    const response = await fetch('/api/routes');
    if (!response.ok) throw new Error('Failed to fetch routes');
    
    appState.routes = await response.json();
    
    const select = document.getElementById('route-select');
    select.innerHTML = '';
    
    appState.routes.forEach(route => {
      const option = document.createElement('option');
      option.value = route.id;
      option.textContent = route.name;
      select.appendChild(option);
    });
    
    addLog('Available routes loaded.', 'system');
  } catch (error) {
    console.error(error);
    addLog('Error fetching routes from API.', 'event');
  }
}

// ─── Render stops timeline in sidebar ────────────────────────────────────────
function renderStopsTimeline(stops, currentIndex, speedMultiplier = 1) {
  const container = document.getElementById('stops-timeline');
  const nextBadge = document.getElementById('next-stop-badge');
  const overlay = document.getElementById('map-next-stop-overlay');
  const overlayText = document.getElementById('map-next-stop-text');
  if (!container || !stops) return;

  container.innerHTML = '';
  let nextStopName = null;

  stops.forEach((stop, i) => {
    const isVisited  = currentIndex >= stop.index;
    const nextStop   = stops[i + 1];
    const isCurrent  = nextStop
      ? (currentIndex >= stop.index && currentIndex < nextStop.index)
      : isVisited;
    const state = isCurrent ? 'current' : isVisited ? 'visited' : 'upcoming';

    // ETA for this stop
    let etaText = '';
    if (!isVisited && !isCurrent) {
      const pointsLeft = stop.index - currentIndex;
      const secsLeft = (pointsLeft * 3) / speedMultiplier;
      const m = Math.floor(secsLeft / 60);
      const s = Math.round(secsLeft % 60);
      etaText = `in ${m > 0 ? m + 'm ' : ''}${s}s`;
      if (!nextStopName) nextStopName = stop.name;
    } else if (isCurrent) {
      etaText = 'At stop';
      if (!nextStopName && nextStop) nextStopName = nextStop.name;
    } else {
      etaText = 'Passed';
    }

    const item = document.createElement('div');
    item.className = `stop-item ${state}`;
    item.dataset.stopIndex = i;
    item.innerHTML = `
      <span class="stop-name">${stop.name}</span>
      <div class="stop-meta">
        <span class="stop-status-pill ${state}">${state}</span>
        <span class="stop-eta">${etaText}</span>
      </div>
    `;
    // Click stop to fly to it on map
    item.addEventListener('click', () => {
      appState.map.flyTo([stop.latitude, stop.longitude], 16, { duration: 1.2 });
      appState.autoCenter = false;
      document.getElementById('toggle-autocenter').checked = false;
    });
    container.appendChild(item);
  });

  // Update "Next:" badge and floating overlay
  if (nextStopName) {
    nextBadge.textContent = `Next: ${nextStopName}`;
    overlayText.textContent = `Next: ${nextStopName}`;
    if (overlay) overlay.style.display = 'flex';
  } else {
    nextBadge.textContent = 'Next: —';
    if (overlay) overlay.style.display = 'none';
  }
}

// API Call: Load details of a specific route and draw it on the map
async function selectRoute(routeId) {
  try {
    const response = await fetch(`/api/routes/${routeId}`);
    if (!response.ok) throw new Error('Failed to fetch route details');
    
    appState.activeRoute = await response.json();
    appState.lastVisitedStopIdx = -1; // reset stop announcement tracking
    
    // Draw route line and glow line
    appState.routeLine.setLatLngs(appState.activeRoute.points);
    if (appState.routeLineGlow) {
      appState.routeLineGlow.setLatLngs(appState.activeRoute.points);
    }
    
    // Set start & end markers on the map
    const points = appState.activeRoute.points;
    if (points && points.length > 0) {
      appState.startMarker.setLatLng(points[0]).addTo(appState.map);
      appState.startMarker.bindTooltip(`Start: ${appState.activeRoute.startName}`, { direction: 'top', offset: [0, -5] });
      
      appState.endMarker.setLatLng(points[points.length - 1]).addTo(appState.map);
      appState.endMarker.bindTooltip(`Destination: ${appState.activeRoute.endName}`, { direction: 'top', offset: [0, -5] });
    }
    
    // Render bus stop markers on the map
    renderStopMarkers(appState.activeRoute.stops || [], -1);
    
    // Render stops timeline in sidebar
    renderStopsTimeline(appState.activeRoute.stops || [], -1);
    
    // Calculate cumulative distances
    const routeDetails = getRouteCumulativeDistances(appState.activeRoute.points);
    appState.activeRoute.distances = routeDetails.distances;
    appState.activeRoute.totalDistance = routeDetails.total;

    // Update UI descriptions
    const routeMeta = appState.routes.find(r => r.id === routeId);
    document.getElementById('route-desc').textContent = routeMeta ? routeMeta.description : '';
    document.getElementById('route-start-node').textContent = appState.activeRoute.startName;
    document.getElementById('route-end-node').textContent = appState.activeRoute.endName;
    
    // Fit map view to route bounds on switch
    appState.map.fitBounds(appState.routeLine.getBounds(), { padding: [50, 50] });
    
    addLog(`Route loaded: ${appState.activeRoute.name} — ${(appState.activeRoute.stops||[]).length} stops.`, 'system');
  } catch (error) {
    console.error(error);
    addLog(`Error loading route details.`, 'event');
  }
}

// API Call: Control the simulation on the backend (play, pause, reset, speed, route)
async function sendSimulationControl(params) {
  try {
    const response = await fetch('/api/simulation/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    
    if (!response.ok) throw new Error('Control API failed');
    
    const result = await response.json();
    if (result.success) {
      updateUIState(result.state);
    }
  } catch (error) {
    console.error(error);
    addLog('Error sending command to server.', 'event');
  }
}

// Update UI elements based on simulation state
function updateUIState(state) {
  // 0. Update Driver Details
  if (state.driverName) {
    document.getElementById('driver-name').textContent = state.driverName;
  }
  if (state.driverPhone) {
    const phoneLink = document.getElementById('driver-phone');
    phoneLink.textContent = state.driverPhone;
    phoneLink.href = `tel:${state.driverPhone.replace(/\s+/g, '')}`;
  }

  // 1. Connection indicator
  const connStatus = document.getElementById('connection-status');
  const indicator = connStatus.querySelector('.status-indicator');
  const text = connStatus.querySelector('.status-text');
  indicator.className = 'status-indicator online';
  text.textContent = 'LIVE';

  // 2. Play/Pause Button
  const playBtn = document.getElementById('btn-play-pause');
  const playText = document.getElementById('btn-play-text');
  if (state.isPlaying) {
    playBtn.innerHTML = '<i class="fa-solid fa-pause"></i> <span id="btn-play-text">Pause</span>';
    playBtn.classList.remove('btn-primary');
    playBtn.classList.add('btn-secondary');
  } else {
    playBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span id="btn-play-text">Resume</span>';
    playBtn.classList.remove('btn-secondary');
    playBtn.classList.add('btn-primary');
  }

  // 3. Status Badge
  const statusBadge = document.getElementById('vehicle-status');
  statusBadge.className = 'status-badge';
  if (state.isCompleted) {
    statusBadge.classList.add('completed');
    statusBadge.textContent = 'ARRIVED';
  } else if (state.isPlaying) {
    statusBadge.classList.add('moving');
    statusBadge.textContent = 'DRIVING';
  } else {
    statusBadge.classList.add('paused');
    statusBadge.textContent = 'PAUSED';
  }

  // 4. Update Speed
  document.getElementById('speed-val').textContent = state.currentLocation.speed;
  const speedPercentage = Math.min((state.currentLocation.speed / 80) * 100, 100);
  document.getElementById('speed-fill').style.width = `${speedPercentage}%`;

  // 5. Update Coordinates
  const latStr = state.currentLocation.latitude.toFixed(6);
  const lonStr = state.currentLocation.longitude.toFixed(6);
  document.getElementById('coords-val').textContent = `${latStr}, ${lonStr}`;

  // 6. Update Progress and Traveled line
  const progressPct = Math.round((state.currentIndex / (state.totalPoints - 1)) * 100);
  document.getElementById('progress-pct').textContent = `${progressPct}%`;
  document.getElementById('progress-fill').style.width = `${progressPct}%`;

  if (state.pathTraveled && state.pathTraveled.length > 0) {
    appState.travelLine.setLatLngs(state.pathTraveled);
  } else {
    appState.travelLine.setLatLngs([]);
  }

  // 7. Distance & Time estimations
  if (appState.activeRoute && appState.activeRoute.distances) {
    const distTraveled = appState.activeRoute.distances[state.currentIndex] || 0;
    const distRemaining = Math.max(appState.activeRoute.totalDistance - distTraveled, 0);
    
    document.getElementById('distance-val').textContent = distTraveled.toFixed(2);
    
    // Calculate remaining duration in seconds (each point represents 3 seconds on real path)
    const pointsLeft = state.totalPoints - 1 - state.currentIndex;
    const secondsLeft = (pointsLeft * 3) / (state.effectiveSpeedMultiplier || state.speedMultiplier);
    
    if (secondsLeft <= 0) {
      document.getElementById('time-val').textContent = 'Arrived';
    } else {
      const minutes = Math.floor(secondsLeft / 60);
      const seconds = Math.round(secondsLeft % 60);
      document.getElementById('time-val').textContent = `${minutes}m ${seconds}s`;
    }
  }

  // 8. Speed Multipliers active class
  document.querySelectorAll('.mult-btn').forEach(btn => {
    if (parseFloat(btn.dataset.mult) === state.speedMultiplier) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // 9. Sync Dropdown if changed by another device or reset
  const routeSelect = document.getElementById('route-select');
  if (routeSelect.value !== state.routeId) {
    routeSelect.value = state.routeId;
    selectRoute(state.routeId);
  }

  // 10. Update bus stop markers, timeline and toast notifications
  const stops = state.stops || (appState.activeRoute && appState.activeRoute.stops) || [];
  if (stops.length > 0) {
    renderStopMarkers(stops, state.currentIndex);
    renderStopsTimeline(stops, state.currentIndex, state.effectiveSpeedMultiplier || state.speedMultiplier);

    // Fire toast when bus passes a stop for the first time
    stops.forEach((stop, i) => {
      const justArrived = state.currentIndex >= stop.index;
      const alreadyAnnounced = i <= appState.lastVisitedStopIdx;
      if (justArrived && !alreadyAnnounced) {
        appState.lastVisitedStopIdx = i;
        const isLast = i === stops.length - 1;
        if (isLast) {
          showToast('🏁 Final Destination', `Arrived at ${stop.name}`, 'fa-flag-checkered', 6000);
          addLog(`Arrived at final destination: ${stop.name}`, 'event');
        } else {
          showToast('Bus Stop Reached', `Departed from ${stop.name}`, 'fa-bus-simple', 4000);
          addLog(`Passed bus stop: ${stop.name}`, 'system');
        }
      }
    });
  }

  // 11. Sync Environment conditions active class and visual effects
  if (appState.activeTraffic !== state.traffic) {
    appState.activeTraffic = state.traffic;
    document.querySelectorAll('#traffic-control-group .env-btn').forEach(btn => {
      if (btn.dataset.value === state.traffic) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
    addLog(`Traffic pattern updated to: ${state.traffic.toUpperCase()}`, 'system');
  }

  if (appState.activeWeather !== state.weather) {
    appState.activeWeather = state.weather;
    document.querySelectorAll('#weather-control-group .env-btn').forEach(btn => {
      if (btn.dataset.value === state.weather) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Update class on map container for CSS overlays (fog / lighting etc.)
    const mapContainer = document.getElementById('map-container');
    mapContainer.className = 'map-viewport';
    mapContainer.classList.add(`weather-${state.weather}`);

    // Manage rain overlay system
    if (state.weather === 'rainy') {
      if (appState.rainSystem) appState.rainSystem.start();
    } else {
      if (appState.rainSystem) appState.rainSystem.stop();
    }

    addLog(`Weather conditions changed to: ${state.weather.toUpperCase()}`, 'system');
  }

  // Log movement info
  if (state.isPlaying && appState.currentSpeed !== state.currentLocation.speed) {
    addLog(`${state.currentLocation.speed} km/h · heading ${state.currentLocation.bearing}°`, 'telemetry');
    appState.currentSpeed = state.currentLocation.speed;
  }
}

// Poll state from server
async function pollStatus() {
  if (!appState.isPollingActive) return;
  
  try {
    const response = await fetch('/api/simulation/status');
    if (!response.ok) throw new Error('API server unreachable');
    
    const status = await response.json();
    
    // Set up interpolation parameters
    appState.prevLatLng = appState.targetLatLng || [status.currentLocation.latitude, status.currentLocation.longitude];
    appState.targetLatLng = [status.nextLocation.latitude, status.nextLocation.longitude];
    
    appState.prevBearing = appState.targetBearing || status.currentLocation.bearing;
    appState.targetBearing = status.nextLocation.bearing;
    
    appState.speedMultiplier = status.speedMultiplier;
    // Data steps are 3s apart. With effective speed multiplier, the transition needs to happen in 3000 / effectiveSpeedMultiplier ms
    appState.interpolationDuration = 3000 / (status.effectiveSpeedMultiplier || status.speedMultiplier);
    
    // Timestamp when we received this target coordinate
    appState.lastUpdateTimestamp = Date.now();
    
    updateUIState(status);
  } catch (error) {
    console.error(error);
    
    // Update connection status UI to Offline
    const connStatus = document.getElementById('connection-status');
    const indicator = connStatus.querySelector('.status-indicator');
    const text = connStatus.querySelector('.status-text');
    indicator.className = 'status-indicator offline';
    text.textContent = 'OFFLINE';
    
    addLog('Lost connection to API gateway.', 'event');
  }
}

// Bind event listeners for UI buttons and controls
function bindEvents() {
  // Play/Pause button
  document.getElementById('btn-play-pause').addEventListener('click', () => {
    const playText = document.getElementById('btn-play-text').textContent.trim();
    const action = playText === 'Resume' || playText === 'Play' ? 'play' : 'pause';
    sendSimulationControl({ action });
    addLog(`Sent command: ${action.toUpperCase()}`, 'system');
  });

  // Reset button
  document.getElementById('btn-reset').addEventListener('click', () => {
    sendSimulationControl({ action: 'reset' });
    addLog('Reset simulation path.', 'system');
  });

  // Speed multiplier buttons
  document.querySelectorAll('.mult-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const mult = parseFloat(e.target.dataset.mult);
      sendSimulationControl({ speedMultiplier: mult });
      addLog(`Set speed scale to ${mult}x.`, 'system');
    });
  });

  // Environment conditions controls
  document.querySelectorAll('.env-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const type = e.currentTarget.dataset.type;
      const value = e.currentTarget.dataset.value;
      const controlParam = {};
      controlParam[type] = value;
      sendSimulationControl(controlParam);
      addLog(`Requesting ${type} update: ${value.toUpperCase()}`, 'system');
    });
  });

  // Route selector
  document.getElementById('route-select').addEventListener('change', (e) => {
    const routeId = e.target.value;
    selectRoute(routeId);
    sendSimulationControl({ routeId });
  });

  // Auto center map toggle
  document.getElementById('toggle-autocenter').addEventListener('change', (e) => {
    appState.autoCenter = e.target.checked;
    addLog(`Auto-centering ${appState.autoCenter ? 'enabled' : 'disabled'}.`, 'system');
  });

  // Copy coordinates to clipboard
  document.getElementById('copy-coords').addEventListener('click', () => {
    const coordsText = document.getElementById('coords-val').textContent;
    navigator.clipboard.writeText(coordsText).then(() => {
      const icon = document.getElementById('copy-coords').querySelector('i');
      icon.className = 'fa-solid fa-check';
      icon.style.color = '#10b981';
      
      setTimeout(() => {
        icon.className = 'fa-regular fa-copy';
        icon.style.color = '';
      }, 1500);
      addLog('Copied current telemetry coordinates.', 'system');
    }).catch(err => {
      console.error('Failed to copy text: ', err);
    });
  });
}

// Entrypoint initialization
async function init() {
  initMap();
  bindEvents();
  
  // Initialize rain system
  appState.rainSystem = new RainSystem('weather-canvas');

  // Load routes index and select the default route
  await fetchRoutes();
  const select = document.getElementById('route-select');
  if (select.value) {
    await selectRoute(select.value);
  }
  
  // Set up initial state fetch and map fit
  await pollStatus();
  if (appState.targetLatLng) {
    appState.map.setView(appState.targetLatLng, 15);
  }
  
  // Start the 60fps interpolation loop
  appState.animationFrameId = requestAnimationFrame(animateMarker);
  
  // Start periodic status polling (updates index/state from server)
  setInterval(pollStatus, 1000);
}

// Run when window fully loads
window.addEventListener('DOMContentLoaded', init);
