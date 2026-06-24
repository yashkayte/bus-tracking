const fs = require('fs');
const path = require('path');

// Helper to calculate bearing between two coordinates
function calculateBearing(lat1, lon1, lat2, lon2) {
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const lat1Rad = lat1 * Math.PI / 180;
  const lat2Rad = lat2 * Math.PI / 180;
  
  const y = Math.sin(dLon) * Math.cos(lat2Rad);
  const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) - Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
  
  let brng = Math.atan2(y, x) * 180 / Math.PI;
  return (brng + 360) % 360;
}

// Helper to interpolate points between waypoints
function interpolateRoute(waypoints, pointsPerSegment = 15) {
  const points = [];
  let currentTimestamp = new Date('2026-06-05T10:00:00Z');

  for (let i = 0; i < waypoints.length - 1; i++) {
    const start = waypoints[i];
    const end = waypoints[i+1];
    
    for (let j = 0; j < pointsPerSegment; j++) {
      const fraction = j / pointsPerSegment;
      const lat = start.lat + (end.lat - start.lat) * fraction;
      const lon = start.lon + (end.lon - start.lon) * fraction;
      
      // Calculate bearing to the next interpolated point or endpoint
      let nextLat, nextLon;
      if (j < pointsPerSegment - 1) {
        const nextFraction = (j + 1) / pointsPerSegment;
        nextLat = start.lat + (end.lat - start.lat) * nextFraction;
        nextLon = start.lon + (end.lon - start.lon) * nextFraction;
      } else {
        nextLat = end.lat;
        nextLon = end.lon;
      }
      
      const bearing = calculateBearing(lat, lon, nextLat, nextLon);
      
      // Simulated speed in km/h: 30-50 km/h with some variance
      const baseSpeed = start.speed || 40;
      const speed = Math.round(baseSpeed + (Math.sin(j * 0.5) * 5) + (Math.random() - 0.5) * 3);
      
      points.push({
        latitude: parseFloat(lat.toFixed(6)),
        longitude: parseFloat(lon.toFixed(6)),
        bearing: parseFloat(bearing.toFixed(1)),
        speed: speed,
        timestamp: currentTimestamp.toISOString()
      });

      // Increment timestamp by 3 seconds for each point
      currentTimestamp = new Date(currentTimestamp.getTime() + 3000);
    }
  }

  // Add final waypoint
  const lastWaypoint = waypoints[waypoints.length - 1];
  const prevPoint = points[points.length - 1];
  const finalBearing = prevPoint ? prevPoint.bearing : 0;
  points.push({
    latitude: lastWaypoint.lat,
    longitude: lastWaypoint.lon,
    bearing: finalBearing,
    speed: 0,
    timestamp: currentTimestamp.toISOString()
  });

  return points;
}

// Define Route 1: Historic Charminar to Golconda Fort Tour
const route1Waypoints = [
  { lat: 17.3616, lon: 78.4747, speed: 25 }, // Charminar
  { lat: 17.3662, lon: 78.4744, speed: 30 }, // Pathergatti
  { lat: 17.3712, lon: 78.4740, speed: 35 }, // Madina Circle
  { lat: 17.3746, lon: 78.4749, speed: 20 }, // Nayapul Bridge
  { lat: 17.3717, lon: 78.4805, speed: 40 }, // Salar Jung Museum
  { lat: 17.3740, lon: 78.4845, speed: 35 }, // Darulshifa
  { lat: 17.3780, lon: 78.4880, speed: 45 }, // Chadarghat Bridge
  { lat: 17.3828, lon: 78.4842, speed: 30 }  // Koti Market
];

// Define Route 2: Hitec City Commute (Mindspace to Gachibowli)
const route2Waypoints = [
  { lat: 17.4416, lon: 78.3812, speed: 40 }, // Mindspace Junction
  { lat: 17.4435, lon: 78.3768, speed: 50 }, // Hitec City Metro Stn
  { lat: 17.4368, lon: 78.3725, speed: 45 }, // Cyber Towers
  { lat: 17.4290, lon: 78.3755, speed: 55 }, // Jubilee Hills Road No 36
  { lat: 17.4244, lon: 78.3685, speed: 60 }, // Durgam Cheruvu Cable Bridge
  { lat: 17.4215, lon: 78.3582, speed: 50 }, // Inorbit Mall
  { lat: 17.4244, lon: 78.3489, speed: 35 }  // Bio Diversity Park
];

const routes = {
  "route-1": {
    id: "route-1",
    name: "Route 1: Old City Explorer (Charminar to Koti)",
    description: "Cruising through the historic streets of Hyderabad, crossing the Musi river past the Salar Jung Museum.",
    startName: "Charminar",
    endName: "Koti Market",
    points: interpolateRoute(route1Waypoints, 18)
  },
  "route-2": {
    id: "route-2",
    name: "Route 2: IT Corridor Commute (Mindspace to Biodiversity)",
    description: "Driving through Hitec City, across the scenic Cable Bridge, and ending near Biodiversity Park.",
    startName: "Mindspace",
    endName: "Biodiversity Park",
    points: interpolateRoute(route2Waypoints, 20)
  }
};

const outputDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

fs.writeFileSync(
  path.join(outputDir, 'routes.json'),
  JSON.stringify(routes, null, 2),
  'utf-8'
);

console.log(`Routes generated successfully!`);
console.log(`Route 1 has ${routes["route-1"].points.length} points.`);
console.log(`Route 2 has ${routes["route-2"].points.length} points.`);
