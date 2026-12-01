// ============================================================================
// CONFIGURATION: Add new poets here once their JSONs are in ./data/
// ============================================================================
const POETS = [
  { id: "hopkins", label: "G.M. Hopkins" },
  { id: "poe", label: "Edgar Allan Poe" }
];

const DATA_DIR = "./data";

// Lightweight lexicon bucketed by spaCy Universal POS tags for Stage 3-4 assembly
const POS_LEXICON = {
  DET: ["the", "a", "this", "that", "each", "no", "all"],
  ADJ: ["charged", "dappled", "hollow", "midnight", "silver", "broken", "bright", "bleak", "silent", "wild"],
  NOUN: ["light", "shadow", "wind", "feather", "stone", "grandeur", "ocean", "echo", "ember", "chamber", "flame", "wing"],
  VERB: ["falls", "shines", "breaks", "drifts", "burns", "gathers", "trembles", "calls", "fades", "wakes"],
  AUX: ["is", "was", "will", "must", "can"],
  ADV: ["slowly", "nevermore", "deeply", "softly", "suddenly", "always", "alone"],
  ADP: ["in", "before", "beyond", "through", "beneath", "across", "within", "of"],
  CCONJ: ["and", "but", "or", "yet"],
  PRON: ["it", "we", "they", "what", "one"],
  PROPN: ["God", "Orpheus", "Night", "Dawn"]
};

// ============================================================================
// APP STATE
// ============================================================================
let appMode = "title"; // "title" | "poem"
let isPaused = false;

let phonemeData = null;
let sprungData = null;
let syntaxData = null;
let activeProfile = { phonemes: "", rhythm: "", syntax: "" };

// 5-Stage Generative Cycle
// 1: Phonetic Decay -> 2: Proto-Word Morphing -> 3: Syntactic Assembly
// -> 4: Full Incantation (4x Voice Drift) -> 5: Stacking & Shattering back to Decay
let currentStage = 1;
let cycleCount = 1;
let stageStep = 0;
let lastStepTime = 0;
let stepIntervalMs = 1400;

let activeParticles = [];
let stackedLines = [];
let currentLineText = "";
let availableVoices = [];

// ============================================================================
// P5.JS LIFECYCLE
// ============================================================================
function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont("Georgia");
  textAlign(CENTER, CENTER);

  populateDropdowns();
  bindUIEvents();
  initVoices();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

function draw() {
  background(13, 14, 17);

  if (appMode !== "poem") return;

  // Update generative clock if not paused
  if (!isPaused && millis() - lastStepTime >= stepIntervalMs) {
    advanceGenerativeStep();
    lastStepTime = millis();
  }

  // Render stacked Stage 5 lines in the background
  renderStackedLines();

  // Render active animated tokens/particles
  for (let i = activeParticles.length - 1; i >= 0; i--) {
    const p = activeParticles[i];
    if (!isPaused) p.update();
    p.display();
    if (p.alpha <= 0) activeParticles.splice(i, 1);
  }
}

// ============================================================================
// UI & DATA LOADING
// ============================================================================
function populateDropdowns() {
  const selects = ["phoneme-select", "rhythm-select", "syntax-select"];
  selects.forEach((id) => {
    const el = document.getElementById(id);
    POETS.forEach((poet) => {
      const opt = document.createElement("option");
      opt.value = poet.id;
      opt.textContent = poet.label;
      el.appendChild(opt);
    });
  });
}

function bindUIEvents() {
  document.getElementById("begin-btn").addEventListener("click", startPoem);
  document.getElementById("back-btn").addEventListener("click", returnToTitle);
  document.getElementById("pause-btn").addEventListener("click", togglePause);
}

async function startPoem() {
  const statusEl = document.getElementById("status-msg");
  const phPoet = document.getElementById("phoneme-select").value;
  const rhPoet = document.getElementById("rhythm-select").value;
  const syPoet = document.getElementById("syntax-select").value;

  statusEl.textContent = "Loading poet weights...";

  try {
    const [phRes, rhRes, syRes] = await Promise.all([
      fetch(`${DATA_DIR}/${phPoet}_phoneme_probabilities.json`),
      fetch(`${DATA_DIR}/${rhPoet}_sprung_probabilities.json`),
      fetch(`${DATA_DIR}/${syPoet}_syntax.json`)
    ]);

    if (!phRes.ok || !rhRes.ok || !syRes.ok) {
      throw new Error("One or more JSON files could not be found in ./data/");
    }

    phonemeData = await phRes.json();
    sprungData = await rhRes.json();
    syntaxData = await syRes.json();
    activeProfile = { phonemes: phPoet, rhythm: rhPoet, syntax: syPoet };

    // Reset poem state
    currentStage = 1;
    cycleCount = 1;
    stageStep = 0;
    isPaused = false;
    activeParticles = [];
    stackedLines = [];
    lastStepTime = millis();

    // Switch UI
    statusEl.textContent = "";
    document.getElementById("title-screen").style.display = "none";
    document.getElementById("poem-hud").style.display = "flex";
    document.getElementById("pause-btn").textContent = "Pause";
    appMode = "poem";

    updateStageHUD();
    advanceGenerativeStep();
  } catch (err) {
    statusEl.textContent = err.message;
  }
}

