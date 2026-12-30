// A single drag controls the shared sky and orbit angles. Keep the engine's
// native hit testing, pinch/zoom and navigation above the equipment.
export function bindHorizonDrag (stel) {
  const { canvas, observer, core } = stel
  let drag = null
  let motion = null
  let frame = 0

  function stopMotion () {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    motion = null
  }

  function step (now) {
    frame = 0
    const m = motion
    // Yield immediately to tracking, a host command or a new gesture.
    if (core.lock || Math.abs(stel.anpm(observer.yaw - m.yaw)) > 1e-7 ||
        Math.abs(observer.pitch - m.pitch) > 1e-7) {
      stopMotion()
      return
    }
    const dx = stel.anpm(m.targetYaw - m.yaw)
    const dy = m.targetPitch - m.pitch
    const settled = Math.max(Math.abs(dx), Math.abs(dy)) < m.tolerance
    const dt = m.time === null ? 16 : Math.max(1, now - m.time)
    const gain = settled ? 1 : 1 - Math.exp(-dt / 32)
    m.time = now
    m.yaw = stel.anp(m.yaw + dx * gain)
    m.pitch += dy * gain
    observer.yaw = m.yaw
    observer.pitch = m.pitch
    if (settled) motion = null
    else frame = requestAnimationFrame(step)
  }

  function begin (point, id) {
    const rect = canvas.getBoundingClientRect()
    const short = Math.min(rect.width, rect.height)
    if (!short) return false
    const scale = 4 * Math.tan(core.fov / 4) / short
    const halfHeight = 2 * Math.atan(scale * rect.height / 4)
    if (observer.pitch > halfHeight + Math.PI / 6) return false
    drag = {
      id,
      x: point.clientX,
      y: point.clientY,
      yaw: observer.yaw,
      pitch: observer.pitch,
      scale,
      moved: false
    }
    return true
  }

  function move (point) {
    let dx = point.clientX - drag.x
    let dy = point.clientY - drag.y
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return
      drag.moved = true
      // Suppress a few pixels of finger wobble without locking diagonals.
      drag.horizontal = Math.abs(dy) < Math.abs(dx) * 0.2
      drag.vertical = Math.abs(dx) < Math.abs(dy) * 0.2
      if (core.lock) core.lock = 0
    }
    if (drag.horizontal) dy = Math.sign(dy) * Math.max(0, Math.abs(dy) - 3)
    if (drag.vertical) dx = Math.sign(dx) * Math.max(0, Math.abs(dx) - 3)
    const limit = Math.PI / 2 - 0.00001
    if (!motion) {
      motion = { yaw: observer.yaw, pitch: observer.pitch, time: null, tolerance: 0.05 * drag.scale }
    }
    motion.targetYaw = drag.yaw - dx * drag.scale
    motion.targetPitch = Math.max(-limit, Math.min(limit, drag.pitch + dy * drag.scale))
    if (!frame) frame = requestAnimationFrame(step)
  }

  function nativePointer (point, state) {
    const rect = canvas.getBoundingClientRect()
    stel._core_on_mouse(drag.id ?? 0, state, point.clientX - rect.left, point.clientY - rect.top, 1)
  }

  function end (point) {
    move(point)
    if (!drag.moved) {
      // Let the original stellar hit testing handle taps, including click callbacks.
      nativePointer(point, 1)
      nativePointer(point, 0)
    }
    drag = null
  }

  function mouseDown (e) {
    stopMotion()
    if (e.button || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return
    if (begin(e, null)) e.stopImmediatePropagation()
  }
  function mouseMove (e) {
    if (drag && drag.id === null) {
      if (e.buttons & 1) move(e)
      else drag = null
    }
  }
  function mouseUp (e) {
    if (drag && drag.id === null && e.button === 0) end(e)
  }

  function touchStart (e) {
    stopMotion()
    if (e.touches.length > 1) {
      // Give the first finger to Stellarium before its own second-finger event.
      if (drag) {
        const first = Array.from(e.touches).find(t => t.identifier === drag.id)
        if (first) nativePointer(first, 1)
        drag = null
      }
      return
    }
    const point = e.touches[0]
    if (!point || !begin(point, point.identifier)) return
    if (e.cancelable) e.preventDefault()
    e.stopImmediatePropagation()
  }
  function touchMove (e) {
    if (drag && drag.id === e.touches[0]?.identifier) {
      e.stopImmediatePropagation()
      move(e.touches[0])
    }
  }
  function touchEnd (e) {
    if (drag && drag.id === e.changedTouches[0]?.identifier) {
      e.stopImmediatePropagation()
      end(e.changedTouches[0])
    }
  }
  function cancel () {
    drag = null
    stopMotion()
  }

  const controller = new AbortController()
  const capture = { capture: true, signal: controller.signal }
  canvas.addEventListener('mousedown', mouseDown, capture)
  window.addEventListener('mousemove', mouseMove, capture)
  window.addEventListener('mouseup', mouseUp, capture)
  canvas.addEventListener('touchstart', touchStart, { ...capture, passive: false })
  canvas.addEventListener('touchmove', touchMove, capture)
  canvas.addEventListener('touchend', touchEnd, capture)
  canvas.addEventListener('touchcancel', cancel, capture)
  canvas.addEventListener('wheel', cancel, capture)
  window.addEventListener('blur', cancel, capture)
  return () => {
    cancel()
    controller.abort()
  }
}
