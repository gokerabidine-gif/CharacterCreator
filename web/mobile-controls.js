// SPDX-License-Identifier: GPL-3.0-or-later
// Optional touch layer for the existing CharacterCreator viewer. It does not modify the rig or clips.
export function createMobileControls({ THREE, animator, root, camera, controls }) {
  if (!animator || !root) return { update() {}, dispose() {} };

  const style = document.createElement('style');
  style.textContent = `
    #cc-touch-controls { position:fixed; inset:0; z-index:30; pointer-events:none; display:none;
      font:600 13px system-ui,sans-serif; user-select:none; -webkit-user-select:none; }
    #cc-stick-zone { position:absolute; left:18px; bottom:18px; width:142px; height:142px;
      border-radius:50%; background:#20242b88; border:1px solid #ffffff55; pointer-events:auto;
      touch-action:none; }
    #cc-stick { position:absolute; left:50%; top:50%; width:58px; height:58px; margin:-29px;
      border-radius:50%; background:#9ba9c8cc; border:1px solid #e3e9f7; box-shadow:0 2px 8px #0008; }
    #cc-actions { position:absolute; right:18px; bottom:20px; display:flex; flex-direction:column;
      gap:12px; pointer-events:auto; }
    #cc-actions button { width:68px; height:68px; border-radius:50%; margin:0; padding:0;
      color:#fff; background:#303846cc; border:1px solid #d4dbea; font-weight:700; font-size:12px;
      touch-action:none; }
    #cc-actions button.active { background:#687da8ee; }
    @media (max-width:600px) { #cc-touch-controls { display:block; } }
  `;
  document.head.append(style);
  const layer = document.createElement('div');
  layer.id = 'cc-touch-controls';
  layer.innerHTML = '<div id="cc-stick-zone" aria-label="Movement joystick"><div id="cc-stick"></div></div><div id="cc-actions"><button id="cc-run" type="button">RUN</button><button id="cc-jump" type="button">JUMP</button></div>';
  document.body.append(layer);
  const zone = layer.querySelector('#cc-stick-zone');
  const knob = layer.querySelector('#cc-stick');
  const runButton = layer.querySelector('#cc-run');
  const jumpButton = layer.querySelector('#cc-jump');

  const input = { x: 0, y: 0, run: false };
  const offset = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  let pointerId = null;
  let activeClip = 'idle';
  let yaw = root.rotation.y;
  const radius = 48;

  function setStick(e) {
    const r = zone.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    const k = len > radius ? radius / len : 1;
    input.x = THREE.MathUtils.clamp(dx * k / radius, -1, 1);
    input.y = THREE.MathUtils.clamp(-dy * k / radius, -1, 1);
    knob.style.transform = `translate(${input.x * radius}px,${-input.y * radius}px)`;
  }
  function releaseStick() {
    pointerId = null; input.x = 0; input.y = 0;
    knob.style.transform = 'translate(0px,0px)';
  }
  zone.addEventListener('pointerdown', e => {
    if (pointerId !== null) return;
    pointerId = e.pointerId; zone.setPointerCapture(pointerId); setStick(e); e.preventDefault();
  });
  zone.addEventListener('pointermove', e => { if (e.pointerId === pointerId) setStick(e); });
  zone.addEventListener('pointerup', e => { if (e.pointerId === pointerId) releaseStick(); });
  zone.addEventListener('pointercancel', releaseStick);
  runButton.addEventListener('pointerdown', e => { input.run = true; runButton.setPointerCapture(e.pointerId); runButton.classList.add('active'); e.preventDefault(); });
  const stopRun = () => { input.run = false; runButton.classList.remove('active'); };
  runButton.addEventListener('pointerup', stopRun);
  runButton.addEventListener('pointercancel', stopRun);
  runButton.addEventListener('lostpointercapture', stopRun);
  jumpButton.addEventListener('pointerdown', e => {
    const st = animator.state();
    if (!st.oneShot) {
      const next = Math.hypot(input.x, input.y) > 0.12 ? (input.run && input.y > 0.2 ? 'run' : 'walk') : 'idle';
      animator.play('jump', { fade: 0.12, then: next });
    }
    e.preventDefault();
  });

  function update(dt) {
    const mag = Math.hypot(input.x, input.y);
    const moving = mag > 0.12;
    const st = animator.state();
    if (moving && !st.oneShot) {
      const camForward = camera.getWorldDirection(forward);
      camForward.y = 0; camForward.normalize().negate();
      right.set(camForward.z, 0, -camForward.x).normalize();
      move.set(0, 0, 0)
        .addScaledVector(right, input.x)
        .addScaledVector(camForward, input.y)
        .normalize();
      const sideDominant = Math.abs(input.x) > Math.abs(input.y) * 1.15;
      let clip;
      if (sideDominant) {
        clip = input.x < 0 ? 'strafe_left' : 'strafe_right';
        yaw = Math.atan2(camForward.x, camForward.z);
      } else if (input.y < -0.25) {
        clip = 'walk_back';
        yaw = Math.atan2(camForward.x, camForward.z);
      } else {
        clip = input.run ? 'run' : 'walk';
        yaw = Math.atan2(move.x, move.z);
      }
      if (clip !== activeClip) { activeClip = clip; animator.play(clip, { fade: 0.16 }); }
      const speed = st.rootSpeed > 0.05 ? st.rootSpeed : (clip === 'run' ? 3.2 : 1.25);
      offset.addScaledVector(move, speed * Math.min(Math.max(dt, 0), 0.05));
      root.rotation.y = yaw;
    } else if (!st.oneShot && (activeClip !== 'idle' || st.clip !== 'idle')) {
      activeClip = 'idle'; animator.play('idle', { fade: 0.2 });
    }
    // The animator writes the pose's local root offset each frame. Apply world travel afterwards,
    // keeping that procedural pose (including jump height) intact.
    root.position.x += offset.x;
    root.position.z += offset.z;
    controls.target.x = root.position.x;
    controls.target.z = root.position.z;
    controls.target.y = 0.9;
  }

  return {
    update,
    dispose() { layer.remove(); style.remove(); },
  };
}
