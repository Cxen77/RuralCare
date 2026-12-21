import React, { useMemo, useRef, useEffect } from 'react';
import { Platform, StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { Navigation, X } from 'lucide-react-native';
import { Colors, Radii } from '../../constants/theme';

export interface EmergencyMapIncident {
  id: string;
  _id?: string;
  emergencyType: string;
  description?: string;
  address?: string;
  latitude: number;
  longitude: number;
  status: string;
  severity?: string;
  reporterName?: string;
}

interface Props {
  incidents: EmergencyMapIncident[];
  doctorLat?: number;
  doctorLng?: number;
  selectedIncident: EmergencyMapIncident | null;
  routeCoords?: [number, number][] | null;
  onSelectIncident: (inc: EmergencyMapIncident | null) => void;
  onShowRoute: (inc: EmergencyMapIncident) => void;
  onOpenDirections: (lat: number, lng: number) => void;
  height?: number;
}

const GEOAPIFY_KEY = process.env.EXPO_PUBLIC_GEOAPIFY_API_KEY || '';
const MAP_STYLE = GEOAPIFY_KEY
  ? `https://maps.geoapify.com/v1/styles/osm-bright-grey/style.json?apiKey=${GEOAPIFY_KEY}`
  : 'https://demotiles.maplibre.org/style.json';

let NativeWebView: any = null;
try {
  NativeWebView = require('react-native-webview').WebView;
} catch {
  NativeWebView = null;
}

export const EmergencyLiveMap: React.FC<Props> = ({
  incidents,
  doctorLat = 25.9856,
  doctorLng = 85.2281,
  selectedIncident,
  routeCoords,
  onSelectIncident,
  onShowRoute,
  onOpenDirections,
  height = 250,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const webviewRef = useRef<any>(null);

  const validIncidents = useMemo(
    () => incidents.filter((i) => Number.isFinite(i.latitude) && Number.isFinite(i.longitude)),
    [incidents]
  );

  const centerLat = selectedIncident?.latitude ?? validIncidents[0]?.latitude ?? doctorLat;
  const centerLng = selectedIncident?.longitude ?? validIncidents[0]?.longitude ?? doctorLng;

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onMsg = (e: MessageEvent) => {
      try {
        const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        if (data?.type === 'emergencySelect' && data?.id) {
          const found = validIncidents.find((i) => (i.id || i._id) === data.id);
          if (found) onSelectIncident(found);
        }
      } catch {}
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [validIncidents, onSelectIncident]);

  const mapHtml = useMemo(() => {
    const markersJson = JSON.stringify(
      validIncidents.map((i) => ({
        id: i.id || i._id,
        lat: i.latitude,
        lng: i.longitude,
        status: i.status || 'reported',
        title: (i.emergencyType || 'Emergency').replace(/_/g, ' '),
      }))
    );
    const routeJson = JSON.stringify(routeCoords || []);

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.css" rel="stylesheet" />
  <script src="https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #f1f5f9; }
    .emg-wrap { position: relative; width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; cursor: pointer; }
    .emg-ring { position: absolute; width: 38px; height: 38px; border-radius: 50%; animation: pulse 1.8s ease-out infinite; }
    .emg-dot { width: 24px; height: 24px; border-radius: 50%; border: 2.5px solid #fff; color: #fff; font: 700 13px/1 sans-serif; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
    .doc-dot { width: 14px; height: 14px; border-radius: 50%; background: #087F8C; border: 2.5px solid #fff; box-shadow: 0 0 0 5px rgba(8,127,140,0.2); }
    @keyframes pulse { 0% { transform: scale(0.75); opacity: 0.7; } 100% { transform: scale(1.45); opacity: 0; } }
    .maplibregl-ctrl-attrib, .maplibregl-ctrl-logo { display: none !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var incidents = ${markersJson};
    var routeCoords = ${routeJson};
    var docLat = ${Number(doctorLat) || 25.9856};
    var docLng = ${Number(doctorLng) || 85.2281};
    var cLat = ${Number(centerLat) || 25.9856};
    var cLng = ${Number(centerLng) || 85.2281};
    var COLORS = { reported: '#DC2626', verified: '#D97706', dispatched: '#0284C7', resolved: '#16A34A' };

    var map = new maplibregl.Map({
      container: 'map',
      style: '${MAP_STYLE}',
      center: [cLng, cLat],
      zoom: 12,
      attributionControl: false
    });

    function notifySelect(id) {
      var msg = JSON.stringify({ type: 'emergencySelect', id: id });
      try { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg); } catch (e) {}
      try { window.parent.postMessage(msg, '*'); } catch (e) {}
    }

    map.on('load', function() {
      var docEl = document.createElement('div');
      docEl.className = 'doc-dot';
      new maplibregl.Marker({ element: docEl }).setLngLat([docLng, docLat]).addTo(map);

      var bounds = new maplibregl.LngLatBounds();
      var hasBounds = false;
      incidents.forEach(function(item) {
        var color = COLORS[item.status] || '#DC2626';
        var wrap = document.createElement('div');
        wrap.className = 'emg-wrap';
        var ring = document.createElement('div');
        ring.className = 'emg-ring';
        ring.style.background = color + '44';
        var dot = document.createElement('div');
        dot.className = 'emg-dot';
        dot.style.background = color;
        dot.textContent = '!';
        wrap.appendChild(ring);
        wrap.appendChild(dot);
        wrap.addEventListener('click', function() { notifySelect(item.id); });
        new maplibregl.Marker({ element: wrap }).setLngLat([item.lng, item.lat]).addTo(map);
        bounds.extend([item.lng, item.lat]);
        hasBounds = true;
      });

      if (routeCoords && routeCoords.length > 1) {
        map.addSource('route', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: routeCoords } }
        });
        map.addLayer({
          id: 'route-casing',
          type: 'line',
          source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#FFFFFF', 'line-width': 7, 'line-opacity': 0.9 }
        });
        map.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#087F8C', 'line-width': 4 }
        });
        bounds.extend([docLng, docLat]);
        routeCoords.forEach(function(c) { bounds.extend(c); });
        map.fitBounds(bounds, { padding: 36, maxZoom: 15, duration: 400 });
      } else if (hasBounds && incidents.length > 1) {
        map.fitBounds(bounds, { padding: 40, maxZoom: 14, duration: 300 });
      }
    });
  </script>
</body>
</html>`;
  }, [validIncidents, doctorLat, doctorLng, centerLat, centerLng, routeCoords]);

  return (
    <View style={[styles.wrap, { height }]}>
      {Platform.OS === 'web' ? (
        <iframe
          ref={iframeRef as any}
          srcDoc={mapHtml}
          style={{ width: '100%', height: '100%', border: 'none', borderRadius: 10 }}
          title="Live Emergency Map"
        />
      ) : NativeWebView ? (
        <NativeWebView
          ref={webviewRef}
          originWhitelist={['*']}
          source={{ html: mapHtml }}
          style={styles.webview}
          javaScriptEnabled
          domStorageEnabled
          onMessage={(event: any) => {
            try {
              const data = JSON.parse(event.nativeEvent.data);
              if (data?.type === 'emergencySelect' && data?.id) {
                const found = validIncidents.find((i) => (i.id || i._id) === data.id);
                if (found) onSelectIncident(found);
              }
            } catch {}
          }}
        />
      ) : null}

      {selectedIncident && (
        <View style={styles.popup}>
          <View style={styles.popupHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.popupTitle} numberOfLines={1}>
                {(selectedIncident.emergencyType || 'Emergency').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
              </Text>
              <Text style={styles.popupSub} numberOfLines={1}>
                {selectedIncident.address || `${selectedIncident.latitude.toFixed(4)}, ${selectedIncident.longitude.toFixed(4)}`}
              </Text>
            </View>
            <TouchableOpacity onPress={() => onSelectIncident(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          </View>
          <View style={styles.popupActions}>
            <TouchableOpacity
              style={styles.routeBtn}
              onPress={() => onShowRoute(selectedIncident)}
              activeOpacity={0.75}
            >
              <Text style={styles.routeBtnText}>{routeCoords?.length ? 'Hide route' : 'Show route'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dirBtn}
              onPress={() => {
                onOpenDirections(selectedIncident.latitude, selectedIncident.longitude);
                onSelectIncident(null);
              }}
              activeOpacity={0.8}
            >
              <Navigation size={13} color="#FFFFFF" strokeWidth={2} />
              <Text style={styles.dirBtnText}>Go</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: Radii.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.outlineLight,
    backgroundColor: '#F1F5F9',
    position: 'relative',
  },
  webview: { flex: 1, backgroundColor: '#F1F5F9' },
  popup: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: Colors.outlineLight,
    gap: 8,
  },
  popupHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  popupTitle: { fontSize: 13, fontWeight: '600', color: Colors.onSurface },
  popupSub: { fontSize: 11, color: '#64748B', marginTop: 1 },
  popupActions: { flexDirection: 'row', gap: 8 },
  routeBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.outlineLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeBtnText: { fontSize: 12, fontWeight: '600', color: Colors.primary },
  dirBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    paddingVertical: 7,
    borderRadius: Radii.sm,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dirBtnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
});
