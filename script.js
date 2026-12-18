(() => {
  const PALLET_LENGTH = 1.2;
  const PALLET_WIDTH = 0.8;
  const PALLET_HEIGHT = 0.144;
  const WIDTH_SINGLE_ROW_THRESHOLD = 0.45;
  const PALLET_WEIGHT_G = 25000;
  const MAX_RECOMMENDED_DIAMETER_MM = 700;
  const PALLET_WARNING_TEXT = "Rullarna hamnar utanför pallen, ej rekommenderat.";

  const BOBBIN_WEIGHTS = {
    "76.5": { "6": 1100, "10": 1900, "12": 2400, "15": 3000 },
    "135.5": { "6": 3000, "10": 3500, "12": 4000, "15": 5000 },
  };

  const state = {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    pallet: null,
    bobbinMaterials: null,
    filmMaterials: null,
    isOverhanging: false,
    loadHeightM: 0,
    plans: [],
    planKey: null,
    planSignature: "",
    viewSignature: "",
    viewAnimation: null,
    hasUserZoomed: false,
    rolls: [],
    rollDiameterM: 0,
    rollWeightG: 0,
    totalWeightG: 0,
    totalWeightOnPalletG: PALLET_WEIGHT_G,
    gramWeightGm2: 0,
    minutesPerRoll: 0,
    resizeObserver: null,
  };

  const dom = {};

  const byId = (id) => document.getElementById(id);
  const toNumber = (value, fallback = 0) => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  const readInputNumber = (id, fallback = 0) => toNumber(dom[id]?.value, fallback);
  const readCounter = (id, fallback = 0) => parseInt(dom[id]?.textContent || `${fallback}`, 10) || fallback;

  function cacheDom() {
    [
      "filmType",
      "windingType",
      "bobbinInnerDiameter",
      "bobbinThickness",
      "rollWidth",
      "rollFold",
      "plasticThickness",
      "plasticLength",
      "densitet",
      "output",
      "sliceCount",
      "rollCount",
      "palletOrientation",
      "rollOrientation",
      "gramWeight",
      "rollWeight",
      "totalWeight",
      "totalWeightonPallet",
      "rollDiameter",
      "rollFoldGroup",
      "three-container",
      "three-container-wrapper",
      "palletWarningInline",
      "rollChangeTime",
      "resetBtn",
      "exportBtn",
      "addSlice",
      "removeSlice",
      "addRoll",
      "removeRoll",
      "themeBtn",
      "sliceInfo",
      "windingDoubleLabel",
      "foldPath",
      "foldInfo",
      "palletHeight",
      "maxHeight",
      "maxWeight",
      "maxOverhang",
      "plans",
      "emptyState",
      "emptyStateText",
      "emptyStateBtn",
    ].forEach((id) => {
      dom[id] = byId(id);
    });

    document.querySelectorAll(".segmented").forEach(exposeRadioValue);
}

// Låter en radiogrupp läsas och sättas via .value, precis som en <select>.
function exposeRadioValue(group) {
    const radios = Array.from(group.querySelectorAll('input[type="radio"]'));
    Object.defineProperty(group, "value", {
      get: () => radios.find((radio) => radio.checked)?.value,
      set: (value) => {
        radios.forEach((radio) => {
          radio.checked = radio.value === `${value}`;
        });
      },
    });
}

function currentTheme() {
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    dom.themeBtn?.setAttribute("aria-label", theme === "dark" ? "Byt till ljust läge" : "Byt till mörkt läge");
}

function initTheme() {
    applyTheme(currentTheme());

    dom.themeBtn?.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        localStorage.setItem("theme", next);
      } catch (error) {
        // lagring blockerad: valet gäller bara den här visningen
      }
    });

    // Följ systemet tills användaren har gjort ett eget val.
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (event) => {
      let saved = null;
      try {
        saved = localStorage.getItem("theme");
      } catch (error) {
        // lagring blockerad
      }
      if (!saved) applyTheme(event.matches ? "dark" : "light");
    });
}

function bindEvents() {
    const calculableIds = [
      "windingType",
      "bobbinInnerDiameter",
      "bobbinThickness",
      "rollWidth",
      "rollFold",
      "plasticThickness",
      "plasticLength",
      "densitet",
      "output",
      "maxHeight",
      "maxWeight",
      "maxOverhang",
    ];

    calculableIds.forEach((id) => {
      dom[id]?.addEventListener("change", calculate);
    });

    document.querySelectorAll('.details input[type="number"]').forEach((input) => {
      input.addEventListener("focus", () => input.select());
      // Skrollhjulet ska skrolla sidan, inte råka ändra värdet i ett aktivt fält.
      input.addEventListener("wheel", () => input.blur(), { passive: true });
      // Räkna medan man skriver, men vänta med tomt/0 så att rullarna
      // på pallen inte nollställs mitt i en ändring.
      input.addEventListener("input", () => {
        if (toNumber(input.value) > 0) calculate();
      });
    });

    dom.emptyStateBtn?.addEventListener("click", () => {
      if (readInputNumber("plasticLength", 0) > 0) {
        addRoll(true);
      } else {
        dom.plasticLength?.focus();
      }
    });

    dom.filmType?.addEventListener("change", () => {
      updateRollFoldVisibility();
      // Enkel film börjar på enkel uppspolning; dubbel är ett aktivt val.
      if (dom.filmType.value === "1") dom.windingType.value = "1";
      updateWindingAvailability();
      calculate();
    });

    dom.palletOrientation?.addEventListener("change", () => {
      clearPlan();
      updatePallet();
      refreshLayout();
    });

    dom.bobbinInnerDiameter?.addEventListener("change", () => {
        updateBobbinThicknessAvailability();
        calculate();
    });

    dom.rollOrientation?.addEventListener("change", updateRollOrientation);

    dom.addSlice?.addEventListener("click", addSlice);
    dom.removeSlice?.addEventListener("click", removeSlice);
    dom.addRoll?.addEventListener("click", () => {
      if (readInputNumber("plasticLength", 0) > 0) {
        addRoll(true);
      } else {
        dom.plasticLength?.focus();
      }
    });
    dom.removeRoll?.addEventListener("click", removeRoll);

    dom.resetBtn?.addEventListener("click", () => window.location.reload());
    dom.exportBtn?.addEventListener("click", exportPDF);

    window.addEventListener("beforeprint", ensurePrintSnapshot);
}

function getPalletFrame() {
    const orientation = dom.palletOrientation?.value || "short";
    const isLong = orientation === "long";

    // När pallen roteras 90° ska layout-ramen byta plats (längd/bredd).
    return {
        theta: 0,
        length: isLong ? PALLET_WIDTH : PALLET_LENGTH,
        width: isLong ? PALLET_LENGTH : PALLET_WIDTH,
        isLong,
    };
}

