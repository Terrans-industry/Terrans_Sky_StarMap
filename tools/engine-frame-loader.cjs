// The compiled engine JS is supplied alongside its WASM and ignored by Git.
// Add the local 3D pass inside its frame, without forking that generated file.
module.exports = function (source) {
  const draw = 'Module._core_render(displayWidth,displayHeight,dpr);'
  const size = 'canvas.width!==displayWidth||canvas.height!==displayHeight'
  for (const match of [draw, size]) {
    if (source.split(match).length !== 2) {
      throw new Error('Stellarium frame loop changed. Check the local scene hook before rebuilding.')
    }
  }
  return source
    // The WASM wrapper compares device pixels against CSS pixels on high-DPI
    // screens. A redundant resize clears the shared buffers on every frame.
    .replace(size, 'canvas.width!==Math.floor(displayWidth*dpr)||canvas.height!==Math.floor(displayHeight*dpr)')
    .replace(draw, draw + 'if(Module.renderLocalScene)Module.renderLocalScene();')
}
