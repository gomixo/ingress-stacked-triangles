// ==UserScript==
// @name         嵌套三角
// @id           double-anchor-planner@local
// @namespace    local.ingress.double-anchor-planner
// @version      0.6.0
// @description  Manage anchor groups and plan nested fields in IITC with Draw Tools.
// @category     Layer
// @depends      draw-tools@breunigs
// @match        https://intel.ingress.com/*
// @grant        none
// ==/UserScript==

(function install() {
  'use strict';

  function wrapper(testing) {
    'use strict';

    const displayName = '嵌套三角';
    const version = '0.6.0'; // Keep in sync with the userscript metadata.
    const historyLimit = 3;
    const vertexMinZoom = 15;
    const regionLabelHideThroughZoom = 13;
    const radians = Math.PI / 180;
    const epsilon = 1e-10;
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = v => {
      const length = Math.hypot(...v);
      return length > epsilon ? v.map(n => n / length) : null;
    };
    const edgeKey = (a, b) => a.id < b.id ? a.id + '_' + b.id : b.id + '_' + a.id;
    const samePosition = (a, b) => a.id === b.id ||
      (Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(longitudeFrom(a.lng, b.lng)) < 1e-7);

    function longitudeFrom(lng, origin) {
      return (((lng - origin + 180) % 360) + 360) % 360 - 180;
    }

    function position(point) {
      const lat = point.lat * radians;
      const lng = point.lng * radians;
      return [Math.cos(lat) * Math.cos(lng), Math.cos(lat) * Math.sin(lng), Math.sin(lat)];
    }

    function distance(a, b) {
      return vectorDistance(position(a), position(b));
    }

    const vectorDistance = (a, b) => 6371000 * Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));

    const validBaseline = (a, b) => !samePosition(a, b) && Math.hypot(...cross(position(a), position(b))) > epsilon;

    function linkArc(from, to) {
      const start = position(from);
      const end = position(to);
      const normal = unit(cross(start, end));
      return normal && { start, end, normal };
    }

    function arcsCross(a, b) {
      // The two minor arcs must straddle the planes at the same intersection, not at opposite poles.
      const aStart = dot(b.normal, a.start);
      const aEnd = dot(b.normal, a.end);
      const bStart = dot(a.normal, b.start);
      const bEnd = dot(a.normal, b.end);
      return (aStart > epsilon && aEnd < -epsilon && bStart < -epsilon && bEnd > epsilon) ||
        (aStart < -epsilon && aEnd > epsilon && bStart > epsilon && bEnd < -epsilon);
    }

    function conflictingLinks(plannedArcs, links) {
      const conflicts = [];
      for (const link of Object.values(links || {})) {
        const points = link.getLatLngs?.();
        if (!points?.[0] || !points[1]) continue;
        const arc = linkArc(points[0], points[1]);
        if (arc && plannedArcs.some(planned => arcsCross(planned, arc))) conflicts.push(points);
      }
      return conflicts;
    }

    function territory(a, b, point) {
      const A = position(a);
      const B = position(b);
      const P = position(point);
      const ab = cross(A, B);
      const signed = dot(ab, P);
      const side = Math.abs(signed) <= epsilon * Math.hypot(...ab) ? 0 : Math.sign(signed);
      const area = Math.atan2(Math.abs(signed), 1 + dot(A, B) + dot(B, P) + dot(P, A));
      return { point, side, area, P, bp: unit(cross(B, P)), pa: unit(cross(P, A)) };
    }

    function inside(inner, outer) {
      return inner.side === outer.side && inner.side !== 0 && !!outer.bp && !!outer.pa &&
        dot(outer.bp, inner.P) * outer.side > epsilon && dot(outer.pa, inner.P) * outer.side > epsilon;
    }

    function pointInRegion(point, polygon) {
      let insideRegion = false;
      const x = longitudeFrom(point.lng, polygon[0].lng);
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[j];
        const b = polygon[i];
        const ax = longitudeFrom(a.lng, polygon[0].lng);
        const bx = longitudeFrom(b.lng, polygon[0].lng);
        const det = (bx - ax) * (point.lat - a.lat) - (b.lat - a.lat) * (x - ax);
        if (Math.abs(det) < 1e-12 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) &&
          point.lat >= Math.min(a.lat, b.lat) && point.lat <= Math.max(a.lat, b.lat)) return true;
        if ((a.lat > point.lat) !== (b.lat > point.lat) &&
          x < ax + (bx - ax) * (point.lat - a.lat) / (b.lat - a.lat)) insideRegion = !insideRegion;
      }
      return insideRegion;
    }

    function better(a, b) {
      return !b || a.pinned > b.pinned || (a.pinned === b.pinned &&
        (a.layers > b.layers || (a.layers === b.layers && a.meters < b.meters)));
    }

    function longestChain(candidates, pins) {
      const sorted = candidates.slice().sort((a, b) => a.area - b.area || a.point.id.localeCompare(b.point.id));
      const scores = [];
      let best;
      for (let i = 0; i < sorted.length; i++) {
        const node = sorted[i];
        const pinned = Number(pins.has(node.point.id));
        let score = { pinned, layers: 1, meters: 0, previous: -1, index: i };
        for (let j = 0; j < i; j++) {
          const before = scores[j];
          if (before.pinned + pinned < score.pinned ||
              (before.pinned + pinned === score.pinned && before.layers + 1 < score.layers) ||
              !inside(sorted[j], node)) continue;
          const candidate = {
            pinned: before.pinned + pinned, layers: before.layers + 1,
            meters: before.meters + vectorDistance(sorted[j].P, node.P), previous: j, index: i
          };
          if (better(candidate, score)) score = candidate;
        }
        scores.push(score);
        if (better(score, best)) best = score;
      }
      if (!best || best.pinned !== pins.size) return { chain: [], invalidPins: pins.size > 0 };
      const chain = [];
      for (let pick = best.index; pick !== -1; pick = scores[pick].previous) chain.push(sorted[pick]);
      return { chain: chain.reverse(), invalidPins: false };
    }

    function listPortals(pair, includeDisabled = false) {
      const points = new Map();
      for (const region of pair.regions) {
        if (!includeDisabled && region.enabled === false) continue;
        for (const point of region.points) points.set(point.id, point);
      }
      return points;
    }

    function planFields(pair, chain) {
      // Draw the larger nested fields first so the small triangles stay on top.
      const fields = chain.slice().reverse().map(({ point }) => ({
        id: 'layer-' + point.id, points: [pair.a, pair.b, point], side: false
      }));
      for (let i = 1; i < chain.length; i++) {
        const inner = chain[i - 1].point;
        const outer = chain[i].point;
        fields.push({ id: 'side-a-' + outer.id, points: [pair.a, inner, outer], side: true });
        fields.push({ id: 'side-b-' + outer.id, points: [pair.b, inner, outer], side: true });
      }
      return fields;
    }

    const muFieldKey = points => JSON.stringify(points.map(point => point.id).sort());

    function updateMuEstimate(previous, plannedFields) {
      const fields = new Map();
      for (const field of plannedFields) {
        const key = muFieldKey(field.points);
        if (!fields.has(key)) fields.set(key, field);
      }
      const signature = JSON.stringify([...fields].sort(([a], [b]) => a.localeCompare(b)).map(([key, field]) =>
        [key, field.points.slice().sort((a, b) => a.id.localeCompare(b.id)).map(({ lat, lng }) => [lat, lng])]));
      if (signature === previous?.signature) {
        previous.fields = fields;
        return previous;
      }
      // ponytail: keep results for the current geometry only. Cache per Field if reusing them across drafts matters.
      previous?.controller?.abort();
      return { fields, signature, results: new Map(), controller: null, finished: false, notice: '' };
    }

    async function requestMuFields(estimate, controller) {
      const pending = [...estimate.fields].filter(([key]) => !estimate.results.has(key));
      const batchSize = 50;
      for (let offset = 0; offset < pending.length; offset += batchSize) {
        const batch = pending.slice(offset, offset + batchSize);
        const timeout = setTimeout(() => controller.abort(), 25000);
        try {
          const fields = batch.map(([, { points }], index) => ({
            id: String(index),
            coordinates: points.map(({ lat, lng }) => lat.toFixed(6) + ',' + lng.toFixed(6))
          }));
          const response = await fetch('https://duckmubot-production.dickhard.workers.dev/compat/getMUbulk', {
            method: 'POST', credentials: 'omit', signal: controller.signal,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields })
          });
          if (response.status === 429) return 'DuckMU 请求过多，请稍后重试。';
          if (!response.ok) return 'DuckMU 暂不可用，请重试。';
          const data = await response.json();
          if (controller.signal.aborted) return 'DuckMU 估算超时，请重试。';
          if (!Array.isArray(data?.results)) return 'DuckMU 返回了无法读取的估算结果。';
          batch.forEach(([key], index) => {
            const item = data.results[index];
            if (item?.id === String(index) && item.ok === true && Number.isSafeInteger(item.mu) && item.mu >= 0) {
              estimate.results.set(key, item.mu);
            }
          });
        } catch {
          return controller.signal.aborted ? 'DuckMU 估算超时，请重试。' : '无法读取 DuckMU 的估算结果，请重试。';
        } finally {
          clearTimeout(timeout);
        }
      }
      return '';
    }

    function makePlan(pair) {
      const [from, to] = pair.reverse ? [pair.a, pair.b] : [pair.b, pair.a];
      const base = { from, to, valid: validBaseline(from, to) };
      const points = listPortals(pair);
      const excluded = new Set(pair.excluded);
      const available = [];
      for (const point of points.values()) {
        if (samePosition(point, pair.a) || samePosition(point, pair.b)) continue;
        const triangle = territory(pair.a, pair.b, point);
        if (!triangle.side || !triangle.bp || !triangle.pa || (pair.side && triangle.side !== pair.side)) continue;
        available.push(triangle);
      }
      const allPoints = pair.regions.some(region => region.enabled === false) ? listPortals(pair, true) : points;
      const isUnchecked = id => !points.has(id) && allPoints.has(id);
      const trial = pair.trial && !isUnchecked(pair.trial.point) ? pair.trial : null;
      const pins = new Set((trial ? [trial.point] : pair.pins).filter(id => !isUnchecked(id)));
      const automatic = available.filter(({ point }) => pins.has(point.id) ||
        (!excluded.has(point.id) && point.id !== trial?.replaced));
      const route = base.valid ? longestChain(automatic, pins) : { chain: [] };
      route.chain.forEach((node, index) => {
        const targets = [pair.a, pair.b];
        if (index) targets.push(route.chain[index - 1].point);
        node.edges = targets.map(target => ({ from: node.point, to: target }));
      });
      const edges = route.chain.length ? [base, ...route.chain.flatMap(node => node.edges)] : [];
      const keys = new Map([pair.a, pair.b, ...route.chain.map(node => node.point)].map(point => [point.id, 0]));
      for (const edge of edges) keys.set(edge.to.id, keys.get(edge.to.id) + 1);
      return { ...route, base, available, edges, keys, points, fields: planFields(pair, route.chain) };
    }

    function tryPortal(pair, plan, index, point) {
      const match = plan.available.find(node => node.point.id === point.id);
      const original = plan.chain[index]?.point;
      if (!original || !match || plan.chain.some((node, i) => i !== index && node.point.id === point.id)) return false;
      if (original.id !== point.id) {
        pair.pins = [];
        pair.trial = { point: point.id, replaced: original.id };
      }
      return true;
    }

    const baselineId = 'local-double-anchor-draft-baseline';
    const drawPrefix = pair => 'double-anchor-' + pair.id + '-';
    const coordinates = points => points.map(({ lat, lng }) => ({ lat, lng }));
    const defaultTransparency = 99;
    const defaultColor = '#a24ac3';
    const customColor = value => /^#[\da-f]{6}$/i.test(value) ? value : null;
    const transparency = value => Number.isInteger(value) && value >= 90 && value <= 100 ? value : defaultTransparency;
    const drawingColor = (drawTools, pair) => customColor(pair.color) || drawTools?.currentColor || defaultColor;

    function styleDrawnFields(drawTools) {
      if (!drawTools?.drawnItems || drawTools.editing) return;
      for (const item of drawTools.drawnItems.getLayers()) {
        const itemId = item._drawToolsId;
        if (!itemId?.startsWith('double-anchor-') || !item.options?.fill) continue;
        // Draw Tools preserves custom IDs and colors, while fill opacity is a runtime option.
        const suffix = /~t(\d+)$/.exec(itemId);
        const fillOpacity = drawTools.polygonOptions?.fillOpacity === 0 ? 0 : (100 - transparency(Number(suffix?.[1]))) / 100;
        item.setStyle({ fillOpacity, weight: 1.5 });
      }
    }

    function replaceDrawItems(drawTools, owns, items) {
      const group = drawTools.drawnItems;
      const old = group.getLayers().filter(owns);
      if (!old.length && !items.length) return;
      old.forEach(layer => group.removeLayer(layer));
      try {
        // Import also notifies Cross Links when the old draft is removed without a replacement.
        drawTools.import(items);
        drawTools.save();
      } catch (error) {
        for (const layer of group.getLayers()) {
          if (owns(layer)) group.removeLayer(layer);
        }
        old.forEach(layer => group.addLayer(layer));
        try { drawTools.import([]); drawTools.save(); } catch { /* Preserve the original error. */ }
        throw error;
      }
    }

    function drawPlan(drawTools, pair, fields) {
      const prefix = drawPrefix(pair);
      const suffix = '~t' + transparency(pair.transparency);
      const color = drawingColor(drawTools, pair);
      const items = fields.filter(field => !field.side).map(field => ({
        type: 'polygon', id: prefix + field.id + suffix, color,
        latLngs: coordinates(field.points)
      }));
      replaceDrawItems(drawTools, item => item._drawToolsId === baselineId || item._drawToolsId?.startsWith(prefix), items);
      styleDrawnFields(drawTools);
    }

    function planningDraft({ side = 0, reverse = false, regions = [], pins = [], excluded = [], trial = null } = {}) {
      return { side, reverse, regions, pins, excluded, trial };
    }

    function migrateState(saved) {
      const pairs = Array.isArray(saved?.pairs) ? saved.pairs.map(pair => ({
        id: pair.id, a: pair.a, b: pair.b, ...planningDraft(pair),
        color: customColor(pair.color), transparency: transparency(pair.transparency),
        history: Array.isArray(pair.history) ? pair.history.slice() : []
      })) : [];
      for (const entry of Array.isArray(saved?.history) ? saved.history : []) {
        const snapshot = entry.pair;
        if (!snapshot?.id || !snapshot.a || !snapshot.b) continue;
        let pair = pairs.find(group => group.id === snapshot.id);
        if (!pair) {
          pair = {
            id: snapshot.id, a: snapshot.a, b: snapshot.b, ...planningDraft(snapshot),
            color: null, transparency: defaultTransparency, history: []
          };
          pairs.push(pair);
        }
        pair.history.push({ time: entry.time, layers: entry.layers, reason: entry.reason, draft: planningDraft(snapshot) });
      }
      for (const pair of pairs) {
        pair.history = pair.history.sort((a, b) => b.time - a.time).slice(0, historyLimit);
      }
      return { pairs, active: pairs.some(pair => pair.id === saved?.active) ? saved.active : null };
    }

    const syncKey = pair => 'group:' + edgeKey(pair.a, pair.b);
    const groupEntries = pairs => Object.fromEntries(pairs.map(pair => [syncKey(pair), pair]));
    const serialized = value => JSON.stringify(value);
    const hasCoordinates = point => Number.isFinite(point?.lat) && Number.isFinite(point?.lng);
    const isSyncPortal = point => hasCoordinates(point) && typeof point.id === 'string' &&
      typeof point.title === 'string';
    const isSyncDraft = draft => Array.isArray(draft?.regions) && Array.isArray(draft.pins) &&
      Array.isArray(draft.excluded) && draft.regions.every(region =>
        Array.isArray(region?.area) && region.area.length >= 3 && region.area.every(hasCoordinates) &&
        Array.isArray(region.points) && region.points.every(isSyncPortal));

    function mergeSyncGroups(local, remote) {
      const merged = {};
      for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
        if (!key.startsWith('group:')) continue;
        const versions = new Map();
        for (const source of [local[key], remote[key]]) {
          if (!Array.isArray(source)) continue;
          for (const version of source) {
            if (typeof version?.id !== 'string' || !Number.isFinite(version.time) ||
                !version.clock || Array.isArray(version.clock) || typeof version.clock !== 'object' ||
                !Object.values(version.clock).every(value => Number.isSafeInteger(value) && value > 0)) continue;
            const pair = version.pair;
            if (pair !== null && (!isSyncPortal(pair?.a) || !isSyncPortal(pair.b) || typeof pair.id !== 'string' ||
                syncKey(pair) !== key || !isSyncDraft(pair) || !Array.isArray(pair.history) ||
                pair.history.length > historyLimit || !pair.history.every(entry => isSyncDraft(entry?.draft)))) continue;
            versions.set(version.id, version);
          }
        }
        const candidates = [...versions.values()];
        const count = (clock, actor) => Object.hasOwn(clock, actor) ? clock[actor] : 0;
        const dominates = (clock, other) =>
          Object.keys(other).every(actor => count(clock, actor) >= other[actor]) &&
          Object.keys(clock).some(actor => clock[actor] > count(other, actor));
        const heads = candidates.filter(version => !candidates.some(other => dominates(other.clock, version.clock)));
        // A deletion can remove a known draft, but cannot discard an edit it never saw.
        heads.sort((a, b) => Number(!!b.pair) - Number(!!a.pair) || b.time - a.time || a.id.localeCompare(b.id));
        if (heads.length) merged[key] = heads;
      }
      return merged;
    }

    function recordSyncGroup(heads, pair, actor, revision, time, resolve = false) {
      const clock = Object.create(null);
      for (const head of resolve || !pair ? heads : heads.slice(0, 1)) {
        for (const [device, count] of Object.entries(head.clock)) {
          clock[device] = Math.max(clock[device] || 0, count);
        }
      }
      clock[actor] = (clock[actor] || 0) + 1;
      const updated = Math.max(time, ...heads.map(head => head.time + 1));
      return [...heads, { id: revision, time: updated, clock, pair: pair ? structuredClone(pair) : null }];
    }

    if (testing) return {
      conflictingLinks, distance, drawPlan, linkArc, makePlan, mergeSyncGroups, migrateState, pointInRegion,
      recordSyncGroup, requestMuFields, styleDrawnFields, syncKey, tryPortal, updateMuEstimate
    };

    const storageKey = 'iitc-double-anchor-planner-v1';
    const positionKey = storageKey + '-panel-position';
    const syncPlugin = 'doubleAnchorPlanner';
    const syncField = 'anchorGroups';
    const id = () => window.crypto.randomUUID();
    let saved, savedPosition;
    try {
      saved = JSON.parse(window.localStorage.getItem(storageKey));
    } catch { /* Use an empty workspace if the previous data is unreadable. */ }
    try {
      savedPosition = JSON.parse(window.localStorage.getItem(positionKey));
    } catch { /* Use the default panel position. */ }
    const state = migrateState(saved);
    const syncActor = id();
    let syncGroups = mergeSyncGroups({}, saved?.syncGroups || {});
    let trackedPairs = serialized(groupEntries(state.pairs));
    let syncRegistered = false;
    let syncTimer;

    const map = () => window.map;
    const layer = () => window.plugin.drawTools;
    const mapRequest = () => window.IITC.map?.request || window.mapDataRequest;
    const mapStatus = () => mapRequest()?.getStatus?.()?.short;
    const current = () => state.pairs.find(pair => pair.id === state.active);
    const snapshot = pair => pair && { id: pair.id, data: JSON.stringify(planningDraft(pair)) };
    let savedDraft = snapshot(current());
    let panel, panelBody, expandHandle, resizeHandle, overlay, drawing, draft;
    let minimized = false;
    let expandedScrollTop = 0;
    let vertexMarkers;
    let conflictLayer, conflictFrame;
    let plannedArcs = [];
    let nameLayer, nameLeaders;
    let planNames = [];
    let focusedName;
    let nameFrame = 0;
    let mapMoving = false;
    let message = '';
    let muEstimate;
    let skippedListOpen = false;
    const collapsed = new Set();
    let commPanels;
    let panelPosition = Number.isFinite(savedPosition?.x) && Number.isFinite(savedPosition?.y) ?
      { x: savedPosition.x, y: savedPosition.y } : { x: 49, y: 58 };
    let preferredHeight = Number.isFinite(savedPosition?.height) && savedPosition.height > 0 ?
      savedPosition.height : undefined;
    let panelDrag;
    let mapLoaded = false;
    let refreshTimer;
    let initialized = false;

    function selectedPortal() {
      return readPortal(window.selectedPortal, window.portals?.[window.selectedPortal]);
    }

    function readPortal(guid, marker) {
      if (!guid || !marker?.getLatLng) return null;
      const { lat, lng } = marker.getLatLng().wrap();
      const title = marker.options.data?.title || window.IITC.portal?.details?.get(guid)?.title;
      return { id: guid, lat, lng, title: title || lat.toFixed(6) + ', ' + lng.toFixed(6) };
    }

    function loadedPortals(area) {
      const points = [];
      const bounds = map().getBounds();
      for (const [guid, marker] of Object.entries(window.portals || {})) {
        if (!marker.getLatLng || !bounds.contains(marker.getLatLng())) continue;
        const point = readPortal(guid, marker);
        if (point && pointInRegion(point, area)) points.push(point);
      }
      return points;
    }

    function save(next = snapshot(current()), received, resolvedKey) {
      try {
        const pairs = groupEntries(state.pairs);
        const nextPairs = serialized(pairs);
        const trackSync = syncRegistered || Boolean(saved?.syncGroups);
        let groups = received || syncGroups;
        if (trackSync && !received) {
          const previous = JSON.parse(trackedPairs);
          groups = { ...syncGroups };
          for (const key of new Set([...Object.keys(previous), ...Object.keys(pairs)])) {
            if (key === resolvedKey || !groups[key] || serialized(previous[key]) !== serialized(pairs[key])) {
              groups[key] = recordSyncGroup(groups[key] || [], pairs[key], syncActor, id(), Date.now(), key === resolvedKey);
            }
          }
          groups = mergeSyncGroups(groups, {});
        }
        window.localStorage.setItem(storageKey, serialized(trackSync ? { ...state, syncGroups: groups } : state));
        savedDraft = next;
        trackedPairs = nextPairs;
        syncGroups = groups;
        if (syncRegistered && !received) {
          clearTimeout(syncTimer);
          syncTimer = setTimeout(syncWithDrive, 600);
        }
        return true;
      } catch {
        message = '浏览器未能保存这次修改，请检查本地存储空间。';
        return false;
      }
    }

    function syncWithDrive() {
      const sync = window.plugin.sync;
      // Sync 0.6.1 does not expose getFileMap; its registered map still contains the last file it read.
      const registration = sync?.registeredPluginsFields?.get(syncPlugin, syncField);
      if (!registration?.initialized || !sync.authorizer?.isAuthed?.() ||
          drawing || dragging || panelDrag || draft || pointMenuOpen) return;
      const remote = sync.getFileMap?.(syncPlugin, syncField) ?? registration.map;
      if (!remote || Array.isArray(remote) || typeof remote !== 'object') return;
      const merged = mergeSyncGroups(syncGroups, remote);
      if (serialized(merged) !== serialized(syncGroups)) {
        const previous = state.pairs;
        const active = state.active;
        const pairs = groupEntries(previous);
        for (const [key, [head]] of Object.entries(merged)) {
          if (head.id === syncGroups[key]?.[0]?.id && Boolean(pairs[key]) === Boolean(head.pair)) continue;
          if (head.pair) pairs[key] = { ...structuredClone(head.pair), id: pairs[key]?.id || head.pair.id };
          else delete pairs[key];
        }
        state.pairs = Object.values(pairs);
        if (!current()) state.active = null;
        if (!save(snapshot(current()), merged)) {
          state.pairs = previous;
          state.active = active;
          render();
          return;
        }
        render();
      }
      const dirty = Object.keys(merged).filter(key => serialized(merged[key]) !== serialized(remote[key]));
      if (!dirty.length) return;
      window.plugin[syncPlugin][syncField] = merged;
      try {
        sync.updateMap(syncPlugin, syncField, dirty);
      } catch (error) {
        console.warn(displayName + ' · Sync', error);
      }
    }

    function registerPlanningSync() {
      const sync = window.plugin.sync;
      if (syncRegistered || !sync?.registerMapForSync) return;
      syncRegistered = true;
      if (!save()) { syncRegistered = false; render(); return; }
      window.plugin[syncPlugin] = { [syncField]: syncGroups };
      sync.registerMapForSync(syncPlugin, syncField, undefined, syncWithDrive);
    }

    function resolvePlanningConflict(pair, version) {
      const before = structuredClone(pair);
      Object.assign(pair, structuredClone(version.pair), { id: pair.id });
      if (!save(snapshot(pair), undefined, syncKey(pair))) Object.assign(pair, before);
      render();
    }

    function change(note = '', reason = '调整前草案') {
      message = note;
      const pair = current();
      const next = snapshot(pair);
      const history = pair?.history;
      if (savedDraft && next && next.id === savedDraft.id && next.data !== savedDraft.data) {
        const previous = JSON.parse(savedDraft.data);
        if (previous.regions.length) {
          const entry = {
            time: Date.now(), draft: previous, layers: makePlan({ ...pair, ...previous }).chain.length, reason
          };
          pair.history = [entry, ...history.filter(item => JSON.stringify(item.draft) !== savedDraft.data)]
            .slice(0, historyLimit);
        }
      }
      if (!save(next) && pair) pair.history = history;
      render();
    }

    function newPair(a, b) {
      return { id: id(), a, b, ...planningDraft(), color: null, transparency: defaultTransparency, history: [] };
    }

    function selectPair(pair, note = '') {
      state.active = pair?.id || null;
      draft = null;
      focusedName = null;
      skippedListOpen = false;
      collapsed.delete('regions');
      change(note);
    }

    function restore(pair, entry) {
      Object.assign(pair, JSON.parse(JSON.stringify(entry.draft)));
      map().fitBounds([pair.a, pair.b, ...pair.regions.flatMap(region => region.area)], { padding: [30, 30] });
      change('已恢复本组历史规划为当前草案。', '恢复历史前');
    }

    function deletePair(pair) {
      const synced = syncRegistered || Boolean(saved?.syncGroups);
      if (!window.confirm('删除「' + pair.a.title + ' / ' + pair.b.title + '」？\n' +
        '本组草案及 ' + pair.history.length + ' 条历史将被删除。' +
        (synced ? '删除会同步到其他设备。' : '') + '已上图的三角形可在 Draw Tools 里管理。')) return;
      const previous = state.pairs;
      state.pairs = previous.filter(group => group.id !== pair.id);
      state.active = null;
      if (!save()) {
        state.pairs = previous;
        state.active = pair.id;
        render();
        return;
      }
      selectPair(null, '已删除该锚点组。');
    }

    function resetPlanning(pair) {
      pair.pins = [];
      pair.excluded = [];
      pair.trial = null;
      change('已按本组选区恢复初始规划。', '恢复初始规划前');
    }

    function startAnchorSelection() {
      draft = {};
      message = '';
      render();
    }

    function setAnchor() {
      const point = selectedPortal();
      if (!point) { message = '先在地图上选中一个 Portal。'; render(); return; }
      if (!draft?.a) {
        draft = { a: point };
        message = '';
        render();
        return;
      }
      finishAnchorSelection(draft.a, point);
    }

    function replaceAnchor() {
      const pair = current();
      const role = draft.role;
      const point = selectedPortal();
      if (!point) return;
      if (samePosition(point, pair[role])) {
        message = '请点击一个新的 Portal。';
        render();
        return;
      }
      finishAnchorSelection(role === 'a' ? point : pair.a, role === 'b' ? point : pair.b);
    }

    function finishAnchorSelection(a, b) {
      if (!validBaseline(a, b)) {
        message = '请选两个不同且可组成底边的 Portal。';
        render();
        return;
      }
      const key = edgeKey(a, b);
      const source = current();
      const existing = state.pairs.find(pair => edgeKey(pair.a, pair.b) === key);
      const pair = existing || newPair(a, b);
      if (!existing) {
        if (source) pair.regions = structuredClone(source.regions);
        state.pairs.push(pair);
      }
      selectPair(pair, source && existing && source !== existing ? '已打开这两个锚点的已保存规划。' : '');
    }

    function drawRegion() {
      const pair = current();
      if (!pair || drawing) return;
      if (!layer() || !L.Draw?.Polygon) { message = '请在 IITC 中启用 Draw Tools。'; render(); return; }
      const trace = L.layerGroup().addTo(map());
      (L.geodesicPolyline || L.polyline)(coordinates([pair.a, pair.b]), {
        pane: 'dap-selection', className: 'dap-baseline-guide', color: '#ff6f79', weight: 3, interactive: false
      }).addTo(trace);
      const outline = L.polyline([], {
        pane: 'dap-selection', className: 'dap-selection-outline', color: '#92ffff', interactive: false, weight: 4
      }).addTo(trace);
      const vertices = L.layerGroup().addTo(trace);
      const DrawRegion = L.Draw.Polygon.extend({
        _vertexChanged(latLng, added) {
          L.Draw.Polygon.prototype._vertexChanged.call(this, latLng, added);
          const points = this._poly.getLatLngs();
          outline.setLatLngs(points);
          vertices.clearLayers();
          for (const point of points) {
            L.circleMarker(point, {
              pane: 'dap-selection', interactive: false, radius: 4,
              weight: 2, color: '#92ffff', fillColor: '#183b4a', fillOpacity: 1
            }).addTo(vertices);
          }
        },
        _fireCreatedEvent() {
          const area = this._poly.getLatLngs().map(({ lat, lng }) => ({ lat, lng }));
          if (area.length < 3) return;
          const points = loadedPortals(area);
          const region = { id: id(), area, points };
          pair.regions.push(region);
          change(points.length ? '' : '选区已保存。放大地图后可补抓 Portal。');
        }
      });
      const tool = new DrawRegion(map(), {
        allowIntersection: false, showArea: false, repeatMode: false,
        shapeOptions: { stroke: false, fill: false }
      });
      drawing = tool;
      tool.once('disabled', () => { trace.remove(); drawing = null; render(); });
      tool.enable();
      render();
    }

    function refreshRegion(region) {
      if (!mapLoaded) { message = '等地图加载完成后再补抓。'; render(); return; }
      const previous = new Map(region.points.map(point => [point.id, point]));
      for (const point of loadedPortals(region.area)) previous.set(point.id, point);
      const added = previous.size - region.points.length;
      region.points = [...previous.values()];
      change('选区本次新增 ' + added + ' 个 Portal。');
    }

    function removeRegion(pair, region) {
      pair.regions = pair.regions.filter(entry => entry.id !== region.id);
      const remaining = listPortals(pair, true);
      pair.pins = pair.pins.filter(key => remaining.has(key));
      pair.excluded = pair.excluded.filter(key => remaining.has(key));
      if (pair.trial && !remaining.has(pair.trial.point)) pair.trial = null;
      change('已移除选区。', '移除选区前');
    }

    function exclude(pair, point) {
      if (!pair.excluded.includes(point.id)) pair.excluded.push(point.id);
      pair.pins = pair.pins.filter(key => key !== point.id);
      if (pair.trial?.point === point.id) pair.trial = null;
      change('已跳过 ' + point.title + '。');
    }

    function setRegionEnabled(region, enabled) {
      if (enabled) delete region.enabled;
      else region.enabled = false;
      change();
    }

    function setConflictPlan(plan) {
      const edges = plan?.edges.length ? plan.edges : plan?.base.valid ? [plan.base] : [];
      plannedArcs = edges.map(({ from, to }) => linkArc(from, to)).filter(Boolean);
      scheduleConflictPreview();
    }

    function scheduleConflictPreview() {
      if (panel.hidden || conflictFrame || !map().hasLayer(conflictLayer)) return;
      conflictFrame = requestAnimationFrame(() => {
        conflictFrame = 0;
        conflictLayer.clearLayers();
        if (panel.hidden || !plannedArcs.length || !map().hasLayer(conflictLayer)) return;
        for (const line of conflictingLinks(plannedArcs, window.links)) {
          (L.geodesicPolyline || L.polyline)(line, {
            pane: 'dap-conflicts', className: 'dap-conflict-link', color: '#d22', opacity: 0.7,
            weight: 5, dashArray: '8,8', interactive: false
          }).addTo(conflictLayer);
        }
      });
    }

    function setPlanNames(pair, plan) {
      const points = pair && plan ? [pair.a, pair.b, ...plan.chain.map(node => node.point)] : [];
      planNames = points.map((point, index) => ({
        point, anchor: index < 2, label: element('span', point.title, 'dap-vertex-name')
      }));
      nameLeaders.replaceChildren();
      nameLayer.replaceChildren(nameLeaders, ...planNames.map(item => item.label));
      syncPreviewZoom();
    }

    function syncPreviewZoom() {
      const active = !panel.hidden && !drawing && planNames.length > 0;
      const zoom = map().getZoom();
      const showVertices = active && zoom >= vertexMinZoom;
      if (showVertices && !map().hasLayer(vertexMarkers)) vertexMarkers.addTo(map());
      if (!showVertices && map().hasLayer(vertexMarkers)) vertexMarkers.remove();
      nameLayer.hidden = !showVertices;
      map().getPane('dap-region-labels').style.display = zoom <= regionLabelHideThroughZoom ? 'none' : '';
      scheduleNameLayout();
    }

    function scheduleNameLayout() {
      if (!nameFrame && !nameLayer.hidden && !mapMoving && !dragging) {
        nameFrame = requestAnimationFrame(layoutPlanNames);
      }
    }

    const nameDirections = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];
    const nameOffsets = [18, 32, 49, 68];
    const priorityNameOffsets = [...nameOffsets, 96, 128, 162];

    function layoutPlanNames() {
      nameFrame = 0;
      if (nameLayer.hidden || mapMoving || dragging) return;
      const container = map().getContainer();
      const bounds = container.getBoundingClientRect();
      const popup = container.querySelector('.dap-portal-menu')?.closest('.leaflet-popup');
      const obstructions = [panel, popup, ...commPanels].filter(Boolean)
        .map(node => node.getBoundingClientRect()).filter(rect => rect.width && rect.height)
        .map(rect => ({
          left: rect.left - bounds.left, top: rect.top - bounds.top,
          right: rect.right - bounds.left, bottom: rect.bottom - bounds.top
        }));
      const visible = [];
      for (const item of planNames) {
        item.label.style.visibility = 'hidden';
        const pixel = map().latLngToContainerPoint([item.point.lat, item.point.lng]);
        const { x, y } = pixel;
        if (x < 0 || x > container.clientWidth || y < 0 || y > container.clientHeight ||
          obstructions.some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) continue;
        const focused = item.point.id === focusedName;
        item.label.classList.toggle('dap-vertex-name-focused', focused);
        visible.push({
          ...item, x, y, width: item.label.offsetWidth, height: item.label.offsetHeight,
          priority: focused ? 2 : Number(item.anchor)
        });
      }
      nameLeaders.replaceChildren();
      // Give every badge room before allocating labels. This keeps unnamed vertices visible when zoomed out.
      const occupied = [...obstructions, ...visible.map(({ x, y }) => ({
        left: x - 14, top: y - 14, right: x + 14, bottom: y + 14
      }))];
      const overlaps = (a, b) => a.left < b.right + 3 && a.right + 3 > b.left &&
        a.top < b.bottom + 3 && a.bottom + 3 > b.top;
      visible.sort((a, b) => b.priority - a.priority);
      for (const item of visible) {
        const { x, y, width, height } = item;
        const offsets = item.priority ? priorityNameOffsets : nameOffsets;
        place: for (const offset of offsets) {
          for (const [dx, dy] of nameDirections) {
            const left = Math.round(x + dx * offset - width * (1 - dx) / 2);
            const top = Math.round(y + dy * offset - height * (1 - dy) / 2);
            const rect = { left, top, right: left + width, bottom: top + height };
            if (left < 4 || top < 4 || rect.right > container.clientWidth - 4 ||
              rect.bottom > container.clientHeight - 4 || occupied.some(box => overlaps(rect, box))) continue;
            occupied.push(rect);
            item.label.style.transform = 'translate(' + left + 'px,' + top + 'px)';
            item.label.style.visibility = 'visible';
            if (offset !== nameOffsets[0] || dx !== 1 || dy !== 0) drawNameLeader(x, y, rect);
            break place;
          }
        }
      }
      nameLayer.style.opacity = '1';
    }

    function drawNameLeader(x, y, rect) {
      const endX = Math.max(rect.left, Math.min(x, rect.right));
      const endY = Math.max(rect.top, Math.min(y, rect.bottom));
      const length = Math.hypot(endX - x, endY - y);
      if (length <= 14) return;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', x + (endX - x) * 14 / length);
      line.setAttribute('y1', y + (endY - y) * 14 / length);
      line.setAttribute('x2', endX);
      line.setAttribute('y2', endY);
      nameLeaders.append(line);
    }

    function setPreview(pair, plan) {
      overlay.clearLayers();
      vertexMarkers.clearLayers();
      setPlanNames(pair, plan);
      if (panel.hidden || !pair) return;
      const interactiveRegions = Boolean(plan);
      const latLng = point => [point.lat, point.lng];
      const label = (text, point, options = {}, group = vertexMarkers) => L.marker(latLng(point), {
        icon: L.divIcon({ className: 'dap-map-marker', html: text, iconSize: [27, 27], iconAnchor: [13, 13] }),
        title: options.title || point.title, ...options
      }).addTo(group);

      pair.regions.forEach((region, index) => {
        const enabled = region.enabled !== false;
        const toggle = () => setRegionEnabled(region, !enabled);
        L.polygon(region.area, {
          pane: 'dap-regions', className: 'dap-selection-outline', color: enabled ? '#9cf9ec' : '#a0a6aa',
          opacity: enabled ? 1 : 0.65, weight: 2, dashArray: enabled ? null : '8 5',
          fillOpacity: enabled ? 0.1 : 0.025,
          interactive: interactiveRegions, bubblingMouseEvents: false
        }).addTo(overlay).on('click', toggle);
        // Keep the selection label off the middle, where the planned Portal markers can cover it.
        const edge = region.area.reduce((top, point) => point.lat > top.lat ? point : top);
        const title = '选区 ' + (index + 1);
        const marker = label(title, edge, {
          pane: 'dap-region-labels', title: interactiveRegions ? title + (enabled ? ' · 点击取消勾选' : ' · 点击勾选') : title,
          interactive: interactiveRegions, keyboard: interactiveRegions, bubblingMouseEvents: false,
          icon: L.divIcon({
            className: 'dap-area-marker' + (enabled ? '' : ' dap-area-unchecked'), html: title,
            iconSize: [52, 24], iconAnchor: [26, 25]
          })
        }, overlay).on('click', toggle);
        if (interactiveRegions) marker.getElement()?.setAttribute('aria-pressed', String(enabled));
      });
      if (!plan) return;
      label('A', pair.a, { interactive: false });
      label('B', pair.b, { interactive: false });
      const color = drawingColor(layer(), pair);
      const fillOpacity = (100 - transparency(pair.transparency)) / 100;
      if (plan.base.valid && !plan.chain.length) {
        (L.geodesicPolyline || L.polyline)(coordinates([pair.a, pair.b]), {
          color, weight: 2, interactive: false
        }).addTo(overlay);
      }
      for (const field of plan.fields) {
        if (field.side) continue;
        (L.geodesicPolygon || L.polygon)(field.points.map(latLng), {
          color, weight: 1.5, fillOpacity, interactive: false
        }).addTo(overlay);
      }
      plan.chain.forEach((node, index) => {
        const marker = label(String(index + 1), node.point, {
          draggable: true, title: (index + 1) + ' · ' + node.point.title + ' · 点击选中，拖动换点'
        });
        const menu = element('div', null, 'dap-portal-menu');
        menu.append(element('strong', (index + 1) + ' · ' + node.point.title),
          button('跳过此点', () => exclude(pair, node.point)));
        marker.bindPopup(menu, { autoPan: false });
        marker.on('click', () => {
          focusedName = node.point.id;
          scheduleNameLayout();
          const renderDetails = window.IITC.portal?.display?.renderDetails || window.renderPortalDetails;
          renderDetails?.(node.point.id);
        });
        marker.on('popupopen', () => { pointMenuOpen = true; clearTimeout(refreshTimer); scheduleNameLayout(); });
        marker.on('popupclose', () => { pointMenuOpen = false; scheduleNameLayout(); });
        marker.on('dragstart', () => { dragging = true; nameLayer.style.opacity = '0'; });
        marker.on('dragend', () => {
          dragging = false;
          const target = map().latLngToContainerPoint(marker.getLatLng());
          const nearby = plan.available.map(candidate => ({
            candidate, pixels: map().latLngToContainerPoint(latLng(candidate.point)).distanceTo(target)
          })).sort((a, b) => a.pixels - b.pixels);
          const nearest = nearby[0];
          const valid = nearest?.pixels <= 30 && tryPortal(pair, plan, index, nearest.candidate.point);
          if (!valid) {
            message = '请拖到 30 像素内、选区中尚未编号的 Portal。';
            render();
            return;
          }
          const point = nearest.candidate.point;
          if (point.id === node.point.id) {
            marker.setLatLng(latLng(node.point));
            scheduleNameLayout();
            return;
          }
          if (focusedName === node.point.id) focusedName = point.id;
          change('已换为 ' + point.title + '。');
        });
      });
    }

    function confirm(pair, plan) {
      const drawTools = layer();
      if (!plan.chain.length || drawing) return;
      if (!drawTools?.import || !drawTools.drawnItems || typeof drawTools.save !== 'function') {
        showExportError('请在 IITC 中启用 Draw Tools。');
        return;
      }
      if (drawTools.editing) {
        showExportError('请先完成 Draw Tools 里的编辑，再确认上图。');
        return;
      }
      try {
        drawPlan(drawTools, pair, plan.fields);
      } catch (error) {
        console.error(displayName + ' · Draw Tools', error);
        showExportError('Draw Tools 写入失败，可重试。');
        return;
      }
      drawTools.drawnItems.addTo(map());
      panelBody.querySelector('.dap-export-error')?.remove();
    }

    function showExportError(note) {
      let status = panelBody.querySelector('.dap-export-error');
      if (!status) {
        status = element('p', null, 'dap-status dap-export-error');
        status.setAttribute('role', 'status');
        panelBody.querySelector('.dap-toolbar').after(status);
      }
      status.textContent = note;
    }

    function element(tag, content, className) {
      const node = document.createElement(tag);
      if (content != null) node.textContent = content;
      if (className) node.className = className;
      return node;
    }

    function button(text, action, disabled = false, className) {
      const node = element('button', text, className);
      node.type = 'button';
      node.disabled = !!disabled;
      node.onclick = event => {
        event.stopPropagation();
        action();
      };
      return node;
    }

    function row(...content) {
      const node = element('div', null, 'dap-row');
      node.append(...content);
      return node;
    }

    function actions(...content) {
      const node = row(...content);
      node.classList.add('dap-actions');
      return node;
    }

    function sectionHeader(parent, title, controls, key, summary = '') {
      const heading = element('h3');
      if (key) {
        const isOpen = !collapsed.has(key);
        const toggle = button((isOpen ? '▾ ' : '▸ ') + title, () => {
          if (isOpen) collapsed.add(key);
          else collapsed.delete(key);
          render();
          panel.querySelector('[aria-controls="dap-' + key + '"]')?.focus({ preventScroll: true });
        }, false, 'dap-fold');
        toggle.setAttribute('aria-controls', 'dap-' + key);
        toggle.setAttribute('aria-expanded', String(isOpen));
        heading.append(toggle);
      } else {
        heading.textContent = title;
      }
      const header = row(heading);
      header.classList.add('dap-section-head');
      if (summary instanceof Node) {
        header.append(summary);
      } else if (summary) {
        const caption = element('span', summary, 'dap-summary');
        caption.title = summary;
        header.classList.add('dap-compact-head');
        header.append(caption);
      }
      header.append(controls);
      parent.append(header);
    }

    function details(parent, title) {
      const box = element('details');
      box.append(element('summary', title));
      parent.append(box);
      return box;
    }

    function table(parent, headers, rows) {
      const elementTable = element('table');
      const head = elementTable.createTHead().insertRow();
      for (const title of headers) {
        const cell = element('th', title);
        cell.scope = 'col';
        head.append(cell);
      }
      const body = elementTable.createTBody();
      for (const values of rows) {
        const line = body.insertRow();
        for (const value of values) {
          const cell = line.insertCell();
          if (value instanceof Node) cell.append(value);
          else cell.textContent = value;
        }
      }
      parent.append(elementTable);
    }

    const meters = value => value < 1000 ? Math.round(value) + ' 米' : (value / 1000).toFixed(2) + ' 公里';
    const pairName = pair => pair.a.title + ' / ' + pair.b.title;
    const formatMu = new Intl.NumberFormat('zh-CN');

    function jump(point) {
      focusedName = point.id;
      scheduleNameLayout();
      map().panTo([point.lat, point.lng]);
    }

    function renderExport(pair, plan) {
      const colorLabel = element('label', '颜色 ');
      const mode = element('select');
      mode.append(new Option('沿用 Draw Tools', 'default'), new Option('自定义', 'custom'));
      mode.value = pair.color ? 'custom' : 'default';
      const colorPicker = element('input');
      colorPicker.type = 'color';
      colorPicker.value = customColor(drawingColor(layer(), pair)) || defaultColor;
      colorPicker.hidden = !pair.color;
      colorPicker.setAttribute('aria-label', '自定义上图颜色');
      colorLabel.append(mode);
      mode.onchange = () => {
        pair.color = mode.value === 'custom' ? colorPicker.value : null;
        colorPicker.hidden = !pair.color;
        updateAppearance();
      };
      colorPicker.onchange = () => {
        pair.color = colorPicker.value;
        updateAppearance();
      };
      const opacity = element('input');
      opacity.type = 'number';
      opacity.min = 90;
      opacity.max = 100;
      opacity.value = transparency(pair.transparency);
      opacity.title = '100% 时只画轮廓';
      opacity.onchange = () => {
        pair.transparency = transparency(opacity.valueAsNumber);
        opacity.value = pair.transparency;
        updateAppearance();
      };
      const transparencyLabel = element('label', '透明度 ');
      transparencyLabel.append(opacity, '%');

      function updateAppearance() {
        if (save()) {
          setPreview(pair, plan);
        } else {
          render();
        }
      }

      const controls = actions(colorLabel, colorPicker, transparencyLabel,
        button('添加到 Draw Tools', () => confirm(pair, plan), !plan.chain.length, 'dap-primary'));
      controls.classList.add('dap-export');
      return controls;
    }

    function render() {
      if (!panel || panel.hidden || dragging || panelDrag) return;
      clearTimeout(refreshTimer);
      const expanded = panel.querySelector('details[open]')?.dataset.section === 'history';
      const sideMuOpen = panel.querySelector('#dap-mu-side')?.open;
      const muFocused = document.activeElement?.id === 'dap-estimate-mu';
      const scrollTop = panelBody.scrollTop;
      panelBody.replaceChildren();
      panel.classList.toggle('dap-drawing', !!drawing);
      resizeHandle.hidden = !!drawing || minimized;
      const pair = current();
      if (!pair?.excluded.length) skippedListOpen = false;
      if (drawing) {
        setPreview(pair, null);
        panelBody.append(row(element('span', '在地图上圈选，点击起点闭合。'), button('取消', () => drawing.disable())));
        placePanel();
        return;
      }
      const plan = pair && !draft ? makePlan(pair) : null;
      if (plan || !pair) muEstimate = updateMuEstimate(muEstimate, plan?.fields || []);

      const header = element('header', null, 'dap-toolbar');
      const title = element('h2', displayName);
      title.append(' ', element('small', 'v' + version, 'dap-version'));
      const grip = element('div', null, 'dap-grip');
      const handle = element('span', '⠿');
      handle.setAttribute('aria-hidden', 'true');
      grip.append(handle, title);
      grip.title = '拖动面板';
      grip.onpointerdown = startPanelDrag;
      const minimize = button('−', () => setMinimized(true), false, 'dap-minimize');
      minimize.title = '最小化面板';
      minimize.setAttribute('aria-label', minimize.title);
      const close = button('×', () => {
        panel.hidden = true;
        overlay.clearLayers();
        vertexMarkers.clearLayers();
        conflictLayer.clearLayers();
        setPlanNames(null, null);
      }, false, 'dap-close');
      close.setAttribute('aria-label', '关闭');
      header.append(row(grip, minimize, close));
      if (plan?.chain.length) header.append(renderExport(pair, plan));
      panelBody.append(header);
      if (message) {
        const status = element('p', message, 'dap-status');
        status.setAttribute('role', 'status');
        panelBody.append(status);
      }

      setPreview(pair, plan);
      setConflictPlan(plan);

      const groups = element('section');
      const groupActions = actions();
      if (pair && draft) {
        groupActions.append(button('取消重选', () => {
          draft = null;
          message = '';
          render();
        }));
      } else {
        groupActions.append(button('新建组', () => selectPair(null), !pair && !draft?.a, 'dap-positive'));
        if (pair) groupActions.append(button('删除本组', () => deletePair(pair), false, 'dap-remove'));
      }
      let selector;
      if (state.pairs.length) {
        selector = element('select', null, 'dap-group-select');
        selector.setAttribute('aria-label', '切换锚点组');
        const placeholder = new Option('选择已保存的锚点组', '');
        placeholder.disabled = true;
        selector.append(placeholder);
        for (const group of state.pairs) selector.append(new Option(pairName(group), group.id));
        selector.value = pair?.id || '';
        selector.onchange = () => selectPair(state.pairs.find(group => group.id === selector.value));
      }
      sectionHeader(groups, '锚点组', groupActions, null, selector);
      panelBody.append(groups);

      if (pair && draft) {
        groups.append(element('p', draft.role
          ? '在地图上点击新的 Portal 作为锚点 ' + draft.role.toUpperCase() + '。'
          : '选择要更换的锚点。', 'dap-guide'));
        for (const role of ['a', 'b']) {
          const label = role.toUpperCase();
          const active = draft.role === role;
          const choose = button('更换 ' + label, () => {
            draft.role = role;
            message = '';
            render();
          }, false, active ? 'dap-positive' : undefined);
          choose.setAttribute('aria-pressed', String(active));
          groups.append(row(element('span', label + ' · ' + pair[role].title), actions(choose)));
        }
      } else if (!pair) {
        const selected = selectedPortal();
        const first = draft?.a;
        const role = first ? 'B' : 'A';
        groups.append(element('p', first ?
          '第 2 步 · 在地图上点第二个 Portal，再选为 B。' :
          '第 1 步 · 在地图上点第一个 Portal，再选为 A。', 'dap-guide'));
        if (first) groups.append(row(element('span', 'A · ' + first.title), button('重选 A', startAnchorSelection)));
        const canUse = selected && (!first || validBaseline(first, selected));
        groups.append(row(element('span', selected ? '当前 · ' + selected.title : '尚未选中 Portal'),
          button('选为 ' + role, setAnchor, !canUse, 'dap-positive')));
      } else {
        const directionLabel = element('label', '底边方向 ');
        const direction = element('select');
        direction.append(new Option('B → A', '0'), new Option('A → B', '1'));
        direction.value = pair.reverse ? '1' : '0';
        direction.onchange = () => { pair.reverse = direction.value === '1'; change(); };
        directionLabel.append(direction);
        groups.append(row(directionLabel, element('span', meters(distance(pair.a, pair.b))),
          actions(button('重选锚点', startAnchorSelection))));
        if (pair.history.length) {
          const history = details(groups, '规划历史（' + pair.history.length + '）');
          history.dataset.section = 'history';
          history.open = expanded;
          for (const entry of pair.history) {
            history.append(row(element('span', entry.layers + ' 层'),
              element('small', entry.reason + ' · ' + new Date(entry.time).toLocaleString()),
              button('恢复为草案', () => restore(pair, entry))));
          }
        }
        const versions = syncGroups[syncKey(pair)];
        const conflicts = versions?.slice(1).filter(version => version.pair &&
          serialized(version.pair) !== serialized(versions[0].pair));
        if (conflicts?.length) {
          const conflictList = details(groups, '同步冲突（' + conflicts.length + '）');
          for (const version of conflicts) {
            conflictList.append(row(element('span', new Date(version.time).toLocaleString() +
              ' · ' + makePlan(version.pair).chain.length + ' 层'),
              button('采用这份草案', () => resolvePlanningConflict(pair, version))));
          }
        }
        renderPlan(pair, plan, sideMuOpen);
      }
      placePanel();
      panelBody.scrollTop = scrollTop;
      if (muFocused) panel.querySelector('#dap-estimate-mu')?.focus({ preventScroll: true });
    }

    async function startMuEstimate(estimate) {
      if (estimate !== muEstimate || estimate.controller) return;
      if (estimate.results.size === estimate.fields.size) estimate.results.clear();
      const controller = new AbortController();
      estimate.controller = controller;
      estimate.finished = false;
      estimate.notice = '';
      render();
      const notice = await requestMuFields(estimate, controller);
      if (estimate !== muEstimate) return;
      estimate.controller = null;
      estimate.finished = true;
      estimate.notice = notice;
      render();
    }

    function renderMuSummary(outcome, estimate) {
      const { fields, results, controller, finished, notice } = estimate;
      const complete = results.size === fields.size;
      const caption = controller ? '估算中…' : complete ? '重新估算' :
        finished ? (results.size ? '重试失败项' : '重试估算') : '估算 MU';
      const request = button(caption, () => startMuEstimate(estimate), false, 'dap-primary');
      request.id = 'dap-estimate-mu';
      request.setAttribute('aria-disabled', String(!!controller));
      const status = element('div', null, 'dap-mu-status');
      status.setAttribute('role', 'status');
      const summary = row(status, actions(request));
      summary.classList.add('dap-mu-summary');
      outcome.append(summary);

      if (!results.size && !complete) {
        status.textContent = controller ? '正在向 DuckMU 请求估算。' :
          finished ? (notice || '本次估算未取得结果，请重试。') : '点击估算会将 Field 顶点坐标提交给 DuckMU。';
        return;
      }
      let main = 0;
      let side = 0;
      let mainCount = 0;
      let sideCount = 0;
      for (const [key, mu] of results) {
        if (fields.get(key).side) { side += mu; sideCount++; }
        else { main += mu; mainCount++; }
      }
      const total = element('strong', formatMu.format(main + side) + ' MU', 'dap-mu-total');
      status.append(row(element('span', complete ? '全部成场时估算' : '已估算小计'), total),
        element('div', '主层 ' + (mainCount ? formatMu.format(main) : '—') +
          ' · 侧三角 ' + (sideCount || complete ? formatMu.format(side) : '—'), 'dap-mu-breakdown'));
      if (!complete) {
        status.append(element('div', '已估算 ' + results.size + ' / ' + fields.size + ' 个 Field' +
          (finished ? '，' + (fields.size - results.size) + ' 个待重试。' : '。'), 'dap-mu-breakdown'));
        if (notice) status.append(element('div', notice, 'dap-mu-pending'));
      }
    }

    function fieldMuText(points) {
      const mu = muEstimate.results.get(muFieldKey(points));
      return mu != null ? formatMu.format(mu) + ' MU' : muEstimate.finished ? '待重试' : '—';
    }

    function renderPlan(pair, plan, sideMuOpen) {
      const hasRegions = pair.regions.length > 0;
      const regions = element('section');
      const sideLabel = element('label', '顶点侧 ');
      const side = element('select');
      for (const [value, caption] of [[0, '自动选侧'], [1, 'A → B 左侧'], [-1, 'A → B 右侧']]) {
        side.append(new Option(caption, value));
      }
      side.value = pair.side;
      side.onchange = () => {
        pair.side = Number(side.value);
        change();
      };
      sideLabel.append(side);
      const regionActions = actions(sideLabel,
        button('添加选区', drawRegion, false, hasRegions ? 'dap-positive' : 'dap-primary'));
      const checked = pair.regions.filter(entry => entry.enabled !== false).length;
      const regionSummary = hasRegions && collapsed.has('regions') ? '已勾选 ' + checked + ' / ' + pair.regions.length : '';
      sectionHeader(regions, '选区', regionActions, 'regions', regionSummary);
      if (!hasRegions) regions.append(element('p', '下一步 · 点击「添加选区」，在地图上圈出要规划的范围。', 'dap-guide'));
      const regionBody = element('div');
      regionBody.id = 'dap-regions';
      regionBody.hidden = collapsed.has('regions');
      regions.append(regionBody);
      panelBody.append(regions);
      if (!hasRegions) return;

      const choices = element('div', null, 'dap-region-choices');
      choices.setAttribute('role', 'group');
      choices.setAttribute('aria-label', '选区列表');
      pair.regions.forEach((region, index) => {
        const title = '选区 ' + (index + 1);
        const include = element('input');
        include.type = 'checkbox';
        include.checked = region.enabled !== false;
        include.dataset.regionToggle = index;
        include.setAttribute('aria-label', '将' + title + '纳入规划');
        include.title = '将' + title + '纳入规划';
        include.onchange = () => {
          setRegionEnabled(region, include.checked);
          panel.querySelector('[data-region-toggle="' + index + '"]')?.focus({ preventScroll: true });
        };
        const choice = element('label', null, 'dap-region-label');
        choice.append(include, element('span', title), element('small', region.points.length + ' 个 Portal'));
        const locate = button('定位', () => map().fitBounds(region.area, { padding: [30, 30] }));
        const refresh = button('补抓 Portal', () => refreshRegion(region), !mapLoaded);
        const remove = button('移除', () => removeRegion(pair, region), false, 'dap-remove');
        locate.setAttribute('aria-label', '定位' + title);
        refresh.setAttribute('aria-label', '补抓' + title + '的 Portal');
        remove.setAttribute('aria-label', '移除' + title);
        const entry = row(choice, actions(locate, refresh, remove));
        entry.classList.add('dap-region-entry');
        choices.append(entry);
      });
      regionBody.append(choices, element('p', '已勾选范围内 ' + plan.points.size + ' 个去重 Portal'));

      const outcome = element('section', null, 'dap-workspace');
      const outcomeActions = actions();
      if (plan.chain.length) {
        outcomeActions.append(button('锁定当前层', () => {
          pair.pins = plan.chain.map(node => node.point.id);
          pair.trial = null;
          change('已锁定当前各层。');
        }));
      }
      if (pair.pins.length || pair.excluded.length || pair.trial) {
        outcomeActions.append(button('恢复初始规划', () => resetPlanning(pair)));
      }
      const skipped = pair.excluded.length ? renderSkippedPortals(pair, outcomeActions) : null;
      sectionHeader(outcome, '规划区', outcomeActions);
      if (skipped) outcome.append(skipped);
      panelBody.append(outcome);
      if (!plan.base.valid) outcome.append(element('p', '这两个锚点无法构成底边。'));
      else if (plan.invalidPins) outcome.append(element('p', '当前固定层或试选点无法叠层，可恢复初始规划。'));
      else if (!plan.chain.length) {
        const hasEnabledRegion = pair.regions.some(entry => entry.enabled !== false);
        outcome.append(element('p', hasEnabledRegion ?
          '已勾选的选区没有可叠层的顶点。' : '勾选至少一个选区以生成规划。'));
      }
      if (!plan.chain.length) return;

      outcome.append(element('p', '当前规划 · ' + plan.chain.length + ' 层 · ' + (plan.fields.length - plan.chain.length) + ' 个侧三角 · ' +
        plan.edges.length + ' 条 Link'));
      renderMuSummary(outcome, muEstimate);
      table(outcome, ['顺序', 'Portal · 主层 MU', '总需钥匙', '操作'], [
        ['A', button(pair.a.title, () => jump(pair.a), false, 'dap-link'), plan.keys.get(pair.a.id), ''],
        ['B', button(pair.b.title, () => jump(pair.b), false, 'dap-link'), plan.keys.get(pair.b.id), ''],
        ...plan.chain.map((node, index) => [
          String(index + 1), row(button(node.point.title, () => jump(node.point), false, 'dap-link'),
            element('span', fieldMuText([pair.a, pair.b, node.point]), 'dap-mu-value')),
          plan.keys.get(node.point.id), button('跳过', () => exclude(pair, node.point))
        ])
      ]);
      const sideFields = [...muEstimate.fields.values()].filter(field => field.side);
      if (sideFields.length) {
        const labels = new Map([[pair.a.id, 'A'], [pair.b.id, 'B'],
          ...plan.chain.map(({ point }, index) => [point.id, String(index + 1)])]);
        const side = details(outcome, '侧三角明细（' + sideFields.length + ' 个）');
        side.id = 'dap-mu-side';
        side.open = !!sideMuOpen;
        table(side, ['顶点', '估算 MU'], sideFields.map(({ points }) =>
          [points.map(point => labels.get(point.id)).join(' · '), fieldMuText(points)]));
      }
    }

    function renderSkippedPortals(pair, toolbar) {
      const toggle = button('恢复跳过点（' + pair.excluded.length + '）', () => {
        skippedListOpen = !skippedListOpen;
        render();
        panel.querySelector('[aria-controls="dap-skipped"]')?.focus({ preventScroll: true });
      });
      toggle.setAttribute('aria-controls', 'dap-skipped');
      toggle.setAttribute('aria-expanded', String(skippedListOpen));
      toolbar.append(toggle);

      const skipped = element('div', null, 'dap-skipped');
      skipped.id = 'dap-skipped';
      skipped.hidden = !skippedListOpen;
      if (skipped.hidden) return skipped;
      const portals = listPortals(pair, true);
      const list = element('ul');
      for (const id of pair.excluded) {
        const title = portals.get(id)?.title || id;
        const restore = button('恢复', () => {
          pair.excluded = pair.excluded.filter(skippedId => skippedId !== id);
          change('已撤回跳过「' + title + '」。');
          panel.querySelector('[aria-controls="dap-skipped"]')?.focus({ preventScroll: true });
        });
        restore.setAttribute('aria-label', '恢复 ' + title);
        const item = element('li', null, 'dap-row');
        item.append(element('span', title, 'dap-skipped-name'), restore);
        list.append(item);
      }
      skipped.append(list);
      if (pair.excluded.length > 1) {
        skipped.append(actions(button('全部恢复', () => {
          pair.excluded = [];
          change('已撤回所有跳过操作。');
        })));
      }
      return skipped;
    }

    function setMinimized(value) {
      if (value) expandedScrollTop = panelBody.scrollTop;
      minimized = value;
      panel.classList.toggle('dap-minimized', minimized);
      panelBody.hidden = minimized;
      expandHandle.hidden = !minimized;
      resizeHandle.hidden = minimized || !!drawing;
      placePanel();
      if (!minimized) panelBody.scrollTop = expandedScrollTop;
      const focus = minimized ? expandHandle : panel.querySelector('.dap-minimize');
      focus?.focus({ preventScroll: true });
    }

    function placePanel(x = panelPosition.x, y = panelPosition.y) {
      const container = map().getContainer();
      const clamp = (value, limit) => Math.max(0, Math.min(value, limit));
      const left = clamp(x, container.clientWidth - panel.offsetWidth);
      const mapRect = container.getBoundingClientRect();
      const panelLeft = mapRect.left + left;
      let bottom = Math.min(container.clientHeight, window.innerHeight - mapRect.top);
      for (const comm of commPanels) {
        const rect = comm.getBoundingClientRect();
        if (!rect.height || rect.bottom <= mapRect.top || rect.left >= panelLeft + panel.offsetWidth || rect.right <= panelLeft) continue;
        const top = rect.top - mapRect.top;
        if (top >= 64) bottom = Math.min(bottom, top);
      }
      const customHeight = drawing || minimized ? undefined : preferredHeight;
      const height = customHeight ?? Math.min(500, Math.round(container.clientHeight * 0.65));
      const contentHeight = minimized ? expandHandle.offsetHeight : panelBody.scrollHeight + resizeHandle.offsetHeight;
      const visibleHeight = Math.min(contentHeight + 2, height, 220);
      panelPosition = {
        x: left,
        y: clamp(y, bottom - visibleHeight - 8)
      };
      panel.style.left = panelPosition.x + 'px';
      panel.style.top = panelPosition.y + 'px';
      const availableHeight = Math.max(0, Math.min(height, bottom - panelPosition.y - 8));
      panel.style.maxHeight = availableHeight + 'px';
      panel.style.height = customHeight ? availableHeight + 'px' : '';
      scheduleNameLayout();
    }

    function rememberPanelPosition() {
      try {
        window.localStorage.setItem(positionKey, JSON.stringify({ ...panelPosition, height: preferredHeight }));
      } catch { /* The layout still applies in this session. */ }
    }

    function resizePanel(height) {
      preferredHeight = Math.max(150, height);
      placePanel();
      preferredHeight = panel.offsetHeight;
    }

    function startPanelDrag(event, resizing = false) {
      if (event.button !== 0 || panelDrag) return;
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(refreshTimer);
      const { pointerId } = event;
      const events = new AbortController();
      const { clientX, clientY } = event;
      const startHeight = panel.offsetHeight;
      const { x, y } = panelPosition;
      panelDrag = true;
      window.addEventListener('pointermove', move => {
        if (move.pointerId !== pointerId) return;
        if (resizing) {
          const height = startHeight + move.clientY - clientY;
          if (height !== panel.offsetHeight) resizePanel(height);
        } else {
          placePanel(x + move.clientX - clientX, y + move.clientY - clientY);
        }
      }, { signal: events.signal });
      const finish = end => {
        if ('pointerId' in end && end.pointerId !== pointerId) return;
        events.abort();
        panelDrag = false;
        rememberPanelPosition();
        scheduleRender();
      };
      for (const name of ['pointerup', 'pointercancel', 'blur']) {
        window.addEventListener(name, finish, { signal: events.signal });
      }
    }

    const styles = `
      #dap-panel { position:absolute; z-index:900; box-sizing:border-box;
        display:flex; flex-direction:column; width:min(560px, calc(100% - 12px)); max-height:min(500px,65%); overflow:hidden;
        color:#e9f5f6; background:#10222d; border:1px solid #628897; border-radius:9px;
        box-shadow:0 6px 24px #0008; font:13px/1.45 system-ui,sans-serif; }
      #dap-panel[hidden], #dap-panel [hidden] { display:none; }
      #dap-panel.dap-drawing { width:auto; max-width:calc(100% - 12px); padding:4px 9px; }
      #dap-panel.dap-minimized { width:max-content; max-width:calc(100% - 12px); }
      #dap-panel h2 { margin:0; font-size:17px; color:#ffda68; }
      #dap-panel .dap-version { margin-inline-start:4px; color:#bbced1; font-size:11px; font-weight:500; }
      #dap-panel h3 { margin:0; font-size:14px; color:#9be4e6; }
      #dap-panel section { padding:9px 11px; border-bottom:1px solid #345461; }
      #dap-panel section:last-child { border-bottom:0; }
      #dap-panel section.dap-workspace { margin:10px 8px; border:1px solid #4d7382; border-top:3px solid #79cecf;
        border-radius:6px; background:#183242; }
      #dap-panel .dap-workspace h3 { color:#bbf5ef; font-size:15px; }
      #dap-panel .dap-workspace thead { background:#122735; }
      #dap-panel .dap-mu-summary { padding:6px 8px; background:#122735; border:1px solid #4d7382; border-radius:5px; }
      #dap-panel .dap-mu-status { flex:1 1 190px; }
      #dap-panel .dap-mu-total { color:#bbf5ef; font-size:19px; }
      #dap-panel .dap-mu-breakdown { color:#bbced1; }
      #dap-panel .dap-mu-pending { color:#ffdfaf; }
      #dap-panel .dap-mu-value { color:#bbf5ef; white-space:nowrap; }
      #dap-panel :is(.dap-mu-total,.dap-mu-value,.dap-mu-breakdown) { font-variant-numeric:tabular-nums; }
      #dap-panel #dap-estimate-mu[aria-disabled=true] { cursor:default; }
      @media (pointer:coarse) {
        #dap-panel #dap-estimate-mu, #dap-panel #dap-mu-side summary { min-height:44px; }
        #dap-panel #dap-mu-side summary { align-content:center; }
      }
      #dap-panel p { margin:5px 0; }
      #dap-panel .dap-status { color:#ffdfaf; margin:0; padding:5px 11px; border-bottom:1px solid #345461; }
      #dap-panel .dap-summary { flex:1 1 96px; min-width:0; color:#bbced1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      #dap-panel .dap-guide { color:#c0efe6; }
      #dap-panel .dap-row { display:flex; align-items:center; flex-wrap:wrap; gap:4px 7px; margin:4px 0; }
      #dap-panel .dap-actions { justify-content:flex-end; margin:0 0 0 auto; }
      #dap-panel .dap-section-head { justify-content:space-between; margin:0 0 6px; }
      #dap-panel .dap-compact-head { margin:0; }
      #dap-panel .dap-toolbar { position:sticky; top:0; z-index:2; background:#172f3c; }
      #dap-panel .dap-toolbar > .dap-row { margin:0; padding:6px 10px; border-bottom:1px solid #345461; }
      #dap-panel .dap-grip { display:flex; align-items:center; flex:1; gap:6px; min-height:29px;
        cursor:move; touch-action:none; user-select:none; color:#bbced1; }
      #dap-panel :is(.dap-close,.dap-minimize) { min-width:28px; font-size:17px; line-height:1; }
      #dap-panel .dap-toolbar .dap-export { background:#10222d; }
      #dap-panel label { display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px; }
      #dap-panel button,#dap-panel select,#dap-panel input { font:inherit; box-sizing:border-box;
        padding:4px 7px; min-height:27px; border:1px solid #628897; border-radius:5px;
        color:#e9f5f6; background:#172f3c; }
      #dap-panel button,#dap-panel select,#dap-panel input[type=color] { cursor:pointer; }
      #dap-panel button { white-space:nowrap; }
      #dap-panel button:disabled { cursor:default; opacity:.55; }
      #dap-panel :is(button,select,input):focus-visible { outline:2px solid #fff3a8; outline-offset:1px; }
      #dap-panel .dap-content { flex:1 1 auto; min-height:0; overflow:auto; }
      #dap-panel button.dap-expand { min-height:36px; padding:4px 12px; border:0; border-radius:0;
        color:#ffda68; font-weight:650; }
      #dap-panel .dap-expand:focus-visible { outline-offset:-2px; }
      #dap-panel .dap-resize { flex:none; min-height:12px; padding:0; border:0; border-top:1px solid #345461;
        border-radius:0; background:#172f3c; cursor:ns-resize; touch-action:none; }
      #dap-panel .dap-resize::before { content:''; display:block; width:30px; height:2px; margin:auto; background:#83b7bc; }
      #dap-panel .dap-resize:focus-visible { outline-offset:-2px; }
      #dap-panel .dap-primary { background:#90e2ed; color:#102c38; border-color:#90e2ed; font-weight:650; }
      #dap-panel .dap-positive { background:#165147; color:#b7f4d7; border-color:#5a9b83; }
      #dap-panel .dap-remove { background:#36282f; color:#ffc8c7; border-color:#aa676c; }
      #dap-panel .dap-fold { background:none; border:0; color:inherit; padding:1px 0; font-weight:650; }
      #dap-panel button.dap-link { background:none; border:0; color:#9be4e6; text-align:left;
        text-decoration:underline; padding:1px; white-space:normal; overflow-wrap:anywhere; }
      #dap-panel .dap-region-choices .dap-region-entry { border:1px solid #345461; border-radius:5px; padding:4px 6px; }
      #dap-panel .dap-region-entry input { appearance:auto; flex:none; min-height:0; margin:0; width:15px;
        height:15px; accent-color:#65cabb; cursor:pointer; }
      #dap-panel .dap-region-label { flex:1 1 136px; gap:6px; cursor:pointer; }
      #dap-panel .dap-region-label small { margin-left:auto; color:#bbced1; font-size:.9em; }
      #dap-panel .dap-skipped { padding:5px 8px; margin:5px 0; background:#172f3c; border-radius:5px; }
      #dap-panel .dap-skipped ul { list-style:none; margin:0; padding:0; }
      #dap-panel .dap-skipped-name { flex:1 1 120px; min-width:0; overflow-wrap:anywhere; }
      #dap-panel table { width:100%; border-collapse:collapse; margin:5px 0; }
      #dap-panel th,#dap-panel td { border-bottom:1px solid #345461; padding:3px 4px; text-align:left; }
      #dap-panel :is(th,td):nth-child(3) { text-align:center; }
      #dap-panel :is(th,td):last-child { text-align:right; }
      #dap-panel details { margin:5px 0; padding:4px 7px; background:#172f3c; border-radius:5px; }
      #dap-panel summary { cursor:pointer; }
      #dap-panel .dap-group-select { flex:1 1 155px; min-width:0; max-width:100%; }
      #dap-panel input[type=number] { width:3em; appearance:textfield; text-align:center; }
      #dap-panel input[type=number]::-webkit-inner-spin-button { appearance:none; margin:0; }
      #dap-panel input[type=color] { width:27px; padding:2px 3px; }
      .dap-selection-outline,.dap-baseline-guide { filter:drop-shadow(0 0 2px #002733); }
      .dap-area-marker { box-sizing:border-box; border:1px solid #a4f3e3; border-radius:5px; background:#10534c;
        color:#e9f5f6; text-align:center; font:650 11px/22px system-ui,sans-serif; }
      .dap-area-unchecked { background:#38444c; border-color:#a0a6aa; color:#eee; }
      .dap-map-marker { box-sizing:border-box; border-radius:50%; border:2px solid #fff4dc; background:#a24c18;
        color:#fff; text-align:center; font:700 12px/23px system-ui,sans-serif; }
      .dap-vertex-names { position:absolute; inset:0; z-index:625; overflow:hidden; pointer-events:none; }
      .dap-vertex-names svg { position:absolute; inset:0; width:100%; height:100%; }
      .dap-vertex-names line { stroke:#f2d69c; stroke-width:1; }
      .dap-vertex-name { position:absolute; left:0; top:0; width:max-content; max-width:min(190px,42%);
        box-sizing:border-box; padding:2px 5px; border:1px solid #bc945c; border-radius:4px;
        background:#172b35; color:#fff4d3; font:650 12px/1.25 system-ui,sans-serif; overflow-wrap:anywhere; visibility:hidden; }
      .dap-vertex-name-focused { background:#66401d; border-color:#ffe2a1; }
      .dap-portal-menu { display:grid; gap:7px; min-width:110px; }
      .dap-portal-menu button { justify-self:start; padding:4px 8px; cursor:pointer; }
    `;
    let dragging = false;
    let pointMenuOpen = false;

    function setup() {
      if (initialized) return;
      initialized = true;
      const style = element('style', styles);
      document.head.append(style);
      panel = element('aside');
      panel.id = 'dap-panel';
      panel.hidden = true;
      panel.setAttribute('aria-label', displayName);
      panelBody = element('div', null, 'dap-content');
      expandHandle = button(displayName, () => setMinimized(false), false, 'dap-expand');
      expandHandle.hidden = true;
      expandHandle.title = '展开面板';
      expandHandle.setAttribute('aria-label', displayName + ' · 展开面板');
      resizeHandle = element('button', null, 'dap-resize');
      resizeHandle.type = 'button';
      resizeHandle.title = '拖动调整面板高度';
      resizeHandle.setAttribute('aria-label', '调整面板高度');
      resizeHandle.onpointerdown = event => startPanelDrag(event, true);
      resizeHandle.onkeydown = event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        event.stopPropagation();
        resizePanel(panel.offsetHeight + (event.key === 'ArrowDown' ? 20 : -20));
        rememberPanelPosition();
      };
      panel.append(panelBody, resizeHandle, expandHandle);
      map().getContainer().append(panel);
      nameLayer = element('div', null, 'dap-vertex-names');
      nameLayer.hidden = true;
      nameLayer.setAttribute('aria-hidden', 'true');
      nameLeaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      nameLayer.append(nameLeaders);
      map().getContainer().append(nameLayer);
      commPanels = document.querySelectorAll('#chatcontrols, #chat, #chatinput');
      const fitPanel = () => { if (!panel.hidden && !panelDrag) placePanel(); };
      const chatResize = new ResizeObserver(fitPanel);
      const chatVisibility = new MutationObserver(fitPanel);
      for (const comm of commPanels) {
        chatResize.observe(comm);
        chatVisibility.observe(comm, { attributes: true, attributeFilter: ['class', 'style'] });
      }
      L.DomEvent.disableClickPropagation(panel);
      L.DomEvent.disableScrollPropagation(panel);
      overlay = L.layerGroup().addTo(map());
      vertexMarkers = L.layerGroup();
      const conflictPane = map().getPane('dap-conflicts') || map().createPane('dap-conflicts');
      conflictPane.style.zIndex = 425;
      conflictPane.style.pointerEvents = 'none';
      conflictLayer = L.layerGroup()
        .on('add', scheduleConflictPreview)
        .on('remove', () => conflictLayer.clearLayers());
      window.layerChooser.addOverlay(conflictLayer, displayName + ' · 冲突预览', { default: true });
      const selectionPane = map().getPane('dap-selection') || map().createPane('dap-selection');
      selectionPane.style.zIndex = 610;
      selectionPane.style.pointerEvents = 'none';
      const regionPane = map().getPane('dap-regions') || map().createPane('dap-regions');
      regionPane.style.zIndex = 399;
      const labelPane = map().getPane('dap-region-labels') || map().createPane('dap-region-labels');
      labelPane.style.zIndex = 550;
      const oversizedHistory = Array.isArray(saved?.pairs) && saved.pairs.some(pair => pair.history?.length > historyLimit);
      if (oversizedHistory || Array.isArray(saved?.history) || Array.isArray(saved?.scans)) save();
      window.addHook('pluginDrawTools', () => styleDrawnFields(layer()));
      styleDrawnFields(layer());
      window.IITC.toolbox.addButton({ label: displayName, action: () => {
        panel.hidden = false;
        if (minimized) setMinimized(false);
        else render();
      } });

      const status = mapStatus();
      mapLoaded = status ? ['done', 'out of date', 'errors', 'idle'].includes(status) : true;
      map().on('movestart zoomstart', () => {
        mapMoving = true;
        nameLayer.style.opacity = '0';
      });
      map().on('moveend zoomend', () => {
        mapMoving = false;
        syncPreviewZoom();
        const fetched = mapRequest()?.fetchedDataParams;
        if (fetched) mapLoaded = mapLoaded && fetched.mapZoom === map().getZoom() && fetched.bounds.contains(map().getBounds());
        scheduleRender();
      });
      map().on('resize', fitPanel);
      window.addHook('linkAdded', scheduleConflictPreview);
      window.addHook('linkRemoved', scheduleConflictPreview);
      window.addHook('mapDataRefreshStart', () => { mapLoaded = false; scheduleRender(); });
      window.addHook('mapDataRefreshEnd', () => { mapLoaded = true; scheduleConflictPreview(); scheduleRender(); });
      window.addHook('portalSelected', ({ event } = {}) => {
        if (event === 'click' && !panel.hidden && !minimized && draft?.role) {
          replaceAnchor();
          return;
        }
        focusedName = window.selectedPortal;
        scheduleNameLayout();
        scheduleRender();
      });
      window.addHook('portalDetailsUpdated', scheduleRender);
      if (window.plugin.sync) registerPlanningSync();
      else window.addHook('pluginSyncReady', registerPlanningSync);
    }

    function scheduleRender() {
      if (panel.hidden || drawing || dragging || panelDrag || pointMenuOpen) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(render, 125);
    }

    window.bootPlugins = window.bootPlugins || [];
    window.bootPlugins.push(setup);
    if (window.iitcLoaded) setup();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = wrapper(true);
    return;
  }
  const script = document.createElement('script');
  script.textContent = '(' + wrapper.toString() + ')(false);';
  document.documentElement.append(script);
  script.remove();
})();