function initThree() {
    if (!dom["three-container"]) return;

    state.scene = new THREE.Scene();

    const width = dom["three-container"].clientWidth || 537.2;
    const height = dom["three-container"].clientHeight || 500;

    state.camera = new THREE.PerspectiveCamera(55, width / height, 0.01, 1000);
    state.camera.position.set(0.9, 1, 1.6);
    state.camera.lookAt(0, 0, 0);

    state.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    state.renderer.setSize(width, height, false);
    state.renderer.setClearColor(0x000000, 0);
    state.renderer.outputEncoding = THREE.sRGBEncoding;

    dom["three-container"].innerHTML = "";
    dom["three-container"].appendChild(state.renderer.domElement);

    const keyLight = new THREE.PointLight(0xffffff, 1);
    keyLight.position.set(0, 99, 99);

    state.scene.add(keyLight);
    state.scene.add(new THREE.AmbientLight(0x404040));

    state.controls = new THREE.OrbitControls(state.camera, state.renderer.domElement);
    state.controls.target.set(0, 0.2, 0);
    state.controls.minDistance = 0.3;
    state.controls.maxDistance = 15;
    state.controls.update();

    let distanceAtStart = 0;
    const getDistance = () => state.camera.position.distanceTo(state.controls.target);
    state.controls.addEventListener("start", () => {
      state.viewAnimation = null;
      distanceAtStart = getDistance();
    });
    state.controls.addEventListener("end", () => {
      if (Math.abs(getDistance() - distanceAtStart) > 0.01) state.hasUserZoomed = true;
    });

    updatePallet();
    resizeThree();

    window.addEventListener("resize", resizeThree);

    if (window.ResizeObserver && dom["three-container"]) {
      state.resizeObserver = new ResizeObserver(resizeThree);
      state.resizeObserver.observe(dom["three-container"]);
    }

    animate();
}

function resizeThree() {
    if (!state.renderer || !state.camera || !dom["three-container"]) return;

    const width = dom["three-container"].clientWidth;
    const height = dom["three-container"].clientHeight;
    if (!width || !height) return;

    state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    state.renderer.setSize(width, height, false);

    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    if (!state.hasUserZoomed) fitView(false);
}

// Yttermåtten för pall och rullar tillsammans.
function getLoadBounds() {
    const { length, width } = getPalletFrame();
    const box = new THREE.Box3(
      new THREE.Vector3(-length / 2, -PALLET_HEIGHT, -width / 2),
      new THREE.Vector3(length / 2, 0, width / 2)
    );
    const isStanding = dom.rollOrientation?.value === "standing";
    state.rolls.forEach(({ mesh, diameter, width: rollWidth }) => {
      const half = new THREE.Vector3(diameter, isStanding ? rollWidth : diameter, isStanding ? diameter : rollWidth);
      half.multiplyScalar(0.5);
      box.expandByPoint(mesh.position.clone().sub(half));
      box.expandByPoint(mesh.position.clone().add(half));
    });
    return box;
}

// Kameraläge där hela lasten syns, sett från samma håll som nu.
function getFittedView() {
    const { camera, controls } = state;
    const box = getLoadBounds();
    const target = box.getCenter(new THREE.Vector3());

    const back = camera.position.clone().sub(controls.target).normalize();
    const side = new THREE.Vector3().crossVectors(camera.up, back).normalize();
    const up = new THREE.Vector3().crossVectors(back, side);
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanX = tanY * camera.aspect;
    const MARGIN = 1.15;

    let distance = 0;
    [box.min.x, box.max.x].forEach((x) =>
      [box.min.y, box.max.y].forEach((y) =>
        [box.min.z, box.max.z].forEach((z) => {
          const corner = new THREE.Vector3(x, y, z).sub(target);
          const needed = Math.max(Math.abs(corner.dot(side)) / tanX, Math.abs(corner.dot(up)) / tanY);
          distance = Math.max(distance, corner.dot(back) + needed * MARGIN);
        })
      )
    );
    return { target, position: target.clone().addScaledVector(back, distance) };
}

function fitView(animated) {
    if (!state.controls) return;

    const view = getFittedView();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animated && !reducedMotion) {
      state.viewAnimation = {
        start: performance.now(),
        from: { target: state.controls.target.clone(), position: state.camera.position.clone() },
        to: view,
      };
      return;
    }
    state.viewAnimation = null;
    state.controls.target.copy(view.target);
    state.camera.position.copy(view.position);
    state.controls.update();
}

function stepViewAnimation() {
    if (!state.viewAnimation) return;

    const { start, from, to } = state.viewAnimation;
    const t = Math.min(1, (performance.now() - start) / 350);
    const eased = 1 - (1 - t) ** 3;
    state.controls.target.lerpVectors(from.target, to.target, eased);
    state.camera.position.lerpVectors(from.position, to.position, eased);
    state.controls.update();
    if (t === 1) state.viewAnimation = null;
}

// Anpassa bara när lasten har ändrat storlek, så att vyn inte hoppar i onödan.
function updateView() {
    if (!state.controls) return;
    const { min, max } = getLoadBounds();
    const signature = [...min.toArray(), ...max.toArray()].map((value) => value.toFixed(3)).join();
    if (signature === state.viewSignature) return;

    const isFirst = state.viewSignature === "";
    state.viewSignature = signature;
    state.hasUserZoomed = false;
    fitView(!isFirst);
}

function animate() {
    requestAnimationFrame(animate);
    if (!state.renderer || !state.scene || !state.camera) return;
    stepViewAnimation();
    state.renderer.render(state.scene, state.camera);
}

// EUR-pall, mått i meter: 1200 x 800 x 144 mm.
const PALLET = {
    board: 0.022,
    blockHeight: 0.078,
    wide: 0.145,
    narrow: 0.1,
};

// Ådringen i wood.jpeg går längs v. Den läggs längs plankans fiberriktning,
// i verklig skala och med egen förskjutning så att inga plankor ser likadana ut.
function applyWoodGrain(geometry, grainAxis, seed) {
    const axes = ["x", "y", "z"];
    const grain = axes.indexOf(grainAxis);
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const uv = geometry.attributes.uv;

    for (let i = 0; i < position.count; i += 1) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)];
      const n = [normal.getX(i), normal.getY(i), normal.getZ(i)].map(Math.abs);
      const face = n.indexOf(Math.max(...n));
      const isEnd = face === grain;
      const inPlane = [0, 1, 2].filter((axis) => axis !== face);
      const across = isEnd ? inPlane[0] : inPlane.find((axis) => axis !== grain);
      const along = isEnd ? inPlane[1] : grain;
      uv.setXY(i, p[across] / 0.5 + seed * 0.37, p[along] / 0.9 + seed * 0.61);
    }
}

