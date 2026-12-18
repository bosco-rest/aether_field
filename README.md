# Aether Field — Scaleless Counterpoint Composer

**A zero-dependency, browser-based generative music engine and interactive synthesizer that composes directly on raw frequencies instead of fixed scales.**

Rather than quantizing music onto a static 12-tone piano grid (12-TET), **Aether Field** treats harmony and melody as a continuous physical system. Every voice is synthesized from exact overtones of a chosen **Tuning World**, and the engine calculates real-time **Plomp-Levelt sensory dissonance** and **spectral overtone coherence** to discover emergent consonances, chord functions, and two-voice counterpoint on the fly.

---

## Why "Scaleless"?

Traditional musical scales (like 12-TET) act like a high-level abstraction originally shaped by the physical constraints of keyboards, frets, and tone holes. **Aether Field** drops down to the "assembly language" of sound — raw frequencies and partial spectra:

- **Timbre dictates tuning:** Changing the overtone series reshapes the acoustic potential landscape. In a harmonic spectrum, familiar ratios ($3/2$, $4/3$, $5/4$) emerge naturally; in a Golden Ratio ($\varphi^n$) or Gamelan Bell spectrum, the western octave ($2:1$) becomes rough while non-octave intervals crystallize into pure consonances.
- **No fixed pitch grid:** Chords, basslines, and dual melodies continuously solve an energy minimization problem combining vertical consonance, smooth voice leading, melodic contour, and home tonal gravity.

---

## Key Features

- **6 Exotic Tuning Worlds:** Switch the entire composition seamlessly between **Harmonic**, **Golden $\varphi^n$**, **Gamelan Bell**, **Bohlen-Pierce (Tritave $3:1$)**, **Prime Series**, and **Stretched FM**, and bend the active overtones live with the **Morph $\alpha$** curve.
- **Emergent Functional Harmony:** Automatically derives each spectrum's own **Home (`I`)**, **Mediant (`III`)**, **Subdominant (`IV`)**, **Dominant (`V`)**, and **Color (`VI`)** roots from local dissonance valleys and overtone alignment.
- **8-Bar Song Timeline with Direct Curve Grabbing:**
  - Click any bar (`B1–B8`) to shape the harmonic progression, articulation feel (*Harp*, *Felt*, *Bowed*), or toggle single-bar looping.
  - Grab and drag 4 continuous automation curves directly on the canvas without switching tools: **Melody**, **Tension**, **Morph $\alpha$**, and **Variation**.
- **Two-Voice Scaleless Counterpoint (`A – A' – B – A''`):**
  - **Lead (`M`):** Generates 2-bar motifs with real rests, contrast (`B`), cadential resolution (`A''`), and Narmour gap-fill motion.
  - **Counter-Melody (`C`):** Interacts with the lead in three selectable modes — **Call & Response**, **Contrary Motion**, or **Spectral Duet**.
- **Interactive Harmonic Potential Field:**
  - Watch the live Plomp-Levelt roughness landscape, harmonic interval arcs, melodic leap trajectories, and spectral memory hills.
  - Drag Bass (`B`), Chord (`2–5`), Lead (`M`), or Counter (`C`) voices directly in real time, double-click orbs to pin drones, or audition emergent scale valleys with a click.
- **Classical Notation Bridge:** Includes a vertical pitch staff on the timeline (`C4–B5`), a top-to-bottom **Live Score** panel, and nearest 12-TET note names with exact microtonal cents offsets (e.g., `E4 -14 cents`) on every voice.
- **Zero-Click Web Audio Additive Engine:** Fixed-pool additive synthesis (up to 7 partials per voice), warm bass saturation, stereo separation, delayed vocal vibrato, algorithmic convolution reverb, and an optional organic frame-drum pulse.

---

## Quick Start

Aether Field uses **zero-dependency native ES modules** with no build step and no backend.

### Run Locally
1. Clone or download this repository.
2. Serve the project directory over HTTP (required for browser ES modules):
   ```bash
   python3 -m http.server 8080
   # or: npm run dev
   ```
