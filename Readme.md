# StationOptimizer

Generate a Leaflet map from the GTFS `stops.txt` file:

```sh
npm install
npm run create-map
```

This writes `map.html` in the project directory. Open it in a browser with an internet connection to load the Leaflet library and OpenStreetMap tiles. The map filters stops to the current viewport. Below zoom level 15, it shows up to 100 sampled markers plus one marker for each hull vertex in view; at zoom level 15 and above, it shows every stop in the viewport. The convex hull remains outlined, and clicking a marker shows the stop name and ID.