function createPallet() {
    const texture = new THREE.TextureLoader().load(window.ALFAPAC_IMAGES?.wood || "styles/images/wood.jpeg");
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.anisotropy = state.renderer.capabilities.getMaxAnisotropy();

    // Små färgskillnader mellan plankorna, som i verkligt virke.
    const woodMaterials = [0xffffff, 0xf1e8dc, 0xe6dccd].map(
      (color) => new THREE.MeshPhongMaterial({ map: texture, color, specular: 0x111111, shininess: 8 })
    );
    const nailMaterial = new THREE.MeshPhongMaterial({ color: 0x6f6b66, specular: 0x444444 });
    const nailGeometry = new THREE.CylinderGeometry(0.0045, 0.0045, 0.002, 12);

    const { board, blockHeight, wide, narrow } = PALLET;
    const group = new THREE.Group();
    let pieces = 0;

    const addPiece = (sizeX, sizeY, sizeZ, x, topY, z, grainAxis) => {
      const geometry = new THREE.BoxGeometry(sizeX, sizeY, sizeZ);
      applyWoodGrain(geometry, grainAxis, pieces);
      const mesh = new THREE.Mesh(geometry, woodMaterials[(pieces * 2) % woodMaterials.length]);
      mesh.position.set(x, topY - sizeY / 2, z);
      group.add(mesh);
      pieces += 1;
    };

    const crossX = [-1, 0, 1].map((side) => side * (PALLET_LENGTH - wide) / 2);

    // Fem toppbrädor längs pallen: bred, smal, bred, smal, bred.
    const topWidths = [wide, narrow, wide, narrow, wide];
    const gap = (PALLET_WIDTH - topWidths.reduce((sum, width) => sum + width, 0)) / (topWidths.length - 1);
    let edge = -PALLET_WIDTH / 2;
    topWidths.forEach((width) => {
      const z = edge + width / 2;
      addPiece(PALLET_LENGTH, board, width, 0, 0, z, "x");

      crossX.forEach((x) => {
        [-1, 1].forEach((side) => {
          const nail = new THREE.Mesh(nailGeometry, nailMaterial);
          nail.position.set(x + side * 0.035, 0, z + side * width * 0.25);
          group.add(nail);
        });
      });

      edge += width + gap;
    });

    // Tre tvärbrädor, nio klossar och tre bottenbrädor.
    crossX.forEach((x) => addPiece(wide, board, PALLET_WIDTH, x, -board, 0, "z"));

    const bottomTop = -2 * board - blockHeight;
    [-1, 0, 1].forEach((side) => {
      const width = side === 0 ? wide : narrow;
      const z = side * (PALLET_WIDTH - width) / 2;
      crossX.forEach((x) => addPiece(wide, blockHeight, width, x, -2 * board, z, "x"));
      addPiece(PALLET_LENGTH, board, width, 0, bottomTop, z, "x");
    });

    group.add(createFloorShadow(bottomTop - board));

    return group;
}

// Mjuk skugga på golvet så att pallen står på något och inte svävar.
function createFloorShadow(y) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    // Rektangeln ritas utanför ytan, bara dess suddiga skugga hamnar på den.
    context.shadowColor = "#000000";
    context.shadowBlur = 40;
    context.shadowOffsetX = size * 2;
    context.fillRect(size * 0.25 - size * 2, size * 0.25, size * 0.5, size * 0.5);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(PALLET_LENGTH * 2, PALLET_WIDTH * 2),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(canvas),
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = y - 0.001;
    return shadow;
}

function updatePallet() {
    if (!state.scene) return;

    if (!state.pallet) {
      state.pallet = createPallet();
      // 2 mm luft under rullarna, annars flimrar ytorna där de möts.
      state.pallet.position.y = -0.002;
      state.scene.add(state.pallet);
    }

    // Pallen byggs med långsidan längs x och vrids ett kvarts varv för "Lång".
    state.pallet.rotation.y = getPalletFrame().isLong ? Math.PI / 2 : 0;
}

function updateBobbinThicknessAvailability() {
  if (!dom.bobbinInnerDiameter || !dom.bobbinThickness) return;

  const isLargeBobbin = dom.bobbinInnerDiameter.value === "135.5";

  // gå igenom alla tjockleksalternativ
  dom.bobbinThickness.querySelectorAll("input").forEach((option) => {

    if (isLargeBobbin) {
      // bara 15 mm tillåten
      option.disabled = option.value !== "15";
    } else {
      // alla tillåtna för 76.5
      option.disabled = false;
    }

  });

  // om stor bobin → tvinga 15 mm
  if (isLargeBobbin) {
    dom.bobbinThickness.value = "15";
  }
}

// Slang och invik är alltid dubbla. Bara enkel film kan spolas enkelt eller dubbelt.
function updateWindingAvailability() {
    if (!dom.windingType) return;

    const isSingleFilm = dom.filmType?.value === "1";
    dom.windingType.querySelector('input[value="1"]').disabled = !isSingleFilm;
    if (dom.windingDoubleLabel) {
      dom.windingDoubleLabel.textContent = isSingleFilm ? "Dubbel" : "Slang";
    }
    if (!isSingleFilm) dom.windingType.value = "2";
}

