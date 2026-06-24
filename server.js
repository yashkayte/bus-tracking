const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
// Serve static frontend files from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Load simulated route data
let routes = {};
try {
  const dataPath = path.join(__dirname, 'data', 'routes.json');
  routes = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
  console.log('Successfully loaded routes.json');
  
  // Inject driver details dynamically
  if (routes['route-1']) {
    routes['route-1'].driverName = "Ramesh Kumar";
    routes['route-1'].driverPhone = "+91 83290 35311";
    routes['route-1'].stops = [
      { name: "Charminar (Start Terminal)", index: 0, latitude: 17.3616, longitude: 78.4747 },
      { name: "Madina Circle", index: 36, latitude: 17.3712, longitude: 78.4740 },
      { name: "Salar Jung Museum", index: 72, latitude: 17.3717, longitude: 78.4805 },
      { name: "Koti Market (Destination Terminal)", index: 126, latitude: 17.3828, longitude: 78.4842 }
    ];
  }
  if (routes['route-2']) {
    routes['route-2'].driverName = "Sanjay Reddy";
    routes['route-2'].driverPhone = "+91 98765 43210";
    routes['route-2'].stops = [
      { name: "Mindspace Hub (Start Terminal)", index: 0, latitude: 17.4416, longitude: 78.3812 },
      { name: "Hitec Metro Station", index: 20, latitude: 17.4435, longitude: 78.3768 },
      { name: "Cable Bridge (West)", index: 80, latitude: 17.4244, longitude: 78.3685 },
      { name: "Biodiversity Park (Destination)", index: 120, latitude: 17.4244, longitude: 78.3489 }
    ];
  }
} catch (error) {
  console.error('Error loading routes.json, generating dummy data first...', error);
  // Fallback to empty if not found (should be present since we just ran the generator)
}

// In-memory simulation state
const state = {
  routeId: 'route-1',
  isPlaying: true,
  speedMultiplier: 1,
  traffic: 'clear', // 'clear', 'moderate', 'congested'
  weather: 'sunny', // 'sunny', 'rainy', 'foggy'
  baseTime: Date.now(),
  accumulatedTime: 0 // in seconds
};

// Helper function to calculate effective simulation speed and factor maps
function getEffectiveMultiplier() {
  let trafficFactor = 1.0;
  if (state.traffic === 'moderate') trafficFactor = 0.7;
  else if (state.traffic === 'congested') trafficFactor = 0.3;

  let weatherFactor = 1.0;
  if (state.weather === 'rainy') weatherFactor = 0.75;
  else if (state.weather === 'foggy') weatherFactor = 0.5;

  return {
    effectiveMultiplier: state.speedMultiplier * trafficFactor * weatherFactor,
    trafficFactor,
    weatherFactor
  };
}

// Helper function to calculate current simulation state dynamically
function getCurrentState() {
  const route = routes[state.routeId];
  if (!route) {
    return { error: 'Route not found' };
  }

  const { effectiveMultiplier, trafficFactor, weatherFactor } = getEffectiveMultiplier();

  let simulatedTime = state.accumulatedTime;
  if (state.isPlaying) {
    simulatedTime += ((Date.now() - state.baseTime) * effectiveMultiplier) / 1000;
  }

  // Each point in dummy data represents 3 seconds
  let index = Math.floor(simulatedTime / 3);
  let isCompleted = false;

  if (index >= route.points.length - 1) {
    index = route.points.length - 1;
    isCompleted = true;
    if (state.isPlaying) {
      state.isPlaying = false;
      state.accumulatedTime = (route.points.length - 1) * 3;
    }
  }

  const currentPoint = route.points[index];
  const nextPoint = route.points[Math.min(index + 1, route.points.length - 1)];
  const fraction = Math.min(Math.max((simulatedTime / 3) - index, 0), 1);

  // Scale raw speeds based on environment factors
  const rawCurrentSpeed = currentPoint.speed || 0;
  const rawNextSpeed = nextPoint.speed || 0;
  const currentScaledSpeed = Math.round(rawCurrentSpeed * trafficFactor * weatherFactor);
  const nextScaledSpeed = Math.round(rawNextSpeed * trafficFactor * weatherFactor);

  return {
    routeId: state.routeId,
    routeName: route.name,
    description: route.description,
    startName: route.startName,
    endName: route.endName,
    driverName: route.driverName || "N/A",
    driverPhone: route.driverPhone || "N/A",
    stops: route.stops || [],
    isPlaying: state.isPlaying,
    speedMultiplier: state.speedMultiplier,
    effectiveSpeedMultiplier: effectiveMultiplier,
    traffic: state.traffic,
    weather: state.weather,
    currentIndex: index,
    isCompleted: isCompleted,
    totalPoints: route.points.length,
    currentLocation: {
      latitude: currentPoint.latitude,
      longitude: currentPoint.longitude,
      bearing: currentPoint.bearing,
      speed: currentScaledSpeed,
      timestamp: currentPoint.timestamp
    },
    nextLocation: {
      latitude: nextPoint.latitude,
      longitude: nextPoint.longitude,
      bearing: nextPoint.bearing,
      speed: nextScaledSpeed,
      timestamp: nextPoint.timestamp
    },
    interpolationFraction: fraction,
    pathTraveled: route.points.slice(0, index + 1).map(p => [p.latitude, p.longitude])
  };
}

