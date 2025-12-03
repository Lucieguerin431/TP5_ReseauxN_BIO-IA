import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import Genetic from './genetique.js';
import { createCreatureFromGenes, genesDefault } from './creature.js';

// ---------- Scene / Camera / Renderer ----------

// Création de la scène Three.js 
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111111); // fond sombre

// Création de la caméra perspective
const camera = new THREE.PerspectiveCamera(
  45, // angle de vue
  innerWidth/innerHeight, // ratio largeur/hauteur
  0.1,  // near
  2000  // far
);
camera.position.set(0, 30, 60); // caméra placée en hauteur et reculée
camera.lookAt(0,0,0);          // la caméra regarde le centre de la scène

// Création du renderer WebGL
const renderer = new THREE.WebGLRenderer({ antialias:true });
renderer.setSize(innerWidth, innerHeight);  
renderer.shadowMap.enabled = true;           
document.body.appendChild(renderer.domElement); 

// OrbitControls pour pouvoir tourner autour de la scène avec la souris
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; // lissage des mouvements

// ---------- Lights ----------

// lumière ambiante + ciel
const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.9);
scene.add(hemi);

//lumière principale 
const dir = new THREE.DirectionalLight(0xffffff, 0.8);
dir.position.set(10,20,10);
dir.castShadow = true;  // la lumière projette des ombres
scene.add(dir);

// ---------- Sol ----------

// Création d’un plan pour le sol
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300,300),  
  new THREE.MeshStandardMaterial({ color: 0x0f0f0f }) 
);
ground.rotation.x = -Math.PI/2; // rotation pour que le plan soit horizontal
ground.position.y = -6;          
ground.receiveShadow = true;     
scene.add(ground);

// ---------- UI ELEMENTS ----------

// si l’élément HTML n’existe pas, on le crée
function getOrCreate(id, tag='div') {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement(tag);
    el.id = id;
    document.body.appendChild(el);
  }
  return el;
}

// On récupère ou crée les inputs et boutons du UI
const popInput = getOrCreate('pop-size', 'input');  // input pour taille de population
popInput.type = 'number';
popInput.value = popInput.value || 24;  // valeur par défaut 24

const btnNext = getOrCreate('btn-next', 'button'); // bouton génération suivante
btnNext.textContent = btnNext.textContent || 'Next Gen';

const btnRandom = getOrCreate('btn-random', 'button'); // bouton randomiser
btnRandom.textContent = btnRandom.textContent || 'Randomize';

const btnRun = getOrCreate('btn-run', 'button'); // bouton lancer la simulation
btnRun.textContent = btnRun.textContent || 'Run';

const btnPause = getOrCreate('btn-pause', 'button'); // bouton pause
btnPause.textContent = btnPause.textContent || 'Pause';

const btnReset = getOrCreate('btn-reset', 'button'); // bouton reset
btnReset.textContent = btnReset.textContent || 'Reset';

// span pour afficher la génération courante
const genSpan = getOrCreate('gen', 'span');
genSpan.textContent = genSpan.textContent || '0';

// span pour afficher le nombre de créatures sélectionnées
const selSpan = getOrCreate('sel-count', 'span');
selSpan.textContent = selSpan.textContent || '0';

// input range pour la vitesse de simulation
const speedInput = getOrCreate('sim-speed', 'input');
speedInput.type = 'range';
speedInput.min = 0;
speedInput.max = 200;
speedInput.value = speedInput.value || 100;

// Si l’utilisateur n’a pas de wrapper UI, on crée un petit panneau flottant
if (!document.getElementById('ui-wrapper')) {
  const wrapper = document.createElement('div');
  wrapper.id = 'ui-wrapper';
  wrapper.style.position = 'fixed';
  wrapper.style.left = '10px';
  wrapper.style.top = '10px';
  wrapper.style.background = 'rgba(20,20,20,0.6)';
  wrapper.style.color = '#fff';
  wrapper.style.padding = '8px';
  wrapper.style.borderRadius = '6px';
  wrapper.style.zIndex = '999';

  // On ajoute tous les boutons et inputs dedans
  wrapper.appendChild(popInput);
  wrapper.appendChild(document.createTextNode(' Population '));
  wrapper.appendChild(btnRandom);
  wrapper.appendChild(btnNext);
  wrapper.appendChild(document.createElement('br'));
  wrapper.appendChild(btnRun);
  wrapper.appendChild(btnPause);
  wrapper.appendChild(btnReset);
  wrapper.appendChild(document.createElement('br'));
  wrapper.appendChild(document.createTextNode('Gen: '));
  wrapper.appendChild(genSpan);
  wrapper.appendChild(document.createTextNode('  Sel: '));
  wrapper.appendChild(selSpan);
  wrapper.appendChild(document.createElement('br'));
  wrapper.appendChild(document.createTextNode('Speed: '));
  wrapper.appendChild(speedInput);

  document.body.appendChild(wrapper); // ajout du panneau à la page
}
// ---------- Genetic Algorithm ----------

