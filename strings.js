const AudioContextClass = window.AudioContext || window.webkitAudioContext;
const instrument = document.querySelector('.instrument');
const strings = [...document.querySelectorAll('.string')];
const chord = document.querySelector('.chord');
const audioStatus = document.querySelector('.audio-status');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const eMajor = [40, 47, 52, 56, 59, 64];
const harmonics = [1, .34, .18, .09, .04, .025];
let audio;
let guitarTone;
let output;

async function play(notes, buttons, interval = 0) {
  try {
    if (!audio) {
      audio = new AudioContextClass();
      guitarTone = audio.createPeriodicWave(
        new Float32Array(harmonics.length + 1),
        new Float32Array([0, ...harmonics])
      );
      output = audio.createDynamicsCompressor();
      output.connect(audio.destination);
    }

    if (audio.state !== 'running') await audio.resume();
    audioStatus.textContent = '';
    const start = audio.currentTime + .012;

    notes.forEach((midi, index) => {
      const tone = audio.createOscillator();
      const decay = audio.createGain();
      const filter = audio.createBiquadFilter();
      const at = start + index * interval;
      tone.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      tone.setPeriodicWave(guitarTone);
      filter.frequency.setValueAtTime(4200, at);
      filter.frequency.exponentialRampToValueAtTime(520, at + .45);
      decay.gain.setValueAtTime(.0001, at);
      decay.gain.exponentialRampToValueAtTime(.16, at + .008);
      decay.gain.exponentialRampToValueAtTime(.033, at + .19);
      decay.gain.exponentialRampToValueAtTime(.0001, at + 1.25);
      tone.connect(filter).connect(decay).connect(output);
      tone.start(at);
      tone.stop(at + 1.26);
      tone.onended = () => {
        tone.disconnect();
        filter.disconnect();
        decay.disconnect();
      };

      if (!reducedMotion.matches) {
        const wire = buttons[index].querySelector('.wire');
        wire.getAnimations().forEach(animation => animation.cancel());
        wire.animate([
          { transform: 'skewX(0deg)' },
          { transform: 'skewX(-11deg)', filter: 'brightness(1.65)' },
          { transform: 'skewX(8deg)' },
          { transform: 'skewX(-6deg)' },
          { transform: 'skewX(4deg)' },
          { transform: 'skewX(-2deg)' },
          { transform: 'skewX(0deg)' }
        ], { duration: 370, delay: index * interval * 1000 });
      }
    });
  } catch {
    audioStatus.textContent = 'Der Ton konnte in diesem Browser nicht abgespielt werden.';
  }
}

if (AudioContextClass) {
  instrument.hidden = false;
  strings.forEach(button => {
    button.addEventListener('click', () => play([Number(button.dataset.midi)], [button]));
  });
  chord.addEventListener('click', () => play(eMajor, strings, .037));
}
