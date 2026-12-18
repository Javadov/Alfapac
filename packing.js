// Räknar ut pallförslag. Ren matematik utan DOM eller 3D. Alla mått i meter och kg.
//
// x går längs scenens x-axel, z längs dess z-axel och y uppåt från pallens ovansida.
// Liggande rullar har axeln längs z. "long" betyder att pallens långsida ligger längs z.
(() => {
  const PALLET = { length: 1.2, width: 0.8, height: 0.144, weight: 25 };
  const EPS = 1e-9;
  // Skydd mot orimligt små rullar, t.ex. medan man skriver in längden.
  const MAX_ROLLS = 400;
  const OVERHANG_STEP = 0.01;
  // Mellanlägg: träribbor med stopp i ena änden. Två bredvid varandra åt olika håll, vid varje sida.
  const SLAT = { length: 0.8, width: 0.06, thickness: 0.01, perLayer: 4 };
  const WOOD_DENSITY = 600;
  // Så många liggande rullar i bredd håller varandra på plats utan klossar.
  const ROLLS_WITHOUT_CHOCKS = 4;
  // Små rullar läggs i raka lager med mellanlägg, större i pyramid. Fyra små fyller pallens långsida.
  const SMALL_ROLL_DIAMETER = 0.3;

  const slatWeight = SLAT.perLayer * SLAT.length * SLAT.width * SLAT.thickness * WOOD_DENSITY;

  // choice är true/false om användaren valt själv, annars null.
  function usesSlats(orientation, diameter, choice) {
    return choice ?? (orientation === "standing" || diameter <= SMALL_ROLL_DIAMETER + EPS);
  }

  const stackHeight = (layers, layerHeight, board) => layers * layerHeight + Math.max(0, layers - 1) * board;
  const layerCenter = (level, layerHeight, board) => (level + 0.5) * layerHeight + level * board;

  const fit = (space, size) => Math.floor(space / size + 1e-6);
  const centered = (count, pitch) => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch);

  function gridLayer(columns, rows, pitchX, pitchZ) {
    const points = [];
    centered(rows, pitchZ).forEach((z) => centered(columns, pitchX).forEach((x) => points.push({ x, z })));
    return { points, sizeX: columns * pitchX, sizeZ: rows * pitchZ };
  }

  // Varannan rad förskjuten en halv rulle, så att raderna går in i varandra.
  function staggeredLayer(d, spaceX, spaceZ) {
    const pitchZ = (d * Math.sqrt(3)) / 2;
    const even = fit(spaceX, d);
    const rows = spaceZ + EPS >= d ? 1 + fit(spaceZ - d, pitchZ) : 0;
    if (even < 1 || rows < 2) return null;

    const oddIsFull = even * d + d / 2 <= spaceX + EPS;
    const odd = oddIsFull ? even : even - 1;
    if (odd < 1) return null;

    const sizeX = even * d + (oddIsFull ? d / 2 : 0);
    const points = [];
    for (let row = 0; row < rows; row += 1) {
      const isOdd = row % 2 === 1;
      for (let i = 0; i < (isOdd ? odd : even); i += 1) {
        points.push({
          x: -sizeX / 2 + d / 2 + i * d + (isOdd ? d / 2 : 0),
          z: (row - (rows - 1) / 2) * pitchZ,
        });
      }
    }
    return { points, sizeX, sizeZ: d + (rows - 1) * pitchZ };
  }

  // Två rader i sicksack, när bredden inte räcker till två hela rader.
  function zigzagLayer(d, spaceX, spaceZ) {
    const shift = spaceZ - d;
    if (shift <= EPS || shift >= d || spaceX + EPS < d) return null;

    const pitchX = Math.max(Math.sqrt(d * d - shift * shift), d / 2);
    const count = 1 + fit(spaceX - d, pitchX);
    if (count < 2) return null;

    const points = centered(count, pitchX).map((x, i) => ({ x, z: ((i % 2 ? 1 : -1) * shift) / 2 }));
    return { points, sizeX: d + (count - 1) * pitchX, sizeZ: d + shift };
  }

  // Största raka uppställning som ryms i ett lager utan att gå över viktgränsen.
  function limitedGrid(maxColumns, maxRows, maxRolls, pitchX, pitchZ) {
    let best = null;
    for (let rows = 1; rows <= maxRows; rows += 1) {
      const columns = Math.min(maxColumns, Math.floor(maxRolls / rows));
      if (columns >= 1 && (!best || columns * rows > best.columns * best.rows)) best = { columns, rows };
    }
    return best && gridLayer(best.columns, best.rows, pitchX, pitchZ);
  }

  // Exakt så många rullar i lagret som användaren har bett om.
  function exactGrid(maxColumns, maxRows, count, pitchX, pitchZ, allowGaps) {
    for (let rows = Math.min(maxRows, count); rows >= 1; rows -= 1) {
      if (count % rows === 0 && count / rows <= maxColumns) return gridLayer(count / rows, rows, pitchX, pitchZ);
    }
    const rows = Math.min(maxRows, count);
    if (!allowGaps || rows < 1 || Math.ceil(count / rows) > maxColumns) return null;
    return trimLayer(gridLayer(Math.ceil(count / rows), rows, pitchX, pitchZ), count, pitchX, pitchZ);
  }

  // Behåller de första rullarna i lagret och centrerar dem på nytt.
  function trimLayer(layer, count, sizeX, sizeZ) {
    if (!layer || layer.points.length < count) return null;
    const points = layer.points.slice(0, count);
    const range = (axis) => {
      const values = points.map((point) => point[axis]);
      return [Math.min(...values), Math.max(...values)];
    };
    const [minX, maxX] = range("x");
    const [minZ, maxZ] = range("z");
    return {
      points: points.map(({ x, z }) => ({ x: x - (minX + maxX) / 2, z: z - (minZ + maxZ) / 2 })),
      sizeX: maxX - minX + sizeX,
      sizeZ: maxZ - minZ + sizeZ,
    };
  }

  const countColumns = (points) => new Set(points.map(({ x }) => x.toFixed(3))).size;

  // Samma lager upprepat på höjden, med mellanlägg mellan lagren om board > 0.
  function stackLayers(layer, layers, layerHeight, board) {
    const positions = [];
    for (let level = 0; level < layers; level += 1) {
      const y = layerCenter(level, layerHeight, board);
      layer.points.forEach((point) => positions.push({ ...point, y, level }));
    }
    return {
      layers,
      perLayer: layer.points.length,
      layerHeight,
      board,
      isPyramid: false,
      positions,
      sizeX: layer.sizeX,
      sizeZ: layer.sizeZ,
      loadHeight: stackHeight(layers, layerHeight, board),
    };
  }

  // Varje nytt lager vilar i groparna mellan rullarna under.
  function pyramidPositions(columns, rows, diameter, width, maxLevels) {
    const rise = (diameter * Math.sqrt(3)) / 2;
    const positions = [];
    for (let level = 0; level < Math.min(columns, maxLevels); level += 1) {
      const y = diameter / 2 + level * rise;
      centered(columns - level, diameter).forEach((x) =>
        centered(rows, width).forEach((z) => positions.push({ x, z, y, level }))
      );
    }
    return positions;
  }

  function pyramidPlans(roll, space, limits) {
    const { diameter: d, width } = roll;
    const maxLoadHeight = limits.maxHeight - PALLET.height;
    const maxRolls = Math.min(MAX_ROLLS, Math.floor((limits.maxWeight - PALLET.weight) / roll.weight + 1e-9));
    if (d > maxLoadHeight + EPS) return [];

    const maxLevels = 1 + fit(maxLoadHeight - d, (d * Math.sqrt(3)) / 2);
    const plans = [];
    for (let rows = 1; rows <= Math.min(fit(space.z, width), MAX_ROLLS); rows += 1) {
      for (let columns = 1; columns <= Math.min(fit(space.x, d), MAX_ROLLS); columns += 1) {
        if (columns * rows > maxRolls) break;
        if (limits.perLayer && columns * rows !== limits.perLayer) continue;

        let layers = 0;
        let count = 0;
        while (layers < Math.min(columns, maxLevels) && count + (columns - layers) * rows <= maxRolls) {
          count += (columns - layers) * rows;
          layers += 1;
        }
        plans.push({
          layers,
          perLayer: columns * rows,
          layerHeight: d,
          board: 0,
          isPyramid: layers > 1,
          needsChocks: layers > 1 || columns < ROLLS_WITHOUT_CHOCKS,
          positions: pyramidPositions(columns, rows, d, width, layers),
          sizeX: columns * d,
          sizeZ: rows * width,
          loadHeight: d + ((layers - 1) * d * Math.sqrt(3)) / 2,
        });
      }
    }
    return plans;
  }

  function buildPlans(orientation, roll, space, limits) {
    const isStanding = orientation === "standing";
    const d = roll.diameter;
    const hasSlats = usesSlats(orientation, d, limits.slats);
    if (!isStanding && !hasSlats) return pyramidPlans(roll, space, limits);

    const layerHeight = isStanding ? roll.width : d;
    const depth = isStanding ? d : roll.width;
    const board = hasSlats ? SLAT.thickness : 0;
    const maxLayers = fit(limits.maxHeight - PALLET.height + board, layerHeight + board);
    const maxColumns = fit(space.x, d);
    const maxRows = fit(space.z, depth);
    const plans = [];

    for (let layers = 1; layers <= Math.min(maxLayers, MAX_ROLLS); layers += 1) {
      const loadWeight = limits.maxWeight - PALLET.weight - (hasSlats ? (layers - 1) * slatWeight : 0);
      const maxRolls = Math.min(MAX_ROLLS, Math.floor(loadWeight / roll.weight + 1e-9));
      const maxPerLayer = Math.floor(maxRolls / layers);
      if (maxPerLayer < 1) break;

      const wanted = limits.perLayer;
      // Små liggande rullar fyller alltid lagret till kanten. Bara viktgränsen kan minska det.
      const isFullLayer = !isStanding && layers > 1;
      const candidates = [
        wanted
          ? exactGrid(maxColumns, maxRows, wanted, d, depth, true)
          : limitedGrid(maxColumns, maxRows, isFullLayer ? MAX_ROLLS : maxPerLayer, d, depth),
      ];
      if (isStanding) {
        [staggeredLayer(d, space.x, space.z), zigzagLayer(d, space.x, space.z)].forEach((layer) =>
          candidates.push(wanted ? trimLayer(layer, wanted, d, d) : layer)
        );
      }

      candidates.forEach((layer) => {
        if (!layer || layer.points.length > maxPerLayer) return;
        const columns = countColumns(layer.points);
        // En ensam liggande rulle bär inte upp ett lager till.
        if (!isStanding && layers > 1 && columns < 2) return;
        plans.push({
          ...stackLayers(layer, layers, layerHeight, board),
          needsChocks: !isStanding && columns < ROLLS_WITHOUT_CHOCKS,
        });
      });
    }
    return plans;
  }

  const isBetter = (a, b) =>
    !b ||
    a.count > b.count ||
    (a.count === b.count &&
      (a.overhang < b.overhang - 1e-6 ||
        (Math.abs(a.overhang - b.overhang) <= 1e-6 && a.height < b.height - 1e-6)));

  function bestPlan(orientation, roll, limits, overhang) {
    let best = null;
    ["short", "long"].forEach((pallet) => {
      const palletX = pallet === "short" ? PALLET.length : PALLET.width;
      const palletZ = pallet === "short" ? PALLET.width : PALLET.length;
      // Liggande rullar packas bara till pallens kant i sidled, om inte användaren valt antal själv.
      // Utstick behövs främst i rullens längdriktning.
      const sideways = orientation === "lying" && !limits.perLayer ? 0 : overhang;
      const space = { x: palletX + 2 * sideways, z: palletZ + 2 * overhang };

      buildPlans(orientation, roll, space, limits).forEach((plan) => {
        const count = plan.positions.length;
        const candidate = {
          ...plan,
          orientation,
          pallet,
          count,
          height: PALLET.height + plan.loadHeight,
          weight: PALLET.weight + count * roll.weight + (plan.board > 0 ? (plan.layers - 1) * slatWeight : 0),
          overhang: Math.max(0, (plan.sizeX - palletX) / 2, (plan.sizeZ - palletZ) / 2),
        };
        if (isBetter(candidate, best)) best = candidate;
      });
    });
    return best;
  }

  // Högst fyra förslag: bästa stående och liggande, utan utstick och med.
  // Utstick föreslås bara när det ger fler rullar, och då så lite som möjligt.
  function computePlans(roll, limits) {
    if (!(roll.diameter > 0 && roll.width > 0 && roll.weight > 0)) return [];

    const inside = [];
    const over = [];
    ["standing", "lying"].forEach((orientation) => {
      const tight = bestPlan(orientation, roll, limits, 0);
      if (tight) inside.push({ ...tight, key: `${orientation}-inside` });

      let wide = null;
      const steps = Math.floor(limits.maxOverhang / OVERHANG_STEP + 1e-6);
      const allowed = Array.from({ length: steps }, (_, i) => (i + 1) * OVERHANG_STEP);
      if (limits.maxOverhang - steps * OVERHANG_STEP > 1e-6) allowed.push(limits.maxOverhang);
      allowed.forEach((overhang) => {
        const plan = bestPlan(orientation, roll, limits, overhang);
        if (plan && isBetter(plan, wide)) wide = plan;
      });
      if (wide && wide.count > (tight ? tight.count : 0)) over.push({ ...wide, key: `${orientation}-over` });
    });

    const byCount = (a, b) => b.count - a.count;
    return [...inside.sort(byCount), ...over.sort(byCount)];
  }

  globalThis.AlfapacPacking = {
    PALLET,
    SLAT,
    ROLLS_WITHOUT_CHOCKS,
    slatWeight,
    usesSlats,
    layerCenter,
    pyramidPositions,
    computePlans,
  };
})();