// Taille de population 
let POP = Math.max(6, Math.min(72, parseInt(popInput.value, 10) || 24));
const geneCount = 10; // nombre de gènes par individu
const genetic = new Genetic(POP, geneCount); // création de l’instance génétique



// groupe Three.js qui contient tous les meshes des créatures
const gridGroup = new THREE.Group();
scene.add(gridGroup);

// tableau pour stocker chaque créature avec son mesh et son index
let creatures = [];
const selectionSet = new Set(); // set pour les indices des créatures sélectionnées

// Raycaster et vecteur pour détecter le clic sur une créature
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// ---------- Systeme nourriture ----------

// groupe pour les objets nourriture
const foodGroup = new THREE.Group();
scene.add(foodGroup);
const foods = []; // tableau pour stocker les nourriture {mesh, x, z}

// fonction pour créer une nourriture à une position donnée
function spawnFoodAt(x,z) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xffaa00 })
  );
  mesh.position.set(x, 0.3, z);
  mesh.castShadow = true;
  foodGroup.add(mesh);
  foods.push({ mesh, x, z });
}

// fonction pour créer plusieurs nourritures aléatoirement
function spawnRandomFoods(count = Math.max(10, Math.round(POP/2))) {
  // on supprime les anciennes nourritures
  foods.forEach(f => foodGroup.remove(f.mesh));
  foods.length = 0;
  for (let i=0;i<count;i++) {
    const x = (Math.random()*60) - 30; // position x aléatoire
    const z = (Math.random()*60) - 30; // position z aléatoire
    spawnFoodAt(x,z);
  }
}


// fonction de lerp (interpolation linéaire)
const lerp = (a,b,t) => a + (b-a)*t;

// fonction pour vider la grille
function clearGrid() {
  gridGroup.children.forEach(c => gridGroup.remove(c));
  creatures = [];
}

// fonction pour créer et placer toutes les créatures selon la population génétique
function layoutPopulation() {
  clearGrid();
  const n = genetic.individuals.length;        // nombre d’individus
  const cols = Math.ceil(Math.sqrt(n));        // colonnes du grid
  const rows = Math.ceil(n / cols);            // lignes du grid
  const spacingX = 6;                           // espacement horizontal
  const spacingZ = 6;                           // espacement vertical
  const startX = - (cols-1) * spacingX * 0.5;  // départ X
  const startZ = - (rows-1) * spacingZ * 0.5;  // départ Z

  genetic.individuals.forEach((ind, i) => {
    // créer la créature à partir de ses gènes et de son cerveau (si existant)
    const creature = createCreatureFromGenes(ind.genes, ind.brainGenome || null);
    const mesh = creature.mesh;

    // stocker l’index pour la sélection via raycast
    mesh.userData.index = i;

    const col = i % cols;
    const row = Math.floor(i / cols);
    mesh.position.set(startX + col*spacingX, 0, startZ + row*spacingZ);
    mesh.scale.setScalar(1.0);
    mesh.userData.outline = null;

    gridGroup.add(mesh);
    creatures.push({ creature, mesh, index: i });

    // initialiser fitness si elle n’existe pas
    if (typeof ind.fitness === 'undefined') ind.fitness = 0;
  });

  // on crée la nourriture pour cette scène
  spawnRandomFoods(Math.max(10, Math.round(POP/2)));
  updateSelectionUI(); // mettre à jour l’UI de sélection
}

// affichage initial
layoutPopulation();

// ---------- Selection ----------