function updateRollFoldVisibility() {
    const isFoldFilm = `${dom.filmType?.value || "2"}` === "4";

    if (dom.rollFoldGroup) {
      dom.rollFoldGroup.hidden = !isFoldFilm;
    }

    if (isFoldFilm) return;

    if (dom.rollFold) {
      dom.rollFold.value = "0";
    }
  }

  function calculate() {
    const rollWidthMm = readInputNumber("rollWidth", 0);
    const rollFoldMm = readInputNumber("rollFold", 0);
    const lengthM = readInputNumber("plasticLength", 0);
    const thicknessMm = readInputNumber("plasticThickness", 1);
    const windingTypeFactor = readInputNumber("windingType", 1);
    const filmTypeValue = readInputNumber("filmType", 2);

    const filmPliesForWeight = filmTypeValue === 4 ? 2 : filmTypeValue;
    const pliesForWeight = Math.max(filmPliesForWeight, windingTypeFactor);
    const pliesForDiameter = filmTypeValue === 4 ? 4 : pliesForWeight;

    // const filmTypeFactor = filmTypeValue === 4 ? 1 : filmTypeValue;
    // const pliesForDiameter = filmTypeValue === 4 ? 4 : filmTypeValue;
    const density = readInputNumber("densitet", 1);
    const bobbinInnerDiameterMm = readInputNumber("bobbinInnerDiameter", 76.5);
    const bobbinThicknessMm = readInputNumber("bobbinThickness", 6);
    const outputKgPerHour = readInputNumber("output", 0);
    const sliceQuantity = Math.max(1, readCounter("sliceCount", 1));

    const bobbinWeightPerRollG =
      ((BOBBIN_WEIGHTS[`${bobbinInnerDiameterMm}`] || {})[`${bobbinThicknessMm}`] || 0) *
      (rollWidthMm / sliceQuantity / 1000);

    if (lengthM > 0) {
        state.rollWeightG =
        ((((rollWidthMm + rollFoldMm) * pliesForWeight) * thicknessMm * density * lengthM * 0.001) / sliceQuantity) * 1000;

        state.gramWeightGm2 =
        ((((rollWidthMm + rollFoldMm) * pliesForWeight) * thicknessMm * density * 0.001) / sliceQuantity) * 1000;

      const bobbinTotalDiameterMm = bobbinInnerDiameterMm + bobbinThicknessMm * 2;
      state.rollDiameterM =
        (Math.sqrt((thicknessMm * lengthM * pliesForDiameter * 1000) / Math.PI + Math.pow(bobbinTotalDiameterMm / 2, 2)) * 2) /
        1000;

      state.totalWeightG = state.rollWeightG + bobbinWeightPerRollG;
      updatePlans(rollWidthMm / sliceQuantity / 1000);

      if (state.rolls.length === 0) {
        // En körning ger lika många rullar som bredden delas i.
        for (let i = 0; i < sliceQuantity; i += 1) addRoll(false);
      } else {
        updateRollGeometry();
      }

      state.totalWeightOnPalletG = state.totalWeightG * state.rolls.length + PALLET_WEIGHT_G;

      // Alla rullar på bredden körs samtidigt och delar på maskinens output.
      const windingWeightKg = (state.rollWeightG * sliceQuantity) / 1000;
      state.minutesPerRoll =
        windingWeightKg > 0 && outputKgPerHour > 0 ? (windingWeightKg / outputKgPerHour) * 60 : 0;
    } else {
      state.rollWeightG = 0;
      state.totalWeightG = 0;
      state.totalWeightOnPalletG = PALLET_WEIGHT_G;
      state.gramWeightGm2 = 0;
      state.rollDiameterM = 0;
      state.minutesPerRoll = 0;
      clearPlan();
      state.plans = [];
      state.planSignature = "";
      clearAllRolls();
    }

    updateSliceInfo(sliceQuantity, rollWidthMm / sliceQuantity);
    updateFoldInfo(rollWidthMm, rollFoldMm);
    renderResults();
    updateDiameterWarning();
    updateRollChangeNotice();
  }

  function renderResults() {
    showValue(dom.rollWeight, state.rollWeightG / 1000, "kg");
    showValue(dom.totalWeight, state.totalWeightG / 1000, "kg");
    showValue(dom.totalWeightonPallet, state.totalWeightOnPalletG / 1000, "kg");
    showValue(dom.gramWeight, state.gramWeightGm2, "g/m");
    showValue(dom.rollDiameter, state.rollDiameterM * 1000, "mm");
    showValue(dom.palletHeight, (PALLET_HEIGHT + state.loadHeightM) * 1000, "mm", 0);
    renderPlans();
  }

  function getLimits() {
    return {
      maxHeight: readInputNumber("maxHeight", 0) / 1000,
      maxWeight: readInputNumber("maxWeight", 0),
      maxOverhang: Math.max(0, readInputNumber("maxOverhang", 0)) / 1000,
    };
  }

  function getActivePlan() {
    return state.plans.find((plan) => plan.key === state.planKey) || null;
  }

  function clearPlan() {
    state.planKey = null;
  }

  // Räknar om förslagen när mått eller gränser ändras. Ett valt förslag följer med.
  function updatePlans(rollWidthM) {
    const roll = { diameter: state.rollDiameterM, width: rollWidthM, weight: state.totalWeightG / 1000 };
    const limits = getLimits();
    const signature = JSON.stringify([roll, limits]);
    if (signature === state.planSignature) return;

    state.planSignature = signature;
    state.plans = window.AlfapacPacking.computePlans(roll, limits);
    applyActivePlan();
  }

  function applyActivePlan() {
    const plan = getActivePlan();
    if (!plan) return;

    dom.rollOrientation.value = plan.orientation;
    dom.palletOrientation.value = plan.pallet;
    updatePallet();
    while (state.rolls.length > plan.count) discardLastRoll();
    while (state.rolls.length < plan.count) createRoll();
    syncRollCount();
  }

  function selectPlan(key) {
    state.planKey = key;
    applyActivePlan();
    calculate();
  }

  function describePlan(plan) {
    const orientation = plan.orientation === "standing" ? "Stående" : "Liggande";
    return `${orientation}, ${plan.layers} lager`;
  }

  // Pallen sedd uppifrån, alltid med långsidan vågrätt.
  function createPlanDrawing(plan) {
    const NS = "http://www.w3.org/2000/svg";
    const { diameter, width } = JSON.parse(state.planSignature)[0];
    const isStanding = plan.orientation === "standing";
    const isLong = plan.pallet === "long";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "-82 -62 164 124");
    svg.setAttribute("aria-hidden", "true");

    const add = (name, className, attributes) => {
      const element = document.createElementNS(NS, name);
      element.setAttribute("class", className);
      Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
      svg.append(element);
    };

    add("rect", "plan__pallet", { x: -60, y: -40, width: 120, height: 80 });

    // Översta lagret ritas sist. Stående lager är likadana, så det räcker med ett.
    plan.positions
      .filter((position) => !isStanding || position.level === 0)
      .forEach(({ x, z }) => {
        const [across, down] = (isLong ? [z, x] : [x, z]).map((value) => value * 100);
        if (isStanding) {
          add("circle", "plan__roll", { cx: across, cy: down, r: diameter * 50 });
          return;
        }
        const [w, h] = (isLong ? [width, diameter] : [diameter, width]).map((value) => value * 100);
        add("rect", "plan__roll", { x: across - w / 2, y: down - h / 2, width: w, height: h });
      });
    return svg;
  }

  function createPlanButton(plan) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "plan";
    button.dataset.key = plan.key;

    const text = document.createElement("span");
    text.className = "plan__text";
    const overhangMm = Math.round(plan.overhang * 1000);
    const lines = [
      `${plan.count} ${plan.count === 1 ? "rulle" : "rullar"}, ${formatNumber(plan.weight, 0)} kg`,
      describePlan(plan),
      `${formatNumber(plan.height * 1000, 0)} mm hög`,
      overhangMm > 0 ? `Sticker ut ${overhangMm} mm` : "Inget utstick",
    ];
    lines.forEach((line, index) => {
      const element = document.createElement(index === 0 ? "strong" : "span");
      element.textContent = line;
      text.append(element);
    });

    button.append(createPlanDrawing(plan), text);
    button.addEventListener("click", () => selectPlan(plan.key));
    return button;
  }

  function renderPlans() {
    if (!dom.plans) return;

    const hasRoll = state.rollDiameterM > 0;
    dom.plans.hidden = !hasRoll;

    // Bygg bara om korten när förslagen är nya, annars tappar knappen fokus.
    if (dom.plans.dataset.signature !== state.planSignature) {
      dom.plans.dataset.signature = state.planSignature;
      if (state.plans.length > 0) {
        dom.plans.replaceChildren(...state.plans.map(createPlanButton));
      } else {
        const message = document.createElement("p");
        message.textContent = "Inga pallförslag ryms. Öka maxhöjd, maxvikt eller utstick under Pall.";
        dom.plans.replaceChildren(message);
      }
    }

    const plan = getActivePlan();
    dom.plans.querySelectorAll(".plan").forEach((button) => {
      const isActive = button.dataset.key === state.planKey && plan?.count === state.rolls.length;
      button.setAttribute("aria-pressed", `${isActive}`);
    });
  }

  // Tvärsnitt av den platta slangen: sidorna viks in lika långt från varje håll.
  function updateFoldInfo(widthMm, foldMm) {
    if (!dom.foldPath || !dom.foldInfo) return;

    const perSide = foldMm / 2;
    const [left, right, top, bottom] = [4, 204, 4, 32];
    const ratio = widthMm > 0 ? Math.min(perSide / widthMm, 0.49) : 0;
    const inset = ratio * (right - left);
    const middle = (top + bottom) / 2;
    dom.foldPath.setAttribute(
      "d",
      `M${left} ${top}H${right}L${right - inset} ${middle}L${right} ${bottom}H${left}L${left + inset} ${middle}Z`
    );

    const depth = perSide.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
    dom.foldInfo.textContent = foldMm > 0 ? `${depth} mm in på varje sida` : "Ange totalt för båda sidorna";
  }

  function updateSliceInfo(sliceCount, sliceWidthMm) {
    if (!dom.sliceInfo) return;
    dom.sliceInfo.hidden = sliceCount < 2;
    const width = sliceWidthMm.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
    dom.sliceInfo.textContent = `${sliceCount} rullar à ${width} mm`;
  }

  function updateDiameterWarning() {
    if (!dom.rollDiameter) return;

    const diameterMm = state.rollDiameterM * 1000;
    if (diameterMm > MAX_RECOMMENDED_DIAMETER_MM + 0.1) {
      dom.rollDiameter.classList.add("over-limit");
    } else {
      dom.rollDiameter.classList.remove("over-limit");
    }
    updateWarnings();
  }

  function updateRollChangeNotice() {
    if (!dom.rollChangeTime) return;

    if (state.minutesPerRoll > 0) {
      showRollChange(`Rullbyte efter ca ${formatNumber(state.minutesPerRoll)} min`);
      return;
    }

    dom.rollChangeTime.classList.remove("is-visible");
  }

  // Ihåligt rör längs y-axeln. Materialgrupp 0 = mantel (ut- och insida), 1 = gavlar.
  // outerProfile kan ersätta den raka utsidan: [{ y0, r0, y1, r1, group }].
  function createTubeGeometry(
    innerRadius,
    outerRadius,
    width,
    { innerWall = true, outerProfile = null, endGroups = [1, 1] } = {}
  ) {
    const SEGMENTS = 96;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    const groups = [];

    // Varje yta är ett band mellan två ringar: [radie, y, v-koordinat].
    const addBand = (start, end, normalAt, group) => {
      const firstIndex = indices.length;
      const base = positions.length / 3;
      for (let i = 0; i <= SEGMENTS; i += 1) {
        const angle = (i / SEGMENTS) * Math.PI * 2;
        const c = Math.cos(angle);
        const n = Math.sin(angle);
        [start, end].forEach(([radius, y, v]) => {
          positions.push(radius * c, y, radius * n);
          normals.push(...normalAt(c, n));
          uvs.push(i / SEGMENTS, v);
        });
      }
      for (let i = 0; i < SEGMENTS; i += 1) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      groups.push([firstIndex, indices.length - firstIndex, group]);
    };

    const half = width / 2;
    const wallV = width / 0.1;
    const [lowRadius, highRadius] = Array.isArray(outerRadius) ? outerRadius : [outerRadius, outerRadius];

    const profile = outerProfile || [{ y0: -half, r0: lowRadius, y1: half, r1: highRadius, group: 0 }];
    profile.forEach(({ y0, r0, y1, r1, group }) => {
      const length = Math.hypot(y1 - y0, r1 - r0) || 1;
      const outward = (y1 - y0) / length;
      const axial = (r0 - r1) / length;
      addBand(
        [r0, y0, ((y0 + half) / width) * wallV],
        [r1, y1, ((y1 + half) / width) * wallV],
        (c, n) => [c * outward, axial, n * outward],
        group
      );
    });
    if (innerWall) {
      addBand([innerRadius, half, wallV], [innerRadius, -half, 0], (c, n) => [-c, 0, -n], 0);
    }
    addBand([highRadius, half, 1], [innerRadius, half, 0], () => [0, 1, 0], endGroups[1]);
    addBand([innerRadius, -half, 0], [lowRadius, -half, 1], () => [0, -1, 0], endGroups[0]);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    groups.forEach((group) => geometry.addGroup(...group));
    return geometry;
  }

  // Invik: måttet gäller båda sidorna tillsammans, precis som i viktformeln.
  // Delas filmen på bredden hamnar vecken bara på de yttersta kanterna.
  function getFoldSides(index, sliceCount) {
    const isFoldFilm = dom.filmType?.value === "4";
    const depth = isFoldFilm ? readInputNumber("rollFold", 0) / 1000 / 2 : 0;
    const position = index % sliceCount;
    return {
      low: depth > 0 && position === 0 ? depth : 0,
      high: depth > 0 && position === sliceCount - 1 ? depth : 0,
    };
  }

  // Veckade kanter har 4 lager film mot 2 i mitten, så mitten sjunker in.
  // Svackan är dämpad för synens skull; rulldiametern mäts vid kanterna.
  function createFoldProfile(radius, coreRadius, width, fold) {
    const CREASE = 0.003;
    const half = width / 2;
    const limit = fold.low && fold.high ? half : width;
    const low = Math.min(fold.low, limit);
    const high = Math.min(fold.high, limit);
    const middle = width - low - high;

    const middleRadius = Math.sqrt((radius ** 2 - coreRadius ** 2) / 2 + coreRadius ** 2);
    const dip = middle > 0.03 ? (radius - middleRadius) * 0.15 : 0;
    const slope = Math.min(0.05, middle / 4);
    const STEPS = 8;
    const ease = (t) => (1 - Math.cos(t * Math.PI)) / 2;

    const bands = [];
    const add = (y0, r0, y1, r1, group) => {
      if (y1 - y0 > 1e-6) bands.push({ y0, r0, y1, r1, group });
    };

    const lowEnd = -half + low;
    const highStart = half - high;

    if (low) {
      const crease = Math.min(CREASE, low / 2);
      add(-half, radius, lowEnd - crease, radius, 2);
      add(lowEnd - crease, radius, lowEnd, radius, 3);
      for (let i = 0; i < STEPS; i += 1) {
        const [a, b] = [i / STEPS, (i + 1) / STEPS];
        add(lowEnd + a * slope, radius - dip * ease(a), lowEnd + b * slope, radius - dip * ease(b), 0);
      }
    }

    add(lowEnd + (low ? slope : 0), radius - dip, highStart - (high ? slope : 0), radius - dip, 0);

    if (high) {
      const crease = Math.min(CREASE, high / 2);
      for (let i = 0; i < STEPS; i += 1) {
        const [a, b] = [i / STEPS, (i + 1) / STEPS];
        add(
          highStart - slope + a * slope, radius - dip * (1 - ease(a)),
          highStart - slope + b * slope, radius - dip * (1 - ease(b)), 0
        );
      }
      add(highStart, radius, highStart + crease, radius, 3);
      add(highStart + crease, radius, half, radius, 2);
    }

    return { bands, lowRadius: low ? radius : radius - dip, highRadius: high ? radius : radius - dip };
  }

  // Filmen börjar där bobinen slutar, så att hålet i mitten förblir öppet.
  function createFilmGeometry(rollDiameter, bobbinInnerDiameter, bobbinThickness, width, fold) {
    const coreRadius = bobbinInnerDiameter / 2 + bobbinThickness;
    const radius = Math.max(rollDiameter / 2, coreRadius);
    if (!fold.low && !fold.high) {
      return createTubeGeometry(coreRadius, radius, width, { innerWall: false });
    }

    const { bands, lowRadius, highRadius } = createFoldProfile(radius, coreRadius, width, fold);
    return createTubeGeometry(coreRadius, [lowRadius, highRadius], width, {
      innerWall: false,
      outerProfile: bands,
      endGroups: [fold.low ? 4 : 1, fold.high ? 4 : 1],
    });
  }

  function createBobbinGeometry(innerDiameter, thickness, width) {
    return createTubeGeometry(innerDiameter / 2, innerDiameter / 2 + thickness, width);
  }

  // Grupper: 0 film, 1 gavel, 2 veckad kant (4 lager), 3 vecklinje, 4 gavel med veck.
  function getFilmMaterials() {
    if (state.filmMaterials) return state.filmMaterials;

    const layerTexture = createCanvasTexture((context, size) => {
      context.fillStyle = "rgba(70, 70, 70, 0.45)";
      const pairs = 9;
      for (let i = 0; i < pairs; i += 1) {
        const y = (i * size) / pairs;
        context.fillRect(0, y, size, 3);
        context.fillRect(0, y + 8, size, 1.5);
      }
    });

    const film = (options) =>
      new THREE.MeshPhongMaterial({
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
        ...options,
      });

    // Fyra lager släpper knappt igenom ljus, så de veckade kanterna är täta.
    const dense = (options) => film({ transparent: false, opacity: 1, depthWrite: true, ...options });

    const plain = film({ color: 0xf6f6f4 });
    state.filmMaterials = [
      plain,
      plain,
      dense({ color: 0xc9c9c6 }),
      dense({ color: 0x82827f }),
      dense({ color: 0xe2e2df, map: layerTexture }),
    ];
    return state.filmMaterials;
  }

  function createRollMesh(geometry) {
    const mesh = new THREE.Mesh(geometry, getFilmMaterials());
    mesh.renderOrder = 2;
    return mesh;
  }

  function createCanvasTexture(draw) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    draw(context, size);

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = state.renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  // Spirallindad kartong: sned skarv på manteln, papperslager i gavlarna.
  function getBobbinMaterials() {
    if (state.bobbinMaterials) return state.bobbinMaterials;

    const wallTexture = createCanvasTexture((context, size) => {
      context.strokeStyle = "rgba(70, 40, 15, 0.55)";
      context.lineWidth = 5;
      [-size, 0, size].forEach((offset) => {
        context.beginPath();
        context.moveTo(-size + offset, -size);
        context.lineTo(size * 2 + offset, size * 2);
        context.stroke();
      });
    });

    const endTexture = createCanvasTexture((context, size) => {
      context.fillStyle = "rgba(70, 40, 15, 0.4)";
      const layers = 5;
      for (let i = 0; i < layers; i += 1) {
        context.fillRect(0, (i * size) / layers, size, size / layers / 3);
      }
    });

    const cardboard = { specular: 0x0a0a0a, shininess: 4 };
    state.bobbinMaterials = [
      new THREE.MeshPhongMaterial({ ...cardboard, color: 0xa8743f, map: wallTexture }),
      new THREE.MeshPhongMaterial({ ...cardboard, color: 0xc08a50, map: endTexture }),
    ];
    return state.bobbinMaterials;
  }

  // Rullar med samma form delar geometri, annars blir många rullar tungt.
  function getRollGeometries(index) {
    const sliceCount = Math.max(1, readCounter("sliceCount", 1));
    const width = readInputNumber("rollWidth", 0) / 1000 / sliceCount;
    const diameter = Math.max(0, state.rollDiameterM);
    const bobbinThickness = readInputNumber("bobbinThickness", 6) / 1000;
    const bobbinInnerDiameter = readInputNumber("bobbinInnerDiameter", 76.5) / 1000;
    const fold = getFoldSides(index, sliceCount);

    const shape = [width, diameter, bobbinThickness, bobbinInnerDiameter].join();
    if (state.geometries?.shape !== shape) {
      state.geometries?.items.forEach((geometry) => geometry.dispose());
      state.geometries = { shape, items: new Map() };
    }

    const { items } = state.geometries;
    const shared = (key, create) => {
      if (!items.has(key)) items.set(key, create());
      return items.get(key);
    };
    return {
      width,
      diameter,
      film: shared(`film ${fold.low} ${fold.high}`, () =>
        createFilmGeometry(diameter, bobbinInnerDiameter, bobbinThickness, width, fold)
      ),
      bobbin: shared("bobbin", () => createBobbinGeometry(bobbinInnerDiameter, bobbinThickness, width)),
    };
  }

  function updateRollGeometry() {
    state.rolls.forEach((roll, index) => {
      const { width, diameter, film, bobbin } = getRollGeometries(index);
      roll.mesh.geometry = film;
      roll.bobbin.geometry = bobbin;
      roll.width = width;
      roll.diameter = diameter;
    });

    centerRolls();
  }

  function createRoll() {
    const { width, diameter, film, bobbin: bobbinGeometry } = getRollGeometries(state.rolls.length);
    const mesh = createRollMesh(film);
    const bobbin = new THREE.Mesh(bobbinGeometry, getBobbinMaterials());
    state.scene?.add(mesh);
    state.scene?.add(bobbin);
    state.rolls.push({ mesh, bobbin, width, diameter });
  }