3. Open [http://localhost:8080](http://localhost:8080) in any modern browser (Chrome, Firefox, Safari, Edge).
4. Click **Play** (or press `Space`) to initialize Web Audio.

### Run Unit Tests
Uses Node's built-in test runner (Node 18+, zero external packages):
```bash
npm test
```

### Regenerate the Stylesheet
`styles/tailwind.css` is a generated file that is committed, so the page needs no build step. Regenerate it only after using a Tailwind class the app did not use before:
```bash
echo '@tailwind base;@tailwind components;@tailwind utilities;' | npx tailwindcss@3.4.17 -i - -o styles/tailwind.css --minify
```

### Deploy on GitHub Pages (Optional)
Push this repository to GitHub and enable **Settings → Pages → Deploy from a branch** (`main`, root `/`) for an instant live web app.

---

## Project Structure

```text
.
├── index.html              # Application shell & Tailwind layout
├── styles/
│   └── main.css            # Custom sliders, canvas & scrollbar styles
├── src/
│   ├── main.js             # Controller, transport, sequencer & animation loop
│   ├── constants.js        # Pitch helpers, Tuning Worlds & layout constants
│   ├── curves.js           # Automation curve interpolation & coordinate mapping
│   ├── blueprints.js       # 5 built-in 8-bar song presets
│   ├── state.js            # Central application state factory
│   ├── psychoacoustics.js  # Plomp-Levelt roughness, coherence & emergent grammar
│   ├── composer.js         # Chord voicings, A–A'–B–A'' motifs & counterpoint
│   ├── audio.js            # Zero-click Web Audio additive synthesizer
│   ├── ui.js               # DOM bindings, bar strip, live score & HUD renderers
│   ├── renderer.js         # Canvas rendering (timeline, potential field, spectrum)
│   └── interactions.js     # Direct curve grabbing, voice dragging & shortcuts
├── tests/                  # Node unit tests for core math & composition modules
├── package.json
└── LICENSE
```

---

## Controls & Workflow

| Action | How |
| :--- | :--- |
| **Play / Stop** | Click **Play** or press `Space` |
| **Switch Song Preset** | Use the top **Song Blueprint** dropdown (*Harmonic Nocturne*, *Golden Song*, *Gamelan Courtyard*, *Prime Groove*, *Tritave Cathedral*) |
| **Shape Automation** | Hover near **Melody**, **Tension**, **Morph $\alpha$**, or **Variation** on the Timeline and drag directly |
| **Scrub Playhead** | Drag along the top `B1–B8` rail |
| **Edit Chords** | Click any bar `B1–B8` and choose its **Root** function or **Feel** |
| **Generate Fresh Ideas** | Click **New Motif** (new rhythmic/melodic theme) or **Mutate** (new progression + curves inside the current Tuning World) |
| **Perform Live** | Drag any orb/diamond/hexagon on the **Harmonic Potential Field**; click empty space to audition exact frequencies; **double-click** a bass/chord orb to pin it as a drone |
| **Advanced Physics & Mix** | Click **Studio** to access mix levels, voice count (`3–5`), counterpoint style, tonal gravity (*Anchored*, *Gentle Drift*, *Escher Rise/Fall*), and the live overtone spectrum |

---

## Under the Hood

### 1. Sensory Roughness (Plomp-Levelt / Sethares)
For any pair of partials with frequencies $f_a, f_b$ and amplitudes $a_a, a_b$, the engine evaluates sensory roughness across critical auditory bandwidths:

$$d(f_a, f_b) = \min(a_a, a_b) \cdot \left( e^{-3.5 s |f_b - f_a|} - e^{-5.75 s |f_b - f_a|} \right)$$

where $s = \frac{0.24}{0.0207 \cdot \min(f_a, f_b) + 18.96}$. Summing over all partial pairs across active voices produces the continuous dissonance landscape $D(\mathbf{f}, \mathbf{S})$.

### 2. Built-in Tuning Worlds

| Tuning World | Base Partial Ratios | Emergent Pseudo-Octave | Character |
| :--- | :--- | :--- | :--- |
| **Harmonic** | $1, 2, 3, 4, 5, 6, 7$ | $2.00\times$ | Warm, acoustic, natural just-intonation intervals |
| **Golden $\varphi^n$** | $1, 1.618, 2.618, 4.236, \dots$ | $1.62\times$ | Self-similar non-octave harmony; golden sixth acts as octave |
| **Gamelan Bell** | $1, 1.594, 2.136, 2.296, \dots$ | $2.14\times$ | Metallic, shimmering percussion-derived consonances |
| **Bohlen-Pierce** | $1, 3, 5, 7, 9, 11$ | $3.00\times$ | Odd-harmonic clarinet-like world built on the tritave ($3:1$) |
| **Prime Series** | $1, 2, 3, 5, 7, 11, 13$ | $2.00\times$ | Bright, edgy septimal and undecimal harmonies |
| **Stretched FM** | $1, 2.20, 3.50, 4.86, \dots$ | $2.20\times$ | Alien, glassy stretched intervals |

### 3. Determinism & Variation
The engine is **semi-deterministic by design**:
- Pull the amber **Variation** curve down to `0.00` (with **Gravity: Anchored**) and each 8-bar loop will replay identically down to the fraction of a hertz.
- Raise **Variation** to activate **spectral memory repulsion** (Gaussian hills that discourage repeating recent frequencies) and controlled stochastic jitter for evolving live improvisation.

---

## Roadmap Ideas

- [ ] WAV / WebM audio recording & export directly from the browser
- [ ] MIDI / MPE (MIDI Polyphonic Expression) output for controlling external microtonal synths
- [ ] Custom spectrum editor & FFT microphone sampling (derive a scale from any real-world sound!)
- [ ] Save & share compositions via compact URL hashes or JSON presets

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details. Feel free to remix, fork, perform with it, or build new instruments on top of it.