// fonction pour gérer le clic sur une créature
function onPointerDown(ev) {
  // coordonnées normalisées 
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = - (ev.clientY / window.innerHeight) * 2 + 1;

  // raycaster pour détecter intersection
  ray.setFromCamera(pointer, camera);
  const intersects = ray.intersectObjects(gridGroup.children, true);
  if (intersects.length === 0) return;

  let obj = intersects[0].object;
  // on remonte l’arborescence jusqu’au mesh parent avec index
  while (obj && (obj.userData.index === undefined) && obj.parent) obj = obj.parent;
  if (!obj || obj.userData.index === undefined) return;

  const idx = obj.userData.index;
  if (ev.ctrlKey || ev.metaKey) {
    // multi-sélection toggle
    if (selectionSet.has(idx)) selectionSet.delete(idx);
    else selectionSet.add(idx);
  } else {
    // sélection unique toggle
    if (selectionSet.has(idx) && selectionSet.size === 1) selectionSet.clear();
    else {
      selectionSet.clear();
      selectionSet.add(idx);
    }
  }
  updateSelectionUI(); // mise à jour UI
}
window.addEventListener('pointerdown', onPointerDown);

// fonction pour mettre à jour les indicateurs visuels de sélection
function updateSelectionUI() {
  gridGroup.children.forEach((g) => {
    if (g.userData._marker) {
      g.remove(g.userData._marker);
      g.userData._marker = null;
    }
    g.scale.setScalar(1.0); // reset échelle
  });

  // pour chaque créature sélectionnée, on ajoute un petit marqueur jaune
  selectionSet.forEach(idx => {
    const g = gridGroup.children.find(c => c.userData.index === idx);
    if (!g) return;
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffff00 })
    );
    marker.position.set(0, 2.5, 0);
    g.add(marker);
    g.userData._marker = marker;
    g.scale.setScalar(1.06); // légèrement agrandir la créature sélectionnée
  });

  selSpan.textContent = selectionSet.size.toString(); // mettre à jour le compteur
}

// ---------- Boutons ----------

// Génération suivante
btnNext.addEventListener('click', () => {
  const newInds = genetic.nextGeneration(selectionSet); // crée la prochaine génération
  POP = genetic.individuals.length;
  layoutPopulation();        // recrée les créatures
  genSpan.textContent = genetic.generation.toString();
  selectionSet.clear();
  updateSelectionUI();
});

// génère une population aléatoire
btnRandom.addEventListener('click', () => {
  genetic.initRandom();
  genetic.generation = 0;
  POP = genetic.individuals.length;
  layoutPopulation();
  genSpan.textContent = genetic.generation.toString();
  selectionSet.clear();
  updateSelectionUI();
});

// Reset : remet fitness à 0 et recrée de la nourriture
btnReset.addEventListener('click', () => {
  genetic.individuals.forEach(ind => ind.fitness = 0);
  spawnRandomFoods(Math.max(10, Math.round(POP/2)));
});

// Run / Pause simulation
let running = false;
btnRun.addEventListener('click', () => { running = true; });
btnPause.addEventListener('click', () => { running = false; });

// changement de taille de population via l’input
popInput.addEventListener('change', () => {
  const n = Math.max(6, Math.min(72, parseInt(popInput.value,10) || 24));
  genetic.setPopulationSize(n);
  POP = n;
  layoutPopulation();
  selectionSet.clear();
  genSpan.textContent = genetic.generation.toString();
  updateSelectionUI();
});

// ---------- Responsive ----------
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
// ---------- Simulation ----------

let lastTime = performance.now(); // pour calculer dt  entre frames

// bornes du "monde" pour que les créatures ne sortent pas de la zone
const worldBounds = { minX:-90, maxX:90, minZ:-90, maxZ:90 };

// fonction pour trouver la nourriture la plus proche d’une position 
function distanceToNearestFood(x,z) {
  if (foods.length === 0) return 9999; // si pas de nourriture
  let best = Infinity;
  let idx = -1;
  for (let i=0;i<foods.length;i++) {
    const d = Math.hypot(foods[i].x - x, foods[i].z - z); // distance Euclidienne
    if (d < best) { best = d; idx = i; }
  }
  return { dist: best, index: idx };
}

