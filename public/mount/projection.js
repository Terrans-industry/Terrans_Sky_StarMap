// Use the engine's stereographic projection for everything at finite distance.
// Logarithmic radial depth covers both the tripod and summits 20 km away.
export const radialDepth = '(.108 * log2(1. + radial) - .95)'

export const skyProjection = `
  float radial = max(.00001, length(mvPosition.xyz));
  gl_Position.w = max(.00001, .5 * (radial - mvPosition.z));
  gl_Position.z = ${radialDepth} * gl_Position.w;
  // Avoid stretching triangles across the projection singularity behind us.
  if (gl_Position.w < .065 * radial) gl_Position.z = 4. * gl_Position.w;
`

export function matchSkyProjection (shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + skyProjection)
}