function addRoll(recalculate = true) {
    if (state.rollDiameterM <= 0) {
      // calculate() lägger själv upp de första rullarna om längd finns.
      if (recalculate) calculate();
      return;
    }

    createRoll();
    syncRollCount();
    centerRolls();

    if (recalculate) {
      calculate();
    }
}

function removeRoll() {
    if (state.rolls.length === 0) {
      return;
    }

    discardLastRoll();

    syncRollCount();
    centerRolls();

    if (state.rolls.length > 0) {
      calculate();
      return;
    }

    setResultsToZero();
    renderPlans();
    dom.rollDiameter?.classList.remove("over-limit");
    updateWarnings();
    dom.rollChangeTime?.classList.remove("is-visible");
  }

  function clearAllRolls() {
    while (state.rolls.length > 0) discardLastRoll();
    syncRollCount();
    centerRolls();
    setResultsToZero();
  }

  function syncRollCount() {
    if (dom.rollCount) {
      dom.rollCount.textContent = `${state.rolls.length}`;
    }
    updateEmptyState();
  }

  function updateEmptyState() {
    if (!dom.emptyState) return;

    const hasLength = readInputNumber("plasticLength", 0) > 0;
    dom.emptyState.hidden = state.rolls.length > 0;
    dom.emptyStateText.textContent = hasLength ? "Pallen är tom." : "Ange filmens längd för att se rullen på pallen.";
    dom.emptyStateBtn.textContent = hasLength ? "Lägg till rulle" : "Ange längd";
  }

  function setResultsToZero() {
    showValue(dom.rollWeight, 0, "kg");
    showValue(dom.totalWeight, 0, "kg");
    showValue(dom.totalWeightonPallet, PALLET_WEIGHT_G / 1000, "kg");
    showValue(dom.gramWeight, 0, "g/m");
    showValue(dom.rollDiameter, 0, "mm");
    showValue(dom.palletHeight, PALLET_HEIGHT * 1000, "mm", 0);
  }

  function addSlice() {
    setSliceCount(readCounter("sliceCount", 1) + 1);
  }

  function removeSlice() {
    setSliceCount(readCounter("sliceCount", 1) - 1);
  }

  // Samma mängd film ligger kvar på pallen, men uppdelad i fler eller färre rullar.
  function setSliceCount(next) {
    if (next < 1) return;

    const previous = Math.max(1, readCounter("sliceCount", 1));
    const targetRolls = Math.ceil(state.rolls.length / previous) * next;

    if (dom.sliceCount) {
      dom.sliceCount.textContent = `${next}`;
    }

    while (state.rolls.length > targetRolls) discardLastRoll();
    while (state.rolls.length < targetRolls) addRoll(false);
    syncRollCount();
    calculate();
  }

  function discardLastRoll() {
    const removed = state.rolls.pop();
    state.scene?.remove(removed.mesh);
    state.scene?.remove(removed.bobbin);
  }

