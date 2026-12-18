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

  function standingPlans(roll, space, maxLoadHeight, maxRolls) {
    const d = roll.diameter;
    const maxLayers = fit(maxLoadHeight, roll.width);
    if (maxLayers < 1) return [];

    return [
      limitedGrid(fit(space.x, d), fit(space.z, d), maxRolls, d, d),
      staggeredLayer(d, space.x, space.z),
      zigzagLayer(d, space.x, space.z),
    ]
      .filter((layer) => layer && layer.points.length <= maxRolls)
      .map((layer) => {
        const layers = Math.min(maxLayers, Math.floor(maxRolls / layer.points.length));
        const positions = [];
        for (let level = 0; level < layers; level += 1) {
          layer.points.forEach((p) => positions.push({ ...p, y: (level + 0.5) * roll.width, level }));
        }
        return { layers, positions, sizeX: layer.sizeX, sizeZ: layer.sizeZ, loadHeight: layers * roll.width };
      });
  }

  // Liggande rullar: varje nytt lager vilar i groparna mellan rullarna under.
  function lyingPlans(roll, space, maxLoadHeight, maxRolls) {
    const d = roll.diameter;
    const base = limitedGrid(fit(space.x, d), fit(space.z, roll.width), maxRolls, d, roll.width);
    if (!base || d > maxLoadHeight + EPS) return [];

    const columns = Math.round(base.sizeX / d);
    const rows = Math.round(base.sizeZ / roll.width);
    const rise = (d * Math.sqrt(3)) / 2;
    const positions = [];
    let level = 0;

    while (
      level < columns &&
      d + level * rise <= maxLoadHeight + EPS &&
      positions.length + (columns - level) * rows <= maxRolls
    ) {
      gridLayer(columns - level, rows, d, roll.width).points.forEach((p) =>
        positions.push({ ...p, y: d / 2 + level * rise, level })
      );
      level += 1;
    }

    return [
      { layers: level, positions, sizeX: base.sizeX, sizeZ: base.sizeZ, loadHeight: d + (level - 1) * rise },
    ];
  }

  const isBetter = (a, b) =>
    !b ||
    a.count > b.count ||
    (a.count === b.count &&
      (a.overhang < b.overhang - 1e-6 ||
        (Math.abs(a.overhang - b.overhang) <= 1e-6 && a.height < b.height - 1e-6)));

  function bestPlan(orientation, roll, limits, overhang) {
    const build = orientation === "standing" ? standingPlans : lyingPlans;
    const maxRolls = Math.min(MAX_ROLLS, Math.floor((limits.maxWeight - PALLET.weight) / roll.weight + 1e-9));
    if (maxRolls < 1) return null;

    let best = null;
    ["short", "long"].forEach((pallet) => {
      const palletX = pallet === "short" ? PALLET.length : PALLET.width;
      const palletZ = pallet === "short" ? PALLET.width : PALLET.length;
      const space = { x: palletX + 2 * overhang, z: palletZ + 2 * overhang };

      build(roll, space, limits.maxHeight - PALLET.height, maxRolls).forEach((plan) => {
        const count = plan.positions.length;
        const candidate = {
          ...plan,
          orientation,
          pallet,
          count,
          height: PALLET.height + plan.loadHeight,
          weight: PALLET.weight + count * roll.weight,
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

  globalThis.AlfapacPacking = { PALLET, computePlans };
})();