function togglePause() {
  isPaused = !isPaused;
  document.getElementById("pause-btn").textContent = isPaused ? "Resume" : "Pause";
  if (isPaused) {
    window.speechSynthesis.cancel();
  } else {
    lastStepTime = millis();
  }
}

function returnToTitle() {
  window.speechSynthesis.cancel();
  appMode = "title";
  isPaused = false;
  activeParticles = [];
  stackedLines = [];
  document.getElementById("poem-hud").style.display = "none";
  document.getElementById("title-screen").style.display = "flex";
}

function updateStageHUD() {
  const stageNames = {
    1: "Stage 1: Phonetic Decay",
    2: "Stage 2: Lexical Morphing",
    3: "Stage 3: Syntactic Assembly",
    4: "Stage 4: Incantation",
    5: "Stage 5: Shattering"
  };
  const hud = document.getElementById("stage-indicator");
  hud.textContent = `Cycle ${cycleCount}  |  ${stageNames[currentStage]}  |  P:${activeProfile.phonemes} R:${activeProfile.rhythm} S:${activeProfile.syntax}`;
}

// ============================================================================
// MARKOV & SPRUNG RHYTHM GENERATORS
// ============================================================================
function weightedPick(probObj) {
  const entries = Object.entries(probObj);
  if (!entries.length) return null;
  let r = Math.random();
  let sum = 0;
  for (const [key, weight] of entries) {
    sum += weight;
    if (r <= sum) return key;
  }
  return entries[entries.length - 1][0];
}

function rollSlackCount() {
  const dist = sprungData?.slack_distribution || { "0": 0.25, "1": 0.4, "2": 0.25, "3": 0.1 };
  return parseInt(weightedPick(dist), 10) || 1;
}

function generatePhonemeChain(length = 6) {
  const keys = Object.keys(phonemeData);
  let current = keys[Math.floor(Math.random() * keys.length)];
  const seq = [current];

  for (let i = 1; i < length; i++) {
    const nextMap = phonemeData[current];
    if (nextMap && Object.keys(nextMap).length > 0) {
      current = weightedPick(nextMap);
    } else {
      current = keys[Math.floor(Math.random() * keys.length)];
    }
    seq.push(current);
  }
  return seq;
}

function generateSyntacticLine() {
  const patterns = syntaxData?.clause_patterns || [];
  let posSeq = ["DET", "ADJ", "NOUN", "VERB", "ADP", "DET", "NOUN"];

  if (patterns.length > 0) {
    // Pick from top recurring clause patterns weighted by probability
    const totalProb = patterns.reduce((acc, p) => acc + p.probability, 0);
    let r = Math.random() * totalProb;
    for (const item of patterns) {
      r -= item.probability;
      if (r <= 0 && item.pattern.length >= 3 && item.pattern.length <= 10) {
        posSeq = item.pattern;
        break;
      }
    }
  }

  return posSeq.map((pos) => {
    const bucket = POS_LEXICON[pos] || POS_LEXICON.NOUN;
    return bucket[Math.floor(Math.random() * bucket.length)];
  });
}