// Byter man riktning själv följer motsvarande förslag med, om det finns något.
function updateRollOrientation() {
    const suffix = state.planKey?.split("-")[1];
    const key = `${dom.rollOrientation.value}-${suffix}`;
    if (suffix && state.plans.some((plan) => plan.key === key)) {
      selectPlan(key);
      return;
    }
    clearPlan();
    refreshLayout();
}

// Ny uppställning. En tömd pall förblir tom.
function refreshLayout() {
    if (state.rolls.length > 0) calculate();
    else centerRolls();
}

// Hur rullarna ställs upp: kolumner längs x, rader längs z (rullens bredd när den ligger).
function getRollGrid({ count, sliceCount, isStanding, footprintX, footprintZ, maxX, maxZ }) {
    const fits = (max, size) => Math.max(1, Math.floor(max / size + 1e-6));
    const maxColumns = fits(maxX, footprintX);
    const singleRow = !isStanding && footprintZ > WIDTH_SINGLE_ROW_THRESHOLD;

    if (isStanding || sliceCount < 2) {
      const columns = singleRow ? count : Math.min(count, maxColumns);
      return { columns, rows: Math.ceil(count / columns), alongWidthFirst: false };
    }

    // Delade rullar ligger på rad efter varandra, där den odelade rullen hade legat.
    const maxRows = singleRow ? 1 : fits(maxZ, footprintZ);
    const wholeSetFits = sliceCount * footprintZ <= maxZ + 1e-6;
    let rows = wholeSetFits ? sliceCount : Math.min(sliceCount, maxRows);

    while (rows * maxColumns < count && rows + sliceCount <= maxRows) rows += sliceCount;
    if (rows * maxColumns < count) rows = Math.max(rows, maxRows);
    rows = Math.min(rows, count);

    return { columns: Math.ceil(count / rows), rows, alongWidthFirst: true };
}

