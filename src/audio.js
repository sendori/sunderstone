// Every sound is synthesized live with the Web Audio API, so the game ships no audio files and borrows
// nothing from another game. A low wind runs under everything, with a thud for mining, a click for building, a chime
// for a shard, a rumble when the rim sheds, short phrases for the win and the fall, the survival set: a hit for
// damage, a ragged breath for exhaustion, and a slow heartbeat while the HP bar is critical, plus the wraith pair:
// a rising whoosh for its windup and a shriek when it shatters, and a low swell as the isle deepens a stage.

export function createAudio() {
  let context = null;
  let master = null;
  let wind = null;
  let noiseBuffer = null;
  let muted = false;

  // A two-second slab of white noise, built once at boot and reused for every thud, whoosh and rumble.
  function makeNoise(ctx) {
    const length = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function startWind() {
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const gain = context.createGain();
    gain.gain.value = 0.035;
    source.connect(filter).connect(gain).connect(master);
    source.start();
    wind = { source, gain, filter };
  }

  /** Start the audio graph. Browsers only allow sound after a user gesture, so the game calls this on the first click or key. */
  function unlock() {
    if (context) {
      if (context.state === 'suspended') context.resume().catch(() => {});
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      context = new Ctx();
      master = context.createGain();
      master.gain.value = 0.32;
      master.connect(context.destination);
      noiseBuffer = makeNoise(context);
      startWind();
    } catch {
      context = null;
    }
  }

  function tone(freq, duration, type, volume, when = 0, slideTo = null) {
    if (!context || muted) return;
    const at = context.currentTime + when;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  }

  function noise(duration, volume, filterFreq, when = 0, type = 'lowpass') {
    if (!context || muted) return;
    const at = context.currentTime + when;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreq * 0.4), at + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(gain).connect(master);
    source.start(at);
    source.stop(at + duration + 0.02);
  }

  /** A noise slab whose band-pass sweeps upward: the wraith's rising whoosh before a lunge. */
  function risingNoise(duration, volume, fromFreq, toFreq, when = 0) {
    if (!context || muted) return;
    const at = context.currentTime + when;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(fromFreq, at);
    filter.frequency.exponentialRampToValueAtTime(toFreq, at + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + duration * 0.75);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(gain).connect(master);
    source.start(at);
    source.stop(at + duration + 0.02);
  }

  function play(name) {
    if (!context || muted) return;
    switch (name) {
      case 'mine':
        noise(0.14, 0.5, 520 + Math.random() * 220);
        tone(120 + Math.random() * 40, 0.09, 'square', 0.05);
        break;
      case 'place':
        noise(0.07, 0.34, 1500, 0, 'bandpass');
        tone(190, 0.06, 'triangle', 0.1);
        break;
      case 'jump':
        tone(240, 0.12, 'sine', 0.05, 0, 380);
        break;
      case 'shard':
        tone(740, 0.5, 'sine', 0.16);
        tone(1110, 0.55, 'sine', 0.1, 0.06);
        tone(1480, 0.6, 'triangle', 0.07, 0.12);
        noise(0.4, 0.06, 6000, 0.02, 'highpass');
        break;
      case 'crumble':
        // Lower and longer than before: the shed wave should be felt in the chest, since the
        // camera no longer moves to sell its weight.
        noise(1.4, 0.55, 150);
        tone(34, 1.25, 'sine', 0.24, 0, 19);
        tone(56, 0.95, 'triangle', 0.07, 0.06, 30);
        break;
      case 'deepen':
        // A stage is a step deeper: a low swell under the announcement, quieter than the shed rumble.
        noise(0.9, 0.22, 240);
        tone(52, 0.9, 'sine', 0.2, 0, 34);
        tone(78, 0.55, 'triangle', 0.05, 0.06, 58);
        break;
      case 'crack':
        noise(0.18, 0.16, 900);
        break;
      case 'empty':
        tone(150, 0.08, 'square', 0.04, 0, 120);
        break;
      case 'wraithWindup':
        // The telegraph: a band of noise climbing for the full windup, under a rising tone.
        risingNoise(0.8, 0.3, 260, 2600);
        tone(170, 0.78, 'sine', 0.09, 0, 760);
        break;
      case 'wraithDeath':
        // A short shriek that breaks apart: a steep high fall with a bright noise snap.
        tone(1700, 0.26, 'sawtooth', 0.12, 0, 520);
        tone(2350, 0.18, 'sine', 0.07, 0.02, 900);
        noise(0.22, 0.34, 3200, 0, 'highpass');
        break;
      case 'hurt':
        // A body hit: a short noise slap over a falling tone, plus a second duller thump.
        noise(0.18, 0.6, 900);
        tone(180, 0.22, 'sawtooth', 0.16, 0, 62);
        tone(96, 0.3, 'sine', 0.2, 0.03, 44);
        break;
      case 'exhausted':
        // Ragged breath: two filtered noise puffs, the second lower and softer.
        noise(0.24, 0.34, 1400, 0, 'bandpass');
        noise(0.3, 0.26, 900, 0.22, 'bandpass');
        tone(220, 0.24, 'sine', 0.05, 0.02, 150);
        break;
      case 'heartbeat':
        // One lub-dub pair at a low register, quiet enough to sit under the wind.
        tone(62, 0.2, 'sine', 0.26, 0, 40);
        tone(54, 0.26, 'sine', 0.18, 0.24, 34);
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.7, 'triangle', 0.14, i * 0.13));
        noise(0.8, 0.06, 5000, 0.1, 'highpass');
        break;
      case 'lose':
        tone(320, 1.1, 'sine', 0.16, 0, 70);
        noise(0.7, 0.16, 700, 0, 'lowpass');
        break;
      case 'ui':
        tone(520, 0.07, 'triangle', 0.05);
        break;
      default:
        break;
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.32;
    return muted;
  }

  /** Wind swells as the drop deepens: a modest payoff for standing near the rim. */
  function setExposure(amount) {
    if (!wind || !context) return;
    wind.gain.gain.setTargetAtTime(0.03 + amount * 0.06, context.currentTime, 0.4);
    wind.filter.frequency.setTargetAtTime(300 + amount * 260, context.currentTime, 0.4);
  }

  return { unlock, play, toggleMute, setExposure };
}