// ============================================================================
// 5-STAGE ENGINE
// ============================================================================
function advanceGenerativeStep() {
  const slacks = rollSlackCount();
  // Sprung rhythm pacing: more slacks -> tighter, faster tuplet bursts
  stepIntervalMs = Math.max(750, 2200 - slacks * 320);

  if (currentStage === 1) {
    // Stage 1: Pure Phonetic Decay (scattered ARPAbet)
    const phones = generatePhonemeChain(4 + slacks);
    phones.forEach((ph, idx) => {
      const isStressed = ph.endsWith("1") || ph.endsWith("2");
      spawnToken(
        ph.replace(/[012]/g, ""),
        width * 0.2 + random(width * 0.6),
        height * 0.25 + random(height * 0.5),
        isStressed ? 34 : 20,
        isStressed ? 245 : 160,
        random(-0.6, 0.6),
        random(-0.4, 0.4)
      );
    });
    speakText(phones.map((p) => p.replace(/[012]/g, "").toLowerCase()).join(" "), 0.85, 0.7);
    stageStep++;
    if (stageStep >= 4) nextStage();

  } else if (currentStage === 2) {
    // Stage 2: Phoneme-to-Word Morphing (proto-words coalescing toward center)
    const words = generateSyntacticLine().slice(0, 3 + (slacks % 3));
    const morphed = words.map((w) => {
      const ph = generatePhonemeChain(2).join("").replace(/[012]/g, "").toLowerCase();
      return Math.random() > 0.5 ? w : `${w.slice(0, 3)}${ph}`;
    });
    spawnLineParticles(morphed, height * 0.5, 28, false);
    speakText(morphed.join(" "), 0.95, 0.9);
    stageStep++;
    if (stageStep >= 4) nextStage();

  } else if (currentStage === 3) {
    // Stage 3: Syntactic Assembly
    const words = generateSyntacticLine();
    currentLineText = words.join(" ");
    spawnLineParticles(words, height * 0.5, 30, false);
    speakText(currentLineText, 1.0, 1.0);
    stageStep++;
    if (stageStep >= 4) nextStage();

  } else if (currentStage === 4) {
    // Stage 4: Full Incantation (4x Voice Drift)
    const words = generateSyntacticLine();
    currentLineText = words.join(" ");
    spawnLineParticles(words, height * 0.48, 34, false);
    // Slight pitch & rate drift on each incantation step
    const driftPitch = 0.8 + stageStep * 0.15;
    const driftRate = 0.85 + (stageStep % 2) * 0.2;
    speakText(currentLineText, driftRate, driftPitch);
    stageStep++;
    if (stageStep >= 4) nextStage();

  } else if (currentStage === 5) {
    // Stage 5: Stacking & Progressive Shattering back into Phonetic Decay
    if (stageStep === 0 && currentLineText) {
      stackedLines.push({ text: currentLineText, alpha: 180 });
      if (stackedLines.length > 5) stackedLines.shift();
    }

    const words = currentLineText ? currentLineText.split(" ") : generateSyntacticLine();
    // Break words progressively into fragments / phonemes
    const shattered = words.map((w) => {
      if (stageStep >= 2) {
        return generatePhonemeChain(1)[0].replace(/[012]/g, "");
      }
      return w.slice(0, Math.max(1, w.length - stageStep * 2));
    });

    spawnLineParticles(shattered, height * 0.52, 26, true);
    speakText(shattered.join(" "), 1.15, 0.75);
    stageStep++;
    if (stageStep >= 4) {
      cycleCount++;
      nextStage();
    }
  }
}

function nextStage() {
  stageStep = 0;
  currentStage = currentStage < 5 ? currentStage + 1 : 1;
  updateStageHUD();
}

// ============================================================================
// VISUAL PARTICLES & STACKING
// ============================================================================
class TextParticle {
  constructor(txt, x, y, size, brightness, vx, vy, shatter = false) {
    this.txt = txt;
    this.x = x;
    this.y = y;
    this.size = size;
    this.brightness = brightness;
    this.vx = vx;
    this.vy = vy;
    this.shatter = shatter;
    this.alpha = 255;
    this.fadeSpeed = shatter ? 2.4 : 1.4;
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;
    if (this.shatter) {
      this.vy += 0.04; // gravity drift on shatter
    }
    this.alpha -= this.fadeSpeed;
  }

  display() {
    noStroke();
    fill(this.brightness, this.brightness - 4, this.brightness - 10, this.alpha);
    textSize(this.size);
    text(this.txt, this.x, this.y);
  }
}

function spawnToken(txt, x, y, size, brightness, vx, vy, shatter = false) {
  activeParticles.push(new TextParticle(txt, x, y, size, brightness, vx, vy, shatter));
}

function spawnLineParticles(words, yPos, size, shatter) {
  const totalWidth = min(width * 0.8, words.length * 115);
  const startX = (width - totalWidth) / 2 + 40;
  const stepX = words.length > 1 ? totalWidth / (words.length - 1) : 0;

  words.forEach((w, idx) => {
    const x = words.length > 1 ? startX + idx * stepX : width / 2;
    const vx = shatter ? random(-1.8, 1.8) : random(-0.15, 0.15);
    const vy = shatter ? random(-1.5, 0.5) : random(-0.2, 0.2);
    spawnToken(w, x, yPos + random(-12, 12), size, 235, vx, vy, shatter);
  });
}

function renderStackedLines() {
  textSize(18);
  stackedLines.forEach((line, idx) => {
    if (!isPaused) line.alpha = max(35, line.alpha - 0.15);
    fill(140, 145, 160, line.alpha);
    text(line.text, width / 2, height * 0.72 + idx * 28);
  });
}

// ============================================================================
// WEB SPEECH API (VOICE DRIFT)
// ============================================================================
function initVoices() {
  const load = () => {
    availableVoices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  };
  load();
  window.speechSynthesis.onvoiceschanged = load;
}

function speakText(textStr, rate = 1.0, pitch = 1.0) {
  if (!("speechSynthesis" in window) || isPaused || !textStr.trim()) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(textStr);
  utter.rate = rate;
  utter.pitch = pitch;
  if (availableVoices.length > 0) {
    // Rotate across available English voices for voice-drift texture
    utter.voice = availableVoices[(stageStep + cycleCount) % availableVoices.length];
  }
  window.speechSynthesis.speak(utter);
}