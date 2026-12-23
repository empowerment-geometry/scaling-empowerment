(() => {
  'use strict';
  const root = document.getElementById('adaptation-timeline');
  if (!root || !window.rolloutControls) return;
  const video = root.querySelector('video');
  const diagramControls = root.querySelector('.diagram-controls');
  const phases = [...diagramControls.querySelectorAll('.phase')];
  const {makeControls, setIcon} = window.rolloutControls;
  const {controls, slider, playButton, markers, readout} = makeControls(root.id, toggle, seek);

  // The recording runs at ten actions per second, with a two-second hold at the reveal.
  const reveal = 100, last = 108, rate = 10;
  const revealTime = reveal / rate, resumeTime = revealTime + 2;
  const toTime = step => step / rate + (step > reveal ? resumeTime - revealTime : 0);
  const toStep = time => {
    if (time >= revealTime && time < resumeTime) return reveal;
    const elapsed = time < revealTime ? time : time - (resumeTime - revealTime);
    return Math.min(last, Math.floor(elapsed * rate + .00001));
  };

  let frame, lastStep, started = false, playing = false;
  slider.max = last;
  slider.step = 1;
  slider.style.setProperty('--switch', reveal / last);
  readout.title = 'Episode step';
  const mark = document.createElement('button');
  mark.className = 'rollout-marker switch-marker';
  mark.type = 'button';
  mark.title = 'Task revealed';
  mark.setAttribute('aria-label', mark.title);
  mark.addEventListener('click', () => seek(reveal));
  markers.append(mark);
  root.append(controls);

  function show(step, time) {
    // Reveal and execution share step 100 until the first new action.
    if (step === lastStep && step !== reveal) return;
    lastStep = step;
    slider.value = step;
    slider.style.setProperty('--progress', step / last);
    readout.value = step + ' / ' + last;
    const segment = time < revealTime ? 0 : time < resumeTime ? 1 : 2;
    phases.forEach((phase, i) => {
      phase.classList.toggle('upcoming', i > segment);
      if (i === segment && step < last) phase.setAttribute('aria-current', 'step');
      else phase.removeAttribute('aria-current');
    });
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(frame);
    video.pause();
    const ended = started && lastStep === last;
    setIcon(playButton, ended ? 'replay' : 'play', ended ? 'Replay' : 'Play');
  }
  function seek(step, time = toTime(step)) {
    started = true;
    show(step, time);
    stop();
    video.currentTime = time;
    root.classList.toggle('at-teaching-pause', step === reveal);
  }
  function tick() {
    show(toStep(video.currentTime), video.currentTime);
    if (playing) frame = requestAnimationFrame(tick);
  }
  function play() {
    if (playing) return;
    if (!started || lastStep === last) seek(0);
    playing = true;
    root.classList.remove('at-teaching-pause');
    setIcon(playButton, 'pause', 'Pause');
    video.play().catch(error => {
      if (error.name === 'AbortError') return;
      stop();
      controls.hidden = true;
      diagramControls.hidden = true;
      axis.hidden = true;
      video.controls = true;
    });
    tick();
  }
  function toggle() { playing ? stop() : play(); }
  slider.addEventListener('keydown', event => {
    if (event.key === ' ') { event.preventDefault(); toggle(); }
  });
  video.controls = false;
  video.addEventListener('ended', () => { show(last, video.duration); stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) stop(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting && playing) stop();
    }).observe(root);
  }

  // Show the complete diagram on the poster until the first interaction.
  show(last, toTime(last));
  setIcon(playButton, 'play', 'Play');
  diagramControls.hidden = false;
  phases.forEach((phase, index) => {
    phase.addEventListener('click', () => {
      if (phase.hasAttribute('aria-current')) return toggle();
      seek(index ? reveal : 0, [0, revealTime, resumeTime][index]);
      if (index !== 1) play();
    });
  });
  // The printed time axis can also be dragged, without adding a second slider.
  const diagram = root.querySelector('.adaptation-diagram');
  function onAxis(event) {
    const bounds = diagram.getBoundingClientRect();
    const ratio = ((event.clientX - bounds.left) / bounds.width * 2100 - 150) / 1750;
    seek(Math.max(0, Math.min(last, Math.round(last * ratio))));
  }
  const axis = document.createElement('div');
  axis.className = 'printed-axis';
  diagram.append(axis);
  axis.addEventListener('pointerdown', event => {
    axis.setPointerCapture(event.pointerId);
    onAxis(event);
  });
  axis.addEventListener('pointermove', event => {
    if (axis.hasPointerCapture(event.pointerId)) onAxis(event);
  });
})();