// Placering för rulle nummer index enligt valt förslag. Stående rullar kan staplas vidare uppåt.
function getPlanPosition(plan, index) {
    if (index < plan.count) return plan.positions[index];
    const perLayer = plan.count / plan.layers;
    const level = Math.floor(index / perLayer);
    return { ...plan.positions[index % perLayer], y: (level + 0.5) * state.rolls[0].width, level };
}

// Egen uppställning när inget förslag är valt: raka rader, stående rullar i fler lager.
function getManualPositions() {
    const isStanding = dom.rollOrientation?.value === "standing";
    const sliceCount = Math.max(1, readCounter("sliceCount", 1));
    const { width, diameter } = state.rolls[0];
    const footprintZ = isStanding ? diameter : width;
    const { length: palletLength, width: palletWidth } = getPalletFrame();
    const { maxOverhang } = getLimits();
    const maxX = palletLength + 2 * maxOverhang;
    const maxZ = palletWidth + 2 * maxOverhang;

    const count = state.rolls.length;
    const fits = (max, size) => Math.max(1, Math.floor(max / size + 1e-6));
    const perLayer = isStanding ? Math.min(count, fits(maxX, diameter) * fits(maxZ, diameter)) : count;
    const { columns, rows, alongWidthFirst } = getRollGrid({
      count: perLayer, sliceCount, isStanding, footprintX: diameter, footprintZ, maxX, maxZ,
    });

    return state.rolls.map((_, index) => {
      const level = Math.floor(index / perLayer);
      const place = index % perLayer;
      const row = alongWidthFirst ? place % rows : Math.floor(place / columns);
      const col = alongWidthFirst ? Math.floor(place / rows) : place % columns;
      return {
        x: (col - (columns - 1) / 2) * diameter,
        z: (row - (rows - 1) / 2) * footprintZ,
        y: isStanding ? (level + 0.5) * width : diameter / 2,
        level,
      };
    });
}