// fonction pour vérifier si une créature touche une nourriture
function checkFoodCollision(creature, idxFood) {
  const f = foods[idxFood];
  if (!f) return false;
  // taille approximative de la créature selon ses gènes
  const bodyW = lerp(0.5, 3.0, creature.genes[0]);
  const cx = creature.mesh.position.x;
  const cz = creature.mesh.position.z;
  const d = Math.hypot(cx - f.x, cz - f.z);
  return d < Math.max(0.6, bodyW * 0.6); // collision si distance < rayon
}

// fonction pour gérer la collecte de nourriture
function handleFoodCollection(creatureObj, individual) {
  individual.fitness = (individual.fitness || 0) + 1; // augmente fitness
  // trouver nourriture la plus proche
  let nearest = -1;
  let best = Infinity;
  for (let i=0;i<foods.length;i++){
    const d = Math.hypot(foods[i].x - creatureObj.mesh.position.x, foods[i].z - creatureObj.mesh.position.z);
    if (d < best) { best = d; nearest = i; }
  }
  if (nearest >= 0) {
    const f = foods[nearest];
    foodGroup.remove(f.mesh); // retirer de la scène
    foods.splice(nearest, 1); // retirer du tableau
    // spawn nouvelle nourriture aléatoire
    spawnFoodAt((Math.random()*60)-30, (Math.random()*60)-30);
  }
}

// fonction principale pour mettre à jour la simulation
function stepSimulation(dt) {
  // dt en secondes
  creatures.forEach((entry, i) => {
    const { creature, mesh, index } = entry;

    const p = mesh.position;

    // capteurs de la créature
    const nf = distanceToNearestFood(p.x, p.z);
    creature.distanceFood = nf.dist === undefined ? nf : nf.dist; // distance nourriture
    const distLeft = Math.abs(p.x - worldBounds.minX);
    const distRight = Math.abs(worldBounds.maxX - p.x);
    const distTop = Math.abs(p.z - worldBounds.minZ);
    const distBottom = Math.abs(worldBounds.maxZ - p.z);
    creature.distanceWall = Math.min(distLeft, distRight, distTop, distBottom); // capteur mur

    // mise à jour de la créature selon son cerveau et la vitesse de simulation
    creature.update(dt * (parseInt(speedInput.value,10) / 100));

    // empêcher de sortir du monde
    if (creature.mesh.position.x < worldBounds.minX) creature.mesh.position.x = worldBounds.minX;
    if (creature.mesh.position.x > worldBounds.maxX) creature.mesh.position.x = worldBounds.maxX;
    if (creature.mesh.position.z < worldBounds.minZ) creature.mesh.position.z = worldBounds.minZ;
    if (creature.mesh.position.z > worldBounds.maxZ) creature.mesh.position.z = worldBounds.maxZ;

    // vérifier collision avec nourriture
    if (foods.length > 0) {
      if (nf.index !== -1 && checkFoodCollision(creature, nf.index)) {
        handleFoodCollection(creature, genetic.individuals[index]);
      } else {
        for (let fi=0; fi<foods.length; fi++) {
          if (checkFoodCollision(creature, fi)) {
            handleFoodCollection(creature, genetic.individuals[index]);
            break;
          }
        }
      }
    }

    // sauvegarde du cerveau / énergie dans l’individu génétique
    if (typeof creature.brain !== 'undefined' && typeof genetic.individuals[index] !== 'undefined') {
      if (typeof creature.brain.exportGenome === 'function') {
        genetic.individuals[index].brainGenome = creature.brain.exportGenome();
      }
      genetic.individuals[index].energy = creature.energy; // diagnostic
    }
  });
}

// ---------- Animation ----------

// fonction d’animation Three.js
function animate(now) {
  requestAnimationFrame(animate);

  gridGroup.children.forEach((mesh, i) => {
    const bob = Math.sin((now*0.001) + i*0.4) * 0.04;
    mesh.position.y = bob;
    mesh.rotation.y = Math.sin((now*0.0007)+i) * 0.06;
  });

  // mise à jour simulation si running
  const cur = performance.now();
  const dt = (cur - lastTime) / 1000; // delta time en sec
  lastTime = cur;
  if (running) {
    stepSimulation(dt);
  }

  controls.update(); // mise à jour caméra
  renderer.render(scene, camera); // rendu final
}
animate(performance.now()); 

// initialisation de l’UI
genSpan.textContent = genetic.generation.toString();
selSpan.textContent = selectionSet.size.toString();
