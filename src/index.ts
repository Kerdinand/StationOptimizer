import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

interface Stop {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

interface Point {
  lat: number;
  lon: number;
}

const MAX_SAMPLED_MARKERS = 100;
const FULL_DETAIL_ZOOM = 15;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((value) => value.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
    } else {
      field += character;
    }
  }

  if (quoted) {
    throw new Error("The stops.txt file contains an unterminated quoted field.");
  }

  row.push(field);
  if (row.some((value) => value.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function readStops(csv: string): Stop[] {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ""));
  const header = rows.shift();
  if (!header) {
    throw new Error("The stops.txt file is empty.");
  }

  const columns = new Map(header.map((name, index) => [name, index]));
  const idIndex = columns.get("stop_id");
  const nameIndex = columns.get("stop_name");
  const latIndex = columns.get("stop_lat");
  const lonIndex = columns.get("stop_lon");
  if (idIndex === undefined || nameIndex === undefined || latIndex === undefined || lonIndex === undefined) {
    throw new Error("The stops.txt header must include stop_id, stop_name, stop_lat, and stop_lon.");
  }

  return rows.map((row, index) => {
    const lat = Number(row[latIndex]);
    const lon = Number(row[lonIndex]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new Error(`Invalid coordinates in stops.txt data row ${index + 2}.`);
    }

    const id = row[idIndex] ?? "";
    return {
      id,
      name: row[nameIndex] || id || `Stop ${index + 1}`,
      lat,
      lon,
    };
  });
}

function cross(origin: Point, a: Point, b: Point): number {
  return (a.lon - origin.lon) * (b.lat - origin.lat) - (a.lat - origin.lat) * (b.lon - origin.lon);
}

function convexHull(stops: Stop[]): Point[] {
  const points = [...new Map(stops.map(({ lat, lon }) => [`${lon},${lat}`, { lat, lon }])).values()]
    .sort((a, b) => a.lon - b.lon || a.lat - b.lat);

  if (points.length <= 1) {
    return points;
  }

  const lower: Point[] = [];
  for (const point of points) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }

  const upper: Point[] = [];
  for (const point of [...points].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function concaveHull(stops: Stop[], k = 3): Point[] {
  if (!Number.isInteger(k) || k < 3) {
    throw new RangeError("k must be an integer greater than or equal to 3.");
  }

  const points = [...new Map(stops.map(({ lat, lon }) => [`${lon},${lat}`, { lat, lon }])).values()];

  // TODO: Pick a starting point, then grow the boundary using its k nearest neighbors.
  // TODO: Reject edges that intersect the current boundary.
  // TODO: Increase k and retry if the boundary is invalid or excludes input points.
  // TODO: Return the ordered boundary vertices.
  throw new Error("Concave hull is not implemented yet.");
}

function coordinateKey(point: Point): string {
  return `${point.lat},${point.lon}`;
}

function createMapHtml(stops: Stop[], hull: Point[]): string {
  const embeddedStops = stops.map((stop, index) => ({ ...stop, index }));
  const embeddedData = JSON.stringify({ stops: embeddedStops, hull })
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Transit stops and convex hull</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    html, body, #map { height: 100%; margin: 0; }
    .map-title {
      position: absolute; z-index: 1000; top: 12px; left: 50px;
      padding: 8px 12px; background: white; border-radius: 4px;
      box-shadow: 0 1px 5px #0005; font: 14px/1.4 sans-serif;
    }
  </style>
</head>
<body>
  <div id="map-status" class="map-title" aria-live="polite">Loading stops...</div>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const data = ${embeddedData};
    const maxSampledMarkers = ${MAX_SAMPLED_MARKERS};
    const fullDetailZoom = ${FULL_DETAIL_ZOOM};
    const map = L.map("map");
    L.tileLayer("https://tile.openstreetmap.de/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    if (data.hull.length >= 3) {
      L.polygon(data.hull.map(({ lat, lon }) => [lat, lon]), {
        color: "#e11d48",
        weight: 3,
        fillColor: "#fb7185",
        fillOpacity: 0.16
      }).addTo(map).bindPopup("Convex hull");
    }

    const hullCoordinates = new Set(data.hull.map(({ lat, lon }) => \`\${lat},\${lon}\`));
    const activeMarkers = new Map();
    const markers = L.featureGroup().addTo(map);
    const status = document.getElementById("map-status");

    function createStopMarker(stop) {
      const marker = L.marker([stop.lat, stop.lon]);
      const popup = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = stop.name;
      popup.append(name);
      if (stop.id) {
        const id = document.createElement("div");
        id.textContent = "Stop ID: " + stop.id;
        popup.append(id);
      }
      marker.bindPopup(popup);
      return marker;
    }

    function updateVisibleMarkers() {
      const bounds = map.getBounds();
      const visibleStops = data.stops.filter((stop) => bounds.contains([stop.lat, stop.lon]));
      let stopsToShow;

      if (map.getZoom() >= fullDetailZoom) {
        stopsToShow = visibleStops;
      } else {
        const hullStops = new Map();
        const otherStops = [];
        for (const stop of visibleStops) {
          const key = \`\${stop.lat},\${stop.lon}\`;
          if (hullCoordinates.has(key)) {
            if (!hullStops.has(key)) hullStops.set(key, stop);
          } else {
            otherStops.push(stop);
          }
        }

        const sampledCount = Math.min(maxSampledMarkers, otherStops.length);
        const sampledStops = Array.from({ length: sampledCount }, (_, index) =>
          otherStops[Math.floor((index * otherStops.length) / sampledCount)],
        );
        stopsToShow = [...hullStops.values(), ...sampledStops];
      }

      const shownIndexes = new Set(stopsToShow.map((stop) => stop.index));
      for (const [index, marker] of activeMarkers) {
        if (!shownIndexes.has(index)) {
          markers.removeLayer(marker);
          activeMarkers.delete(index);
        }
      }
      for (const stop of stopsToShow) {
        if (!activeMarkers.has(stop.index)) {
          const marker = createStopMarker(stop);
          activeMarkers.set(stop.index, marker);
          markers.addLayer(marker);
        }
      }

      status.textContent =
        map.getZoom() >= fullDetailZoom
          ? \`Pins: \${stopsToShow.length.toLocaleString()} / \${visibleStops.length.toLocaleString()} visible (all shown at zoom \${fullDetailZoom}+)\`
          : \`Pins: \${stopsToShow.length.toLocaleString()} shown; up to \${maxSampledMarkers} sampled + hull vertices. Zoom to \${fullDetailZoom}+ to show all visible stops.\`;
    }

    if (data.hull.length > 0) {
      map.fitBounds(data.hull.map(({ lat, lon }) => [lat, lon]), { padding: [24, 24] });
    } else {
      map.setView([0, 0], 2);
    }
    map.on("moveend", updateVisibleMarkers);
    map.whenReady(updateVisibleMarkers);
  </script>
</body>
</html>
`;
}

async function main(): Promise<void> {
  const inputPath = path.resolve(process.cwd(), "stops.txt");
  const outputPath = path.resolve(process.cwd(), "map.html");
  const csv = await readFile(inputPath, "utf8");
  const stops = readStops(csv);
  if (stops.length === 0) {
    throw new Error("No stops were found in stops.txt.");
  }

  const hull = convexHull(stops);
  await writeFile(outputPath, createMapHtml(stops, hull), "utf8");
  console.log(`Created ${outputPath} with ${stops.length} stops and a ${hull.length}-point convex hull.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