function centerRolls() {
    if (state.rolls.length === 0) {
      state.loadHeightM = 0;
      state.isOverhanging = false;
      updateWarnings();
      updateView();
      return;
    }

    const { width, diameter } = state.rolls[0];
    if (width <= 0 || diameter <= 0) return;

    let plan = getActivePlan();
    // Ovanpå en full trave med liggande rullar finns ingen plats kvar.
    if (plan && plan.orientation === "lying" && state.rolls.length > plan.count) {
      clearPlan();
      plan = null;
    }
    const positions = plan
      ? state.rolls.map((_, index) => getPlanPosition(plan, index))
      : getManualPositions();

    const isStanding = dom.rollOrientation?.value === "standing";
    const { length: palletLength, width: palletWidth } = getPalletFrame();
    const halfZ = isStanding ? diameter / 2 : width / 2;
    const halfY = isStanding ? width / 2 : diameter / 2;
    // Smal springa mellan rullar som ligger kant i kant, så att de syns var för sig. Räknas inte som mått.
    const GAP = 0.006;

    let overhang = 0;
    let top = 0;
    state.rolls.forEach((roll, index) => {
      const { x, y, z, level } = positions[index];
      overhang = Math.max(
        overhang,
        Math.abs(x) + diameter / 2 - palletLength / 2,
        Math.abs(z) + halfZ - palletWidth / 2
      );
      top = Math.max(top, y + halfY);

      const gapZ = isStanding ? 0 : (z / width) * GAP;
      const gapY = isStanding ? level * GAP : 0;
      [roll.mesh, roll.bobbin].forEach((mesh) => {
        mesh.rotation.x = isStanding ? 0 : Math.PI / 2;
        mesh.position.set(x, y + gapY, z + gapZ);
      });
    });

    state.loadHeightM = top;
    state.isOverhanging = overhang > getLimits().maxOverhang + 1e-6;
    updateWarnings();
    updateView();
}

  // Varningarna gäller det som ligger på pallen just nu och ligger kvar så länge felet finns.
  function getWarnings() {
    if (state.rolls.length === 0) return [];
    const warnings = [];
    if (state.rollDiameterM * 1000 > MAX_RECOMMENDED_DIAMETER_MM + 0.1) {
      warnings.push(`Rulldiameter över ${MAX_RECOMMENDED_DIAMETER_MM} mm, ej rekommenderat.`);
    }
    if (state.isOverhanging) warnings.push(PALLET_WARNING_TEXT);

    const { maxHeight, maxWeight } = getLimits();
    const height = PALLET_HEIGHT + state.loadHeightM;
    const weight = (state.totalWeightG * state.rolls.length + PALLET_WEIGHT_G) / 1000;
    if (height > maxHeight + 1e-6) {
      warnings.push(`Pallen blir ${formatNumber(height * 1000, 0)} mm hög, max är ${formatNumber(maxHeight * 1000, 0)} mm.`);
    }
    if (weight > maxWeight + 1e-6) {
      warnings.push(`Pallen väger ${formatNumber(weight)} kg, max är ${maxWeight.toLocaleString("sv-SE")} kg.`);
    }
    return warnings;
  }

  function updateWarnings() {
    if (!dom.palletWarningInline) return;

    const text = getWarnings().join("\n");
    if (dom.palletWarningInline.textContent !== text) dom.palletWarningInline.textContent = text;
    dom.palletWarningInline.classList.toggle("is-visible", text !== "");
  }

  function formatNumber(value, decimals = 1) {
    return value.toLocaleString("sv-SE", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  function showValue(element, value, unit, decimals) {
    if (!element) return;

    const unitElement = document.createElement("small");
    unitElement.textContent = unit;
    element.replaceChildren(`${formatNumber(value, decimals)}\u00a0`, unitElement);
  }

  function showRollChange(message) {
    if (!dom.rollChangeTime) return;

    dom.rollChangeTime.textContent = message;
    dom.rollChangeTime.classList.add("is-visible");
  }

  // Bild av 3D-vyn i fast format med vit bakgrund, oberoende av fönstrets storlek.
  function captureScene(width, height) {
    const { renderer, scene, camera } = state;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0xffffff, 1);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    // Exporten visar alltid hela lasten. Skärmens vy återställs efteråt.
    const saved = { position: camera.position.clone(), target: state.controls.target.clone() };
    const wasZoomed = state.hasUserZoomed;
    state.viewAnimation = null;
    fitView(false);
    renderer.render(scene, camera);
    const image = renderer.domElement.toDataURL("image/jpeg", 0.92);

    renderer.setClearColor(0x000000, 0);
    camera.position.copy(saved.position);
    state.controls.target.copy(saved.target);
    state.controls.update();
    state.hasUserZoomed = true;
    resizeThree();
    state.hasUserZoomed = wasZoomed;
    renderer.render(scene, camera);
    return image;
  }

  function ensurePrintSnapshot() {
    const image = byId("threePrintImage");
    if (image && state.renderer) image.src = captureScene(1600, 1100);
  }

  function loadPdfLibrary() {
    if (window.jspdf) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://unpkg.com/jspdf@4.2.1/dist/jspdf.umd.min.js";
      script.integrity = "sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3";
      script.crossOrigin = "anonymous";
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error("jsPDF kunde inte laddas"));
      };
      document.head.appendChild(script);
    });
  }

  function getLayerCount() {
    return new Set(state.rolls.map(({ mesh }) => mesh.position.y.toFixed(3))).size;
  }

  // Underlaget till PDF:en: samma grupper och ordning som i panelen.
  function getPdfGroups() {
    const choice = (id) => dom[id].querySelector("input:checked").parentNode.textContent.trim();
    const amount = (id, unit) =>
      `${readInputNumber(id).toLocaleString("sv-SE", { maximumFractionDigits: 4 })} ${unit}`;
    const isFoldFilm = dom.filmType.value === "4";
    const slices = readCounter("sliceCount", 1);

    return [
      ["Film", [
        ["Typ av film", choice("filmType")],
        ["Uppspolning", choice("windingType")],
        ["Längd", amount("plasticLength", "m")],
        ["Bredd", amount("rollWidth", "mm")],
        ...(isFoldFilm ? [["Invik, båda sidor", amount("rollFold", "mm")]] : []),
        ["Tjocklek", amount("plasticThickness", "mm")],
        ["Densitet", amount("densitet", "g/cm³")],
      ]],
      ["Bobin", [
        ["Diameter", `${choice("bobbinInnerDiameter")} mm`],
        ["Tjocklek", `${choice("bobbinThickness")} mm`],
      ]],
      ["Produktion", [
        ["Output", amount("output", "kg/h")],
        ["Rullar på bredd", slices > 1 ? dom.sliceInfo.textContent : "1"],
      ]],
      ["Pall", [
        ["Rullar på pall", `${state.rolls.length}`],
        ["Lager", `${getLayerCount()}`],
        ["Rullorientering", choice("rollOrientation")],
        ["Pallorientering", choice("palletOrientation")],
      ]],
    ];
  }

  function buildPdf() {
    const pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const INK = "#1f1f1e";
    const MUTED = "#5b5b59";
    const BRAND = "#ac1c20";
    const PAGE = { width: 297, height: 210, margin: 14 };
    const right = PAGE.width - PAGE.margin;
    const date = new Date().toLocaleDateString("sv-SE");

    const text = (value, x, y, { size = 10, bold = false, color = INK, align = "left" } = {}) => {
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(size);
      pdf.setTextColor(color);
      pdf.text(value.replace(/\u00a0/g, " "), x, y, { align });
    };

    pdf.setFillColor(BRAND);
    pdf.rect(0, 0, PAGE.width, 22, "F");
    const logo = window.ALFAPAC_IMAGES?.logo;
    if (logo) {
      const { width, height } = pdf.getImageProperties(logo);
      pdf.addImage(logo, "PNG", PAGE.margin, 11 - (46 * height) / width / 2, 46, (46 * height) / width);
    }
    text("Rull- och pallberäkning", right, 10, { size: 12, bold: true, color: "#ffffff", align: "right" });
    text(date, right, 15.5, { size: 10, color: "#ffffff", align: "right" });

    // Vänster: inställningar
    const columnRight = 92;
    let y = 35;
    getPdfGroups().forEach(([title, rows]) => {
      text(title, PAGE.margin, y, { size: 12, bold: true });
      y += 7;
      rows.forEach(([label, value]) => {
        text(label, PAGE.margin, y, { color: MUTED });
        text(value, columnRight, y, { bold: true, align: "right" });
        y += 6.4;
      });
      y += 5;
    });

    // Höger: resultat, 3D-vy och anmärkningar
    const left = 108;
    const isOverLimit = dom.rollDiameter.classList.contains("over-limit");
    const results = [
      ["Rulldiameter", dom.rollDiameter, isOverLimit],
      ["Rullvikt", dom.rollWeight],
      ["Rullvikt inkl. bobin", dom.totalWeight],
      ["Pallvikt", dom.totalWeightonPallet],
      ["Pallhöjd", dom.palletHeight],
      ["Gramvikt", dom.gramWeight],
    ];
    const step = (right - left) / results.length;
    results.forEach(([label, element, warn], index) => {
      const x = left + index * step;
      text(label, x, 35, { size: 8.5, color: MUTED });
      text(element.textContent, x, 42, { size: 13, bold: true, color: warn ? BRAND : INK });
    });

    const imageWidth = right - left;
    const imageHeight = 122;
    const pixelWidth = 1900;
    pdf.addImage(
      captureScene(pixelWidth, Math.round((pixelWidth * imageHeight) / imageWidth)),
      "JPEG", left, 50, imageWidth, imageHeight
    );

    let noteY = 180;
    if (state.rolls.length > 0 && state.minutesPerRoll > 0) {
      text(dom.rollChangeTime.textContent, left, noteY, { size: 11 });
      noteY += 6;
    }
    getWarnings().forEach((warning) => {
      text(warning, left, noteY, { size: 11, bold: true, color: BRAND });
      noteY += 6;
    });

    text("Alfapac AB, alfapac.se", PAGE.margin, PAGE.height - 8, { size: 9, color: MUTED });
    pdf.setProperties({ title: `Rull- och pallberäkning ${date}`, author: "Alfapac AB" });
    return { pdf, fileName: `Rullkalkyl ${readInputNumber("rollWidth")} mm x ${readInputNumber("plasticLength")} m ${date}.pdf` };
  }

  async function exportPDF() {
    if (dom.exportBtn) dom.exportBtn.disabled = true;
    try {
      await loadPdfLibrary();
      const { pdf, fileName } = buildPdf();
      pdf.save(fileName);
    } catch (error) {
      // Utan nät går biblioteket inte att hämta: använd webbläsarens utskrift.
      console.error(error);
      ensurePrintSnapshot();
      setTimeout(() => window.print(), 100);
    } finally {
      if (dom.exportBtn) dom.exportBtn.disabled = false;
    }
  }

  window.exportPDF = exportPDF;

  function init() {
    cacheDom();
    initTheme();
    bindEvents();
    initThree();
    updateBobbinThicknessAvailability();
    updateRollFoldVisibility();
    updateWindingAvailability();
    calculate();
  }

  init();
})();
