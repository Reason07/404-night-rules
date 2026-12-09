let engine;

export function sceneAudio(enabled, level = 0) {
  let active = enabled;
  let bus;
  let hum;
  let wobble;
  let wobbleGain;
  const sounds = new Set();

  function start() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!active || !Audio) return;
    try {
      engine ??= new Audio();
      if (engine.state === 'suspended') void engine.resume().catch(() => {});
      if (bus) return;
      bus = engine.createGain();
      bus.gain.value = 0.4;
      bus.connect(engine.destination);
      const depth = engine.createGain();
      depth.gain.value = level ? 0.043 : 0.029;
      depth.connect(bus);
      hum = engine.createOscillator();
      hum.type = 'triangle';
      hum.frequency.value = level ? 48 : 53;
      hum.connect(depth);
      wobble = engine.createOscillator();
      wobble.frequency.value = 0.32;
      wobbleGain = engine.createGain();
      wobbleGain.gain.value = 0.015;
      wobble.connect(wobbleGain).connect(depth.gain);
      hum.start();
      wobble.start();
    } catch { /* Captions and visual cues cover browsers without audio. */ }
  }

  function pulse(kind = 'tick') {
    if (!active || !bus || engine.state !== 'running') return;
    const tones = {
      phone: [[176, 122, 0.12, 0.12, 0], [176, 122, 0.14, 0.12, 0.17]],
      knock: [[96, 47, 0.19, 0.25, 0], [96, 47, 0.18, 0.25, 0.33], [93, 43, 0.28, 0.22, 0.65]],
      static: [[230, 53, 0.25, 0.1, 0]],
      tick: [[75, 46, 0.14, 0.16, 0], [63, 40, 0.11, 0.09, 0.16]],
    };
    for (const [from, to, duration, height, delay] of tones[kind] ?? tones.tick) {
      const time = engine.currentTime + delay;
      const osc = engine.createOscillator();
      const env = engine.createGain();
      osc.type = kind === 'static' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(from, time);
      osc.frequency.exponentialRampToValueAtTime(to, time + duration);
      env.gain.setValueAtTime(0.001, time);
      env.gain.exponentialRampToValueAtTime(height, time + 0.023);
      env.gain.exponentialRampToValueAtTime(0.001, time + duration);
      osc.connect(env).connect(bus);
      sounds.add(osc);
      osc.onended = () => { osc.disconnect(); env.disconnect(); sounds.delete(osc); };
      osc.start(time);
      osc.stop(time + duration);
    }
  }

  function stop() {
    for (const osc of sounds) osc.stop();
    sounds.clear();
    hum?.stop();
    wobble?.stop();
    hum = wobble = wobbleGain = undefined;
    bus?.disconnect();
    bus = undefined;
  }

  return { start, pulse, stop, set(value) { active = value; if (value) start(); else stop(); } };
}