// API: Get all routes (metadata only)
app.get('/api/routes', (req, res) => {
  const routesList = Object.keys(routes).map(id => ({
    id: routes[id].id,
    name: routes[id].name,
    description: routes[id].description,
    startName: routes[id].startName,
    endName: routes[id].endName,
    driverName: routes[id].driverName,
    driverPhone: routes[id].driverPhone,
    pointsCount: routes[id].points.length
  }));
  res.json(routesList);
});

// API: Get details for a specific route
app.get('/api/routes/:id', (req, res) => {
  const route = routes[req.params.id];
  if (!route) {
    return res.status(404).json({ error: 'Route not found' });
  }
  res.json({
    id: route.id,
    name: route.name,
    description: route.description,
    startName: route.startName,
    endName: route.endName,
    driverName: route.driverName,
    driverPhone: route.driverPhone,
    stops: route.stops || [],
    points: route.points.map(p => [p.latitude, p.longitude])
  });
});

// API: Get current status of the tracking simulation
app.get('/api/simulation/status', (req, res) => {
  res.json(getCurrentState());
});

app.post('/api/simulation/control', (req, res) => {
  const { action, speedMultiplier, routeId, traffic, weather } = req.body;
  const route = routes[state.routeId];

  // Commit current accumulated time using the old effective multiplier before applying changes if playing
  const { effectiveMultiplier: oldEffectiveMultiplier } = getEffectiveMultiplier();
  if (state.isPlaying) {
    state.accumulatedTime += ((Date.now() - state.baseTime) * oldEffectiveMultiplier) / 1000;
  }
  state.baseTime = Date.now();

  if (action === 'play') {
    // Check if we were already completed, and if so, reset first
    const maxTime = route ? (route.points.length - 1) * 3 : 0;
    if (state.accumulatedTime >= maxTime) {
      state.accumulatedTime = 0;
    }
    state.isPlaying = true;
  } else if (action === 'pause') {
    state.isPlaying = false;
  } else if (action === 'reset') {
    state.accumulatedTime = 0;
    // Keep playing state if it was playing, or stay paused
  }

  if (speedMultiplier !== undefined) {
    const mult = parseFloat(speedMultiplier);
    if (!isNaN(mult) && mult > 0) {
      state.speedMultiplier = mult;
    }
  }

  if (traffic !== undefined && ['clear', 'moderate', 'congested'].includes(traffic)) {
    state.traffic = traffic;
  }

  if (weather !== undefined && ['sunny', 'rainy', 'foggy'].includes(weather)) {
    state.weather = weather;
  }

  if (routeId !== undefined && routes[routeId]) {
    state.routeId = routeId;
    state.accumulatedTime = 0;
  }

  res.json({ success: true, state: getCurrentState() });
});

// Serve frontend for all other requests
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
