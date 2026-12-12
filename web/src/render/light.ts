import * as THREE from 'three';

/**
 * The scene's single light source (upper-left, slightly behind). Creature
 * shading, their glossy highlights, the direction their shadows fall and the
 * board's directional light all derive from this one vector, so everything
 * stays consistent.
 */
export const LIGHT_DIR = new THREE.Vector3(-0.5, 0.8, -0.34).normalize();

/** Height of the virtual "caster" used to offset contact shadows. */
const SHADOW_LIFT = 0.13;

/** Ground-plane offset of a creature's shadow (away from the light). */
export const SHADOW_OFFSET = {
  x: (-LIGHT_DIR.x / LIGHT_DIR.y) * SHADOW_LIFT,
  z: (-LIGHT_DIR.z / LIGHT_DIR.y) * SHADOW_LIFT,
};

/** GLSL literal for the light direction. */
export const LIGHT_GLSL = `vec3(${LIGHT_DIR.x.toFixed(4)}, ${LIGHT_DIR.y.toFixed(4)}, ${LIGHT_DIR.z.toFixed(4)})`;
